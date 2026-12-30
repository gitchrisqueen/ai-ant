// Draws the same seeded scenes with two renderers and reports what one frame costs.
// Cost: draw N times, then read one pixel back, which waits for the GPU. (T24 - T8) / 16.
// Each draw gets a new world copy, so uploads and per-ant work are counted every time.

import { WORLD_W, WORLD_H, FIELD_W, FIELD_H, ANT_STRIDE, THING_STRIDE } from "./engine.js";
import { createCamera } from "./camera.js";
import { createRenderer as createBefore } from "./before.js";
import { createRenderer as createNow } from "./renderer.js";
import { CSS_W, CSS_H, FOCUS, makeFields, makeAnts, makeThings, summarize } from "./shared.js";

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

  const fields = makeFields(FIELD_W, FIELD_H);
  const { things, count: thingCount } = makeThings(THING_STRIDE);
  const total = counts.length * zooms.length * themes.length * densities.length;
  let done = 0;

  for (const density of densities) {
    for (const s of subjects) s.renderer.resize(CSS_W, CSS_H, density);
    for (const count of counts) {
      const pair = [makeAnts(count, 0, ANT_STRIDE), makeAnts(count, 1, ANT_STRIDE)];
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
            let diff = 0;
            for (let attempt = 0; attempt <= 2; attempt++) {
              drawMany(s, frame, pair, 1);
              diff = (drawMany(s, frame, pair, 24) - drawMany(s, frame, pair, 8)) / 16;
              if (diff >= 0) break;
            }
            costs[which].push(diff);
            if (i % 4 === 3) await pause();
          }
          const gpu = [];
          for (const s of subjects) gpu.push(await gpuCost(s, frame, pair));
          const stats = costs.map((list) => summarize(list));
          const notes = [];
          stats.forEach((st, i) => {
            if (st.unstable) notes.push(`${subjects[i].name} unstable, rerun`);
            if (st.negatives) notes.push(`${subjects[i].name} ${st.negatives} negative`);
          });
          if (document.hidden) notes.push("tab hidden, rerun");
          const cells = [
            count, `${zoom}x`, theme, density,
            ms(stats[0].medianMs), ms(stats[0].p95Ms), ms(stats[1].medianMs), ms(stats[1].p95Ms),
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
