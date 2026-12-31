import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as arena from "../arena/index.js";
import { loadArenaEngine } from "../arena/loader.mjs";
import { SECONDS, TASKS, clearlySlower, closes, level, ranking, timeOf, until, worldTimes } from "./arena-tasks.js";

const flat = (n, value = 0) => new Array(n).fill(value);

test("a count reached is the second it was reached", () => {
  assert.deepEqual(until([100, 100, 100, 100], 300), { time: 3, reached: true });
  assert.deepEqual(until([100, 100, 100, 100], 100, 2), { time: 1, reached: true });
  assert.deepEqual(level([50, 209, 210, 80], 210), { time: 3, reached: true });
});

test("a goal not reached counts all the time there was", () => {
  assert.deepEqual(until(flat(SECONDS, 1), 300), { time: SECONDS, reached: false });
  assert.deepEqual(until(flat(SECONDS), 100, 90), { time: SECONDS - 90, reached: false });
  assert.deepEqual(level(flat(SECONDS, 209), 210), { time: SECONDS, reached: false });
});

test("a colony that died out did not reach the goal, and one that had reached it keeps its time", () => {
  const dead = { food: [200, ...flat(SECONDS - 1)], adults: [150, 40, ...flat(SECONDS - 2)] };
  assert.deepEqual(timeOf("haul", dead, 1), { time: SECONDS, reached: false });
  assert.deepEqual(timeOf("grow", dead, 1), { time: SECONDS, reached: false });
  assert.deepEqual(timeOf("grow", { adults: [210, 0, 0] }, 1), { time: 1, reached: true });
});

test("New way is timed from the second the near gap closes", () => {
  const far = flat(SECONDS);
  const from = closes(985005);
  far[from - 1] = 500; // before the closing: not counted
  far[from + 9] = 100;
  assert.deepEqual(timeOf("new-way", { far }, 985005), { time: 10, reached: true });
});

const list = (entry, ...seconds) => ({ entry, times: seconds.map((time) => ({ time, reached: time < SECONDS })) });

test("a setup shares the place of the leader unless it is clearly slower", () => {
  // near is 1 s behind on average, but the seeds disagree. slow is 50 s behind on every seed.
  const rows = ranking([
    list("slow", 150, 160, 170, 180), list("near", 90, 122, 118, 134), list("first", 100, 110, 120, 130),
    list("last", SECONDS, SECONDS, SECONDS, SECONDS),
  ]);
  assert.deepEqual(rows.map((r) => [r.entry, r.place]), [["first", 1], ["near", 1], ["slow", 3], ["last", 4]]);
  assert.deepEqual(rows[0], { entry: "first", place: 1, seconds: 115, reached: 4 });
  assert.equal(rows[3].reached, 0);
});

test("places are shared with the leader of the group, not with the neighbor", () => {
  const a = [100, 100, 100, 100];
  const b = [104, 96, 112, 100]; // not clearly slower than a
  const c = [108, 109, 108, 109]; // clearly slower than a, though not than b
  assert.equal(clearlySlower(c, b), false);
  assert.deepEqual(ranking([list("a", ...a), list("b", ...b), list("c", ...c)]).map((r) => r.place), [1, 1, 3]);
});

test("one seed, or the same times, share a place", () => {
  assert.deepEqual(ranking([list("b", 20), list("a", 10)]).map((r) => r.place), [1, 1]);
  const same = ranking([list("b", 10, 10), list("a", 10, 10)]);
  assert.deepEqual(same.map((r) => [r.entry, r.place]), [["a", 1], ["b", 1]]);
});

// Needs build/ant.wasm (./dev wasm). The seconds are those of docs/research/thesis/matches.jsonl.gz for
// default-rules on seed 985005. A change to the engine's default play changes them.
test("one real match gives the five times of the thesis data", async () => {
  const { module } = await loadArenaEngine({ modulePath: new URL("../build/ant.wasm", import.meta.url).pathname });
  const entry = JSON.parse(readFileSync(new URL("../arena/entries/default-rules.json", import.meta.url), "utf8"));
  const times = {};
  for (const world of new Set(TASKS.map((task) => task.world))) {
    Object.assign(times, worldTimes(arena, module, entry, { seed: 985005, world }));
  }
  const expected = { haul: 32, gather: 138, grow: 145, "new-way": 72, "lean-times": 125 };
  for (const [id, time] of Object.entries(expected)) assert.deepEqual(times[id], { time, reached: true }, id);
});
