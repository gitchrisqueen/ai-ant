// "Remove about half the ants outside" with New nests on (key 45): the totals count every nest by its number,
// keep what a nest that ended had brought home, and never go down. Real engine: needs build/ant.wasm.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine } from "../scenarios/host.mjs";
import { buildWorld, startKeys } from "./recording.js";
import { readColonies } from "./founding.js";
import { createComparison } from "./comparison.js";
import { NEST_RECORD_LEN } from "./engine.js";
import { runCommand } from "./runlog.js";

const engine = await loadEngine(readFileSync(new URL("../build/ant.wasm", import.meta.url)));
const size = { width: 1024, height: 640, maxAnts: 20000 };
const keys = { ...startKeys(engine, size), 45: 2 };
const start = { seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys };
const SECOND_TICKS = 30;

// The world as the page sees it, with nest 2 (place 1) gone from the list and the stats once `hidden.on`
function masked(real, hidden) {
  return {
    ...real,
    readNests(buf) {
      const count = real.readNests(buf);
      if (!hidden.on) return count;
      let kept = 0;
      for (let i = 0; i < count; i++) {
        if (buf[i * NEST_RECORD_LEN + 1] === 2) continue;
        buf.copyWithin(kept * NEST_RECORD_LEN, i * NEST_RECORD_LEN, (i + 1) * NEST_RECORD_LEN);
        kept++;
      }
      return kept;
    },
    readStats: (slot, out) => (hidden.on && slot === 1 ? 0 : real.readStats(slot, out)),
    copy: () => masked(real.copy(), hidden),
  };
}

// Runs the comparison from tick 8010 on, where nests 3 and 4 have been founded. `hideAfter`: a tick at which
// nest 2 ends. Returns the sentence, the food of each nest at the cut, and at the end.
function run(hideAfter = Infinity) {
  const hidden = { on: false };
  const world = masked(buildWorld(engine, start, size), hidden);
  const said = [];
  const apply = (command) => runCommand(world, command);
  const comparison = createComparison({ apply, say: (text) => said.push(text) });
  comparison.watch(world, 2, 0);
  const snap = () => Object.fromEntries(readColonies(world).map((nest) => [nest.number, nest.delivered]));
  let tick = 0;
  let before = null;
  let atHide = null;
  while (tick < 40_000) {
    tick = comparison.step(SECOND_TICKS);
    if (tick >= hideAfter && !hidden.on) {
      atHide = snap();
      hidden.on = true;
    }
    if (before && !comparison.view().busy) break;
    if (!before && tick >= 8010 && !comparison.view().busy) {
      const now = snap();
      comparison.ask();
      if (said.at(-1).includes("Comparing")) before = now;
    }
  }
  const after = snap();
  world.free();
  return { text: said.at(-1), before, after, atHide };
}
const mineOf = (text) => Number(/your ants \(all nests\) brought home (-?\d+) food/.exec(text)?.[1]);

test("the food of daughter nests is counted, and said to be of all nests", () => {
  const { text, before, after } = run();
  assert.ok(Object.keys(after).length > 2, "a daughter nest exists");
  const gains = Object.keys(after).map((number) => after[number] - (before[number] ?? 0));
  assert.equal(mineOf(text), gains.reduce((sum, gain) => sum + gain, 0));
});

test("the food of a nest that ended stays in the total, and nothing goes below zero", () => {
  const { text, before, after, atHide } = run(8400);
  assert.equal(after[2], undefined, "nest 2 has ended");
  const gains = Object.keys(after).map((number) => after[number] - (before[number] ?? 0));
  const kept = atHide[2] - before[2];
  assert.ok(kept > 0);
  assert.equal(mineOf(text), gains.reduce((sum, gain) => sum + gain, 0) + kept);
});
