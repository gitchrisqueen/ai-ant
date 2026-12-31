// When the gate may take CI's scenario results, and above all when it may not.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, posix } from "node:path";
import { after, test } from "node:test";

import { PARTS } from "../../scenarios/parts.mjs";
import { decide } from "./behaviour-needed.mjs";
import { UNREADABLE, ciResult, notTheSame } from "./ci-result.mjs";

const temp = mkdtempSync(join(tmpdir(), "ai-ant-ci-result-test-"));
after(() => rmSync(temp, { recursive: true, force: true }));
const write = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

const SHA = "a".repeat(40);
const good = { id: 7, run_number: 3, head_sha: SHA, event: "pull_request", path: ".github/workflows/ci.yml" };
Object.assign(good, { status: "completed", conclusion: "success" });
const names = ["behaviour-changes", ...PARTS.map((_, i) => `behaviour-part (${i + 1})`), "behaviour"];
const allGood = names.map((name) => ({ name, status: "completed", conclusion: "success" }));
const toMain = [{ head: { sha: SHA }, base: { ref: "main" } }];

/** A stand-in for GitHub. `runs` may be a list of answers, one for each look. */
function github({ runs = [[good]], jobs = allGood, pulls = toMain, module = "m", download } = {}) {
  let clock = 0;
  let looks = 0;
  return {
    api(path) {
      const answer = () => ({ workflow_runs: runs[Math.min(looks++, runs.length - 1)] });
      if (path.startsWith("actions/workflows/ci.yml/runs?")) return answer();
      if (path.startsWith("commits/")) return pulls;
      return { jobs };
    },
    download: download ?? ((run, name, dir) => write(dir, "scenarios.json", JSON.stringify({ wasmSha256: module }))),
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    waited: () => clock,
  };
}
const ask = (from, stopped) => ciResult({ sha: SHA, wasm: "m", into: join(temp, "ci") }, stopped, from);
const whyNot = async (options) => (await ask(github(options))).why;

test("a green run of this head with the gate's module is taken, one results file for each part", async () => {
  const found = await ask(github());
  assert.equal(found.run, 7);
  assert.equal(found.reports.length, PARTS.length);
});

test("files that decide checks, or another tree, rule CI out", () => {
  const same = { gate: "t", head: "t" };
  assert.equal(notTheSame([{ path: "core/step.blood" }], same), null);
  const guards = [".github/workflows/ci.yml", "scenarios/lib.mjs", "scenarios/baseline.json", "arena/test/a.test.mjs"];
  for (const path of guards) {
    assert.match(notTheSame([{ path: "core/step.blood" }, { path }], same), /decides checks/, path);
  }
  assert.match(notTheSame([], { gate: "t", head: "u" }), /not the head's tree/);
});

test("only ci.yml's run for a pull request of exactly this head counts", async () => {
  for (const other of [{ head_sha: "b".repeat(40) }, { event: "push" }, { path: ".github/workflows/other.yml" }]) {
    assert.match(await whyNot({ runs: [[{ ...good, ...other }]] }), /no run for this head/, JSON.stringify(other));
  }
  assert.match(await whyNot({ runs: [[]] }), /no run for this head/);
});

test("the newest run decides, and it must have succeeded", async () => {
  for (const conclusion of ["failure", "cancelled", "skipped"]) {
    const newer = { ...good, id: 8, run_number: 4, conclusion };
    assert.match(await whyNot({ runs: [[good, newer]] }), new RegExp(`run 8: ended as ${conclusion}`));
  }
});

test("every behaviour job must be there and have succeeded", async () => {
  for (const name of names) {
    for (const conclusion of ["failure", "skipped"]) {
      const jobs = allGood.map((j) => (j.name === name ? { ...j, conclusion } : j));
      assert.ok((await whyNot({ jobs })).includes(`job ${name} is ${conclusion}`), name);
    }
    assert.match(await whyNot({ jobs: allGood.filter((j) => j.name !== name) }), /its behaviour jobs are/, name);
  }
  assert.match(await whyNot({ jobs: [] }), /jobs are missing/);
});

test("a head also proposed to another base is not taken", async () => {
  const other = { head: { sha: SHA }, base: { ref: "feat/below" } };
  for (const pulls of [[], [other], [...toMain, other]]) {
    assert.match(await whyNot({ pulls }), /not only proposed to main/);
  }
  // A pull request stacked on this branch holds the commit, but its head is another one.
  const above = { head: { sha: "b".repeat(40) }, base: { ref: "feat/x" } };
  assert.equal((await ask(github({ pulls: [...toMain, above] }))).run, 7);
});

test("results for another module than the gate's, or none, are not taken", async () => {
  assert.match(await whyNot({ module: "other" }), /not the module the gate built/);
  const gone = () => {
    throw new Error("artifact expired");
  };
  assert.match(await whyNot({ download: gone }), /cannot read CI's result: artifact expired/);
});

test("on GitHub, an unreadable CI result leaves a warning on the run's page, with none of the answer's text", async (t) => {
  const before = process.env.GITHUB_ACTIONS;
  t.after(() => (before === undefined ? delete process.env.GITHUB_ACTIONS : (process.env.GITHUB_ACTIONS = before)));
  const said = t.mock.method(console, "log", () => {});
  const lines = () => said.mock.calls.map((c) => c.arguments[0]);
  const refused = () => {
    throw new Error("HTTP 403\n::error::from outside");
  };
  delete process.env.GITHUB_ACTIONS;
  await whyNot({ download: refused });
  assert.deepEqual(lines(), []);
  process.env.GITHUB_ACTIONS = "true";
  await whyNot({ download: refused });
  assert.deepEqual(lines(), [`::warning title=Slow gate::${UNREADABLE}`]);
});

test("the gate waits for a running CI, and gives up after 25 minutes", async () => {
  const running = { ...good, status: "in_progress", conclusion: null };
  const soon = github({ runs: [[running], [running], [good]] });
  assert.equal((await ask(soon)).run, 7);
  assert.equal(soon.waited(), 40_000);
  const never = github({ runs: [[running]] });
  assert.match((await ask(never)).why, /run 7 did not finish in 25 minutes/);
  assert.equal(never.waited(), 25 * 60_000);
  assert.match((await ask(github({ runs: [[running]] }), () => true)).why, /told to stop/);
});

test("a scenario that imports an Arena file makes a change of that file run the scenarios", () => {
  const seen = new Set();
  const look = (path) => {
    if (seen.has(path)) return;
    seen.add(path);
    const code = readFileSync(path, "utf8");
    // Imports of either kind, and files named by a relative address.
    const named = /(?:\bfrom|\bimport\s*\(?|new URL\()\s*["'](\.{1,2}\/[^"']+\.(?:mjs|js|json))["']/g;
    for (const [, to] of code.matchAll(named)) {
      const next = posix.join(posix.dirname(path), to);
      if (!next.startsWith("build/")) look(next);
    }
  };
  for (const name of readdirSync("scenarios")) if (name.endsWith(".mjs")) look(`scenarios/${name}`);
  const arena = [...seen].filter((path) => path.startsWith("arena/")).sort();
  assert.ok(arena.includes("arena/scoring/rules.mjs"), "the walk follows imports of imports");
  for (const path of [...arena, "arena/package.json"]) assert.equal(decide([path]).run, true, path);
  for (const path of ["arena/cli.mjs", "arena/tune.mjs", "arena/entries/default-rules.json", "arena/league/lane.mjs"]) {
    assert.equal(decide([path]).run, false, path);
  }
});

// --- the gate itself, on a throwaway repository ---

const origin = join(temp, "origin.git");
const work = join(temp, "work");
const bin = join(temp, "bin");
const piped = { cwd: work, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] };
const git = (...args) => execFileSync("git", args, piped).trim();

function setUp() {
  execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", origin]);
  execFileSync("git", ["clone", "--quiet", origin, work], { stdio: "ignore" });
  git("config", "user.name", "test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  const gateFiles = readdirSync("tools/gate").filter((name) => !name.endsWith(".test.mjs"));
  const others = [".github/scripts/needs-read.mjs", ".github/scripts/run-tests.mjs", "scenarios/parts.mjs"];
  for (const path of [...gateFiles.map((name) => `tools/gate/${name}`), ...others]) {
    cpSync(path, join(work, path), { recursive: true });
  }
  const stubs = {
    dev: '#!/bin/sh\nmkdir -p build && echo module > build/ant.wasm\n',
    "web/build-site.mjs": `import { copyFileSync, mkdirSync } from "node:fs";
mkdirSync("build/site/simulation", { recursive: true });
copyFileSync("build/ant.wasm", "build/site/simulation/ant.wasm");
`,
    "arena/league/league.mjs": "export const sortPullRequest = () => ({ entry: null, problems: [] });\n",
    "web/app.test.mjs": "\n",
    "tools/release/prepare-site.mjs": "\n",
    "tools/release/check-site.mjs": "\n",
    "scenarios/run.mjs": "\n",
    "scenarios/check-baseline.mjs": "\n",
    "tools/gate/browser-check.mjs": "\n",
    "tools/gate/defaults-check.mjs": "\n",
    ".github/workflows/ci.yml": "name: ci\n",
    "core/step.blood": "// one\n",
    ".gitignore": "build/\n",
  };
  for (const [path, text] of Object.entries(stubs)) write(work, path, text);
  chmodSync(join(work, "dev"), 0o755);
  git("checkout", "--quiet", "-B", "main");
  git("add", ".");
  git("commit", "--quiet", "-m", "first");
  git("push", "--quiet", "origin", "main");
  write(
    bin,
    "gh",
    `#!/usr/bin/env node
const [, , what, path] = process.argv;
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const say = (value) => console.log(JSON.stringify(value));
const sha = process.env.FAKE_HEAD;
if (what === "label") say([{ name: "stop" }]);
else if (what === "issue") say([]);
else if (what === "pr") {
  say({ headRefOid: sha, isCrossRepository: false, baseRefName: "main", state: "OPEN", isDraft: false, body: "" });
}
else if (what === "api" && path.includes("/runs?")) {
  say({ workflow_runs: [{ ...${JSON.stringify(good)}, head_sha: sha }] });
}
else if (what === "api" && path.includes("/pulls")) say([{ head: { sha }, base: { ref: "main" } }]);
else if (what === "api") say({ jobs: ${JSON.stringify(allGood)} });
else if (what === "run") {
  const dir = process.argv[process.argv.indexOf("--dir") + 1];
  const part = Number(process.argv[process.argv.indexOf("--name") + 1].split("-").pop());
  const wasmSha256 = createHash("sha256").update("module\\n").digest("hex");
  const results = [{ name: "p" + part, pass: true }];
  const report = { verdict: "full run", quick: false, rulesVersion: 1, seeds: [101], wasmSha256, results };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(dir + "/scenarios.json", JSON.stringify(report));
}
`,
  );
  for (const name of ["docker", "google-chrome"]) write(bin, name, "#!/bin/sh\necho 1.0\n");
  for (const name of ["gh", "docker", "google-chrome"]) chmodSync(join(bin, name), 0o755);
}
setUp();

/** Runs the gate on a pull request that writes `files`, and gives what it printed. */
function gate(files) {
  git("checkout", "--quiet", "-B", "pr", "main");
  for (const [path, text] of Object.entries(files)) write(work, path, text);
  git("add", "-A");
  git("commit", "--quiet", "-m", "change");
  const head = git("rev-parse", "HEAD");
  git("push", "--quiet", "--force", "origin", "pr:refs/pull/1/head");
  git("checkout", "--quiet", "--force", "main");
  const env = { ...process.env, CHROME: "", FAKE_HEAD: head, PATH: `${bin}${delimiter}${process.env.PATH}` };
  // Set by the outer test run; it would change how the inner one reports.
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync("bash", ["tools/gate/verify-pr.sh", "1"], { cwd: work, encoding: "utf8", env });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return run.stdout;
}

test("the gate takes CI's results for an engine change, and says which run", () => {
  const out = gate({ "core/step.blood": "// two\n" });
  assert.match(out, /behaviour: taking the results of CI run 7/);
  assert.doesNotMatch(out, /== behaviour scenarios/);
  assert.match(out, /== behaviour baseline[^]*PASSED head/);
});

test("attack: a pull request that edits ci.yml or a scenario file never gets the shortcut", () => {
  // GitHub's stand-in answers all green, as it would for a workflow that the pull request made to pass.
  const edits = [".github/workflows/ci.yml", "scenarios/run.mjs", "scenarios/baseline.json", "scenarios/new.mjs"];
  for (const path of edits) {
    const out = gate({ [path]: "// changed\n" });
    assert.doesNotMatch(out, /taking the results of CI/, path);
    assert.ok(out.includes(`behaviour: running the scenarios here, because "${path}" is a file`), out);
    assert.match(out, /== behaviour scenarios[^]*PASSED head/, path);
  }
});
