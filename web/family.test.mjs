import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { createFamily, familySentence, familyLayout, brainOf, worldTime } from "./family.js";
import { loadEngine } from "../scenarios/host.mjs";
import { runFamily } from "../docs/research/family-run.mjs";

// number, mother, mate, born, ended, way, queens, most
const record = (...rows) => [Float32Array.from(rows.flat()), rows.length];
const nest = (number, ants, queenless = false, slot = number - 1) => ({ number, slot, ants, queenless });

test("a daughter branches from her mother, a ring marks the queen, and a cross says why it ended", () => {
  const family = createFamily();
  family.sample(0, ...record([1, 0, 0, 0, -1, 0, 1, 100]), [nest(1, 100)]);
  family.sample(900, ...record([1, 0, 0, 0, -1, 0, 1, 300], [2, 1, 0, 900, -1, 2, 1, 60]), [nest(1, 240), nest(2, 60)]);
  family.sample(1800, ...record([1, 0, 0, 0, -1, 0, 2, 300], [2, 1, 0, 900, -1, 2, 1, 60]), [nest(1, 250), nest(2, 9, true)]);
  family.sample(2700, ...record([1, 0, 0, 0, -1, 0, 2, 300], [2, 1, 0, 900, 2500, 2, 1, 60]), [nest(1, 260)]);
  const [first, second] = family.model().colonies;
  assert.deepEqual(first.rings, [1800]);
  assert.equal(first.ants, 260);
  assert.equal(second.ended, 2500);
  assert.equal(second.cause, "no queen left");
  assert.deepEqual(second.points.at(-1), [2500, 0]);
  assert.equal(familySentence(second), "Nest 2: left nest 1 at 0:30, ended, no queen left, at 1:23, 60 ants at most.");
  assert.equal(familySentence(first), "Nest 1: there from the start, new queen at 1:00, 260 ants now, 300 at most.");
  const { bars, height } = familyLayout(family.model(), 400);
  assert.equal(height, 88);
  assert.deepEqual(bars[1].branch, { x: bars[1].start, from: bars[0].y });
  assert.equal(bars[0].cross, null);
  assert.ok(bars[1].cross > bars[1].start);
});

test("an end with no sign of its cause says only that it ended", () => {
  const family = createFamily();
  family.sample(0, ...record([1, 0, 0, 0, -1, 0, 1, 100]), [nest(1, 100)]);
  family.sample(600, ...record([1, 0, 0, 0, 500, 0, 1, 100]), []);
  assert.equal(family.model().colonies[0].cause, "ended");
  assert.match(familySentence(family.model().colonies[0]), /, ended at 0:16, 100 ants at most\.$/);
});

test("a long run keeps few points, and both ends of every bar", () => {
  const family = createFamily(20);
  for (let tick = 0; tick <= 600_000; tick += 60) {
    family.sample(tick, ...record([1, 0, 0, 0, -1, 0, 1, 100]), [nest(1, 100)]);
  }
  const { points } = family.model().colonies[0];
  assert.ok(points.length <= 22, `${points.length} points`);
  assert.equal(points[0][0], 0);
  assert.equal(points.at(-1)[0], 600_000);
});

test("a daughter has the brain of the colony her line began with", () => {
  const colonies = [{ number: 1, mother: 0 }, { number: 2, mother: 0 }, { number: 3, mother: 2 }, { number: 4, mother: 3 }];
  assert.equal(brainOf(4, colonies, [0, 1]), 1);
  assert.equal(brainOf(1, colonies, [0, 1]), 0);
  assert.equal(worldTime(54_000), "30:00");
});

const wasm = new URL("../build/ant.wasm", import.meta.url);

// The short version of issue 5's pass test. docs/research/family-run.mjs is the full one. It starts with more ants,
// so that nests split sooner.
test("the tree matches the engine's family record, one seed", { skip: !existsSync(wasm) && "no build/ant.wasm" }, async () => {
  const engine = await loadEngine(readFileSync(wasm));
  const result = runFamily(engine, 101, 16 * 1150, { startAnts: 400, limit: 60 });
  assert.deepEqual(result.wrong, []);
  assert.ok(result.nests >= 2, `${result.nests} nests`);
});
