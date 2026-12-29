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

// The page's own default world, stepped a second at a time until the meter has its answer
function run(seed, remove) {
  const start = { seed, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys: startKeys(engine, size) };
  const world = buildWorld(engine, start, size);
  const log = createRunLog(start);
  const meter = createFoodMeter();
  let plan = null;
  for (let second = 0; ; second++) {
    if (second) world.step(SECOND);
    let delivered = 0;
    for (const colony of [0, 1]) {
      world.readStats(colony, stats);
      delivered += stats[10];
    }
    meter.sample(second * SECOND, delivered);
    if (second === CUT) {
      if (remove) {
        plan = planCut(ants, world.readAnts(ants));
        const alive = () => [0, 1].reduce((sum, c) => (world.readStats(c, stats), sum + stats[1]), 0);
        const before = alive();
        for (const command of plan.commands) assert.ok(log.apply(world, second * SECOND, command));
        assert.equal(before - alive(), plan.removed, `seed ${seed}: the circles hold what was planned`);
      }
      meter.cutNow();
    }
    const answer = meter.result();
    if (!answer) continue;
    const hash = String(world.hash());
    world.free();
    const saved = { format: 1, start, commands: log.commands, endTick: second * SECOND, hash, strategists: [] };
    return { seconds: answer.seconds, plan, saved };
  }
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

test("the measure: back after the dip, not back, and nothing to measure", () => {
  // Ten food a second before the cut at second 40, then `after(n)` food in the nth second after it
  const measure = (after, seconds) => {
    const meter = createFoodMeter();
    let food = 0;
    for (let s = 0; s <= 40 + seconds; s++) {
      if (s) food += s <= 40 ? 10 : after(s - 40);
      meter.sample(s * SECOND, food);
      if (s === 40) meter.cutNow();
    }
    return meter;
  };
  assert.equal(measure(() => 10, 9).result(), null, "it has to hold for 10 seconds");
  assert.deepEqual(measure(() => 10, 10).result(), { seconds: 0 });
  // nothing for 20 seconds, then as before: the rate is at 90% once nine of its ten seconds are good
  const dip = (n) => (n <= 20 ? 0 : 10);
  assert.equal(measure(dip, 38).result(), null);
  assert.deepEqual(measure(dip, 39).result(), { seconds: 29 });
  assert.equal(measure(() => 5, 189).result(), null);
  assert.deepEqual(measure(() => 5, 190).result(), { seconds: null });
  const young = createFoodMeter();
  young.sample(0, 0);
  assert.equal(young.before(0), null);
});

test("two runs with the same seed give the same number of seconds, and end on the same world", (t) => {
  for (const seed of SEEDS) {
    const first = run(seed, true);
    const second = run(seed, true);
    assert.equal(second.seconds, first.seconds, `seed ${seed}`);
    assert.equal(second.saved.hash, first.saved.hash, `seed ${seed}`);
    const { saved } = decodeColonyLink(encodeColonyLink(first.saved), size);
    const check = createCheck(engine, saved, size);
    let result;
    do result = check.step(64);
    while (!result.done);
    assert.ok(result.ok, `seed ${seed}: the shared link ends on the same world`);
    const { removed, outside } = first.plan;
    t.diagnostic(`seed ${seed}: back after ${first.seconds} s, ${removed} of ${outside} ants outside removed`);
  }
});

// Issue 7's pass test. The definition is the issue's: see the pull request for what it gives today.
test("with no ants removed the page never reports a drop, on 10 seeds", () => {
  const drops = SEEDS.map((seed) => [seed, run(seed, false).seconds]).filter(([, seconds]) => seconds !== 0);
  assert.deepEqual(drops, [], "[seed, seconds until the rate was back with nothing removed]");
});
