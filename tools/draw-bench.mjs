#!/usr/bin/env node
// One-command frame draw-time benchmark, outside the browser's 60 fps screen cap.
// Measures milliseconds per frame for the field (web/renderer.js) and the nest view (web/farm.js)
// at three zoom levels (1x, 3x, 8x) with 200, 1,000 and 5,000 ants.
//
// Usage (from repo root):
//   node tools/draw-bench.mjs
//   node tools/draw-bench.mjs --quick
//   node tools/draw-bench.mjs --levels
//   node tools/draw-bench.mjs --backend webgl --allow-software --quality 3
//
// Needs Node 22+ and Google Chrome (CHROME=/path/to/chrome overrides). No external packages.
// On a machine without a GPU, the output explicitly notes that the numbers are for software drawing.

import { execFileSync, spawn } from "node:child_process";
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(fileURLToPath(import.meta.url), "..", "..");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

const HELP = `Usage: node tools/draw-bench.mjs [options]

Measures frame draw time apart from the 60 fps screen cap using (T_hi - T_lo) / (N_hi - N_lo)
with GPU/2D pixel readback, for both the field and the nest view.

Options:
  --ants LIST       Comma-separated total ant counts (default: 200,1000,5000)
  --zooms LIST      Comma-separated zoom levels (default: 1,3,8)
  --views LIST      Comma-separated views: field,nest (default: field,nest)
  --theme NAME      light or dark (default: light)
  --dpr N           Device pixel ratio (default: 1)
  --quality N       Quality level 0..3 for field, or "auto" (default: auto = 3 on GPU, 0 on software)
  --levels          Also compare field quality levels 3, 2, 1, 0 at 1x/3x/8x
  --samples N       Samples per scene (default: 15, or 5 with --quick)
  --quick           Shorter run (5 samples per scene)
  --backend NAME    auto, webgl, or canvas2d (default: auto)
  --allow-software  Allow SwiftShader software WebGL2 when no GPU is present
  --headless        Run Chrome headless (automatic on Linux without DISPLAY)
  --headed          Run Chrome in a visible window
  --json            Print JSON instead of a table
  --help            Show this message
`;

export function parseNumberList(raw, fallback) {
  if (!raw) return fallback;
  const nums = String(raw)
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!nums.length) throw new Error(`Invalid numeric list: ${raw}`);
  return nums;
}

export function parseCliArgs(argv = process.argv.slice(2), env = process.env, platform = process.platform) {
  const { values } = parseArgs({
    args: argv,
    options: {
      ants: { type: "string", default: "200,1000,5000" },
      zooms: { type: "string", default: "1,3,8" },
      views: { type: "string", default: "field,nest" },
      theme: { type: "string", default: "light" },
      dpr: { type: "string", default: "1" },
      quality: { type: "string", default: "auto" },
      levels: { type: "boolean", default: false },
      samples: { type: "string", default: "" },
      quick: { type: "boolean", default: false },
      backend: { type: "string", default: "auto" },
      "allow-software": { type: "boolean", default: false },
      headless: { type: "boolean", default: false },
      headed: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  const ants = parseNumberList(values.ants, [200, 1000, 5000]);
  const zooms = parseNumberList(values.zooms, [1, 3, 8]);
  const views = values.views
    .split(",")
    .map((s) => s.trim())
    .filter((v) => v === "field" || v === "nest");
  if (!views.length) throw new Error(`Invalid views list: ${values.views} (expected field, nest)`);
  const theme = values.theme === "dark" ? "dark" : "light";
  const dpr = Number(values.dpr);
  if (!Number.isFinite(dpr) || dpr <= 0 || dpr > 4) throw new Error(`Invalid dpr: ${values.dpr}`);
  const samples = values.samples ? Math.max(2, Math.round(Number(values.samples))) : values.quick ? 5 : 15;
  const backend = ["auto", "webgl", "canvas2d"].includes(values.backend) ? values.backend : "auto";
  const quality = values.quality === "auto" ? "auto" : Math.max(0, Math.min(3, Math.round(Number(values.quality))));
  if (quality !== "auto" && !Number.isFinite(quality)) throw new Error(`Invalid quality: ${values.quality}`);
  const noDisplay = platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY;
  const headless = values.headed ? false : values.headless || noDisplay;
  return {
    ants,
    zooms,
    views,
    theme,
    dpr,
    quality,
    levels: values.levels,
    samples,
    backend,
    allowSoftware: values["allow-software"],
    headless,
    json: values.json,
    help: values.help,
  };
}

export function median(list) {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}

export function p95(list) {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(s.length * 0.95) - 1))];
}

export function summarizeSamples(samples) {
  const med = median(samples);
  const hi = p95(samples);
  const half = samples.length >> 1;
  let unstable = false;
  if (half >= 2) {
    const a = median(samples.slice(0, half));
    const b = median(samples.slice(half));
    unstable = Math.abs(a - b) > 0.1 * Math.max(a, b) && Math.abs(a - b) > 0.1;
  }
  return { medianMs: med, p95Ms: hi, unstable };
}

export function formatMs(v) {
  return v === null || v === undefined || !Number.isFinite(v) ? "-" : v.toFixed(2);
}

export function formatReport(report) {
  const lines = [
    `AI_ANT draw-time benchmark (${report.commit}), ${report.timestamp}`,
    `Mode: ${report.isSoftware ? "SOFTWARE DRAWING (no hardware GPU)" : "HARDWARE GPU"}`,
    `Field renderer: ${report.backend} — ${report.rendererInfo}${report.hasGpuTimer ? " (GPU timer)" : ""}`,
    `Field canvas: ${report.fieldSize.w} x ${report.fieldSize.h} CSS px @ dpr ${report.dpr} | Nest canvas: ${report.nestSize.w} x ${report.nestSize.h} CSS px @ dpr ${report.dpr}`,
    `Theme: ${report.theme} | Samples: ${report.samples} | Method: (T_hi - T_lo) / (N_hi - N_lo) outside requestAnimationFrame`,
    "",
  ];
  const head = ["view", "ants", "nest_ants", "zoom", "quality", "median_ms", "p95_ms", "gpu_ms", "note"];
  const rows = report.rows.map((r) => [
    r.view,
    String(r.ants),
    r.view === "nest" ? String(r.nestAnts) : "-",
    `${r.zoom}x`,
    r.quality,
    formatMs(r.medianMs),
    formatMs(r.p95Ms),
    formatMs(r.gpuMs),
    r.note || "",
  ]);
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((row) => row[i].length)));
  const fmt = (cells) =>
    cells.map((c, i) => (i >= 5 && i <= 7 ? c.padStart(widths[i]) : c.padEnd(widths[i]))).join("  ");
  lines.push(fmt(head));
  lines.push(widths.map((w) => "-".repeat(w)).join("  "));
  for (const r of rows) lines.push(fmt(r));
  return lines.join("\n");
}

function findChrome() {
  const places = [
    process.env.CHROME,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    `${process.env.HOME}/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  const found = places.find((p) => p && existsSync(p));
  if (!found) throw new Error("Google Chrome not found. Set CHROME=/path/to/chrome.");
  return found;
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

function buildBenchPageHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>AI_ANT CLI draw benchmark</title>
<style>
  body { margin: 0; background: #efe7d8; }
  canvas { display: block; }
</style>
</head>
<body>
<div id="stage"></div>
<script type="module">
import { WORLD_W, WORLD_H, FIELD_W, FIELD_H, ANT_STRIDE, THING_STRIDE } from "/web/engine.js";
import { createCamera } from "/web/camera.js";
import { createRenderer } from "/web/renderer.js";
import { drawFarm, farmOf, NEST_COLS, NEST_ROWS, NEST_CELLS, NEST_ANTS_MAX, NEST_ANT_STRIDE, SURFACE, CELL } from "/web/farm.js";
import { QUALITY_LEVELS, qualityPreset } from "/web/quality.js";

const FIELD_CSS_W = 1728;
const FIELD_CSS_H = 1080;
const NEST_CSS_W = 960;
const NEST_CSS_H = 540;
const NESTS = [[256, 320], [768, 320]];
const FOOD = [[130, 110, 200], [176, 500, 200], [900, 120, 200], [860, 500, 80], [560, 560, 40], [640, 560, 3]];
const FOCUS = [218, 250];

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function trails() {
  return [[0, 0], [0, 1], [1, 2], [1, 3]].map(([colony, food]) => {
    const [nx, ny] = NESTS[colony];
    const [fx, fy] = FOOD[food];
    const at = (t) => {
      const bend = Math.sin(t * Math.PI) * 28 + Math.sin(t * Math.PI * 3) * 9;
      const len = Math.hypot(fx - nx, fy - ny);
      return [nx + (fx - nx) * t - ((fy - ny) / len) * bend, ny + (fy - ny) * t + ((fx - nx) / len) * bend];
    };
    return { colony, at };
  });
}

function makeFields() {
  const fields = [0, 1, 2, 3].map(() => new Uint8Array(FIELD_W * FIELD_H));
  const stamp = (field, x, y, radius, value) => {
    const r = Math.ceil((radius * 2) / 4);
    const ci = Math.floor(x / 4);
    const cj = Math.floor(y / 4);
    for (let j = Math.max(0, cj - r); j <= Math.min(FIELD_H - 1, cj + r); j++) {
      for (let i = Math.max(0, ci - r); i <= Math.min(FIELD_W - 1, ci + r); i++) {
        const d = Math.hypot(i * 4 + 2 - x, j * 4 + 2 - y) / radius;
        const v = value * Math.exp(-d * d);
        const o = j * FIELD_W + i;
        if (v > field[o]) field[o] = v;
      }
    }
  };
  for (const trail of trails()) {
    for (let t = 0; t <= 1; t += 0.004) {
      const [x, y] = trail.at(t);
      stamp(fields[trail.colony * 2], x, y, 10, 90 + 140 * t);
      stamp(fields[trail.colony * 2 + 1], x, y, 22, 200 - 130 * t);
    }
  }
  NESTS.forEach(([x, y], c) => stamp(fields[c * 2 + 1], x, y, 90, 255));
  return fields;
}

function makeAnts(count, step) {
  const rand = mulberry32(1155);
  const paths = trails();
  const ants = new Float32Array(count * ANT_STRIDE);
  const outside = Math.round(count * 0.35);
  for (let i = 0; i < count; i++) {
    let x, y, heading, state, colony;
    if (i < outside) {
      const trail = paths[i % paths.length];
      const t = rand();
      const back = rand() < 0.5;
      const [ax, ay] = trail.at(t);
      const [bx, by] = trail.at(t + 0.01);
      const spread = (rand() - 0.5) * (rand() - 0.5) * 44;
      heading = Math.atan2(by - ay, bx - ax) + (back ? Math.PI : 0) + (rand() - 0.5) * 0.7;
      x = ax - Math.sin(heading) * spread + Math.cos(heading) * step * 1.5;
      y = ay + Math.cos(heading) * spread + Math.sin(heading) * step * 1.5;
      state = back ? 1 : 0;
      colony = trail.colony;
    } else {
      colony = i & 1;
      const r = 22 * Math.sqrt(rand());
      const a = rand() * Math.PI * 2;
      x = NESTS[colony][0] + r * Math.cos(a);
      y = NESTS[colony][1] + r * Math.sin(a);
      heading = rand() * Math.PI * 2;
      state = 2;
    }
    ants.set([x, y, heading, state, colony, rand(), 0.3 + 0.7 * rand(), i + 1], i * ANT_STRIDE);
  }
  return ants;
}

function makeThings() {
  const list = [];
  NESTS.forEach(([x, y], c) => list.push([3, x, y, 24, c]));
  for (const [x, y, amount] of FOOD) list.push([1, x, y, amount, -1]);
  for (let i = 0; i < 14; i++) list.push([2, 500 + i * 3, 150 + i * 14, 16, -1]);
  const things = new Float32Array(256 * THING_STRIDE);
  list.forEach((t, i) => things.set(t, i * THING_STRIDE));
  return { things, count: list.length };
}

// Deterministic dug ant farm with tunnels, chambers and loose surface heaps.
function makeNestScene(totalAnts) {
  const rand = mulberry32(1155 + totalAnts);
  const soil = new Uint8Array(NEST_CELLS);
  for (let y = 0; y < SURFACE; y++) {
    for (let x = 0; x < NEST_COLS; x++) soil[y * NEST_COLS + x] = CELL.AIR;
  }
  const openCells = [];
  const dig = (x, y) => {
    if (x < 6 || x >= NEST_COLS - 6 || y < SURFACE || y >= NEST_ROWS - 4) return;
    const i = y * NEST_COLS + x;
    if (soil[i] !== CELL.OPEN) {
      soil[i] = CELL.OPEN;
      openCells.push([x, y]);
    }
  };
  // Central shaft
  for (let y = SURFACE; y < SURFACE + 38; y++) {
    dig(96, y);
    if (y < SURFACE + 10) dig(95, y);
  }
  // Branching tunnels and rooms
  const branches = [
    [96, SURFACE + 12, -1, 34, 10],
    [96, SURFACE + 16, 1, 36, 12],
    [96, SURFACE + 26, -1, 44, 18],
    [96, SURFACE + 30, 1, 42, 16],
    [96, SURFACE + 38, -1, 28, 22],
    [96, SURFACE + 38, 1, 30, 20],
  ];
  for (const [sx, sy, dir, len, drop] of branches) {
    for (let k = 0; k <= len; k++) {
      const t = k / len;
      const x = Math.round(sx + dir * k);
      const y = Math.round(sy + drop * t + Math.sin(t * Math.PI * 2) * 2.5);
      dig(x, y);
      dig(x, y + 1);
      if (k === Math.floor(len * 0.55) || k === len) {
        for (let dy = -2; dy <= 2; dy++) for (let dx = -3; dx <= 3; dx++) {
          if (dx * dx / 9 + dy * dy / 4 <= 1) dig(x + dx, y + dy);
        }
      }
    }
  }
  // Surface heaps beside entrance
  for (let x = 74; x <= 118; x++) {
    const d = Math.abs(x - 96);
    if (d < 2) continue;
    const h = Math.max(0, Math.round(7 * Math.exp(-((d - 7) * (d - 7)) / 48)));
    for (let k = 0; k < h; k++) soil[(SURFACE - 1 - k) * NEST_COLS + x] = CELL.LOOSE;
  }

  // Ants inside the nest: 65% of colony total, capped at NEST_ANTS_MAX (matches nest.js)
  const nestAntCount = Math.min(NEST_ANTS_MAX, Math.max(1, Math.round(totalAnts * 0.65)));
  const pair = [0, 1].map((step) => {
    const buf = new Float32Array(nestAntCount * NEST_ANT_STRIDE);
    for (let i = 0; i < nestAntCount; i++) {
      const idx = (i * 17 + step) % openCells.length;
      const [cx, cy] = openCells[idx];
      const carrying = rand() < 0.2 ? 1 : 0;
      const dir = (i + step) % 4;
      buf.set([i + 1, cx, cy, carrying, dir], i * NEST_ANT_STRIDE);
    }
    return buf;
  });
  return { soil, pair, nestAntCount };
}

const pause = () => new Promise((r) => setTimeout(r, 0));

function summarize(samples) {
  const s = [...samples].sort((a, b) => a - b);
  const med = s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  const hi = s[Math.min(s.length - 1, Math.max(0, Math.ceil(s.length * 0.95) - 1))];
  const half = samples.length >> 1;
  let unstable = false;
  if (half >= 2) {
    const a = [...samples.slice(0, half)].sort((x, y) => x - y);
    const b = [...samples.slice(half)].sort((x, y) => x - y);
    const ma = a[a.length >> 1], mb = b[b.length >> 1];
    unstable = Math.abs(ma - mb) > 0.1 * Math.max(ma, mb) && Math.abs(ma - mb) > 0.1;
  }
  return { medianMs: med, p95Ms: hi, unstable };
}

async function gpuCost(gl, timer, drawFn) {
  if (!gl || !timer) return null;
  const q = gl.createQuery();
  gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
  drawFn(8);
  gl.endQuery(timer.TIME_ELAPSED_EXT);
  for (let i = 0; i < 120 && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); i++) await pause();
  const ok = gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(timer.GPU_DISJOINT_EXT);
  const ms = ok ? gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 / 8 : null;
  gl.deleteQuery(q);
  return ms;
}

window.__RUN_BENCH__ = async function runBench(cfg) {
  const stage = document.getElementById("stage");
  stage.textContent = "";

  const fieldCanvas = document.createElement("canvas");
  fieldCanvas.width = FIELD_CSS_W;
  fieldCanvas.height = FIELD_CSS_H;
  stage.append(fieldCanvas);

  const rendererOpts = { labels: false };
  if (cfg.backend === "webgl") rendererOpts.backend = "webgl";
  else if (cfg.backend === "canvas2d") rendererOpts.backend = "canvas2d";
  const maxAnts = Math.max(...cfg.ants, 5000);
  const renderer = createRenderer(fieldCanvas, maxAnts, () => {}, rendererOpts);
  await Promise.resolve(renderer.ready);

  const drawnCanvas = renderer.canvas || fieldCanvas;
  const gl = renderer.backend === "webgl2" ? drawnCanvas.getContext("webgl2") : null;
  const timer = gl ? gl.getExtension("EXT_disjoint_timer_query_webgl2") : null;
  const pixel = new Uint8Array(4);
  const isSoftware = !gl || renderer.isSoftware;

  const waitField = () => {
    const overlay = drawnCanvas.nextElementSibling?.classList?.contains("fallback-sheet") ? drawnCanvas.nextElementSibling : null;
    if (overlay) {
      overlay.getContext("2d").getImageData(0, 0, 1, 1);
    } else if (gl) {
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    } else {
      drawnCanvas.getContext("2d").getImageData(0, 0, 1, 1);
    }
  };

  const fields = makeFields();
  const { things, count: thingCount } = makeThings();
  const rows = [];

  if (cfg.views.includes("field")) {
    let qualityLevels;
    if (cfg.levels) {
      qualityLevels = gl ? [3, 2, 1, 0] : [0];
    } else if (cfg.quality === "auto") {
      qualityLevels = [gl ? 3 : 0];
    } else {
      qualityLevels = [gl ? cfg.quality : 0];
    }

    for (const qLevel of qualityLevels) {
      const preset = qualityPreset(qLevel);
      renderer.setSoftware(preset.software);
      const effectiveDpr = Math.min(cfg.dpr, preset.maxDpr);
      renderer.resize(FIELD_CSS_W, FIELD_CSS_H, effectiveDpr);

      for (const count of cfg.ants) {
        const pair = [makeAnts(count, 0), makeAnts(count, 1)];
        for (const zoom of cfg.zooms) {
          const camera = createCamera(WORLD_W, WORLD_H);
          if (zoom > 1) camera.zoomAt(FOCUS[0] / WORLD_W, FOCUS[1] / WORLD_H, zoom);
          const frame = {
            version: 0,
            theme: cfg.theme,
            scentMode: "both",
            field0Food: fields[0],
            field0Home: fields[1],
            field1Food: fields[2],
            field1Home: fields[3],
            hasColony1: true,
            things,
            thingCount,
            ants: pair[0],
            antCount: count,
            selectedAnt: null,
            brush: null,
            view: camera.view,
            reducedMotion: false,
            timeSec: 0,
            blend: 0.5,
            epoch: 0,
            quality: preset,
            skipGpuTimer: true,
          };
          const drawMany = (times) => {
            const start = performance.now();
            for (let i = 0; i < times; i++) {
              frame.version++;
              frame.tick = frame.version;
              frame.ants = pair[frame.version & 1];
              frame.timeSec += 1 / 60;
              renderer.render(frame);
            }
            waitField();
            return performance.now() - start;
          };

          // Warm up and choose batch size so slow software runs stay responsive
          const warm = drawMany(2) / 2;
          const nLo = warm > 35 ? 2 : 8;
          const nHi = warm > 35 ? 6 : 24;
          const samples = [];
          for (let s = 0; s < cfg.samples; s++) {
            drawMany(1);
            const tLo = drawMany(nLo);
            const tHi = drawMany(nHi);
            samples.push(Math.max(0, (tHi - tLo) / (nHi - nLo)));
            if (s % 3 === 2) await pause();
          }
          const gpuMs = !preset.software ? await gpuCost(gl, timer, drawMany) : null;
          const stats = summarize(samples);
          const notes = [];
          if (stats.unstable) notes.push("unstable");
          if (nHi !== 24) notes.push(\`batch \${nHi}-\${nLo}\`);
          rows.push({
            view: "field",
            ants: count,
            nestAnts: 0,
            zoom,
            quality: \`\${preset.name}(\${preset.level})\`,
            medianMs: stats.medianMs,
            p95Ms: stats.p95Ms,
            gpuMs,
            note: notes.join("; "),
          });
        }
      }
    }
  }

  if (cfg.views.includes("nest")) {
    const nestCanvas = document.createElement("canvas");
    nestCanvas.width = NEST_CSS_W;
    nestCanvas.height = NEST_CSS_H;
    stage.append(nestCanvas);
    const nestCtx = nestCanvas.getContext("2d");

    for (const count of cfg.ants) {
      const scene = makeNestScene(count);
      const nest = {
        key: count,
        soil: scene.soil,
        soilVersion: 1,
        ants: scene.pair[0],
        antCount: scene.nestAntCount,
        now: 1000,
        reducedMotion: false,
        selectedId: -1,
      };
      const colony = {
        index: 0,
        dark: cfg.theme === "dark",
        stored: 180,
        eggs: 24,
        larvae: 18,
        pupae: 14,
        atHome: scene.nestAntCount,
        nest,
      };
      const box = { width: NEST_CSS_W, height: NEST_CSS_H, dpr: cfg.dpr };
      // Initial draw to establish base crop and load close sprites
      drawFarm(nestCanvas, box, colony);
      await pause();
      const farm = farmOf(nestCanvas);

      for (const zoom of cfg.zooms) {
        farm.camera.reset();
        if (zoom > 1) farm.camera.zoomAt(0.5, 0.45, zoom);
        // Warm soil cache at this zoom
        for (let w = 0; w < 3; w++) {
          nest.now += 200;
          drawFarm(nestCanvas, box, colony);
        }
        const drawMany = (times) => {
          const start = performance.now();
          for (let i = 0; i < times; i++) {
            nest.now += 1000 / 60;
            nest.ants = scene.pair[i & 1];
            drawFarm(nestCanvas, box, colony);
          }
          nestCtx.getImageData(0, 0, 1, 1);
          return performance.now() - start;
        };
        const warm = drawMany(2) / 2;
        const nLo = warm > 35 ? 2 : 8;
        const nHi = warm > 35 ? 6 : 24;
        const samples = [];
        for (let s = 0; s < cfg.samples; s++) {
          drawMany(1);
          const tLo = drawMany(nLo);
          const tHi = drawMany(nHi);
          samples.push(Math.max(0, (tHi - tLo) / (nHi - nLo)));
          if (s % 3 === 2) await pause();
        }
        const stats = summarize(samples);
        const notes = [];
        if (stats.unstable) notes.push("unstable");
        if (nHi !== 24) notes.push(\`batch \${nHi}-\${nLo}\`);
        rows.push({
          view: "nest",
          ants: count,
          nestAnts: scene.nestAntCount,
          zoom,
          quality: "Canvas2D",
          medianMs: stats.medianMs,
          p95Ms: stats.p95Ms,
          gpuMs: null,
          note: notes.join("; "),
        });
      }
    }
  }

  return {
    backend: renderer.backend,
    rendererInfo: renderer.rendererInfo,
    isSoftware,
    hasGpuTimer: Boolean(timer),
    userAgent: navigator.userAgent,
    fieldSize: { w: FIELD_CSS_W, h: FIELD_CSS_H },
    nestSize: { w: NEST_CSS_W, h: NEST_CSS_H },
    dpr: cfg.dpr,
    theme: cfg.theme,
    samples: cfg.samples,
    rows,
  };
};
</script>
</body>
</html>`;
}

function startStaticServer() {
  const html = buildBenchPageHtml();
  const webRoot = resolve(ROOT, "web");
  const server = createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    if (urlPath === "/__bench__") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    if (urlPath.startsWith("/web/")) {
      const target = resolve(webRoot, `.${urlPath.slice("/web".length)}`);
      if ((target === webRoot || target.startsWith(webRoot + sep)) && existsSync(target) && statSync(target).isFile()) {
        res.writeHead(200, { "content-type": MIME[extname(target)] || "application/octet-stream" });
        createReadStream(target).pipe(res);
        return;
      }
    }
    res.writeHead(404);
    res.end("Not found");
  });
  return new Promise((done, fail) => {
    server.on("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      done({ url: `http://127.0.0.1:${port}/__bench__`, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

async function launchChrome({ headless, allowSoftware }) {
  const profile = mkdtempSync(join(tmpdir(), "ai-ant-draw-bench-"));
  const extraFlags = (process.env.CHROME_FLAGS || "").split(/\s+/).filter(Boolean);
  const flags = [
    `--user-data-dir=${profile}`,
    "--remote-debugging-port=0",
    "--no-first-run",
    "--no-default-browser-check",
    "--use-mock-keychain",
    "--password-store=basic",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--window-size=1280,860",
    ...(headless ? ["--headless=new"] : []),
    ...(allowSoftware ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : []),
    ...extraFlags,
    "about:blank",
  ];
  const chrome = spawn(findChrome(), flags, { stdio: "ignore" });
  const gone = new Promise((done) => chrome.on("exit", done));
  const close = async () => {
    chrome.kill();
    await Promise.race([gone, wait(5000)]);
    await wait(500);
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    } catch {}
  };

  try {
    const portFile = join(profile, "DevToolsActivePort");
    let port = "";
    for (let i = 0; i < 150 && !port; i++) {
      await wait(150);
      if (existsSync(portFile)) port = readFileSync(portFile, "utf8").split("\n")[0];
    }
    if (!port) throw new Error("Chrome did not start its debugging port.");
    let target;
    for (let i = 0; i < 50 && !target; i++) {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === "page");
      if (!target) await wait(150);
    }
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((done, fail) => {
      socket.onopen = done;
      socket.onerror = () => fail(new Error("Could not connect to Chrome."));
    });

    let id = 0;
    const pending = new Map();
    const errors = [];
    socket.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id) {
        const call = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) call.fail(new Error(msg.error.message));
        else call.done(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
      } else if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
        errors.push(msg.params.args.map((a) => a.value ?? a.description).join(" "));
      }
    };
    const send = (method, params = {}) =>
      new Promise((done, fail) => {
        pending.set(++id, { done, fail });
        socket.send(JSON.stringify({ id, method, params }));
      });
    const evaluate = async (expression) => {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    return { send, evaluate, errors, close: async () => (socket.close(), close()) };
  } catch (err) {
    await close();
    throw err;
  }
}

async function main() {
  const cfg = parseCliArgs();
  if (cfg.help) {
    console.log(HELP);
    return;
  }
  if (typeof WebSocket === "undefined") {
    throw new Error(`Node 22 or newer is needed, this is ${process.version}.`);
  }

  let commit = "unknown";
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {}

  const server = await startStaticServer();
  const browser = await launchChrome({ headless: cfg.headless, allowSoftware: cfg.allowSoftware });
  try {
    await browser.send("Runtime.enable");
    await browser.send("Page.enable");
    await browser.send("Page.navigate", { url: server.url });
    for (let i = 0; !(await browser.evaluate("typeof window.__RUN_BENCH__ === 'function'")); i++) {
      if (i > 200) throw new Error(`Benchmark page did not load. ${browser.errors.join(" | ")}`);
      await wait(100);
    }
    const result = await browser.evaluate(`window.__RUN_BENCH__(${JSON.stringify(cfg)})`);
    if (browser.errors.length) {
      throw new Error(`Page errors during benchmark: ${browser.errors.join(" | ")}`);
    }
    const report = { commit, timestamp: new Date().toISOString(), ...result };
    if (cfg.json) console.log(JSON.stringify(report, null, 2));
    else console.log(formatReport(report));
  } finally {
    await browser.close();
    await server.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
