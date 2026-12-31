// The five tests of a nest that splits (key 45; docs/founding.md, section 7). The pass lines were fixed
// there before the engine was built, for seeds 101 to 110. Default settings and a 1024 x 640 world.
//
// Usage: node docs/research/founding-run.mjs [--seeds 101,102] [--only splits,off,empty,speed] [--page]
//                                            [--wasm build/ant.wasm] [--shard i/n] [--out file.json]
//        node docs/research/founding-run.mjs --join part.json...
// "splits" also checks the honest count. One seed of "empty" is an hour of the world. --page turns on the two
// rules that the page switches on for a new colony (keys 25 and 37); "speed" ignores it.

import { readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

import {
  COLONY_SLOTS, FAMILY_RECORD_LEN, NEST_RECORD_LEN, STATS_LEN, THING_KIND, THING_STRIDE, MAX_THINGS, loadEngine,
} from "../../scenarios/host.mjs";

const FULL_SEEDS = [101, 102, 103, 104, 105, 106, 107, 108, 109, 110];
const MINUTE = 1800;
const LAYING = 1;
const FOUNDING = 45;
const START_ANTS = 8;
const PAGE_KEYS = [25, 37];
let page = false;

const nestsBuf = new Float32Array(COLONY_SLOTS * NEST_RECORD_LEN);
const familyBuf = new Float32Array(256 * FAMILY_RECORD_LEN);
const statsBuf = new Float32Array(STATS_LEN);
const thingsBuf = new Float32Array(MAX_THINGS * THING_STRIDE);

function world(engine, seed, mode) {
  const w = engine.create({ seed, maxAnts: 5000 });
  if (!w.set(0, FOUNDING, mode)) throw new Error("this module has no key 45");
  for (const key of page ? PAGE_KEYS : []) if (!w.set(0, key, 1)) throw new Error(`the engine refused key ${key}`);
  return w;
}

function nests(w) {
  const n = w.readNests(nestsBuf);
  return Array.from({ length: n }, (_, i) => {
    const r = nestsBuf.subarray(i * NEST_RECORD_LEN, (i + 1) * NEST_RECORD_LEN);
    const [slot, number, mother, x, y, queen] = r;
    const [left, food, adultsBefore, adultsAfter, foodBefore, foodAfter] = r.subarray(10, 16);
    return { slot, number, mother, x, y, queen, left, food, adultsBefore, adultsAfter, foodBefore, foodAfter };
  });
}

function stats(w, slot) {
  if (!w.readStats(slot, statsBuf)) return { alive: 0, food: 0, births: 0, deaths: 0 };
  return { alive: statsBuf[1], food: statsBuf[5], births: statsBuf[6], deaths: statsBuf[7] };
}

// Splits and the honest count: 12 minutes, one tick at a time, so that the tick of each split is seen.
function splits(engine, seed) {
  const w = world(engine, seed, 2);
  const known = new Set();
  const daughters = [];
  let before = Array.from({ length: COLONY_SLOTS }, (_, c) => stats(w, c));
  for (const nest of nests(w)) known.add(nest.number);
  for (let tick = 1; tick <= 12 * MINUTE; tick++) {
    w.step(1);
    const now = nests(w);
    const after = Array.from({ length: COLONY_SLOTS }, (_, c) => stats(w, c));
    for (const nest of now) {
      if (!known.has(nest.number)) {
        known.add(nest.number);
        const mother = now.find((n) => n.number === nest.mother);
        const was = before[mother.slot];
        const is = after[mother.slot];
        // The mother's adults that went, not counting those born and dead in the same tick.
        const gone = was.alive + (is.births - was.births) - (is.deaths - was.deaths) - is.alive;
        daughters.push({
          number: nest.number,
          slot: nest.slot,
          leftTick: tick,
          dugTick: null,
          adultsLater: null,
          left: nest.left,
          honest:
            nest.left >= 40 &&
            gone === nest.left &&
            after[nest.slot].alive === nest.left &&
            nest.adultsBefore - nest.adultsAfter === nest.left &&
            nest.food === nest.left &&
            Math.abs(nest.foodBefore - nest.foodAfter - nest.food) < 0.01 &&
            Math.abs(after[nest.slot].food - nest.food) < 0.01,
        });
      }
    }
    for (const d of daughters) {
      const nest = now.find((n) => n.number === d.number);
      if (nest && d.dugTick === null && nest.queen === LAYING) d.dugTick = tick;
      if (d.dugTick !== null && tick === d.dugTick + 4 * MINUTE) d.adultsLater = nest ? after[nest.slot].alive : 0;
    }
    before = after;
  }
  w.free();
  return {
    daughters,
    split: daughters.some((d) => d.dugTick !== null && d.dugTick <= 7 * MINUTE && d.adultsLater >= 50),
    honest: daughters.length > 0 && daughters.every((d) => d.honest),
  };
}

// Off means off: 12 minutes with key 45 at 0, looked at every second.
function off(engine, seed) {
  const w = world(engine, seed, 0);
  let split = false;
  for (let tick = 0; tick < 12 * MINUTE; tick += 30) {
    w.step(30);
    const n = w.readThings(thingsBuf);
    let nestThings = 0;
    for (let i = 0; i < n; i++) if (thingsBuf[i * THING_STRIDE] === THING_KIND.NEST) nestThings++;
    split ||= nestThings !== 1 || w.readNests(nestsBuf) !== 0 || w.readStats(1, statsBuf) !== 0;
  }
  w.free();
  return { noSplit: !split };
}

// Never empty: 60 minutes, looked at every second.
function empty(engine, seed) {
  const w = world(engine, seed, 2);
  let firstEmpty = null;
  let mostNests = 0;
  for (let tick = 30; tick <= 60 * MINUTE; tick += 30) {
    w.step(30);
    const now = nests(w);
    mostNests = Math.max(mostNests, now.length);
    const alive = now.reduce((sum, n) => sum + stats(w, n.slot).alive, 0);
    if (alive === 0 && firstEmpty === null) firstEmpty = tick;
  }
  const colonies = w.readFamily(familyBuf);
  let replaced = 0;
  for (let i = 0; i < colonies; i++) replaced += familyBuf[i * FAMILY_RECORD_LEN + 6] - 1;
  const end = nests(w);
  const alive = end.reduce((sum, n) => sum + stats(w, n.slot).alive, 0);
  w.free();
  return { aliveAtEnd: alive, firstEmpty, queensReplaced: replaced, colonies, nestsAtEnd: end.length, mostNests };
}

// Speed: ms per tick with 8 nests and at least 5,000 live ants. The defaults never grow that big, so this
// test starts with more ants (key 8) and puts food beside every nest. It measures time only.
const SPEED_ANTS = 5000;
const SPEED_MAX_ANTS = 8000;
const SPEED_START_ANTS = 7000;
const FOOD_INPUT = 1;

function speed(engine, seed) {
  const w = engine.create({ seed, maxAnts: SPEED_MAX_ANTS });
  if (!w.set(0, FOUNDING, 2)) throw new Error("this module has no key 45");
  if (!w.set(0, START_ANTS, SPEED_START_ANTS)) throw new Error("the start count was refused");
  const samples = [];
  let mostNests = 0;
  let mostAnts = 0;
  for (let tick = 0; tick < 40 * MINUTE && samples.length < 20; tick += 300) {
    for (const nest of nests(w)) w.input(FOOD_INPUT, nest.x + 30, nest.y, 500);
    const start = performance.now();
    w.step(300);
    const ms = (performance.now() - start) / 300;
    const now = nests(w);
    mostNests = Math.max(mostNests, now.length);
    if (now.length === COLONY_SLOTS) {
      const ants = now.reduce((sum, n) => sum + stats(w, n.slot).alive, 0);
      mostAnts = Math.max(mostAnts, ants);
      if (ants >= SPEED_ANTS) samples.push({ ms, ants });
    }
  }
  w.free();
  samples.sort((a, b) => a.ms - b.ms);
  return {
    mostNests,
    mostAnts,
    samples: samples.length,
    medianMs: samples.length ? samples[Math.floor(samples.length / 2)].ms : null,
    worstMs: samples.length ? samples.at(-1).ms : null,
    ants: samples.length ? Math.min(...samples.map((s) => s.ants)) : null,
  };
}

const TESTS = { splits, off, empty, speed };

function report(rows) {
  const of = (test) => rows.filter((r) => r.test === test).sort((a, b) => a.seed - b.seed);
  const full = (list) => list.map((r) => r.seed).join() === FULL_SEEDS.join();
  const line = (name, list, ok, need) => {
    if (!list.length) return;
    const got = list.filter(ok).length;
    const verdict = full(list) ? (got >= need ? "PASS" : "FAIL") : "not a verdict (not seeds 101 to 110)";
    console.log(`${name}: ${got} of ${list.length} (needs ${need} of 10) ${verdict}`);
  };
  for (const r of rows) console.log(JSON.stringify(r));
  line("Splits", of("splits"), (r) => r.split, 9);
  line("Honest count", of("splits"), (r) => r.honest, 10);
  line("Off means off", of("off"), (r) => r.noSplit, 10);
  line("Never empty", of("empty"), (r) => r.aliveAtEnd > 0 && r.firstEmpty === null && r.queensReplaced >= 1, 10);
  const timed = of("speed").filter((r) => r.samples > 0);
  const all = of("speed");
  if (!all.length) return;
  const most = (key) => Math.max(...all.map((r) => r[key]));
  if (!timed.length) {
    console.log("Speed: no seed had 8 nests and 5,000 ants");
    console.log(`(most nests: ${most("mostNests")}, most ants with 8 nests: ${most("mostAnts")})`);
    return;
  }
  const median = Math.max(...timed.map((r) => r.medianMs)).toFixed(2);
  const ants = Math.min(...timed.map((r) => r.ants));
  console.log(`Speed: 8 nests in ${timed.length} of ${all.length} seeds, largest median ${median} ms per tick`);
  console.log(`with at least ${ants} ants (needs under 4 ms with 5,000 ants on a laptop)`);
}

async function main(argv) {
  const args = { seeds: FULL_SEEDS, only: ["splits", "off", "empty", "speed"], wasm: "build/ant.wasm", shard: [1, 1] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--join") return report(argv.slice(i + 1).flatMap((file) => JSON.parse(readFileSync(file, "utf8"))));
    if (a === "--page") {
      page = true;
      continue;
    }
    const value = argv[++i];
    if (value === undefined) throw new Error(`${a} needs a value`);
    if (a === "--seeds") args.seeds = value.split(",").map(Number);
    else if (a === "--only") args.only = value.split(",");
    else if (a === "--wasm") args.wasm = value;
    else if (a === "--out") args.out = value;
    else if (a === "--shard") args.shard = value.split("/").map(Number);
    else throw new Error(`unknown argument ${a}`);
  }
  const engine = await loadEngine(readFileSync(args.wasm));
  const tasks = args.only.flatMap((test) => args.seeds.map((seed) => ({ test, seed })));
  const [part, parts] = args.shard;
  const rows = [];
  for (const [i, task] of tasks.entries()) {
    if (i % parts !== part - 1) continue;
    const started = performance.now();
    rows.push({ ...task, ...TESTS[task.test](engine, task.seed) });
    console.error(`${task.test} ${task.seed}: ${((performance.now() - started) / 1000).toFixed(0)} s`);
    if (args.out) writeFileSync(args.out, `${JSON.stringify(rows)}\n`);
  }
  report(rows);
}

await main(process.argv.slice(2));
