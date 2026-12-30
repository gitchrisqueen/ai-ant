// Break the colony, through the module the page uses, with the real engine. Needs build/ant.wasm.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine } from "../scenarios/host.mjs";
import { buildWorld, createCheck, decodeColonyLink, encodeColonyLink, startKeys } from "./recording.js";
import { createRunLog } from "./runlog.js";
import { createFoodMeter, planCut, SECOND } from "./recovery.js";
import { CHANGED, createComparison, FAILED, IDLE, MATCH, NO_FAIR_CUT, REFUSED, TOO_FEW, verdict } from "./comparison.js";

const engine = await loadEngine(readFileSync(new URL("../build/ant.wasm", import.meta.url)));
const size = { width: 384, height: 256, maxAnts: 2000 };
// For the ten seeds: a smaller field and fewer ants, the same full time
const small = { width: 320, height: 224, maxAnts: 200 };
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

// What a visitor sees: the line, whether the button must wait, and whether there is a chart
const sees = (p) => [p.last(), comparing(p), p.comparison.view().series.length > 0];

// One finished comparison, made once: seed 1155, pressed at 30 s, run for its 3 minutes
let reference;
function finished() {
  if (reference) return reference;
  const p = pressed();
  const pressedLine = p.last();
  p.run(179);
  const stillWaiting = comparing(p);
  p.run(1);
  return (reference = { p, pressedLine, stillWaiting });
}

test("the cut takes about half of the ants outside, says how many, and ends in a sentence", () => {
  const { p, pressedLine, stillWaiting } = finished();
  const [, gone, of] = pressedLine.match(/^(\d+) of (\d+) ants outside removed\. Comparing for 3 minutes/);
  assert.ok(gone / of >= 0.4 && gone / of <= 0.6, pressedLine);
  assert.ok(p.log.commands.length >= 1 && p.log.commands.length <= 8);
  assert.ok(stillWaiting, "no answer before 3 minutes");
  assert.match(p.last(), /^\d+ of \d+ ants outside removed\. In 3 minutes your ants \(both colonies\) brought home \d+ food, /);
  assert.match(p.last(), / the untouched copy \d+\. /);
  assert.match(p.last(), /one run proves little\. Press New seed for another world and try again\.$/);
  assert.deepEqual([comparing(p), p.comparison.view().series.length > 0], [false, true], "button free, chart stays");
  allFreed(p);
});

test("after a pause, and at 16x speed, the visitor reads the same answer", () => {
  const p = pressed();
  p.run(60, 4); // as at 16x
  const before = [sees(p), p.comparison.view().series];
  // paused: the page steps nothing, and redrawing shows the same
  assert.deepEqual([sees(p), p.comparison.view().series], before);
  p.run(120, 1); // as at 1x
  assert.equal(p.last(), finished().p.last());
  allFreed(p);
});

test("while there are two worlds they take one tick at a time, so the page can look at its clock", () => {
  const p = page();
  p.run(30);
  assert.equal(p.comparison.room(), SECOND);
  p.comparison.ask();
  assert.equal(p.comparison.room(), 1);
  p.comparison.stop();
  assert.equal(p.comparison.room(), SECOND);
});

test("a fault just after the copy frees it, gives the button back, and allows another press", () => {
  const p = page();
  p.run(30);
  const read = p.world.readAnts;
  let reads = 0;
  p.world.readAnts = (out) => {
    if (++reads === 2) throw new Error("injected"); // the first read plans the cut, the second follows the copy
    return read(out);
  };
  assert.throws(() => p.comparison.ask(), /injected/);
  assert.deepEqual(sees(p), [FAILED, false, false]);
  assert.equal(p.busyWhenSaid(), false);
  allFreed(p);
  p.world.readAnts = read;
  assert.equal(p.comparison.ask(), true, p.last());
  p.comparison.stop();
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
    assert.deepEqual(sees(p), [IDLE, false, false], name);
    allFreed(p);
  }
});

test("an Arena match, a change by the visitor and an engine fault each free the copy", () => {
  const match = pressed();
  match.run(20);
  match.comparison.stop(MATCH);
  assert.deepEqual(sees(match), [MATCH, false, false]);
  assert.equal(match.busyWhenSaid(), false, "the button is free again by the time the page redraws");
  allFreed(match);
  match.run(1);
  assert.equal(match.comparison.ask(), true, "back from the match, the colony's food is still known");

  const changed = pressed();
  changed.comparison.changed();
  assert.deepEqual(sees(changed), [CHANGED, false, false]);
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
  // nothing is removed before the whole second, so a replay under way is not ended before it either
  assert.deepEqual([p.copies.made, p.log.commands.length], [0, 0]);
  p.run(2);
  assert.equal(p.comparison.ask(), false);
  assert.equal(p.copies.made, 1);
  p.comparison.stop();
  allFreed(p);
});

test("too few ants, a crowd that cannot be cut fairly, or a refused command: three reasons, no comparison", () => {
  const close = (n) => records(Array.from({ length: n }, () => [100, 100]));
  for (const [ants, count, reason] of [[close(3), 3, TOO_FEW], [close(40), 40, NO_FAIR_CUT]]) {
    const p = page();
    p.run(30);
    p.world.readAnts = (out) => (out.set(ants), count);
    assert.equal(p.comparison.ask(), false);
    assert.deepEqual(sees(p), [reason, false, false]);
    assert.deepEqual([p.copies.made, p.log.commands.length], [0, 0]);
  }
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
  const less = (by) => `Your ants brought home ${by} less food than the untouched copy.`;
  assert.equal(verdict(0, 500), "Your ants brought home no food, and the untouched copy did.");
  assert.equal(verdict(770, 1000), less("23%"));
  assert.equal(verdict(900, 1000), less("10%"));
  assert.equal(verdict(999, 1000), less("less than 1%"));
  assert.equal(verdict(1, 1000), less("99%"));
  assert.equal(verdict(1000, 1000), "Your ants brought home exactly as much as the untouched copy.");
  assert.equal(verdict(1001, 1000), "Your ants brought home more than the untouched copy.");
  for (const [mine, left] of [[0, 500], [770, 1000], [901, 1000]]) assert.doesNotMatch(verdict(mine, left), /cost|outside/);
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
  assert.deepEqual(planCut(records([[100.003, 0], [100.004, 0]]), 2), { refused: "few" });
  const close = Array.from({ length: 40 }, (_, i) => [100.003 + (i % 2) * 0.001, 0]);
  const tight = planCut(records(close), close.length);
  // All on one spot: no circle takes half of them without taking all
  assert.deepEqual(tight, { refused: "unfair" });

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
    const world = buildWorld(engine, startWith(seed, 30), small);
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
  const first = finished().p;
  const second = pressed();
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
