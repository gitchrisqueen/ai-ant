// Draws the same seeded scenes with two renderers and reports what one frame costs.
// Cost: draw N times, then read one pixel back, which waits for the GPU. (T24 - T8) / 16.
// Each draw gets a new world copy, so uploads and per-ant work are counted every time.

import { WORLD_W, WORLD_H, FIELD_W, FIELD_H, ANT_STRIDE, THING_STRIDE } from "./engine.js";
import { createCamera } from "./camera.js";
import { createRenderer as createBefore } from "./before.js";
import { createRenderer as createNow } from "./renderer.js";

const CSS_W = 1728; // 1080 high at the world's 16:10
const CSS_H = 1080;
const NESTS = [[256, 320], [768, 320]];
const FOOD = [[130, 110, 200], [176, 500, 200], [900, 120, 200], [860, 500, 80], [560, 560, 40], [640, 560, 3]];
const FOCUS = [218, 250]; // on a busy trail of colony A, for the zoomed views

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Two trails per colony: from the nest to food, with a bend so they are not straight lines.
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

// 35% of the ants are outside on the trails, the rest are in the nests. `step` moves them one tick on.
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

const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const p95 = (list) => [...list].sort((a, b) => a - b)[Math.max(0, Math.ceil(list.length * 0.95) - 1)];
const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
const ms = (v) => (v === null || !Number.isFinite(v) ? "-" : v.toFixed(2));

function makeSubject(name, create, stage, maxAnts) {
  const canvas = document.createElement("canvas");
  canvas.width = CSS_W;
  canvas.height = CSS_H;
  stage.append(canvas);
  const renderer = create(canvas, maxAnts, () => {}, { backend: "webgl", labels: false });
  const drawn = renderer.canvas || canvas;
  const gl = renderer.backend === "webgl2" ? drawn.getContext("webgl2") : null;
  const flat = gl ? null : drawn.getContext("2d");
  const pixel = new Uint8Array(4);
  return {
    name,
    renderer,
    gl,
    timer: gl ? gl.getExtension("EXT_disjoint_timer_query_webgl2") : null,
    wait() {
      if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      else flat.getImageData(0, 0, 1, 1);
    },
  };
}

function drawMany(subject, frame, pair, times) {
  const start = performance.now();
  for (let i = 0; i < times; i++) {
    frame.version++;
    frame.tick = frame.version;
    frame.ants = pair[frame.version & 1];
    frame.timeSec += 1 / 60;
    subject.renderer.render(frame);
  }
  subject.wait();
  return performance.now() - start;
}

// GPU time for 8 draws, where the browser offers a timer. Null otherwise, or if the GPU was disturbed.
async function gpuCost(subject, frame, pair) {
  const { gl, timer } = subject;
  if (!timer) return null;
  const query = gl.createQuery();
  gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
  drawMany(subject, frame, pair, 8);
  gl.endQuery(timer.TIME_ELAPSED_EXT);
  for (let i = 0; i < 100 && !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE); i++) await pause();
  const ok = gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(timer.GPU_DISJOINT_EXT);
  const value = ok ? gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6 / 8 : null;
  gl.deleteQuery(query);
  return value;
}

const HEAD = ["ants", "zoom", "theme", "density", "before ms", "before p95", "now ms", "now p95", "before GPU", "now GPU", "note"];

async function run(quick) {
  const params = new URLSearchParams(location.search);
  const samples = Number(params.get("samples")) || (quick ? 10 : 30);
  const counts = (params.get("ants") || "1000,5000,20000").split(",").map(Number);
  const zooms = (params.get("zooms") || "1,3,8").split(",").map(Number);
  const themes = (params.get("themes") || (quick ? "light" : "light,dark")).split(",");
  const densities = (params.get("densities") || (quick ? "1" : "1,2")).split(",").map(Number);

  const stage = document.getElementById("stage");
  const status = document.getElementById("status");
  const table = document.getElementById("table");
  const text = document.getElementById("text");
  stage.textContent = table.textContent = text.value = "";

  const maxAnts = Math.max(...counts);
  const subjects = [makeSubject("before", createBefore, stage, maxAnts), makeSubject("now", createNow, stage, maxAnts)];
  for (const s of subjects) await s.renderer.ready;

  const software = subjects.some((s) => !s.gl || s.renderer.isSoftware);
  document.getElementById("warning").textContent = software
    ? "No GPU is drawing here. These numbers say nothing about a real GPU."
    : "";

  const info = [
    `AI_ANT drawing benchmark, ${globalThis.__BENCH_COMMIT__}, ${new Date().toISOString()}`,
    ...subjects.map((s) => `${s.name}: ${s.renderer.backend}, ${s.renderer.rendererInfo}${s.timer ? ", GPU timer" : ""}`),
    `browser: ${navigator.userAgent}`,
    `canvas: ${CSS_W} x ${CSS_H} times density; screen ${screen.width} x ${screen.height} at ${window.devicePixelRatio}`,
    `${samples} samples each, order before, now, now, before. ms = one frame, median.`,
    "",
  ];

  const row = (cells, tag) => {
    const tr = table.insertRow();
    for (const c of cells) tr.appendChild(document.createElement(tag)).textContent = c;
  };
  row(HEAD, "th");
  const lines = [HEAD.join("\t")];

  const fields = makeFields();
  const { things, count: thingCount } = makeThings();
  const total = counts.length * zooms.length * themes.length * densities.length;
  let done = 0;

  for (const density of densities) {
    for (const s of subjects) s.renderer.resize(CSS_W, CSS_H, density);
    for (const count of counts) {
      const pair = [makeAnts(count, 0), makeAnts(count, 1)];
      for (const zoom of zooms) {
        const camera = createCamera(WORLD_W, WORLD_H);
        if (zoom > 1) camera.zoomAt(FOCUS[0] / WORLD_W, FOCUS[1] / WORLD_H, zoom);
        for (const theme of themes) {
          status.textContent = `Scene ${++done} of ${total}: ${count} ants, ${zoom}x, ${theme}, density ${density}`;
          await pause();
          const frame = {
            version: 0, theme, scentMode: "both",
            field0Food: fields[0], field0Home: fields[1], field1Food: fields[2], field1Home: fields[3],
            hasColony1: true, things, thingCount, ants: pair[0], antCount: count,
            selectedAnt: null, brush: null, view: camera.view, reducedMotion: false, timeSec: 0, blend: 0.5, epoch: 0,
          };
          const costs = [[], []];
          for (const s of subjects) drawMany(s, frame, pair, 4); // warm up
          for (let i = 0; i < samples * 2; i++) {
            const which = [0, 1, 1, 0][i % 4];
            const s = subjects[which];
            drawMany(s, frame, pair, 1);
            const t8 = drawMany(s, frame, pair, 8);
            const t24 = drawMany(s, frame, pair, 24);
            costs[which].push(Math.max(0, (t24 - t8) / 16));
            if (i % 4 === 3) await pause();
          }
          const gpu = [];
          for (const s of subjects) gpu.push(await gpuCost(s, frame, pair));
          const notes = [];
          costs.forEach((list, i) => {
            const half = list.length >> 1;
            const a = median(list.slice(0, half));
            const b = median(list.slice(half));
            if (Math.abs(a - b) > 0.1 * Math.max(a, b) && Math.abs(a - b) > 0.1) notes.push(`${subjects[i].name} unstable, rerun`);
          });
          if (document.hidden) notes.push("tab hidden, rerun");
          const cells = [
            count, `${zoom}x`, theme, density,
            ms(median(costs[0])), ms(p95(costs[0])), ms(median(costs[1])), ms(p95(costs[1])),
            ms(gpu[0]), ms(gpu[1]), notes.join("; "),
          ];
          row(cells, "td");
          lines.push(cells.join("\t"));
          text.value = [...info, ...lines].join("\n");
        }
      }
    }
  }
  status.textContent = "Done.";
  document.getElementById("copy").disabled = false;
  globalThis.__BENCH_DONE__ = true;
}

function start(quick) {
  const buttons = [document.getElementById("run-full"), document.getElementById("run-quick")];
  for (const b of buttons) b.disabled = true;
  run(quick)
    .catch((err) => {
      document.getElementById("status").textContent = `Failed: ${err.message}`;
      console.error(err);
    })
    .finally(() => {
      for (const b of buttons) b.disabled = false;
    });
}

document.getElementById("run-full").addEventListener("click", () => start(false));
document.getElementById("run-quick").addEventListener("click", () => start(true));
document.getElementById("copy").addEventListener("click", () => {
  const text = document.getElementById("text");
  text.select();
  if (navigator.clipboard) navigator.clipboard.writeText(text.value).catch(() => document.execCommand("copy"));
  else document.execCommand("copy");
});
const auto = new URLSearchParams(location.search).get("auto");
if (auto) start(auto === "quick");
