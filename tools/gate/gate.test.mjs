// The merge gate's scripts, above all their refusals.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";

import { compare } from "../../scenarios/check-baseline.mjs";
import { ALL_SCENARIOS } from "../../scenarios/scenarios.mjs";
import { changedFiles, decide } from "./behaviour-needed.mjs";
import { check, serve } from "./browser-check.mjs";
import { firstDifference, verdict } from "./defaults-check.mjs";

const temp = mkdtempSync(join(tmpdir(), "ai-ant-gate-test-"));
after(() => rmSync(temp, { recursive: true, force: true }));
const write = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

const baseline = JSON.parse(readFileSync("scenarios/baseline.json", "utf8"));
const report = (change = (results) => results) => ({
  verdict: "full run",
  results: change(Object.entries(baseline.scenarios).map(([name, want]) => ({ name, pass: want === "pass" }))),
});
const one = (name, result) => report((all) => all.map((r) => (r.name === name ? { ...r, ...result } : r)));

test("the baseline names every scenario", () => {
  assert.deepEqual(Object.keys(baseline.scenarios), ALL_SCENARIOS.map((s) => s.name));
});

test("the baseline blocks a failed, missing, broken or unlisted scenario", () => {
  assert.deepEqual(compare(report(), baseline), { problems: [], notices: [] });
  assert.match(compare(one("trail", { pass: false }), baseline).problems[0], /trail: failed/);
  assert.match(compare(report((all) => all.filter((r) => r.name !== "shock")), baseline).problems[0], /shock: no result/);
  assert.match(compare(one("growth", { pass: false, error: "boom" }), baseline).problems[0], /growth: error: boom/);
  assert.match(compare(one("inherit-selection", { error: "boom" }), baseline).problems[0], /error/);
  assert.match(compare(report((all) => [...all, { name: "new", pass: true }]), baseline).problems[0], /not in the baseline/);
  assert.match(compare({ ...report(), verdict: "smoke test, not a verdict" }, baseline).problems[0], /not a full run/);
  assert.match(compare(one("inherit-selection", { pass: true }), baseline).notices[0], /Raise it/);
});

test("the checker exits 1 without a results file", () => {
  const run = spawnSync(process.execPath, ["scenarios/check-baseline.mjs", join(temp, "none.json")], { encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /cannot read/);
});

test("behaviour runs for the engine, and for everything when the change cannot be listed", () => {
  assert.deepEqual(changedFiles("0".repeat(40), "HEAD"), null);
  assert.deepEqual(changedFiles("f".repeat(40), "HEAD"), null);
  assert.equal(decide(null).engine, true);
  for (const file of ["core/step.blood", "dev", "Dockerfile", "bench/Dockerfile"]) assert.equal(decide([file]).engine, true, file);
  assert.equal(decide(["arena/index.js"]).run, true);
  assert.equal(decide(["scenarios/lib.mjs"]).engine, false);
  assert.equal(decide(["web/app.js", "README.md"]).run, false);
});

const fakeEngine = (salt) => ({
  create({ seed }) {
    let tick = 0;
    return { step: (n) => (tick += n), input: () => true, hash: () => `${seed}:${tick}:${salt(seed, tick)}`, free: () => true };
  },
});

test("a changed default needs a higher version and a new reason", () => {
  const same = fakeEngine(() => 0);
  assert.equal(firstDifference(same, fakeEngine(() => 0)), null);
  const difference = firstDifference(same, fakeEngine((seed, tick) => (seed === 103 && tick > 1000 ? 1 : 0)));
  assert.equal(difference, "one colony, rules, seed 103, tick 1500");
  const before = { defaultsVersion: 1, reason: "first" };
  assert.equal(verdict(difference, before, before).ok, false);
  assert.equal(verdict(difference, before, { defaultsVersion: 2, reason: "first" }).ok, false);
  assert.equal(verdict(difference, before, { defaultsVersion: 2, reason: " " }).ok, false);
  assert.equal(verdict(difference, before, { defaultsVersion: 2, reason: "faster ants" }).ok, true);
  assert.equal(verdict(difference, before, before, true).ok, true);
});

// --- the browser check, against small stand-in sites ---

const hasChrome = spawnSync(process.env.CHROME || "google-chrome", ["--version"]).status === 0;
const skip = !hasChrome && !process.env.CI && "no Chrome on this machine";

const page = ({ standin = false, extra = "" } = {}) => `<!doctype html><link rel="icon" href="data:,">
<button id="btn-pause">Pause</button><script>
let tick = 0, paused = false;
setInterval(() => { if (!paused) tick++; }, 20);
document.getElementById("btn-pause").onclick = () => { paused = !paused; };
window.__AI_ANT__ = { getInfo: () => ({ isStandin: ${standin}, tick }) };
${extra}
</script>`;

async function problemsOf(name, simulation, expect = { commit: "abc1234" }) {
  const site = join(temp, name);
  write(site, "index.html", '<!doctype html><link rel="icon" href="data:,"><p>home</p>');
  write(site, "simulation/index.html", simulation);
  write(site, "simulation/version.json", '{"version":"dev","commit":"abc1234"}');
  const server = await serve(site);
  try {
    return (await check(server.url, expect)).join("\n");
  } finally {
    server.close();
  }
}

test("browser check: a good site passes", { skip }, async () => {
  assert.equal(await problemsOf("good", page()), "");
});

test("browser check: a page that throws", { skip }, async () => {
  assert.match(await problemsOf("throws", page({ extra: 'setTimeout(() => { throw new Error("broken"); }, 50);' })), /uncaught: Error: broken/);
});

test("browser check: the stand-in", { skip }, async () => {
  assert.match(await problemsOf("standin", page({ standin: true })), /stand-in/);
});

test("browser check: a missing file, a root path and the wrong build", { skip }, async () => {
  const found = await problemsOf("missing", page({ extra: 'fetch("./gone.json"); fetch("/version.json");' }), { commit: "fff0000" });
  assert.match(found, /request failed: 404 .*\/ai-ant\/simulation\/gone\.json/);
  assert.match(found, /request failed: 404 .*:\d+\/version\.json/);
  assert.match(found, /built from commit abc1234, expected fff0000/);
});

test("browser check: a clock that stands still", { skip }, async () => {
  assert.match(await problemsOf("still", page({ extra: "paused = true;" })), /tick count does not rise/);
});

// --- the gate itself, on a throwaway repository with a stand-in for gh ---

const origin = join(temp, "origin.git");
const work = join(temp, "work");
const bin = join(temp, "bin");
const git = (...args) => execFileSync("git", args, { cwd: work, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function setUp() {
  execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", origin]);
  execFileSync("git", ["clone", "--quiet", origin, work], { stdio: "ignore" });
  git("config", "user.name", "test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  for (const path of ["tools/gate", ".github/scripts/needs-read.mjs", "scenarios/host.mjs"]) {
    cpSync(path, join(work, path), { recursive: true });
  }
  write(work, "web/app.js", "// one\n");
  git("checkout", "--quiet", "-B", "main");
  git("add", ".");
  git("commit", "--quiet", "-m", "first");
  write(work, "web/app.js", "// two\n");
  git("commit", "--quiet", "-am", "second");
  git("push", "--quiet", "origin", "main");
  write(
    bin,
    "gh",
    `#!/usr/bin/env node
const env = process.env;
if (process.argv[2] === "issue") {
  if (env.FAKE_STOP === "unreadable") process.exit(1);
  console.log(env.FAKE_STOP || "[]");
} else console.log(env.FAKE_PR);
`,
  );
  chmodSync(join(bin, "gh"), 0o755);
}
setUp();

/** Makes a pull request head from main with `files`, or with `make`, and runs the gate on it. */
function gate({ files = {}, make, stop, fork = false, args = [] }) {
  git("checkout", "--quiet", "-B", "pr", "main");
  for (const [path, text] of Object.entries(files)) write(work, path, text);
  make?.();
  git("add", "-A");
  if (git("status", "--porcelain")) git("commit", "--quiet", "-m", "change");
  const head = git("rev-parse", "HEAD");
  git("push", "--quiet", "--force", "origin", "pr:refs/pull/1/head");
  git("checkout", "--quiet", "main");
  const run = spawnSync("bash", ["tools/gate/verify-pr.sh", "1", ...args], {
    cwd: work,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      FAKE_STOP: stop ?? "",
      FAKE_PR: JSON.stringify({ headRefOid: head, isCrossRepository: fork, baseRefName: "main", state: "OPEN" }),
    },
  });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  return run.stderr;
}

test("the gate refuses a mixed pull request, but lets a test travel with its code", () => {
  assert.match(gate({ files: { "web/app.js": "// three\n", "tools/gate/x.mjs": "\n" } }), /mixes product code/);
  assert.match(gate({ files: { "web/app.js": "// three\n", "scenarios/baseline.json": "{}\n" } }), /mixes product code/);
  // Passes the sorting and reaches the build, which this throwaway repository does not have.
  assert.doesNotMatch(gate({ files: { "web/app.js": "// three\n", "web/app.test.mjs": "\n" } }), /mixes/);
});

test("the gate refuses a fork and a branch behind main", () => {
  assert.match(gate({ files: { "web/app.js": "// three\n" }, fork: true }), /comes from a fork/);
  assert.match(gate({ make: () => git("reset", "--quiet", "--hard", "main~1") }), /does not hold the head of main/);
});

test("the gate refuses while stopped, or when the label cannot be read", () => {
  const files = { "web/app.js": "// three\n" };
  const stop = '[{"number":7}]';
  assert.match(gate({ files, stop }), /stopped by open issue #7/);
  assert.match(gate({ files, stop: "unreadable" }), /cannot read the "stop" label/);
  assert.match(gate({ files, stop, args: ["--recovery"] }), /not a pure revert/);
  const revert = () => git("revert", "--no-edit", "HEAD");
  assert.match(gate({ make: revert, stop }), /stopped by open issue #7/);
  assert.doesNotMatch(gate({ make: revert, stop, args: ["--recovery"] }), /stopped by/);
});
