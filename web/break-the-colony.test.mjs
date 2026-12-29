// Break the colony, through the module the page uses, with the real engine. Needs build/ant.wasm.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine } from "../scenarios/host.mjs";
import { buildWorld, createCheck, decodeColonyLink, encodeColonyLink, startKeys } from "./recording.js";
import { createRunLog } from "./runlog.js";
import { createFoodMeter, planCut, SECOND } from "./recovery.js";
import { CHANGED, createComparison, IDLE, MATCH, REFUSED, TOO_FEW, verdict } from "./comparison.js";

const engine = await loadEngine(readFileSync(new URL("../build/ant.wasm", import.meta.url)));
const size = { width: 384, height: 256, maxAnts: 2000 }; // a small field, so that ten seeds are quick
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const stats = new Float32Array(20);
const total = (world) => [0, 1].reduce((sum, c) => (world.readStats(c, stats), sum + stats[10]), 0);
const keys = startKeys(engine, size);
const startWith = (seed, adults = 60) => ({ seed, colonies: 2, brain0: 0, brain1: 1, adults, keys });

// A living world and the page's comparison on it. Every copy made of it is counted, and every one freed.
function page(seed = 1155, { adults = 60, takes = true } = {}) {
  const start = startWith(seed, adults);
  const real = buildWorld(engine, start, size);
  const copies = { made: 0, freed: 0 };
  const world = {
    ...real,
    fail: false,
    step(ticks) {
      if (this.fail) throw new Error("unreachable");
      return real.step(ticks);
    },
    copy() {
      const copy = real.copy();
      copies.made++;
      return { ...copy, free: () => (copies.freed++, copy.free()) };
    },
  };
  const log = createRunLog(start);
  const said = [];
  const busyWhenSaid = []; // what the page would read as it redraws
  let tick = 0;
  const comparison = createComparison({
    apply: (command, at) => {
      const ok = takes && log.apply(world, at, command);
      comparison.changed(); // as the page's command() does for every accepted change
      return ok;
    },
    say: (text) => {
      said.push(text);
      busyWhenSaid.push(comparison.view().busy);
    },
  });
  comparison.watch(world, 2);
  return {
    comparison,
    world,
    start,
    log,
    copies,
    last: () => said.at(-1),
    busyWhenSaid: () => busyWhenSaid.at(-1),
    tick: () => tick,
    /** Run for `seconds`, `chunk` ticks at most in one go, as the page does at its speeds. */
    run(seconds, chunk = SECOND) {
      for (let left = seconds * SECOND; left > 0; ) {
        const ticks = Math.min(chunk, comparison.room(), left);
        tick = comparison.step(ticks);
        left -= ticks;
      }
    },
  };
}

// Thirty seconds of food, then the press
function pressed(seed, options) {
  const p = page(seed, options);
  p.run(30);
  assert.equal(p.comparison.ask(), true, p.last());
  return p;
}
const comparing = (p) => p.comparison.view().busy;
const allFreed = (p, made = 1) => assert.deepEqual([p.copies.made, p.copies.freed, comparing(p)], [made, made, false]);

test("the cut takes about half of the ants outside, says how many, and ends in a sentence", () => {
  const p = pressed();
  const [, gone, of] = p.last().match(/^(\d+) of (\d+) ants outside removed\./);
  assert.ok(gone / of >= 0.4 && gone / of <= 0.6, p.last());
  assert.ok(p.log.commands.length >= 1 && p.log.commands.length <= 8);
  p.run(179);
  assert.ok(comparing(p));
  p.run(1);
  assert.match(p.last(), /^\d+ of \d+ ants outside removed\. In 3 minutes this colony brought home \d+ food, /);
  assert.match(p.last(), / the untouched copy \d+\. /);
  assert.match(p.last(), /one run proves little: try other seeds\.$/);
  allFreed(p);
});

test("a pause holds both worlds, and 16x speed gives the same answer as 1x", () => {
  const slow = pressed();
  slow.run(60, 1);
  const paused = slow.tick(); // nothing steps while the page is paused
  assert.ok(comparing(slow));
  assert.equal(slow.tick(), paused);
  slow.run(120, 1);
  const fast = pressed();
  fast.run(180, 4);
  assert.equal(fast.last(), slow.last());
  allFreed(slow);
  allFreed(fast);
});

test("a restart, a new world and an opened share link each free the copy", () => {
  const saved = () => ({ format: 1, start: startWith(1155), commands: [], endTick: 0, hash: "1" });
  const others = {
    restart: () => buildWorld(engine, startWith(1155), size),
    "a new world": () => buildWorld(engine, startWith(7), size),
    // the page replays a link in a world of its own, then shows that world
    "a share link": () => buildWorld(engine, decodeColonyLink(encodeColonyLink(saved()), size).saved.start, size),
  };
  for (const [name, next] of Object.entries(others)) {
    const p = pressed();
    p.run(20);
    p.comparison.watch(next(), 2);
    assert.equal(p.last(), IDLE, name);
    assert.deepEqual(p.comparison.view().series, [], name);
    allFreed(p);
  }
});

test("an Arena match, a change by the visitor and an engine fault each free the copy", () => {
  const match = pressed();
  match.run(20);
  match.comparison.stop(MATCH);
  assert.equal(match.last(), MATCH);
  assert.equal(match.busyWhenSaid(), false, "the button is free again by the time the page redraws");
  allFreed(match);
  match.run(1);
  assert.equal(match.comparison.ask(), true, "back from the match, the colony's food is still known");

  const changed = pressed();
  changed.comparison.changed();
  assert.equal(changed.last(), CHANGED);
  allFreed(changed);

  const fault = pressed();
  fault.world.fail = true;
  assert.throws(() => fault.run(1), /unreachable/);
  allFreed(fault);
});

test("a second press does nothing, before the cut and during the comparison", () => {
  const p = page();
  p.run(30);
  p.run(1, 7); // off the whole second: the cut waits
  p.comparison.step(1);
  assert.equal(p.comparison.ask(), true);
  assert.equal(p.comparison.ask(), false);
  assert.equal(p.copies.made, 0, "no copy before the cut");
  p.run(2);
  assert.equal(p.comparison.ask(), false);
  assert.equal(p.copies.made, 1);
  p.comparison.stop();
  allFreed(p);
});

test("too few ants outside, or a refused command, start no comparison", () => {
  const few = page();
  few.run(30);
  few.world.readAnts = (out) => (out.set(records([[100, 100], [120, 100], [140, 100]])), 3); // three ants outside
  assert.equal(few.comparison.ask(), false);
  assert.equal(few.last(), TOO_FEW);
  assert.deepEqual([few.copies.made, few.log.commands.length], [0, 0]);

  const refused = page(1155, { takes: false });
  refused.run(30);
  assert.equal(refused.comparison.ask(), false);
  assert.ok(refused.last().includes(REFUSED), refused.last());
  assert.deepEqual(refused.comparison.view().series, []);
  allFreed(refused);
});

test("the sentence for the two totals", () => {
  assert.match(verdict(0, 0), /^Neither brought home any food/);
  assert.match(verdict(5, 0), /untouched copy brought home no food/);
  assert.equal(verdict(0, 500), "This colony brought home 0% of what the untouched copy did.");
  assert.equal(verdict(770, 1000), "This colony brought home 77% of what the untouched copy did.");
  assert.equal(verdict(899, 1000), "This colony brought home 89% of what the untouched copy did.");
  assert.equal(verdict(900, 1000), "Losing about half its outside ants cost this colony 10% of its food.");
  assert.equal(verdict(901, 1000), "Losing about half its outside ants cost this colony less than 10% of its food.");
  assert.equal(verdict(1000, 1000), "This colony brought home exactly as much as the untouched copy.");
  assert.equal(verdict(1001, 1000), "This colony brought home more than the untouched copy.");
});

test("a second cut starts both lines from the living colony's own food", () => {
  const meter = createFoodMeter();
  for (let s = 0; s <= 40; s++) meter.sample(s * SECOND, 10 * s);
  meter.cutNow();
  for (let s = 41; s <= 60; s++) meter.sample(s * SECOND, 400 + 2 * (s - 40), 400 + 10 * (s - 40));
  meter.drop();
  for (let s = 61; s <= 70; s++) meter.sample(s * SECOND, 440 + 10 * (s - 60));
  meter.cutNow();
  for (const [second, mine, left] of meter.series()) {
    assert.ok(mine >= 0 && left >= 0, `${second}: ${mine}, ${left}`);
    assert.equal(mine, left, `${second} s from the cut`);
  }
});

// Ants as readAnts gives them: [x, y, state, colony]
const records = (list) => {
  const out = new Float32Array(list.length * 8);
  list.forEach(([x, y, state = 0, colony = 0], i) => out.set([x, y, 0, state, colony], i * 8));
  return out;
};

test("the planner ends for ants almost on one spot, and for 10,000 in a grid, with at most 8 commands", (t) => {
  assert.equal(planCut(records([[100.003, 0], [100.004, 0]]), 2), null, "too few for a fair cut");
  const close = Array.from({ length: 40 }, (_, i) => [100.003 + (i % 2) * 0.001, 0]);
  const tight = planCut(records(close), close.length);
  // All on one spot: no circle takes half of them without taking all
  assert.equal(tight, null);

  const grid = Array.from({ length: 10000 }, (_, i) => [(i % 100) * 10 + 5, Math.floor(i / 100) * 6 + 5, 0, i % 2]);
  const ants = records(grid);
  const began = performance.now();
  const plan = planCut(ants, grid.length);
  const ms = performance.now() - began;
  t.diagnostic(`10,000 ants planned in ${ms.toFixed(1)} ms: ${plan.removed} of ${plan.outside}, ${plan.commands.length} commands`);
  assert.ok(ms < 1000, "far under the 49 seconds of the search it replaces, even on a busy machine");
  assert.ok(plan.commands.length <= 8 && plan.commands.every((c) => c.value > 0));
  const hit = grid.filter(([x, y]) => plan.commands.some((c) => (x - c.x) ** 2 + (y - c.y) ** 2 <= c.value ** 2));
  assert.equal(hit.length, plan.removed);
  assert.ok(plan.removed >= 4000 && plan.removed <= 6000);
});

// Issue 7's pass rules
test("with nothing removed the two totals are equal, on 10 seeds", () => {
  for (const seed of SEEDS) {
    const world = buildWorld(engine, startWith(seed), size);
    const meter = createFoodMeter();
    for (let second = 0; second <= 30; second++) {
      if (second) world.step(SECOND);
      meter.sample(second * SECOND, total(world));
    }
    const twin = world.copy();
    meter.cutNow();
    for (let second = 31; second <= 210; second++) {
      world.step(SECOND);
      twin.step(SECOND);
      meter.sample(second * SECOND, total(world), total(twin));
    }
    const { mine, left } = meter.result();
    assert.equal(mine, left, `seed ${seed}`);
    assert.ok(left > 0, `seed ${seed}: food came in, so that equal means something`);
    world.free();
    twin.free();
  }
});

test("the same seed gives the same answer twice, and the cut run can be shared", () => {
  const [first, second] = [pressed(), pressed()];
  first.run(180);
  second.run(180);
  assert.equal(second.last(), first.last());
  const { start, log } = first;
  const saved = { format: 1, start, commands: log.commands, endTick: first.tick(), hash: String(first.world.hash()) };
  const check = createCheck(engine, decodeColonyLink(encodeColonyLink(saved), size).saved, size);
  let result;
  do result = check.step(64);
  while (!result.done);
  assert.ok(result.ok, "the shared link ends on the same world");
});

test("the page hands every one of these events to the module", () => {
  const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");
  // a restart, a new seed and an opened link all build their world here
  assert.match(app, /function createFreshWorld[\s\S]{0,2000}?comparison\.watch\(w, state\.colonies\)/);
  assert.match(app, /function showMatch[\s\S]{0,400}?comparison\.stop\(MATCH\)/);
  assert.match(app, /if \(ok\) comparison\.changed\(\);/);
  assert.match(app, /function stopOnFault[\s\S]{0,200}?comparison\.stop\(\)/);
  assert.match(app, /state\.watch \? Number\(state\.world\.step\(ticks\)\) : comparison\.step\(ticks\)/);
  assert.match(app, /apply\(entry, tick\) \{\s*state\.worldTick = tick;/);
  assert.match(app, /say\(text\) \{\s*sayBreak\(text\);\s*showRecovery\(\);/);
});

test("a cut that waited for the next second is recorded at the tick it was made, and can be shared", () => {
  const p = page();
  p.run(30);
  p.run(1, 7);
  p.comparison.step(1); // a few ticks off the second, as a press on a running page is
  assert.equal(p.comparison.ask(), true);
  p.run(3, 4);
  assert.ok(p.log.commands.length);
  for (const command of p.log.commands) assert.equal(command.tick % SECOND, 0, `recorded at tick ${command.tick}`);
  const saved = { format: 1, start: p.start, commands: p.log.commands, endTick: p.world.step(0), hash: String(p.world.hash()) };
  const check = createCheck(engine, saved, size);
  let result;
  do result = check.step(64);
  while (!result.done);
  assert.ok(result.ok, "the recording ends on the same world");
  p.comparison.stop();
});
