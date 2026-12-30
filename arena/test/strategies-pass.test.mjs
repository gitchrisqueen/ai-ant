// The parts of the pass test that need no match: the paired range and the random trials.
import assert from "node:assert/strict";
import { test } from "node:test";

import { PROOF_SEEDS, SEARCH_SEEDS, changedTrial, newTrial, paired, strategy } from "../strategies-pass.mjs";
import { readEntry } from "../scoring/rules.mjs";
import { random } from "../scoring/trial.mjs";

test("paired gives the gain in percent, a Student range and the single seeds", () => {
  const base = Array(12).fill(100), a = base.map((x, i) => x + (i % 2 ? 4 : 2));
  const out = paired(a, base);
  assert.equal(out.percent, 3);
  const half = 2.201 * Math.sqrt(12 / 11) / Math.sqrt(12);
  assert.ok(Math.abs(out.range[0] - (3 - half)) < 1e-9 && Math.abs(out.range[1] - (3 + half)) < 1e-9);
  assert.deepEqual(out.seeds, [2, 4]);
});

test("every trial is a strategy the checker accepts, and the same seed draws the same ones", () => {
  const draw = (seed, kind) => {
    const rand = random(seed), list = [newTrial(rand, kind)];
    for (let i = 0; i < 300; i++) list.push(i % 2 ? newTrial(rand, kind) : changedTrial(rand, kind, list.at(-1)));
    return list;
  };
  for (const kind of ["fixed", "rules"]) {
    for (const t of draw(5, kind)) {
      assert.deepEqual(readEntry(JSON.stringify(strategy(t, "t"))).errors, []);
      assert.equal(t.rules.length > 0, kind === "rules");
    }
    assert.deepEqual(draw(5, kind), draw(5, kind));
  }
});

test("no proof seed is a search seed, and the two proofs share none", () => {
  const all = [...SEARCH_SEEDS, ...PROOF_SEEDS[0.25], ...PROOF_SEEDS[1]];
  assert.equal(new Set(all).size, all.length);
});
