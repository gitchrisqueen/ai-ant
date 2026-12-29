// Break the colony: the cut, and the food compared with a copy of the world left alone. Needs build/ant.wasm.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine } from "../scenarios/host.mjs";
import { buildWorld, createCheck, decodeColonyLink, encodeColonyLink, startKeys } from "./recording.js";
import { createRunLog } from "./runlog.js";
import { createFoodMeter, planCut, SECOND } from "./recovery.js";

const engine = await loadEngine(readFileSync(new URL("../build/ant.wasm", import.meta.url)));
// A small field and few ants, so that ten seeds fit in under a minute
const size = { width: 384, height: 256, maxAnts: 500 };
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const CUT = 30; // seconds: the first at which the page can measure
const ADULTS = 30;
const ants = new Float32Array(size.maxAnts * 8);
const stats = new Float32Array(20);
const total = (world) => [0, 1].reduce((sum, c) => (world.readStats(c, stats), sum + stats[10]), 0);
const startWith = (seed) => ({ seed, colonies: 2, brain0: 0, brain1: 1, adults: ADULTS, keys: startKeys(engine, size) });

// As the page does it: note the food each second, copy the world at the cut, step both, ask the meter
function run(seed, remove) {
  const start = startWith(seed);
  const world = buildWorld(engine, start, size);
  const log = createRunLog(start);
  const meter = createFoodMeter();
  for (let second = 0; second <= CUT; second++) {
    if (second) world.step(SECOND);
    meter.sample(second * SECOND, total(world));
  }
  const twin = world.copy();
  let plan = null;
  if (remove) {
    plan = planCut(ants, world.readAnts(ants));
    const alive = () => [0, 1].reduce((sum, c) => (world.readStats(c, stats), sum + stats[1]), 0);
    const before = alive();
    for (const command of plan.commands) assert.ok(log.apply(world, CUT * SECOND, command));
    assert.equal(before - alive(), plan.removed, `seed ${seed}: the circles hold what was planned`);
  }
  meter.cutNow();
  let answer = null;
  for (let second = CUT + 1; !answer; second++) {
    world.step(SECOND);
    twin.step(SECOND);
    meter.sample(second * SECOND, total(world), total(twin));
    answer = meter.result();
  }
  const saved = { format: 1, start, commands: log.commands, endTick: answer.end * SECOND, hash: String(world.hash()), strategists: [] };
  world.free();
  twin.free();
  return { answer, plan, saved };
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

test("the measure: both totals for the 3 minutes after the cut, and not before", () => {
  // Both bring home ten a second up to the cut at second 40. After it the copy goes on, and this colony brings 9.
  const measure = (seconds) => {
    const meter = createFoodMeter();
    for (let s = 0; s <= 40 + seconds; s++) {
      meter.sample(s * SECOND, s <= 40 ? 10 * s : 400 + 9 * (s - 40), 10 * s);
      if (s === 40) meter.cutNow();
    }
    return meter.result();
  };
  assert.equal(measure(179), null);
  assert.deepEqual(measure(180), { mine: 1620, left: 1800, end: 220 });
  assert.deepEqual(measure(200), { mine: 1620, left: 1800, end: 220 });
  const young = createFoodMeter();
  young.sample(0, 0);
  assert.equal(young.before(), null);
});

test("a copied world has the same hash at the copy and 300 ticks later, and is its own world", () => {
  const world = buildWorld(engine, startWith(1155), size);
  world.step(CUT * SECOND);
  const copy = world.copy();
  assert.equal(copy.hash(), world.hash());
  world.step(300);
  copy.step(300);
  assert.equal(copy.hash(), world.hash());
  assert.ok(world.input(1, 40, 40, 50));
  assert.notEqual(copy.hash(), world.hash(), "a change to one leaves the other alone");
  world.free();
  assert.ok(copy.step(30) > 0, "the copy outlives its source");
  copy.free();
});

// Issue 7's pass rules, as changed on 2026-12-29
test("with nothing removed the two totals are equal, on 10 seeds", () => {
  for (const seed of SEEDS) {
    const { mine, left } = run(seed, false).answer;
    assert.equal(mine, left, `seed ${seed}`);
    assert.ok(left > 0, `seed ${seed}: food came in, so that equal means something`);
  }
});

test("the same seed gives the same answer twice, and the cut run can be shared", () => {
  const first = run(1155, true);
  assert.deepEqual(run(1155, true).answer, first.answer);
  const { saved } = decodeColonyLink(encodeColonyLink(first.saved), size);
  const check = createCheck(engine, saved, size);
  let result;
  do result = check.step(64);
  while (!result.done);
  assert.ok(result.ok, "the shared link ends on the same world");
});
