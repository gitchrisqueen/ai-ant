// Pins how CI reuses the engine: one key, one build for the behaviour jobs, and no cache saved by a run of
// another ref's code.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const load = (name) => readFileSync(new URL(`../workflows/${name}.yml`, import.meta.url), "utf8");
const ci = load("ci");
const measure = load("measure");
/** The text of one job of ci.yml. */
const job = (name) => ci.split(`\n  ${name}:\n`)[1].split(/\n(?=  (?:#|\S))/)[0];

test("the key of the engine build is computed in one place, and is the same in both workflows", () => {
  // Only what the workflow itself sets, so that a workflow without the image name fails here.
  const keyIn = (workflow) => {
    const image = workflow.match(/^env:\n(?: {2}.*\n)*? {2}AI_ANT_IMAGE: (\S+)$/m)?.[1];
    const env = { PATH: process.env.PATH, RUNNER_OS: "Linux", ...(image && { AI_ANT_IMAGE: image }) };
    return execFileSync("bash", [".github/scripts/engine-key.sh", "."], { encoding: "utf8", env });
  };
  assert.match(keyIn(ci), /^engine-Linux-ai-ant-blood:[0-9.]+-[0-9a-f]{64}\n$/);
  assert.equal(keyIn(measure), keyIn(ci));
  for (const workflow of [ci, measure]) {
    assert.match(workflow, /bash \.github\/scripts\/engine-key\.sh /);
    assert.doesNotMatch(workflow, /key=engine-/);
    assert.doesNotMatch(workflow, /restore-keys:/);
  }
});

test("the key follows the engine's code, not the text files beside it", () => {
  const repo = mkdtempSync(join(tmpdir(), "ai-ant-key-"));
  try {
    const git = (...args) => execFileSync("git", ["-C", repo, ...args]);
    const keyWith = (path, text) => {
      mkdirSync(join(repo, "core/sub"), { recursive: true });
      writeFileSync(join(repo, path), text);
      git("add", "-A");
      const env = { ...process.env, RUNNER_OS: "Linux", AI_ANT_IMAGE: "image" };
      return execFileSync("bash", [".github/scripts/engine-key.sh", repo], { encoding: "utf8", env });
    };
    git("init", "-q");
    const first = keyWith("core/step.blood", "one");
    assert.equal(keyWith("core/README.md", "text"), first);
    assert.equal(keyWith("core/sub/NOTES.md", "text"), first);
    assert.notEqual(keyWith("core/sub/more.blood", "two"), first);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("the parts and the verdict build no engine of their own", () => {
  assert.doesNotMatch(job("behaviour-part"), /\.\/dev |actions\/toolchain/);
  for (const name of ["behaviour-part", "behaviour"]) assert.match(job(name), /name: engine\n {10}path: build\n/, name);
  assert.equal(job("behaviour-changes").match(/run: \.\/dev wasm/g).length, 1);
  // Only the base of the defaults check is built there, and only when the cache has no module for it.
  assert.doesNotMatch(job("behaviour"), /run: \.\/dev wasm/);
});

test("the verdict refuses an engine that changed on the way", () => {
  const verdict = job("behaviour");
  assert.match(verdict, /WASM: \$\{\{ needs\.behaviour-changes\.outputs\.wasm \}\}\n {8}run: echo "\$WASM {2}build\/ant\.wasm" \| sha256sum --check --strict\n/);
  assert.ok(verdict.indexOf("sha256sum --check") < verdict.indexOf("defaults-check.mjs"));
  const check = (WASM) => spawnSync("bash", ["-ec", 'echo "$WASM  package.json" | sha256sum --check --strict'], { cwd: "tools/release", env: { ...process.env, WASM } }).status;
  for (const WASM of ["", "0".repeat(64)]) assert.notEqual(check(WASM), 0, WASM);
});

test("a run of another ref's code saves no cache", () => {
  for (const workflow of [measure, load("gate")]) {
    assert.doesNotMatch(workflow, /actions\/cache(\/save)?@|save: /);
  }
});

test("a measurement builds the engine when the cache has none", () => {
  assert.match(measure, /if: steps\.engine\.outputs\.cache-hit != 'true'\n {8}run: \.\/dev wasm\n/);
  assert.ok(measure.indexOf("run: ./dev wasm") < measure.indexOf("node scenarios/run.mjs"));
});

test("a measurement takes a list of scenario names", () => {
  const script = measure.split("        run: |\n")[1].split(/\n\n/)[0].replace(/^ {10}/gm, "");
  const passes = (SCENARIO) =>
    spawnSync("bash", ["-e", "-c", script], { env: { PATH: process.env.PATH, FROM: "refs/heads/main", REF: "x", SCENARIO, SEEDS: "" } }).status === 0;
  for (const good of ["trail", "trail,dig-size", "all"]) assert.ok(passes(good), good);
  for (const bad of ["", "a,", ",a", "a,,b", "a, b", "a,--quick", "a;true", "a\nb"]) assert.ok(!passes(bad), JSON.stringify(bad));
});
