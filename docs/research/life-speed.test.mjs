// The join of life-speed.mjs, on made-up lines. No engine is needed.
import assert from "node:assert/strict";
import { test } from "node:test";

import { analyse, report, schedule } from "./life-speed.mjs";

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1), NAMES = ["far", "near"], WORLDS = ["w1", "w2"];
const food = (value) => ({ food: [value], adultTicks: [10], old: [2], deaths: [5], births: [0], alive: [1] });
// Longer lives bring more loads. At a life of 0.5 one entry is best in both worlds, otherwise each world has its own.
const value = (name, job) => (name === "default-rules" ? 20 : (name === "far") === (job.world === "w1" || job.life === 0.5) ? 40 : 10);
const line = (job) => ({ ...job, engine: "e", ...(job.kind === "alone"
  ? { adults: Array(10).fill(50), alive: 1, deaths: 4, old: 1, ants: 10, loads: 40 * job.life, earlyAnts: 5, earlyLoads: 25 * job.life }
  : { ticks: 7200, sides: [food(value(job.left, job)), food(value(job.right, job))] }) });
const row = ({ rows }, life, speed = 1) => rows.find((r) => r.life === life && r.speed === speed);

test("one colony by itself: loads in a life, and colonies that are alive", () => {
  const jobs = schedule([], [], SEEDS);
  assert.equal(jobs.length, 640);
  const lines = jobs.map(line);
  // Five of twenty colonies die under the league's rules: 15 are left, and the line asks for 16.
  for (const l of lines) if (l.life === 3 && l.speed === 1.5 && l.rules === 2 && l.seed <= 5) l.alive = 0;
  const result = analyse(lines, SEEDS);
  assert.deepEqual([row(result, 1).alone[0].loads, row(result, 1).alone[0].early], [4, 5]);
  assert.deepEqual([row(result, 1).fails, row(result, 2).fails, row(result, 3, 1.5).fails], [["loads"], [], ["alive"]]);
  const text = report(result, "x");
  assert.match(text, /\| 2 \| 1 \| 8\.0 \/ 8\.0 \| 10\.0 \/ 10\.0 \| 100% \/ 100% \| 25% \/ 25% \| not played \| passes \|/);
  assert.doesNotMatch(text, /Best in/);
});

test("variety falls when one entry is best in every world", () => {
  const result = analyse(schedule(NAMES, WORLDS, [1, 2]).map(line), [1, 2]);
  assert.deepEqual(row(result, 1).picks, ["far", "near"]);
  assert.deepEqual(row(result, 0.5).picks, ["far", "far"]);
  assert.deepEqual(row(result, 0.5).fails, ["loads", "variety"]);
  const text = report(result, "x");
  assert.match(text, /Best in w1 \| Best in w2/);
  assert.match(text, /\| 1 \| 1 \| far \| near \| far, near \/ far, near \| 5 \| 2 \|/);
});

test("the join refuses a missing run", () => {
  assert.throws(() => analyse(schedule([], [], [1]).slice(1).map(line), [1]), /missing/);
});
