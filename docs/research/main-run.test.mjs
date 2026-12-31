import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { dice, measure, passes, pilotExample, student, verdict } from "./main-run.mjs";

const WORLDS = ["meadow", "far-side", "two-routes", "feast"];
const SEEDS = 36; // for each world, as in the main run
const flat = (value) => Object.fromEntries(WORLDS.map((w) => [w, Array.from({ length: SEEDS }, () => value)]));
const quick = { draws: 300 };

/** Made-up answers. Everything is a number we choose, with `noise` around it. */
function made({ blind = 1000, bare = blind, tries = [blind, blind, blind], noise = 0, n = 15 }) {
  const next = dice(7);
  const around = (value) => value + noise * (next() - 0.5);
  const one = (value) => {
    const own = around(value);
    return { accepted: true, practice: own, scores: Object.fromEntries(WORLDS.map((w) =>
      [w, Array.from({ length: SEEDS }, () => own + noise * (next() - 0.5))])) };
  };
  return Array.from({ length: n }, (_, i) =>
    ({ name: "made-up", answer: i + 1, ...one(blind), withoutRules: one(bare).scores, tries: tries.map(one) }));
}
const words = (answers, reference = flat(1000)) => {
  const found = measure(answers, reference, quick);
  return Object.fromEntries(Object.keys(passes).map((k) => [k, passes[k](found[k])]));
};

test("Student's t is that of the printed tables", () => {
  for (const [tail, df, value] of [[0.025, 9, 2.262], [0.025, 14, 2.145], [0.025, 19, 2.093], [0.005, 14, 2.977]]) {
    assert.ok(Math.abs(student(tail, df) - value) < 0.002, `${tail} ${df}`);
  }
});

test("clear cases: each claim passes and fails where it must", () => {
  assert.deepEqual(words(made({ blind: 1000, bare: 900, tries: [1100, 1100, 1100], noise: 20 })),
    { close: true, rules: true, tries: true, control: true });
  assert.deepEqual(words(made({ blind: 900, bare: 900, tries: [800, 800, 800], noise: 20 })),
    { close: false, rules: false, tries: false, control: false });
});

test("just at the line: 5% less passes claim 1, 3% loss passes claim 2, no gain fails claim 3", () => {
  const at = words(made({ blind: 950, bare: 921.5 }));
  assert.deepEqual(at, { close: true, rules: true, tries: false, control: false });
  const under = words(made({ blind: 949.9, bare: 921.5 }));
  assert.equal(under.close, false);
  assert.equal(under.rules, false);
});

test("a good mean is not enough: the range decides", () => {
  const found = measure(made({ blind: 965, noise: 120 }), flat(1000), quick);
  assert.ok(found.close.value > -5 && found.close.range95[0] < -5);
  assert.equal(passes.close(found.close), false);
});

test("more draws without learning beat one blind answer, and not the control", () => {
  const result = words(made({ noise: 60, n: 20 }));
  assert.equal(result.tries, true);
  assert.equal(result.control, false);
});

test("the best answer on the practice worlds counts, whatever it does on the test worlds", () => {
  const answers = made({});
  for (const a of answers) {
    a.practice = 10;
    a.tries = [[30, 700], [20, 2000], [30, 3000]].map(([practice, value]) =>
      ({ accepted: true, practice, scores: flat(value) }));
  }
  assert.equal(measure(answers, flat(1000), quick).tries.value, -30);
});

test("a refused reply is 0 and stays, and an answer without rules loses nothing", () => {
  const answers = made({ blind: 1000, bare: 900 });
  Object.assign(answers[0], { accepted: false, scores: null, withoutRules: null, practice: 0 });
  answers[1].withoutRules = answers[1].scores;
  const found = measure(answers, flat(1000), quick);
  assert.ok(Math.abs(found.close.value + 100 / 15) < 1e-6);
  assert.ok(Math.abs(found.rules.value - (10 * 13) / 14) < 1e-6);
  assert.match(verdict({ reference: flat(1000), answers }, quick), /counted as 0: made-up 1/);
});

test("a missing score stops the script", () => {
  const answers = made({});
  answers[3].scores.feast.pop();
  assert.throws(() => measure(answers, flat(1000), quick), /missing/);
  const short = made({});
  short[2].tries.pop();
  assert.throws(() => measure(short, flat(1000), quick), /missing/);
});

test("the example runs on the pilot's answers, is the saved one and says that it is no result", () => {
  const { all, bare } = pilotExample();
  assert.equal(all.answers.length, 30);
  assert.equal(bare.answers.length, 15);
  const out = execFileSync(process.execPath, [fileURLToPath(new URL("main-run.mjs", import.meta.url)), "example"],
    { encoding: "utf8" });
  assert.equal(out, readFileSync(new URL("main-run/example.txt", import.meta.url), "utf8"));
  assert.match(out, /^NOT A RESULT/);
  assert.match(out, /3\. Trying helps\n.*\n(.* not measured\n){3}no verdict/);
});
