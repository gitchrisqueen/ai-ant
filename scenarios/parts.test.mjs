import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { join, PARTS } from "./parts.mjs";
import { ALL_SCENARIOS, FULL_SEEDS } from "./scenarios.mjs";

test("the parts hold every scenario exactly once", () => {
  assert.deepEqual(PARTS.flat().sort(), ALL_SCENARIOS.map((s) => s.name).sort());
  assert.ok(PARTS.every((part) => part.length > 0));
});

test("CI runs one job for each part", () => {
  const matrix = readFileSync(".github/workflows/ci.yml", "utf8").match(/^ +part: \[(.+)\]$/m)[1];
  assert.deepEqual(matrix.split(", ").map(Number), PARTS.map((_, i) => i + 1));
});

test("the command line gives the names of a part, and refuses a part that does not exist", () => {
  const cli = (n) => spawnSync(process.execPath, ["scenarios/parts.mjs", n], { encoding: "utf8" });
  assert.equal(cli("1").stdout, `${PARTS[0].join(",")}\n`);
  for (const n of ["0", String(PARTS.length + 1), ""]) assert.equal(cli(n).status, 2, n);
});

test("joined parts are one full run, and parts of different runs are refused", () => {
  const report = (names, change = {}) => ({
    rulesVersion: 1,
    verdict: "full run",
    quick: false,
    seeds: [...FULL_SEEDS],
    wasmSha256: "abc",
    results: names.map((name) => ({ name, pass: name !== "full-map" })),
    ...change,
  });
  const whole = join(PARTS.map((names) => report(names)));
  assert.equal(whole.results.length, ALL_SCENARIOS.length);
  assert.equal(whole.failures, 1);
  const last = (change) => PARTS.map((names, i) => report(names, i === PARTS.length - 1 ? change : {}));
  assert.throws(() => join(last({ wasmSha256: "def" })), /differ in wasmSha256/);
  assert.throws(() => join(last({ rulesVersion: 2 })), /differ in rulesVersion/);
  assert.throws(() => join(last({ seeds: [101] })), /differ in seeds/);
  assert.throws(() => join(last({ verdict: "smoke test, not a verdict" })), /not a full run/);
  assert.throws(() => join(PARTS.slice(1).map((names) => report(names))), /results files for/);
});
