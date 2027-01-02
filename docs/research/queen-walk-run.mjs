// Issue 240: follows every walk of a new queen, with the page's start settings and New nests on.
// Prints one line for a world: colonies, seed, walks, how many ended in a nest, went home or died out, the longest
// walk in ticks, walks that reached 60 s, ants that left with a queen and how many of them were alive at the end,
// then ants and nests in the world after the last tick. Walks still going on at the last tick are left out.
// It looks every 10 ticks, and counts a group every 60, so a group that went home has its last count before that.
//
// Usage: node docs/research/queen-walk-run.mjs [--wasm build/ant.wasm] [--first 101] [--count 20] [--colonies 1,2]
//   [--ticks 36000] [--each]     --each also prints every walk

import { readFileSync } from "node:fs";

import { ANT_STRIDE, COLONY_SLOTS, NEST_RECORD_LEN, loadEngine } from "../../scenarios/host.mjs";
import { buildWorld, startKeys, withLiving, withNest } from "../../web/recording.js";

const arg = (name, otherwise) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? otherwise : process.argv[i + 1];
};
const first = Number(arg("first", 101));
const count = Number(arg("count", 20));
const ticks = Number(arg("ticks", 36000));
const each = process.argv.includes("--each");
const size = { width: 1024, height: 640, maxAnts: 20000 };
const WALKING = 2;
const LIMIT = 1790; // 60 s, less one look
const engine = await loadEngine(readFileSync(arg("wasm", "build/ant.wasm")));
const nests = new Float32Array(COLONY_SLOTS * NEST_RECORD_LEN);
const ants = new Float32Array(size.maxAnts * ANT_STRIDE);

function antsOf(w, slot) {
  const n = w.readAnts(ants);
  let of = 0;
  for (let i = 0; i < n; i += 1) if (ants[i * ANT_STRIDE + 4] === slot) of += 1;
  return of;
}

// The nests in use, by colony number.
function readNests(w) {
  const now = new Map();
  const n = w.readNests(nests);
  for (let i = 0; i < n; i += 1) {
    const r = nests.subarray(i * NEST_RECORD_LEN, (i + 1) * NEST_RECORD_LEN);
    now.set(r[1], { slot: r[0], queen: r[5], left: r[10] });
  }
  return now;
}

function walksOf(w) {
  const open = new Map();
  const walks = [];
  for (let t = 1; t <= ticks; t += 1) {
    w.step(1);
    if (t % 10 !== 0) continue;
    const now = readNests(w);
    for (const [number, nest] of now) {
      if (nest.queen !== WALKING || open.has(number)) continue;
      open.set(number, { number, slot: nest.slot, from: t, left: nest.left, alive: nest.left });
    }
    for (const [number, walk] of open) {
      const nest = now.get(number);
      if (nest?.queen === WALKING) {
        if (t % 60 === 0) walk.alive = antsOf(w, walk.slot);
        continue;
      }
      if (nest) walk.alive = antsOf(w, walk.slot);
      walk.ticks = t - walk.from;
      walk.end = nest ? "nest" : walk.alive > 3 ? "home" : "died out";
      walks.push(walk);
      open.delete(number);
    }
  }
  return walks;
}

const sum = (list, of) => list.reduce((total, x) => total + of(x), 0);
console.log("colonies seed walks nest home died-out longest at-60s left alive | ants nests");
for (const colonies of arg("colonies", "1,2").split(",").map(Number)) {
  for (let seed = first; seed < first + count; seed += 1) {
    const keys = withNest(withLiving({ ...startKeys(), 45: 2 }), true);
    const w = buildWorld(engine, { seed, colonies, brain0: 0, brain1: 0, adults: 100, keys }, size);
    const walks = walksOf(w);
    if (each) for (const x of walks) console.log(`  #${x.number} ${x.ticks} ${x.end} ${x.left} ${x.alive}`);
    const ended = (how) => walks.filter((x) => x.end === how).length;
    const row = [colonies, seed, walks.length, ended("nest"), ended("home"), ended("died out"),
      Math.max(0, ...walks.map((x) => x.ticks)), walks.filter((x) => x.ticks >= LIMIT).length,
      sum(walks, (x) => x.left), sum(walks, (x) => x.alive), "|", w.readAnts(ants), w.readNests(nests)];
    console.log(row.join(" "));
    w.free();
  }
}
