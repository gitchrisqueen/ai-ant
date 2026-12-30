// Break the colony when a colony dies out during the comparison, with the real engine. A death is put on: the
// stats of a world read as no ant and no brood, which is all the page reads. Needs build/ant.wasm.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine } from "../scenarios/host.mjs";
import { buildWorld, startKeys } from "./recording.js";
import { createRunLog } from "./runlog.js";
import { CHANGED, createComparison } from "./comparison.js";

const engine = await loadEngine(readFileSync(new URL("../build/ant.wasm", import.meta.url)));
const size = { width: 384, height: 256, maxAnts: 2000 };
const keys = startKeys(engine, size);
const stats = new Float32Array(20);

const die = (world, ...colonies) => colonies.forEach((c) => world.dead.add(c));

// A world whose colonies can be made to read as dead
function mortal(real, made) {
  const world = {
    ...real,
    dead: new Set(),
    freed: false,
    readStats(colony, out) {
      const count = real.readStats(colony, out);
      if (this.dead.has(colony)) out.fill(0, 1, 5); // alive, eggs, larvae, pupae
      return count;
    },
    copy: () => mortal(real.copy(), made),
    free() {
      this.freed = true;
      real.free();
    },
  };
  made.push(world);
  return world;
}

// 40 simulated seconds in, so that enough food comes in to measure
function page() {
  const start = { seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 60, keys };
  const worlds = [];
  const world = mortal(buildWorld(engine, start, size), worlds);
  const log = createRunLog(start);
  const said = [];
  let tick = 0;
  const comparison = createComparison({
    apply: (command, at) => log.apply(world, at, command),
    say: (text) => said.push(text),
  });
  comparison.watch(world, 2);
  const run = (ticks) => {
    for (let n = 0; n < ticks; ) {
      const some = Math.min(comparison.room(), ticks - n);
      tick = comparison.step(some);
      n += some;
    }
  };
  run(40 * 30);
  const food = (of) => [0, 1].reduce((sum, c) => (of.readStats(c, stats), sum + stats[10]), 0);
  return { comparison, world, worlds, said, run, food, last: () => said.at(-1) };
}

test("the colony dies and the copy lives: the comparison ends with the numbers up to that tick", () => {
  const { comparison, world, worlds, run, food, last } = page();
  const before = food(world);
  assert.equal(comparison.ask(), true);
  run(60 * 30 + 7); // not at a whole second
  assert.equal(comparison.died(), false, "nothing to say while it lives");
  const copy = worlds.at(-1);
  die(world, 0, 1);
  const mine = food(world) - before;
  const left = food(copy) - before;
  assert.equal(comparison.died(), true);
  assert.match(last(), /Your ants died out, so the comparison ended early\./);
  assert.ok(last().includes(`had brought home ${mine} food and the untouched copy ${left}.`), last());
  assert.doesNotMatch(last(), /Comparing|brought home more|less food|You changed/);
  assert.equal(comparison.view().busy, false);
  assert.equal(copy.freed, true);
});

test("a change by the visitor that leaves no colony says it died out, not only that it changed", () => {
  const { comparison, world, last } = page();
  comparison.ask();
  die(world, 0, 1);
  comparison.changed();
  assert.match(last(), /You then changed the colony, and your ants died out/);
  assert.equal(comparison.view().busy, false);
});

test("a change that leaves a colony alive still only says that it changed", () => {
  const { comparison, world, last } = page();
  comparison.ask();
  die(world, 0);
  comparison.changed();
  assert.equal(last(), CHANGED);
});

test("the colony dies before the cut: nothing was removed, and the button is free", () => {
  const { comparison, world, run, last } = page();
  run(1); // so that the cut waits for the next second
  comparison.ask();
  die(world, 0, 1);
  assert.equal(comparison.died(), true);
  assert.equal(last(), "Your ants died out before the cut. Nothing was removed.");
  assert.equal(comparison.view().busy, false);
});

for (const [name, colonies, sentence] of [
  ["the copy dies and the colony lives", [0, 1], /The untouched copy died out before the end, so these totals do not compare two living colonies\./],
  ["one colony of the copy dies", [1], /A colony of the untouched copy died out before the end, so these totals do not compare like with like\./],
]) {
  test(`${name}: the result says so and calls neither one better`, () => {
    const { comparison, worlds, run, last } = page();
    comparison.ask();
    run(30);
    die(worlds.at(-1), ...colonies);
    run(180 * 30);
    assert.equal(comparison.view().busy, false);
    assert.match(last(), /In 3 minutes your ants \(both colonies\) brought home \d+ food, the untouched copy \d+\./);
    assert.match(last(), sentence);
    assert.doesNotMatch(last(), /brought home more|less food|as much as/);
  });
}

test("both die out: the message says both", () => {
  const { comparison, world, worlds, last } = page();
  comparison.ask();
  die(world, 0, 1);
  die(worlds.at(-1), 0, 1);
  comparison.died();
  assert.match(last(), /The untouched copy died out too\./);
});
