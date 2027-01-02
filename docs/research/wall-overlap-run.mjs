// Issue 232: counts ants inside walls at every tick, in the two set-ups that put them there.
// "queen": New nests on; 24 walls of radius 9 at 45 units round a walking queen.
// "beetle": 8 walls of radius 12 at 37 units round the nest, and a beetle 70 units to the side.
//
// Usage: node docs/research/wall-overlap-run.mjs [--wasm build/ant.wasm] [--only queen|beetle] [--seeds 2301,2302]

import { readFileSync } from "node:fs";

import {
  ANT_STRIDE, COLONY_SLOTS, INPUT, MAX_THINGS, NEST_RECORD_LEN, SPAWN_BEETLE, THING_KIND, THING_STRIDE, loadEngine,
} from "../../scenarios/host.mjs";

const arg = (name, otherwise) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? otherwise : process.argv[i + 1];
};
const only = arg("only", "");
const engine = await loadEngine(readFileSync(arg("wasm", "build/ant.wasm")));
const SEEDS = arg("seeds", "")
  ? arg("seeds", "").split(",").map(Number)
  : Array.from({ length: 20 }, (_, i) => 2301 + i);

const things = new Float32Array(MAX_THINGS * THING_STRIDE);
const ants = new Float32Array(5000 * ANT_STRIDE);
const nests = new Float32Array(COLONY_SLOTS * NEST_RECORD_LEN);

function walls(w) {
  const out = [];
  const n = w.readThings(things);
  for (let i = 0; i < n * THING_STRIDE; i += THING_STRIDE) {
    if (things[i] === THING_KIND.WALL) out.push([things[i + 1], things[i + 2], things[i + 3]]);
  }
  return out;
}

// Steps `ticks` times and sums up the ants inside walls.
function watch(w, ticks) {
  const seen = { worst: 0, ticks: 0, antTicks: 0 };
  for (let t = 0; t < ticks; t += 1) {
    w.step(1);
    const list = walls(w);
    const n = w.readAnts(ants);
    let inside = 0;
    for (let i = 0; i < n * ANT_STRIDE; i += ANT_STRIDE) {
      if (list.some(([x, y, r]) => (ants[i] - x) ** 2 + (ants[i + 1] - y) ** 2 < r * r)) inside += 1;
    }
    seen.worst = Math.max(seen.worst, inside);
    seen.antTicks += inside;
    if (inside > 0) seen.ticks += 1;
  }
  return seen;
}

function ring(w, x, y, count, far, radius) {
  let added = 0;
  for (let k = 0; k < count; k += 1) {
    const a = (k * 2 * Math.PI) / count;
    if (w.input(INPUT.ADD_WALL, x + Math.cos(a) * far, y + Math.sin(a) * far, radius)) added += 1;
  }
  return added;
}

// The record of a walking queen's nest, or null.
function walking(w) {
  const n = w.readNests(nests);
  for (let i = 0; i < n * NEST_RECORD_LEN; i += NEST_RECORD_LEN) {
    if (nests[i + 5] === 2) return { number: nests[i + 1], x: nests[i + 6], y: nests[i + 7] };
  }
  return null;
}

function queen(seed) {
  const w = engine.create({ seed, maxAnts: 5000 });
  w.set(0, 45, 2);
  w.set(0, 8, 400);
  const home = (() => {
    w.readNests(nests);
    return [nests[3], nests[4]];
  })();
  let found = null;
  for (let t = 0; t < 60000 && !found; t += 1) {
    if (t % 1800 === 0) w.input(INPUT.ADD_FOOD, home[0] + 70, home[1], 400);
    w.step(1);
    const q = walking(w);
    // Far enough from home that the whole ring is accepted.
    if (q && Math.hypot(q.x - home[0], q.y - home[1]) > 110) found = q;
  }
  if (!found) return { seed, note: "no walking queen" };
  const added = ring(w, found.x, found.y, 24, 45, 9);
  const seen = watch(w, 6000);
  w.free();
  return { seed, walls: added, ...seen };
}

function beetle(seed) {
  const w = engine.create({ seed, maxAnts: 5000 });
  w.step(300);
  w.readThings(things);
  const n = w.readThings(things);
  let nest = null;
  for (let i = 0; i < n * THING_STRIDE; i += THING_STRIDE) {
    if (things[i] === THING_KIND.NEST) nest = [things[i + 1], things[i + 2]];
  }
  const added = ring(w, nest[0], nest[1], 8, 37, 12);
  // 70 units to the side, opposite a gap between two walls.
  const a = Math.PI / 8;
  const released = w.input(SPAWN_BEETLE, nest[0] + Math.cos(a) * 70, nest[1] + Math.sin(a) * 70, 1);
  const seen = watch(w, 2000);
  w.free();
  return { seed, walls: added, beetle: released, ...seen };
}

for (const [name, run] of [["queen", queen], ["beetle", beetle]]) {
  if (only && only !== name) continue;
  console.log(`${name}: seed, walls, most ants inside walls at once, ticks with any, ant-ticks`);
  for (const seed of SEEDS) {
    const r = run(seed);
    console.log(r.note ? `${r.seed} ${r.note}` : `${r.seed} ${r.walls} ${r.worst} ${r.ticks} ${r.antTicks}`);
  }
}
