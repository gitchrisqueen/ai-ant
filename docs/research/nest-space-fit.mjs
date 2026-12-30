// Compares nest-space-model.mjs with the engine. After ./dev wasm:
// node docs/research/nest-space-fit.mjs port    the same nest, cell for cell?
// node docs/research/nest-space-fit.mjs field   the four numbers of the field above ground
import { readFileSync } from "node:fs";
import { Worker, isMainThread, workerData, parentPort } from "node:worker_threads";
import { loadEngine } from "../../scenarios/host.mjs";
import { Colony } from "./nest-space-model.mjs";

const what = process.argv[2] ?? workerData?.what;
const jobs = what === "port"
  ? [50, 100, 200, 400].flatMap((ants) => [1001, 1002].map((seed) => ({ ants, seed })))
  // The last three are not fitted. They only serve to compare the shares 0.35 and 1.
  : [[0.1, 1], [0.1, 2], [0.35, 1], [0.35, 2], [0.7, 1], [1, 1], [0.35, 3], [1, 2], [1, 3]]
    .map(([share, seed], k) => ({ share, seed, fitted: k < 6 }));

function port(engine, { ants, seed }) {
  const w = engine.create({ seed, width: 256, height: 160, maxAnts: ants, colonies: 1, brain0: 0, brain1: 0 });
  for (const [key, v] of [[21, 1], [22, 1], [5, 0], [8, ants]]) if (!w.set(0, key, v)) throw new Error(`key ${key}`);
  const model = new Colony({ hold: true, start: ants, seed, share: 0 });
  const cells = new Uint8Array(192 * 128);
  const different = [6000, 18000].map((ticks) => {
    w.step(ticks);
    model.step(ticks);
    w.readNest(0, cells);
    return cells.reduce((n, c, i) => n + (i >= 44 * 192 && (c === 1) !== (model.cell[i] === 1) ? 1 : 0), 0);
  });
  w.free();
  return { ants, seed, cells: model.open, different };
}

/** Per 2,000 ticks: searching ants, food on the field, loads a tick, carrying ants. */
function field(engine, { share, seed, fitted }) {
  const w = engine.create({ seed, width: 1024, height: 640, maxAnts: 5000, colonies: 1, brain0: 0, brain1: 0 });
  w.set(0, 5, share);
  const s = new Float32Array(23), things = new Float32Array(5 * 578), rows = [];
  let was = { ants: 100, food: 400, got: 0 };
  for (let k = 0; k < 9; k++) {
    let carry = 0, food = 0;
    for (let q = 0; q < 10; q++) { w.step(200); w.readStats(0, s); carry += s[19] / 10; }
    const n = w.readThings(things);
    for (let q = 0; q < n; q++) if (things[q * 5] === 1) food += things[q * 5 + 3];
    rows.push([((s[1] + was.ants) / 2) * share - carry, (food + was.food) / 2, (s[10] - was.got) / 2000, carry]);
    was = { ants: s[1], food, got: s[10] };
  }
  w.free();
  return { share, seed, fitted, rows, delivered: was.got };
}

function fit(rows) {
  let best = { error: Infinity };
  const grid = (from, to, by) => { const out = []; for (let v = from; v < to; v *= by) out.push(v); return out; };
  for (const find of grid(0.002, 0.02, 1.06)) for (const crowd of grid(40, 3000, 1.1)) for (const half of grid(5, 1500, 1.2)) {
    let error = 0;
    for (const [ants, food, rate] of rows) {
      error += Math.log((find * ants * food) / (food + half) / (1 + ants / crowd) / rate) ** 2;
    }
    if (error < best.error) best = { error, find, half, crowd };
  }
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  return { ...best, home: sum(3) / sum(2), typicalFactor: Math.exp(Math.sqrt(best.error / rows.length)), rows: rows.length };
}

if (isMainThread) {
  const out = [];
  let next = 0;
  await Promise.all([0, 1].map(() => new Promise((ok, bad) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { what } });
    w.on("error", bad);
    w.on("message", (m) => {
      if (m) out.push(m);
      if (next < jobs.length) w.postMessage(jobs[next++]);
      else w.terminate().then(ok);
    });
  })));
  if (what === "port") for (const r of out) console.log(JSON.stringify(r));
  else {
    for (const r of out) console.log(`share ${r.share}, world ${r.seed}: ${r.delivered} food brought home in 18,000 ticks`);
    console.log(fit(out.filter((r) => r.fitted).flatMap((r) => r.rows)));
  }
} else {
  const engine = await loadEngine(readFileSync(new URL("../../build/ant.wasm", import.meta.url)));
  parentPort.on("message", (job) => parentPort.postMessage(what === "port" ? port(engine, job) : field(engine, job)));
  parentPort.postMessage(null);
}
