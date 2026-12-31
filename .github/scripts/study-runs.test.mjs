// Pins what a study run of measure.yml takes, and that its jobs run one checked commit with one engine.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const measure = readFileSync(new URL("../workflows/measure.yml", import.meta.url), "utf8");
const script = measure.split("        run: |\n")[1].split(/\n\n/)[0].replace(/^ {10}/gm, "");
const passes = (inputs) => {
  const env = { PATH: process.env.PATH, FROM: "refs/heads/main", REF: "x", SCENARIO: "", SEEDS: "", ...inputs };
  return spawnSync("bash", ["-e", "-c", script], { env }).status === 0;
};
const STUDY = "docs/research/world-pressure-run.mjs";

test("a study is a research script by name, in 1 to 20 shards", () => {
  for (const SHARDS of ["", "1", "9", "10", "20"]) assert.ok(passes({ STUDY, SHARDS }), SHARDS);
  for (const SHARDS of ["0", "21", "100", "01", "2 ", "a", "1;true"]) assert.ok(!passes({ STUDY, SHARDS }), SHARDS);
  const bad = ["docs/research/x.mjs", "docs/research/../x-run.mjs", "docs/research/a/b-run.mjs", "scenarios/a-run.mjs"];
  for (const path of [...bad, `${STUDY};true`, `${STUDY}\nx`, "--eval=1-run.mjs"]) {
    assert.ok(!passes({ STUDY: path }), path);
  }
});

test("a study takes no scenario, and seeds as a measurement does", () => {
  assert.ok(!passes({ STUDY, SCENARIO: "all" }));
  assert.ok(passes({ STUDY, SEEDS: "101,102" }));
  assert.ok(!passes({ STUDY, SEEDS: "3 --out x" }));
  assert.ok(!passes({ STUDY, FROM: "refs/heads/other" }));
});

test("the shards run the commit that was checked, with the engine that was handed over", () => {
  const study = measure.split("\n  study:\n")[1].split("\n  # One artifact")[0];
  assert.match(study, /ref: \$\{\{ needs\.measure\.outputs\.sha \}\}\n/);
  assert.match(study, /sha256sum --check --strict/);
  assert.doesNotMatch(study, /\.\/dev |actions\/cache/);
  assert.equal(measure.match(/timeout-minutes:/g).length, 3, "one for each job");
});
