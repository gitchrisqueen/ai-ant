// Four rounds per match (issue 80). Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as arena from "../arena/index.js";
import { loadArenaEngine } from "../arena/loader.mjs";
import { ROUNDS, createRound, renderRounds, roundValue, tally } from "./arena-rounds.js";
import { createWatch, decodeLink, outcome } from "./arena-match.js";

const entry = (name) => arena.checkEntry(readFileSync(new URL(`../arena/entries/${name}.json`, import.meta.url), "utf8")).entry;
const A = entry("trail-harvesters");
const B = entry("fast-scouts");
const { module } = await loadArenaEngine();
const play = (round) => {
  while (!round.step(300).done);
  return round.result();
};
const SPEC = { seed: 101, ticks: 900 };

test("the four rounds are A against B, B against A, A alone and B alone, both alone on the left", () => {
  assert.deepEqual(ROUNDS, [["a", "b"], ["b", "a"], ["a", null], ["b", null]]);
});

test("an empty side stays empty: no ants, no births and no food", () => {
  // Long enough for a colony to lay eggs: an egg is laid within seconds while food is stored
  const solo = play(createRound(arena, module, [A, null], { ...SPEC, ticks: 2700 }));
  const empty = solo.sides[1];
  assert.deepEqual([empty.ants, empty.brood, empty.food], [0, 0, 0]);
  assert.equal(empty.births, 1, "only the ant that key 8 places, which is removed before the first step");
  assert.ok(solo.sides[0].brood + solo.sides[0].births > 100, "while the other colony breeds");
  assert.ok(solo.sides[0].ants > 0 && solo.sides[0].size > 0);
  assert.ok(solo.sides[0].lives > 0 && solo.sides[0].lives <= 1);
});

test("a round is the same match as the one that is watched, and repeats", () => {
  for (const pair of [[A, B], [A, null]]) {
    const round = createRound(arena, module, pair, SPEC);
    const first = play(round);
    assert.equal(play(createRound(arena, module, pair, SPEC)).hash, first.hash);
    const watch = createWatch(arena, round.engine, ...round.entries, round.spec);
    watch.world.step(SPEC.ticks);
    assert.equal(watch.result().ant_hash, first.hash);
    watch.cancel();
  }
});

// A round's result made by hand: food, size and lives of each side
const made = (...sides) => ({ sides: sides.map(([food, size, lives]) => ({ food, size, lives, ants: 1, births: 1 })) });
const EMPTY = [0, 0, 1];

test("both scores are worked out as the issue says, and no overall winner", () => {
  const reference = made([100, 100, 1], EMPTY);
  const rounds = [made([100, 100, 1], [50, 100, 1]), made([50, 100, 1], [100, 100, 1]),
    made([200, 100, 1], EMPTY), made([100, 100, 1], EMPTY)];
  const out = tally(rounds, reference);
  assert.equal(Math.round(out.alone.a), Math.round(1000 * 2 ** 0.4));
  assert.equal(Math.round(out.alone.b), 1000);
  assert.ok(Math.abs(out.against.a - 1000) < 1e-6 && Math.abs(out.against.b - 1000 * 0.5 ** 0.4) < 1e-6);
  assert.equal(out.lead.side, "a");
  assert.ok(Math.abs(out.lead.by - (2 ** 0.4 - 1)) < 1e-9);
  assert.ok(Math.abs(out.cost.a - (1 - 0.5 ** 0.4)) < 1e-9, "A with the rival, against A alone, both on the left");
  assert.ok(Math.abs(out.cost.b - (1 - 0.5 ** 0.4)) < 1e-9, "B with the rival is round 2");
  assert.equal("winner" in out, false);
  // The caps, and within 2% is level
  assert.equal(tally([rounds[0], rounds[1], made([9000, 100, 1], EMPTY), rounds[3]], reference).alone.a, 1000 * 3 ** 0.4);
  assert.equal(tally([made([100, 100, 1], [99, 100, 1]), made([99, 100, 1], [100, 100, 1]), rounds[2], rounds[3]], reference).lead.side, null);
  // Nothing to divide by
  const dead = made([0, 10, 0], EMPTY);
  const none = tally([made([0, 10, 0], [0, 10, 0]), made([0, 10, 0], [0, 10, 0]), dead, dead], reference);
  assert.equal(none.lead.side, null);
  assert.equal(none.cost.a, null);
  assert.equal(roundValue({ food: 0, size: 50, lives: 1 }), 0);
});

test("a watched round names the setups, not the sides", () => {
  const score = arena.scoreColonies(Object.assign(new Array(20).fill(0), { 1: 5, 10: 9 }), Object.assign(new Array(20).fill(0), { 1: 5, 10: 3 }));
  assert.match(outcome(score, ["second", "first"], ["B", "A"]), /colony B \(second\) wins/);
  assert.match(outcome(score, ["first", "second"]), /colony A \(first\) wins/);
});

test("an old match link still opens, with the same four fields", () => {
  const link = `#match=${Buffer.from(JSON.stringify({ seed: 7, ticks: 300, a: A, b: B, empty: 1, letters: ["B", "A"] })).toString("base64url")}`;
  const match = decodeLink(arena, link);
  assert.deepEqual(Object.keys(match.spec).sort(), ["maxAnts", "seed", "startingAdults", "ticks", "worldSettings"]);
});

test("the visitor is told beside the rounds that the side of the field matters", () => {
  const element = () => {
    const self = {
      children: [],
      append: (...items) => self.children.push(...items),
      replaceChildren: (...items) => (self.children = items),
      addEventListener() {},
    };
    return self;
  };
  const before = globalThis.document;
  globalThis.document = { createElement: element };
  const box = element();
  const side = { food: 1, size: 1, lives: 1, ants: 1 };
  const result = { sides: [side, side], score: { winner: "draw", reason: "both_alive_food", foodA: 1, foodB: 1 } };
  renderRounds(box, { names: { a: "a", b: "b" }, seed: 1, ticks: 1, results: [result, result, result, result], reference: result });
  globalThis.document = before;
  const text = (node) => (typeof node === "string" ? node : node.children.map(text).join("") + (node.textContent ?? ""));
  const parts = box.children.map(text);
  const at = parts.indexOf("The side of the field can change a result by this much, so look at both sides before you pick a winner.");
  assert.equal(at, parts.length - 2, "right above the four rounds");
});
