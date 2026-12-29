// Break the colony: the cut and the measure of how long food takes to come back. Needs build/ant.wasm.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine } from "../scenarios/host.mjs";
import { buildWorld, createCheck, decodeColonyLink, encodeColonyLink, startKeys } from "./recording.js";
import { createRunLog } from "./runlog.js";
import { createFoodMeter, planCut, SECOND } from "./recovery.js";

const engine = await loadEngine(readFileSync(new URL("../build/ant.wasm", import.meta.url)));
const size = { width: 1024, height: 640, maxAnts: 20000 };
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const CUT = 60; // the second at which the page's fast start ends
const ants = new Float32Array(size.maxAnts * 8);
const stats = new Float32Array(20);

const cutRuns = new Map(); // each seed's first run with the cut, for the tests that share it
const cutRun = (seed) => cutRuns.get(seed) ?? cutRuns.set(seed, run(seed, true)).get(seed);

// The page's own default world and its untouched copy, stepped a second at a time until the meter answers.
// The copy is made as the page makes it: the run replayed from its start, ending on the same hash.
function run(seed, remove) {
  const start = { seed, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys: startKeys(engine, size) };
  const world = buildWorld(engine, start, size);
  const log = createRunLog(start);
  const meter = createFoodMeter();
  const total = (one) => [0, 1].reduce((sum, c) => (one.readStats(c, stats), sum + stats[10]), 0);
  const alive = () => [0, 1].reduce((sum, c) => (world.readStats(c, stats), sum + stats[1]), 0);
  for (let second = 0; second <= CUT; second++) {
    if (second) world.step(SECOND);
    meter.sample(second * SECOND, total(world));
  }
  const saved = { start, commands: [], endTick: CUT * SECOND, hash: String(world.hash()) };
  const check = createCheck(engine, saved, size, true);
  let copy;
  do copy = check.step(64);
  while (!copy.done);
  assert.ok(copy.ok, `seed ${seed}: the copy ends on the same world`);
  const twin = copy.world;
  let plan = null;
  if (remove) {
    plan = planCut(ants, world.readAnts(ants));
    const before = alive();
    for (const command of plan.commands) assert.ok(log.apply(world, CUT * SECOND, command));
    assert.equal(before - alive(), plan.removed, `seed ${seed}: the circles hold what was planned`);
  }
  meter.cutNow();
  let answer = meter.result();
  let second = CUT;
  while (!answer) {
    world.step(SECOND);
    twin.step(SECOND);
    meter.sample(++second * SECOND, total(world), total(twin));
    answer = meter.result();
  }
  const hash = String(world.hash());
  world.free();
  twin.free();
  const end = { format: 1, start, commands: log.commands, endTick: second * SECOND, hash, strategists: [] };
  return { answer, plan, saved: end };
}

test("half of each colony's ants outside go, and only those", () => {
  // Five ants of colony 0 outside and one resting, three of colony 1 outside
  const list = [[100, 100, 0, 0], [110, 100, 1, 0], [300, 100, 0, 0], [320, 100, 0, 0], [500, 500, 0, 0], [105, 100, 2, 0]];
  list.push([800, 100, 0, 1], [810, 100, 0, 1], [900, 300, 0, 1]);
  const records = new Float32Array(list.length * 8);
  list.forEach(([x, y, state, colony], i) => records.set([x, y, 0, state, colony], i * 8));
  const plan = planCut(records, list.length);
  assert.deepEqual([plan.outside, plan.removed], [8, 3]);
  const hit = list.filter(([x, y]) => plan.commands.some((c) => Math.hypot(x - c.x, y - c.y) <= c.value));
  assert.deepEqual([hit.filter((a) => a[3] === 0).length, hit.filter((a) => a[3] === 1).length], [2, 1]);
  assert.ok(hit.every((a) => a[2] !== 2), "no resting ant");
});

test("the measure: against the untouched copy, a fall and the way back, no fall, and not back", () => {
  // Both bring home ten a second up to the cut at second 40. After it the copy goes on, and this colony brings
  // `after(n)` in the nth second.
  const measure = (after, seconds) => {
    const meter = createFoodMeter();
    let mine = 0;
    let left = 0;
    for (let s = 0; s <= 40 + seconds; s++) {
      if (s) {
        left += 10;
        mine += s <= 40 ? 10 : after(s - 40);
      }
      meter.sample(s * SECOND, mine, left);
      if (s === 40) meter.cutNow();
    }
    return meter.result();
  };
  assert.equal(measure(() => 10, 179), null, "no fall is only known after 3 minutes");
  assert.deepEqual(measure(() => 10, 180), { low: null, seconds: null, end: 220 });
  // nothing for 20 seconds, then as before: the 30 s before second 20 hold 10 s of food, a third
  const dip = measure((n) => (n <= 20 ? 0 : 10), 180);
  assert.equal(Math.floor(dip.low * 100), 33);
  // 90% again once 27 of the 30 seconds are good, at second 47, and held for 10
  assert.equal(dip.seconds, 47);
  assert.deepEqual(measure(() => 5, 180), { low: 0.5, seconds: null, end: 220 });
  const young = createFoodMeter();
  young.sample(0, 0);
  assert.equal(young.before(), null);
});

// Issue 7's pass rules, as changed on 2026-12-29
test("two runs with the same seed give the same answer, and the cut run can be shared", (t) => {
  for (const seed of SEEDS) {
    const first = cutRun(seed);
    assert.deepEqual(run(seed, true).answer, first.answer, `seed ${seed}`);
    const { saved } = decodeColonyLink(encodeColonyLink(first.saved), size);
    const check = createCheck(engine, saved, size);
    let result;
    do result = check.step(64);
    while (!result.done);
    assert.ok(result.ok, `seed ${seed}: the shared link ends on the same world`);
    const { low, seconds } = first.answer;
    t.diagnostic(`seed ${seed}: lowest ${low === null ? "90% or more" : `${Math.floor(low * 100)}%`}, back ${seconds} s`);
  }
});

test("with nothing removed no drop is ever reported, on 10 seeds", () => {
  for (const seed of SEEDS) assert.equal(run(seed, false).answer.low, null, `seed ${seed}`);
});

// So that the button cannot pass by always saying "less than 10%". It does not show that the cut caused the
// drop: two copies of a world drift apart after any change.
test("a drop is found where the measurements have one", () => {
  for (const seed of [4, 9]) assert.ok(cutRun(seed).answer.low < 0.75, `seed ${seed}`);
});
