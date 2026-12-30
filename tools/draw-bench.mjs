#!/usr/bin/env node
// One-command frame draw-time benchmark apart from the 60 fps screen cap.
// bench/bench.js is the older before/after comparison; this tool measures field and nest in Chrome.
// Usage: node tools/draw-bench.mjs [--ants 200,1000,5000] [--zooms 1,3,8] [--views field,nest]
//        [--theme light|dark] [--dpr 1] [--quality full|light] [--samples 15] [--quick]
//        [--backend auto|webgl|canvas2d] [--allow-software] [--headless|--headed] [--json FILE]

import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { launch } from "../bench/capture.mjs";

const ROOT = resolve(fileURLToPath(import.meta.url), "..", "..");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8" };
const parseNums = (raw) => raw.split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n > 0);
const fmtMs = (v) => (v === null || v === undefined || !Number.isFinite(v) ? "-" : v.toFixed(2));
const fmtZoom = (z) => `${Number(z.toFixed(2))}x`;

export function parseCliArgs(argv = process.argv.slice(2), env = process.env, platform = process.platform) {
  const { values } = parseArgs({
    args: argv,
    options: {
      ants: { type: "string", default: "200,1000,5000" },
      zooms: { type: "string", default: "1,3,8" },
      views: { type: "string", default: "field,nest" },
      theme: { type: "string", default: "light" },
      dpr: { type: "string", default: "1" },
      quality: { type: "string", default: "full" },
      samples: { type: "string", default: "" },
      quick: { type: "boolean", default: false },
      backend: { type: "string", default: "auto" },
      "allow-software": { type: "boolean", default: false },
      headless: { type: "boolean", default: false },
      headed: { type: "boolean", default: false },
      json: { type: "string", default: "" },
    },
  });
  const ants = parseNums(values.ants), zooms = parseNums(values.zooms);
  const views = values.views.split(",").map((s) => s.trim()).filter((v) => v === "field" || v === "nest");
  if (!ants.length || !zooms.length || !views.length) throw new Error("Empty ants, zooms or views list.");
  const dpr = Number(values.dpr);
  if (!Number.isFinite(dpr) || dpr <= 0 || dpr > 4) throw new Error(`Invalid dpr: ${values.dpr}`);
  if (values.quality !== "full" && values.quality !== "light") {
    throw new Error(`Invalid --quality: ${values.quality} (expected full or light)`);
  }
  let samples = values.quick ? 5 : 15;
  if (values.samples !== "") {
    if (!/^\d+$/.test(values.samples.trim()) || Number(values.samples) < 2) {
      throw new Error(`Invalid --samples: ${values.samples} (must be an integer >= 2)`);
    }
    samples = Number(values.samples);
  }
  const noDisplay = platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY;
  return {
    ants, zooms, views, dpr, samples,
    quality: values.quality,
    theme: values.theme === "dark" ? "dark" : "light",
    backend: ["auto", "webgl", "canvas2d"].includes(values.backend) ? values.backend : "auto",
    allowSoftware: values["allow-software"],
    headless: values.headed ? false : values.headless || noDisplay,
    jsonFile: values.json || "",
  };
}

/** Keeps "software drawing was asked for" distinct from "no GPU was found", and never claims GPU for nest-only runs. */
export function softwareNotice({ views = ["field"], requestedBackend, allowSoftware, backend, isSoftware }) {
  if (!views.includes("field")) return "nest view only (Canvas 2D)";
  if (requestedBackend === "canvas2d" || (allowSoftware && isSoftware)) return "software drawing was asked for";
  if (isSoftware || backend !== "webgl2") return "no GPU was found";
  return "hardware GPU";
}

export function formatReport(report) {
  const lines = [
    `AI_ANT draw-time benchmark (${report.commitShort}), ${report.timestamp}`,
    `Mode: ${report.notice} | Browser: ${report.browserVersion || "unknown"} | Platform: ${report.platform || "unknown"}`,
    `Theme: ${report.theme} | Quality: ${report.quality || "full"} | Samples: ${report.samples} | Method: (T_hi - T_lo) / (N_hi - N_lo) outside requestAnimationFrame`,
    "",
  ];
  const head = ["view", "ants", "nest_ants", "zoom", "backend", "dpr", "median_ms", "p95_ms", "gpu_ms", "renderer", "note"];
  const rows = report.rows.map((r) => [
    r.view, String(r.ants), r.view === "nest" ? String(r.nestAnts) : "-", fmtZoom(r.zoom),
    r.backend, String(r.dpr), fmtMs(r.medianMs), fmtMs(r.p95Ms), fmtMs(r.gpuMs), r.renderer, r.note || "",
  ]);
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const fmt = (cells) => cells.map((c, i) => (i >= 5 && i <= 8 ? c.padStart(w[i]) : c.padEnd(w[i]))).join("  ");
  lines.push(fmt(head), w.map((n) => "-".repeat(n)).join("  "), ...rows.map(fmt));
  return lines.join("\n");
}

const BENCH_HTML = `<!doctype html><meta charset="utf-8"><div id="stage"></div><script type="module">
import { WORLD_W, WORLD_H, FIELD_W, FIELD_H, ANT_STRIDE, THING_STRIDE } from "/web/engine.js";
import { createCamera } from "/web/camera.js";
import { createRenderer, DRAWING_QUALITY } from "/web/renderer.js";
import { drawFarm, farmOf, NEST_COLS, NEST_ROWS, NEST_ANTS_MAX, NEST_ANT_STRIDE, SURFACE } from "/web/farm.js";
import { CSS_W, CSS_H, NEST_CSS_W, NEST_CSS_H, FOCUS, makeFields, makeAnts, makeThings, makeNestScene, measureBatch } from "/tools/draw-bench-lib.mjs";

const pause = () => new Promise((r) => setTimeout(r, 0));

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

window.__RUN_BENCH__ = async (cfg) => {
  const stage = document.getElementById("stage");
  stage.textContent = "";
  // Reading getImageData directly from a drawn 2D canvas makes Chrome demote it from GPU to CPU; copy 1x1 to a probe first.
  const probe = document.createElement("canvas");
  probe.width = probe.height = 1;
  const probeCtx = probe.getContext("2d", { willReadFrequently: true });
  const wait2d = (canvas) => { probeCtx.drawImage(canvas, 0, 0, 1, 1, 0, 0, 1, 1); probeCtx.getImageData(0, 0, 1, 1); };

  async function timeScene(draw, waitFn) {
    const t0 = performance.now(); draw(2); waitFn();
    const slow = (performance.now() - t0) / 2 > 35;
    const res = await measureBatch({ draw, wait: waitFn, samples: cfg.samples, nLo: slow ? 2 : 8, nHi: slow ? 6 : 24, pause });
    const note = [res.unstable && "unstable", res.negatives && (res.negatives + " negative"), slow && "batch 6-2"].filter(Boolean).join("; ");
    return { ...res, note };
  }

  let fieldBackend = null, fieldRendererInfo = null, fieldIsSoftware = true, hasGpuTimer = false;
  const rows = [];

  if (cfg.views.includes("field")) {
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    if (cfg.backend === "canvas2d") {
      HTMLCanvasElement.prototype.getContext = function (type, opts) { return type === "webgl2" ? null : origGetContext.call(this, type, opts); };
    }
    const fieldCanvas = document.createElement("canvas");
    stage.append(fieldCanvas);
    const renderer = createRenderer(fieldCanvas, Math.max(...cfg.ants, 5000), () => {}, { backend: cfg.backend === "webgl" ? "webgl" : undefined, labels: false });
    HTMLCanvasElement.prototype.getContext = origGetContext;
    await Promise.resolve(renderer.ready);

    const drawn = renderer.canvas || fieldCanvas;
    const gl = renderer.backend === "webgl2" ? drawn.getContext("webgl2") : null;
    const timer = gl ? gl.getExtension("EXT_disjoint_timer_query_webgl2") : null;
    const px = new Uint8Array(4);
    const waitField = () => (gl ? gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) : wait2d(drawn));
    fieldBackend = renderer.backend;
    fieldRendererInfo = renderer.rendererInfo;
    fieldIsSoftware = !gl || renderer.isSoftware;
    hasGpuTimer = Boolean(timer);

    const preset = DRAWING_QUALITY[cfg.quality] || DRAWING_QUALITY.full;
    const effectiveDpr = Math.min(cfg.dpr, preset.maxDpr);
    const fields = makeFields(FIELD_W, FIELD_H), { things, count: thingCount } = makeThings(THING_STRIDE);
    renderer.resize(CSS_W, CSS_H, effectiveDpr);
    for (const count of cfg.ants) {
      const pair = [makeAnts(count, 0, ANT_STRIDE), makeAnts(count, 1, ANT_STRIDE)];
      for (const zoom of cfg.zooms) {
        const cam = createCamera(WORLD_W, WORLD_H);
        if (zoom > 1) cam.zoomAt(FOCUS[0] / WORLD_W, FOCUS[1] / WORLD_H, zoom);
        const frame = {
          version: 0, theme: cfg.theme, scentMode: "both",
          field0Food: fields[0], field0Home: fields[1], field1Food: fields[2], field1Home: fields[3],
          hasColony1: true, things, thingCount, ants: pair[0], antCount: count,
          selectedAnt: null, brush: null, view: cam.view, reducedMotion: false, timeSec: 0, blend: 0.5, epoch: 0,
          quality: preset,
        };
        const draw = (n) => { for (let i = 0; i < n; i++) { frame.version++; frame.tick = frame.version; frame.ants = pair[frame.version & 1]; frame.timeSec += 1 / 60; renderer.render(frame); } };
        const res = await timeScene(draw, waitField);
        const gpuMs = await gpuCost(gl, timer, (n) => { draw(n); waitField(); });
        rows.push({
          view: "field", ants: count, nestAnts: 0, zoom: cam.zoom, backend: renderer.backend, renderer: renderer.rendererInfo,
          dpr: effectiveDpr, quality: preset.id, batch: { nLo: res.nLo, nHi: res.nHi }, retries: res.retries, negatives: res.negatives,
          medianMs: res.medianMs, p95Ms: res.p95Ms, gpuMs, samples: res.samples, note: res.note,
        });
      }
    }
  }

  if (cfg.views.includes("nest")) {
    const nestCanvas = document.createElement("canvas");
    stage.append(nestCanvas);
    const preset = DRAWING_QUALITY[cfg.quality] || DRAWING_QUALITY.full;
    const effectiveDpr = Math.min(cfg.dpr, preset.maxDpr);
    const box = { width: NEST_CSS_W, height: NEST_CSS_H, dpr: effectiveDpr };
    const waitNest = () => wait2d(nestCanvas);
    for (const count of cfg.ants) {
      const scene = makeNestScene(count, { cols: NEST_COLS, rows: NEST_ROWS, surface: SURFACE, maxAnts: NEST_ANTS_MAX, stride: NEST_ANT_STRIDE });
      const nest = { key: count, soil: scene.soil, soilVersion: 1, ants: scene.pair[0], antCount: scene.nestAntCount, now: 1000, reducedMotion: false, selectedId: -1 };
      const colony = { index: 0, dark: cfg.theme === "dark", stored: 180, eggs: 24, larvae: 18, pupae: 14, atHome: scene.nestAntCount, nest };
      // Wait for farm.js's own pending signal (sprite decode + crop settle), bounded by a 5 s deadline.
      const deadline = performance.now() + 5000;
      while (drawFarm(nestCanvas, box, colony) && performance.now() < deadline) {
        nest.now += 200;
        await pause();
      }
      const farm = farmOf(nestCanvas);
      for (const zoom of cfg.zooms) {
        farm.camera.reset();
        if (zoom > 1) farm.camera.zoomAt(0.5, 0.45, zoom);
        const settleEnd = performance.now() + 2000;
        while (drawFarm(nestCanvas, box, colony) && performance.now() < settleEnd) {
          nest.now += 200;
          await pause();
        }
        const draw = (n) => { for (let i = 0; i < n; i++) { nest.now += 1000 / 60; nest.ants = scene.pair[i & 1]; drawFarm(nestCanvas, box, colony); } };
        const res = await timeScene(draw, waitNest);
        rows.push({
          view: "nest", ants: count, nestAnts: scene.nestAntCount, zoom: farm.camera.zoom, backend: "canvas2d", renderer: "Canvas 2D",
          dpr: effectiveDpr, quality: preset.id, batch: { nLo: res.nLo, nHi: res.nHi }, retries: res.retries, negatives: res.negatives,
          medianMs: res.medianMs, p95Ms: res.p95Ms, gpuMs: null, samples: res.samples, note: res.note,
        });
      }
    }
  }
  return {
    backend: fieldBackend || "canvas2d",
    rendererInfo: fieldRendererInfo || "Canvas 2D",
    isSoftware: fieldIsSoftware,
    hasGpuTimer,
    userAgent: navigator.userAgent,
    canvasSizes: { field: { width: CSS_W, height: CSS_H }, nest: { width: NEST_CSS_W, height: NEST_CSS_H } },
    rows,
  };
};
</script>`;

function startServer() {
  const server = createServer((req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname); } catch { res.writeHead(400); res.end(); return; }
    if (p === "/__bench__") { res.writeHead(200, { "content-type": MIME[".html"] }); res.end(BENCH_HTML); return; }
    for (const dir of ["web", "tools"]) {
      if (!p.startsWith(`/${dir}/`)) continue;
      const base = resolve(ROOT, dir), file = resolve(base, `.${p.slice(dir.length + 1)}`);
      if ((file === base || file.startsWith(base + sep)) && existsSync(file) && statSync(file).isFile()) {
        res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
        createReadStream(file).pipe(res);
        return;
      }
    }
    res.writeHead(404); res.end("Not found");
  });
  return new Promise((done, fail) => {
    server.on("error", fail);
    server.listen(0, "127.0.0.1", () => done({ url: `http://127.0.0.1:${server.address().port}/__bench__`, close: () => new Promise((r) => server.close(() => r())) }));
  });
}

async function main() {
  const cfg = parseCliArgs();
  if (typeof WebSocket === "undefined") throw new Error(`Node 22 or newer is needed, this is ${process.version}.`);
  const git = (args) => { try { return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim(); } catch { return "unknown"; } };
  const commit = git(["rev-parse", "HEAD"]), commitShort = git(["rev-parse", "--short", "HEAD"]);
  const server = await startServer();
  const browser = await launch({ headless: cfg.headless, allowSoftware: cfg.allowSoftware });
  try {
    await browser.send("Runtime.enable");
    await browser.send("Page.enable");
    const ver = await browser.send("Browser.getVersion").catch(() => ({}));
    await browser.send("Page.navigate", { url: server.url });
    for (let i = 0; !(await browser.evaluate("typeof window.__RUN_BENCH__ === 'function'")); i++) {
      if (i > 200) throw new Error(`Benchmark page did not load. ${browser.errors.join(" | ")}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    const result = await browser.evaluate(`window.__RUN_BENCH__(${JSON.stringify(cfg)})`);
    if (browser.errors.length) throw new Error(`Page errors: ${browser.errors.join(" | ")}`);
    const notice = softwareNotice({ views: cfg.views, requestedBackend: cfg.backend, allowSoftware: cfg.allowSoftware, backend: result.backend, isSoftware: result.isSoftware });
    const report = {
      commit, commitShort, timestamp: new Date().toISOString(), notice,
      browserVersion: ver.product || "", platform: `${process.platform}/${process.arch}`,
      theme: cfg.theme, quality: cfg.quality, dpr: cfg.dpr, samples: cfg.samples, ...result,
    };
    console.log(formatReport(report));
    if (cfg.jsonFile) {
      const out = resolve(cfg.jsonFile);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
      console.log(`wrote ${out}`);
    }
  } finally {
    await browser.close();
    await server.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(err?.message || err); process.exit(1); });
}
