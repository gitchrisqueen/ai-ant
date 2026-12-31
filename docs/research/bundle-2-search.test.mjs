// The search for a second bundle: its candidates, its comparison, and the numbers of bundle.md from the saved matches.
// No engine is needed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";

import { SEEDS, WORLDS, balanced, compare, simple } from "./bundle-2-search.mjs";
import { scorer } from "./bundle-run.mjs";

const file = (path) => readFileSync(new URL(path, import.meta.url));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

test("a candidate is prices and at most two other features, each once", () => {
  assert.equal(Object.keys(WORLDS).length, 28);
  for (const [name, { features }] of Object.entries(WORLDS)) {
    assert.equal(features[0], "prices", name);
    assert.ok(features.length <= 3 && new Set(features).size === features.length, name);
  }
  // A pair keeps the strengths of both.
  const both = WORLDS["prices + strong spiders + many beetles"];
  assert.ok(both.keys.spiders[34] === 280 && both.beetlesAt.length === 7);
});

test("the best plans are chosen by their mean, and 'no brood' is no simple plan", () => {
  assert.ok(!simple.includes("no brood"));
  const scores = { a: [900, 100], b: [600, 600], c: [800, 800] };
  const r = compare((_, plan, seed) => scores[plan][seed], "x", [0, 1], ["a", "b"], ["c"]);
  assert.equal(r.simple, "b");
  assert.deepEqual(r.gaps, [0.25, 0.25]);
});

test("the saved matches give the gaps of bundle.md, and no test seed is among them", () => {
  const rows = gunzipSync(file("bundle/second-search.jsonl.gz")).toString().trim().split("\n").map(JSON.parse);
  const done = new Map(rows.map((r) => [r.key, r]));
  assert.equal(rows.length, 3032);
  assert.equal(done.size, 3032);
  assert.ok(rows.every((r) => SEEDS.includes(Number(r.key.split("|")[3]))));
  const of = scorer(done, JSON.parse(file("bundle-lock.json")).reference);
  for (const [arm, percent, seeds] of [["prices + digging + spiders", 15.7, 1],
    ["prices + hunger + many beetles", 13.8, 0], ["prices", 11.5, 0]]) {
    const { gaps } = compare(of, arm, SEEDS, simple, balanced);
    assert.equal((100 * mean(gaps)).toFixed(1), percent.toFixed(1), arm);
    assert.equal(gaps.filter((x) => x >= 0.2).length, seeds, arm);
  }
});
