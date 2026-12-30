// The sums of the answer scorer. They need no match.
import assert from "node:assert/strict";
import { test } from "node:test";

import { FIRST_SEED, summarize } from "../score-answers.mjs";
import { PROOF_SEEDS, SEARCH_SEEDS } from "../strategies-pass.mjs";

test("each answer's share of beaten random ones, the middle answer and the gap", () => {
  const answers = [{ file: "a", value: 500 }, { file: "b", value: 1000 }, { file: "c", value: 800 }];
  const out = summarize(answers, [400, 600, 800, 900]);
  assert.deepEqual(out.answers.map((a) => a.beats), [25, 100, 50]);
  assert.deepEqual(out.middle, { value: 800, beats: 50 }, "a tie is not beaten");
  assert.deepEqual(out.gap, { best: 1000, worst: 500, percent: 50 });
  assert.equal(summarize(answers.slice(0, 2), [1]).middle.value, 750);
});

test("the seeds of the answers are used by no search and no proof", () => {
  const used = [...SEARCH_SEEDS, ...PROOF_SEEDS[0.25], ...PROOF_SEEDS[1]];
  for (let seed = FIRST_SEED; seed < FIRST_SEED + 100; seed++) assert.ok(!used.includes(seed));
});
