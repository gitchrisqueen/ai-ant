// Pins what starts gate.yml and measure.yml, what their token may do, and that they run from main only.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const load = (name) => readFileSync(new URL(`../workflows/${name}.yml`, import.meta.url), "utf8");
const gate = load("gate");
const measure = load("measure");

/** The indented block under a top-level key, without comments. */
const block = (workflow, key) =>
  workflow
    .split(`\n${key}:\n`)[1]
    .split(/\n(?=\S)/)[0]
    .replace(/ *#.*$/gm, "")
    .trimEnd();
/** The script of the first step, which checks the ref and the inputs. */
const firstScript = (workflow) =>
  workflow
    .split("    steps:\n")[1]
    .split("        run: |\n")[1]
    .split(/\n\n/)[0]
    .replace(/^ {10}/gm, "");
const passes = (workflow, env) => spawnSync("bash", ["-e", "-c", firstScript(workflow)], { env: { PATH: process.env.PATH, ...env } }).status === 0;

test("both start by hand only", () => {
  for (const workflow of [gate, measure]) {
    assert.deepEqual(block(workflow, "on").match(/^ {2}\S.*$/gm), ["  workflow_dispatch:"]);
  }
});

test("their tokens only read", () => {
  assert.equal(block(gate, "permissions"), "  contents: read\n  pull-requests: read\n  issues: read");
  assert.equal(block(measure, "permissions"), "  contents: read");
  for (const workflow of [gate, measure]) {
    assert.equal(workflow.match(/permissions:/g).length, 1, "a job may not widen them");
    assert.equal(workflow.match(/persist-credentials: false/g).length, workflow.match(/actions\/checkout@/g).length);
    assert.doesNotMatch(workflow, /secrets\./);
  }
  assert.equal(gate.match(/github\.token/g).length, 1);
  assert.doesNotMatch(measure, /github\.token|GH_TOKEN/);
});

test("the gate takes a number, from main only", () => {
  const main = "refs/heads/main";
  assert.ok(passes(gate, { REF: main, PR: "87" }));
  assert.ok(!passes(gate, { REF: "refs/heads/other", PR: "87" }));
  for (const PR of ["", "0", "87 ", "8a", "87; true", "--recovery", "1\n2"]) assert.ok(!passes(gate, { REF: main, PR }), PR);
  assert.match(gate, /ref: main\n/);
  assert.match(gate, /tools\/gate\/verify-pr\.sh "\$PR"/);
});

test("a measurement takes plain inputs, from main only", () => {
  const good = { FROM: "refs/heads/main", REF: "feat/x", SCENARIO: "dig-size", SEEDS: "" };
  assert.ok(passes(measure, good));
  assert.ok(passes(measure, { ...good, SCENARIO: "all", SEEDS: "101,102" }));
  assert.ok(!passes(measure, { ...good, FROM: "refs/heads/feat/x" }));
  for (const bad of [{ REF: "-x" }, { REF: "refs/pull/1/head" }, { REF: "a b" }, { SCENARIO: "a, b" }, { SCENARIO: "--quick" }, { SEEDS: "1,x" }]) {
    assert.ok(!passes(measure, { ...good, ...bad }), JSON.stringify(bad));
  }
});

test("no expression is pasted into a script", () => {
  for (const workflow of [gate, measure]) {
    // A script is the text after `run:` and every deeper-indented line under it.
    for (const [script] of workflow.matchAll(/^( +)(?:- )?run:.*(?:\n(?:\1 .*|$))*/gm)) assert.ok(!script.includes("${{"), script);
  }
});
