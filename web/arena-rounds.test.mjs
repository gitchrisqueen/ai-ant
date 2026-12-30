// Four rounds per match (issue 80). Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as arena from "../arena/index.js";
import { loadArenaEngine } from "../arena/loader.mjs";
import { ROUNDS, costText, createRound, mountRounds, renderRounds, roundValue, tally, verdict } from "./arena-rounds.js";
import { createWatch, decodeLink } from "./arena-match.js";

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

test("both scores are worked out as the issue says, and are never added", () => {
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
  // The caps, and within 2% is level
  assert.equal(tally([rounds[0], rounds[1], made([9000, 100, 1], EMPTY), rounds[3]], reference).alone.a, 1000 * 3 ** 0.4);
  assert.equal(tally([made([100, 100, 1], [99, 100, 1]), made([99, 100, 1], [100, 100, 1]), rounds[2], rounds[3]], reference).lead.side, null);
  // Nothing to divide by
  const dead = made([0, 10, 0], EMPTY);
  const none = tally([made([0, 10, 0], [0, 10, 0]), made([0, 10, 0], [0, 10, 0]), dead, dead], reference);
  assert.equal(none.lead.side, null);
  assert.equal(out.standard, 1000);
  assert.equal(tally(rounds, made([100, 100, 0.5], EMPTY)).standard, 1000 * 0.5 ** 0.2);
  assert.equal(tally(rounds, dead).standard, null);
  assert.equal(none.cost.a, null);
  assert.equal(roundValue({ food: 0, size: 50, lives: 1 }), 0);
});

test("the two rounds against each other decide the winner, never the solo rounds", () => {
  const reference = made([100, 100, 1], EMPTY);
  // B is far better alone; A is better with a rival
  const out = tally([made([90, 100, 1], [60, 100, 1]), made([60, 100, 1], [90, 100, 1]),
    made([50, 100, 1], EMPTY), made([300, 100, 1], EMPTY)], reference);
  assert.ok(out.alone.b > out.alone.a);
  const { title, why } = verdict(out.lead, { a: "one", b: "two" });
  assert.equal(title, "A wins: one");
  assert.match(why, /A scored 18% more than B\./);
  assert.deepEqual(verdict({ side: null, by: 0.01 }, {}), { title: "Draw", why: "Against each other, the two setups came within 2%." });
  assert.match(verdict({ side: null, by: null }, {}).why, /neither setup scored/);
  assert.match(verdict({ side: "a", by: 0.0234 }, { a: "one" }).why, /A scored 2\.3% more/);
  assert.match(verdict({ side: "b", by: null }, { b: "two" }).why, /A scored nothing/);
});

test("the rival cost is said in words", () => {
  assert.deepEqual([null, 0.001, 0.2, -0.03].map(costText),
    [["—"], ["none"], ["20%"], ["none", "It scored 3% more with the rival."]]);
});

test("an old match link still opens, with the same four fields", () => {
  const link = `#match=${Buffer.from(JSON.stringify({ seed: 7, ticks: 300, a: A, b: B, empty: 1, letters: ["B", "A"] })).toString("base64url")}`;
  const match = decodeLink(arena, link);
  assert.deepEqual(Object.keys(match.spec).sort(), ["maxAnts", "seed", "startingAdults", "ticks", "worldSettings"]);
});

/** Enough of a document for this file: `text(node)` is what a visitor reads. */
function onFakePage(run) {
  const element = () => {
    const classes = new Set();
    const on = {};
    const self = {
      children: [],
      classes,
      on,
      classList: { toggle: (name, yes) => (yes ? classes.add(name) : classes.delete(name)) },
      append: (...items) => self.children.push(...items),
      replaceChildren: (...items) => (self.children = items),
      addEventListener: (type, listener) => (on[type] = listener),
      setAttribute() {},
    };
    return self;
  };
  const text = (node) => (typeof node === "string" ? node : node.children.map(text).join("") + (node.textContent ?? ""));
  const byId = {};
  const before = globalThis.document;
  globalThis.document = { createElement: element, getElementById: (id) => (byId[id] ??= element()) };
  try {
    return run({ element, text, byId });
  } finally {
    globalThis.document = before;
  }
}

test("the results start with the winner and say that sides matter", () => {
  onFakePage(({ element, text }) => {
    const box = element();
    const side = { food: 1, size: 1, lives: 1, ants: 1 };
    const result = { sides: [side, side] };
    renderRounds(box, { names: { a: "one", b: "two" }, seed: 1, ticks: 1, results: [result, result, result, result], reference: result });
    const parts = box.children.map(text);
    assert.match(parts[0], /^Draw/);
    for (const said of ["Each setup plays both sides", "Only the two rounds against each other decide the winner.",
      "The default colony alone scored 1,000 here.", "The rival cost B (two)"]) {
      assert.ok(parts.some((part) => part.includes(said)), said);
    }
  });
});

test("without the engine the button is off and the page says why", () => {
  onFakePage(({ byId }) => {
    const rounds = mountRounds({ isStandin: true, busy() {} });
    const [button, status] = [byId["btn-arena-rounds"], byId["arena-rounds-status"]];
    assert.equal(button.disabled, true);
    assert.match(status.textContent, /engine did not load/);
    rounds.reset(); // a setup was changed
    assert.match(status.textContent, /engine did not load/);
    assert.equal(status.classes.has("visually-hidden"), false);
  });
});
