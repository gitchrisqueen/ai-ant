// The merge gate's scripts, above all their refusals.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test } from "node:test";

import { compare } from "../../scenarios/check-baseline.mjs";
import { loadEngine } from "../../scenarios/host.mjs";
import { ALL_SCENARIOS, FULL_SEEDS } from "../../scenarios/scenarios.mjs";
import { bloodNote, changedFiles, decide } from "./behaviour-needed.mjs";
import { check, serve } from "./browser-check.mjs";
import { firstDifference, INPUTS, verdict, WORLDS } from "./defaults-check.mjs";
import { isPureRevert } from "./revert.mjs";
import { sortChanges } from "./verify-pr.mjs";

const temp = mkdtempSync(join(tmpdir(), "ai-ant-gate-test-"));
after(() => rmSync(temp, { recursive: true, force: true }));
const write = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

const baseline = JSON.parse(readFileSync("scenarios/baseline.json", "utf8"));
const report = (change = (results) => results) => ({
  verdict: "full run",
  seeds: [...FULL_SEEDS],
  wasmSha256: "abc",
  results: change(Object.entries(baseline.scenarios).map(([name, want]) => ({ name, pass: want === "pass" }))),
});
const one = (name, result) => report((all) => all.map((r) => (r.name === name ? { ...r, ...result } : r)));

test("the baseline names every scenario", () => {
  assert.deepEqual(Object.keys(baseline.scenarios), ALL_SCENARIOS.map((s) => s.name));
});

test("the baseline blocks a failed, missing, broken or unlisted scenario", () => {
  assert.deepEqual(compare(report(), baseline, "abc"), { problems: [], notices: [] });
  assert.match(compare(one("trail", { pass: false }), baseline, "abc").problems[0], /trail: failed/);
  assert.match(compare(report((all) => all.filter((r) => r.name !== "shock")), baseline, "abc").problems[0], /shock: no result/);
  assert.match(compare(one("growth", { pass: false, error: "boom" }), baseline, "abc").problems[0], /growth: error: boom/);
  // No scenario is a known failure now, so one is marked as such here.
  const known = { scenarios: { ...baseline.scenarios, shock: "known-failure" } };
  assert.deepEqual(compare(one("shock", { pass: false }), known, "abc"), { problems: [], notices: [] });
  assert.match(compare(one("shock", { error: "boom" }), known, "abc").problems[0], /error/);
  assert.match(compare(report((all) => [...all, { name: "new", pass: true }]), baseline, "abc").problems[0], /not in the baseline/);
  assert.match(compare({ ...report(), verdict: "smoke test, not a verdict" }, baseline, "abc").problems[0], /not a full run/);
  assert.match(compare(one("shock", { pass: true }), known, "abc").notices[0], /Raise it/);
  assert.match(compare(report(), baseline, "def").problems[0], /another engine module/);
  assert.match(compare({ ...report(), seeds: [101] }, baseline, "abc").problems[0], /not a full run/);
});

test("the checker exits 1 without a results file", () => {
  const run = spawnSync(process.execPath, ["scenarios/check-baseline.mjs", join(temp, "none.json")], { encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /left no complete results/);
});

test("the checker refuses results of an older module", () => {
  write(temp, "old.json", JSON.stringify(report()));
  write(temp, "new.wasm", "module");
  const check = () => spawnSync(process.execPath, ["scenarios/check-baseline.mjs", join(temp, "old.json"), "scenarios/baseline.json", join(temp, "new.wasm")], { encoding: "utf8" });
  assert.match(check().stdout, /another engine module/);
  write(temp, "old.json", JSON.stringify({ ...report(), wasmSha256: createHash("sha256").update("module").digest("hex") }));
  assert.equal(check().status, 0, check().stdout);
});

const runsAll = { run: true, engine: true, tools: true };
const flags = (files) => {
  const { run, engine, tools } = decide(files);
  return { run, engine, tools };
};

test("the engine, and what builds or checks it, makes everything run", () => {
  const files = ["core/step.blood", "dev", "Dockerfile", "bench/Dockerfile", ".github/actions/toolchain/action.yml"];
  for (const file of [...files, ".github/workflows/ci.yml", ".github/scripts/check-blood-lint.mjs"]) {
    assert.deepEqual(flags([file]), runsAll, file);
  }
});

test("the scenarios and the Arena run the behaviour scenarios and the tool tests, not the Blood checks", () => {
  for (const file of ["scenarios/lib.mjs", "arena/index.js"]) {
    assert.deepEqual(flags(["README.md", file]), { run: true, engine: false, tools: true }, file);
  }
});

test("a file that a tool test reads runs the tool tests", () => {
  const read = ["tools/gate/revert.mjs", ".github/dependabot.yml", ".claude/skills/release/SKILL.md", "web/build-site.mjs"];
  for (const file of [...read, "LICENSE", "THIRD-PARTY-NOTICES.md"]) {
    assert.deepEqual(flags([file]), { run: false, engine: false, tools: true }, file);
  }
});

test("a page or a document change runs none of the three", () => {
  const files = ["web/app.js", "web/home/index.html", "README.md", "docs/design.md", ".claude/skills/blood-lang/SKILL.md"];
  assert.deepEqual(flags(files), { run: false, engine: false, tools: false });
});

test("everything runs on a push, and when the change cannot be listed", () => {
  assert.equal(changedFiles("0".repeat(40), "HEAD"), null);
  assert.equal(changedFiles("f".repeat(40), "HEAD"), null);
  assert.deepEqual(flags(null), runsAll);
  const cli = (base, event) =>
    spawnSync(process.execPath, ["tools/gate/behaviour-needed.mjs", base, "HEAD"], {
      encoding: "utf8",
      env: { ...process.env, GITHUB_EVENT_NAME: event, GITHUB_STEP_SUMMARY: "" },
    });
  const unreadable = cli("f".repeat(40), "pull_request");
  assert.equal(unreadable.stdout, "run=true\nengine=true\ntools=true\n", unreadable.stderr);
  assert.match(unreadable.stderr, /cannot list/);
  // Nothing differs between HEAD and HEAD: only the push makes it run.
  assert.equal(cli("HEAD", "push").stdout, "run=true\nengine=true\ntools=true\n");
  assert.equal(cli("HEAD", "pull_request").stdout, "run=false\nengine=false\ntools=false\n");
});

test("the note for the job blood names what it skips", () => {
  assert.match(bloodNote(decide(["web/app.js"])), /^Skipped: Blood check.*tests under tools\//);
  assert.doesNotMatch(bloodNote(decide(["tools/gate/revert.mjs"])), /tests under/);
  assert.match(bloodNote(decide(["core/step.blood"])), /^Nothing skipped/);
});

test("the job blood never puts its checks of every change behind a condition", () => {
  const steps = readFileSync(".github/workflows/ci.yml", "utf8").split("\n  behaviour")[0].split(/\n(?=      - )/);
  const always = ["Relative links", "Markdown lint", "Workflow files", "Secret scan"];
  for (const name of always) {
    const step = steps.find((text) => text.includes(`name: ${name}`));
    assert.ok(step, name);
    assert.doesNotMatch(step, /^\s+if:/m, name);
  }
});

// The job `blood` leaves determinism to the job `behaviour`, so the baseline must keep requiring it.
test("the baseline requires determinism", () => {
  assert.equal(baseline.scenarios.determinism, "pass");

test("league data runs no behaviour scenario", () => {
  assert.equal(decide(["arena/league/entries/octo/a-colony.json", "arena/league/standings.json"]).run, false);
  assert.equal(decide(["arena/league/league.mjs"]).run, true);
});
});

test("CI fails the defaults step when the base cannot be read", () => {
  const yml = readFileSync(".github/workflows/ci.yml", "utf8");
  const script = yml.split("- name: Defaults unchanged")[1].split("run: |\n")[1].split("\n      - name:")[0];
  const run = spawnSync("bash", ["-ec", script], { encoding: "utf8", env: { ...process.env, BASE: "f".repeat(40) } });
  assert.equal(run.status, 1, run.stdout + run.stderr);
});

test("CI accepts only the scenario runner's documented exit statuses", () => {
  const yml = readFileSync(".github/workflows/ci.yml", "utf8");
  const script = yml.split("- name: All behaviour scenarios, 10 seeds")[1].split("run: |\n")[1].split("\n      - name:")[0];
  const fake = join(temp, "fake-node");
  write(fake, "node", '#!/bin/sh\n[ "$1" = scenarios/run.mjs ] && exit "$FAKE_EXIT"\nexit 0\n');
  chmodSync(join(fake, "node"), 0o755);
  const status = (exit) =>
    spawnSync("bash", ["-ec", script], { cwd: fake, env: { ...process.env, PATH: `${fake}${delimiter}${process.env.PATH}`, FAKE_EXIT: String(exit) } }).status;
  assert.equal(status(0), 0);
  assert.equal(status(1), 0);
  for (const exit of [2, 3, 134]) assert.equal(status(exit), 1, `exit ${exit}`);
});

test("behaviour passes only when every job it needs did its work", () => {
  const yml = readFileSync(".github/workflows/ci.yml", "utf8");
  const script = yml.split("- name: Every needed job succeeded")[1].split("run: |\n")[1].split("\n      # actions/checkout")[0];
  const status = (RUN, CHANGES, PARTS) => spawnSync("bash", ["-ec", script], { env: { ...process.env, RUN, CHANGES, PARTS } }).status;
  assert.equal(status("true", "success", "success"), 0);
  assert.equal(status("false", "success", "skipped"), 0);
  for (const parts of ["skipped", "failure", "cancelled", ""]) assert.equal(status("true", "success", parts), 1, parts);
  for (const parts of ["failure", "cancelled", "success"]) assert.equal(status("false", "success", parts), 1, parts);
  for (const changes of ["failure", "cancelled", "skipped"]) assert.equal(status("", changes, "skipped"), 1, changes);
  // No answer from the decision script is not a "no".
  assert.equal(status("", "success", "skipped"), 1);
  assert.match(yml, /^    needs: \[behaviour-changes, behaviour-part\]\n    if: always\(\)$/m);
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
  // A version change needs a new reason even when the hashes are equal, and spaces do not make one.
  assert.equal(verdict(null, before, { defaultsVersion: 2, reason: " first\n " }).ok, false);
  assert.equal(verdict(null, before, { defaultsVersion: 2, reason: "" }).ok, false);
  assert.match(verdict(null, before, { defaultsVersion: 2, reason: "tidier" }).message, /version 1 to 2: tidier/);
});

test("an engine that rejects an input fails the defaults check", () => {
  const rejects = { create: (options) => ({ ...fakeEngine(() => 0).create(options), input: () => false }) };
  assert.throws(() => firstDifference(fakeEngine(() => 0), rejects), /rejected input/);
});

test("a version bump does not hide an input rejected in a later world", () => {
  const changed = fakeEngine(() => 1);
  const later = {
    create: (options) => ({ ...changed.create(options), input: () => options.colonies !== 2 }),
  };
  assert.throws(() => firstDifference(fakeEngine(() => 0), later), /rejected input/);
});

test("the built engine accepts every input the defaults check feeds it", async () => {
  const engine = await loadEngine(readFileSync("build/ant.wasm"));
  for (const { options } of WORLDS) {
    const world = engine.create({ ...options, seed: 101 });
    for (const [, ...input] of INPUTS) assert.ok(world.input(...input), input.join());
    world.free();
  }
});

// --- the browser check, against small stand-in sites ---

const hasChrome = spawnSync(process.env.CHROME || "google-chrome", ["--version"]).status === 0;
const skip = !hasChrome && !process.env.CI && "no Chrome on this machine";

// (module (func (export "ant_step") (param i32) (result i32) local.get 0))
const WASM = Buffer.from("0061736d0100000001060160017f017f03020100070c0108616e745f7374657000000a0601040020000b", "hex");
const HOME = '<!doctype html><link rel="icon" href="data:,"><p>home</p><script>document.documentElement.dataset.ready = "yes";</script>';

const page = ({ standin = false, extra = "", engine = true, style = "", paint = true } = {}) => `<!doctype html><link rel="icon" href="data:,">
<style>${style}</style><canvas id="colony-canvas" width="200" height="100"></canvas>
<button id="btn-pause">Pause</button><script>
const pen = document.getElementById("colony-canvas").getContext("2d");
pen.fillStyle = "#963"; pen.fillRect(0, 0, 200, 100);
${paint ? 'pen.fillStyle = "#222"; pen.fillRect(50, 25, 40, 30);' : ""}
let tick = 0, paused = false, step = (n) => n;
${engine ? 'fetch("./s.wasm").then((r) => r.arrayBuffer()).then((b) => { step = new WebAssembly.Instance(new WebAssembly.Module(b)).exports.ant_step; });' : ""}
setInterval(() => { if (!paused) tick += step(1); }, 20);
document.getElementById("btn-pause").onclick = () => { paused = !paused; };
window.__AI_ANT__ = { getInfo: () => ({ isStandin: ${standin}, tick }) };
${extra}
</script>`;

async function problemsOf(name, simulation, expect = { commit: "abc1234" }, { home = HOME, deadline } = {}) {
  const site = join(temp, name);
  write(site, "index.html", home);
  write(site, "simulation/s.wasm", WASM);
  write(site, "simulation/index.html", simulation);
  write(site, "simulation/version.json", '{"version":"dev","commit":"abc1234"}');
  const server = await serve(site);
  try {
    return (await check(server.url, expect, deadline)).join("\n");
  } finally {
    server.close();
  }
}

test("browser check: a good site passes", { skip }, async () => {
  assert.equal(await problemsOf("good", page()), "");
});

// Independent cases that mostly wait, run a few at a time. Each is its own subtest, so a failure names its case.
const AT_ONCE = 4;
const together = async (t, cases) => {
  await Promise.all(Object.entries(cases).map(([name, run]) => t.test(name, run)));
};

test("browser check: a colony that nobody can see", { skip, concurrency: AT_ONCE }, async (t) => {
  const hidden = {
    visibility: "#colony-canvas { visibility: hidden; }",
    opacity: "#colony-canvas { opacity: 0; }",
    display: "#colony-canvas { display: none; }",
    size: "#colony-canvas { width: 0; height: 0; }",
    outside: "#colony-canvas { position: fixed; left: -900px; }",
  };
  const framed = "#colony-canvas { border: 10px solid #000; padding: 5px; background: #fff; }";
  const scaled = (by) => framed.replace("}", `transform: scale(${by}); transform-origin: 0 0; }`);
  const covered = page({ style: "body::after { content: ''; position: fixed; inset: 0; background: #fff; }" });
  const flat = /colony canvas is one flat colour/;
  const unseen = Object.entries(hidden).map(([name, style]) => [
    name,
    async () => assert.match(await problemsOf(`unseen-${name}`, page({ style })), /colony canvas is not visible/, name),
  ]);
  await together(t, {
    ...Object.fromEntries(unseen),
    flat: async () => assert.match(await problemsOf("flat", page({ paint: false })), flat),
    framed: async () => assert.match(await problemsOf("framed", page({ paint: false, style: framed })), flat),
    "framed-good": async () => assert.equal(await problemsOf("framed-good", page({ style: framed })), ""),
    small: async () => assert.equal(await problemsOf("small", page({ style: scaled(0.3) })), ""),
    large: async () => assert.match(await problemsOf("large", page({ paint: false, style: scaled(2) })), flat),
    covered: async () => assert.match(await problemsOf("covered", covered), flat),
  });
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

test("browser check: a page that only claims to run the engine", { skip }, async () => {
  assert.match(await problemsOf("claims", page({ engine: false })), /no WebAssembly engine was seen/);
});

test("browser check: a shorter or longer commit is another build", { skip }, async () => {
  assert.match(await problemsOf("short", page(), { commit: "abc12345" }), /built from commit abc1234, expected abc12345/);
});

test("browser check: a home page that never gets ready, and a page that hangs", { skip, concurrency: AT_ONCE }, async (t) => {
  const hung = page({ extra: "setTimeout(() => { for (;;); }, 200);" });
  const unready = '<!doctype html><link rel="icon" href="data:,">';
  await together(t, {
    hangs: async () => assert.match(await problemsOf("hangs", hung, undefined, { deadline: 8000 }), /did not finish within 8 s/),
    unready: async () =>
      assert.match(await problemsOf("unready", page(), undefined, { home: unready, deadline: 8000 }), /did not finish within|never said it was ready/),
  });
});

test("browser check: a clock that stands still", { skip }, async () => {
  assert.match(await problemsOf("still", page({ extra: "paused = true;" })), /tick count does not rise/);
});

test("browser check: cleanup does not wait for ever on a pipe that stays open", async () => {
  // The helper leaves the process group and keeps Chrome's stderr open.
  write(temp, "stuck-chrome", "#!/bin/sh\nsetsid sleep 25 &\nsleep 1\nexit 1\n");
  chmodSync(join(temp, "stuck-chrome"), 0o755);
  const before = process.env.CHROME;
  process.env.CHROME = join(temp, "stuck-chrome");
  const started = Date.now();
  try {
    await assert.rejects(check("http://127.0.0.1:9/", { commit: "abc1234" }), /Chrome stopped/);
  } finally {
    if (before === undefined) delete process.env.CHROME;
    else process.env.CHROME = before;
  }
  assert.ok(Date.now() - started < 4000, `took ${Date.now() - started} ms`);
});

// --- the gate itself, on a throwaway repository with a stand-in for gh ---

const origin = join(temp, "origin.git");
const work = join(temp, "work");
const bin = join(temp, "bin");
const git = (...args) => execFileSync("git", args, { cwd: work, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// Variables a developer may have set, which no step of the gate may see.
const HIDDEN = ["SOME_API_KEY", "FAKE_SECRET_TOKEN", "DOCKER_PASSWORD", "DOCKER_AUTH_CONFIG"];

// Small stand-ins for the steps of the gate, so that a whole run fits in a test. The marks in web/app.js
// make a step misbehave.
const STUBS = {
  dev: `#!/usr/bin/env bash
set -e
echo "dev $1 store=$AI_ANT_BLOOD_STORE"
if [ "$AI_ANT_BLOOD_STORE" != off ]; then mkdir -p build/blood-cache; fi
if [ -e build/blood-cache ]; then echo "dev $1 found a kept store"; fi
mkdir -p build && echo module > build/ant.wasm
if grep -q RESTORE web/app.js; then git show main:web/app.js > web/app.js; fi
if grep -q STAGE web/app.js; then git show main:web/app.js > web/app.js; git add web/app.js; fi
if grep -q HIDE web/app.js; then git update-index --assume-unchanged web/app.js; echo "// two" > web/app.js; fi
if grep -q COMMIT web/app.js; then git -c user.name=x -c user.email=x@example.invalid commit --quiet --allow-empty -m moved; fi
if grep -q SLEEP web/app.js; then exec sleep 60; fi
if grep -q LOCK web/app.js; then mkdir -p build/locked/in && chmod 555 build/locked; fi
if grep -q TAMPER web/app.js; then echo "// planted" >> web/build-site.mjs; fi
if grep -q MOVE web/app.js; then git push --quiet origin HEAD~0:refs/heads/moved && git push --quiet --force origin refs/remotes/origin/later:refs/heads/main; fi
`,
  "web/build-site.mjs": `import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
const secret = ${JSON.stringify(["GH_TOKEN", "GITHUB_TOKEN", ...HIDDEN])}.find((name) => process.env[name]);
if (secret) { console.error(secret + " reached a step"); process.exit(1); }
if (process.env.DOCKER_HOST !== "unix:///stand-in.sock") process.exit(1);
mkdirSync("build/site/simulation", { recursive: true });
writeFileSync("build/site/index.html", "home");
const other = /OTHERWASM/.test(readFileSync("web/app.js", "utf8"));
writeFileSync("build/site/simulation/ant.wasm", other ? "another" : readFileSync(process.env.AI_ANT_WASM || "build/ant.wasm"));
if (existsSync("web/extra.js")) writeFileSync("build/site/extra.js", "");
`,
  "web/app.test.mjs": `import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
test("app", () => assert.doesNotMatch(readFileSync("web/app.js", "utf8"), /BROKEN/));
`,
  "tools/release/prepare-site.mjs": `import { readFileSync, writeFileSync } from "node:fs";
if (/SWAPWASM/.test(readFileSync("web/app.js", "utf8"))) {
  for (const path of ["build/ant.wasm", "build/site/simulation/ant.wasm"]) writeFileSync(path, "swapped");
}
`,
  "tools/release/check-site.mjs": `import { listProblems } from "./list.mjs";
const found = listProblems("build/site");
console.log(found.join("\\n"));
process.exit(found.length ? 1 : 0);
`,
  "tools/release/published.txt": "index.html\nsimulation/ant.wasm\n",
  "scenarios/run.mjs": `import { existsSync, readFileSync } from "node:fs";
process.exit(existsSync("arena/exit.txt") ? Number(readFileSync("arena/exit.txt", "utf8")) : 0);
`,
  "scenarios/check-baseline.mjs": "\n",
  "tools/gate/browser-check.mjs": "\n",
  "tools/gate/defaults-check.mjs": "\n",
  ".gitignore": "build/\n",
  "core/defaults.json": '{ "defaultsVersion": 1 }\n',
  "arena/loader.mjs": `import { existsSync, readFileSync } from "node:fs";
import { sha256Hex } from "./index.js";
import { loadEngine } from "./test/fake_module.mjs";
export async function loadArenaEngine() {
  const entry = new URL("./league/entries/octo/a-colony.json", import.meta.url);
  if (existsSync(entry) && readFileSync(entry, "utf8").includes("FAILPLAY")) throw new Error("the matches failed");
  const sha256 = sha256Hex("stand-in");
  return { module: { ...(await loadEngine()), sha256 }, sha256 };
}
`,
};

function setUp() {
  execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", origin]);
  execFileSync("git", ["clone", "--quiet", origin, work], { stdio: "ignore" });
  git("config", "user.name", "test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  const real = ["verify-pr.sh", "verify-pr.mjs", "lost-changes.mjs", "behaviour-needed.mjs", "revert.mjs"].map((name) => `tools/gate/${name}`);
  const arena = ["league/league.mjs", "league/worker.mjs", "cli.mjs", "worker.mjs", "index.js", "loader.mjs", "options.js", "setup.js",
    "package.json", "test/fake_module.mjs", "entries/default-rules.json"];
  // The match the league plays is the Arena page's own.
  const page = ["rounds", "worlds", "match", "route"].map((name) => `web/arena-${name}.js`);
  const league = [...arena.map((name) => `arena/${name}`), ...page, "web/engine.js", "web/standin.js"];
  for (const path of [...real, ...league, ".github/scripts/needs-read.mjs", ".github/scripts/run-tests.mjs", "scenarios/host.mjs"]) {
    cpSync(path, join(work, path), { recursive: true });
  }
  cpSync("tools/release/check-site.mjs", join(work, "tools/release/list.mjs"));
  for (const [path, text] of Object.entries(STUBS)) write(work, path, text);
  chmodSync(join(work, "dev"), 0o755);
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
if (process.argv[2] === "auth") {
  process.exit(env.FAKE_LOGIN === "none" ? 1 : 0);
} else if (process.argv[2] === "label") {
  console.log(env.FAKE_LABELS || '[{"name":"stop"}]');
} else if (process.argv[2] === "issue") {
  if (env.FAKE_STOP === "unreadable") process.exit(1);
  console.log(env.FAKE_STOP || "[]");
} else {
  const fs = require("node:fs");
  const later = fs.existsSync(env.FAKE_SEEN);
  fs.writeFileSync(env.FAKE_SEEN, "");
  console.log((later && env.FAKE_LATER) || env.FAKE_PR);
}
`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  for (const name of ["docker", "google-chrome"]) {
    write(bin, name, "#!/bin/sh\necho 1.0\n");
    chmodSync(join(bin, name), 0o755);
  }
}
setUp();

/** Makes a pull request head from main with `files`, or with `make`. Gives the environment the gate runs in. */
function propose({ files = {}, make, stop, fork = false, pr = {}, later, extra = {} }) {
  git("checkout", "--quiet", "-B", "pr", "main");
  for (const [path, text] of Object.entries(files)) write(work, path, text);
  make?.();
  git("add", "-A", "-f");
  if (git("status", "--porcelain")) git("commit", "--quiet", "-m", "change");
  const head = git("rev-parse", "HEAD");
  git("push", "--quiet", "--force", "origin", "pr:refs/pull/1/head");
  git("checkout", "--quiet", "--force", "main");
  git("clean", "-qfdx");
  const answer = { headRefOid: head, isCrossRepository: fork, baseRefName: "main", state: "OPEN", isDraft: false, body: "", ...pr };
  rmSync(join(temp, "gh-seen"), { force: true });
  const env = {
    ...process.env,
    CHROME: "",
    ...Object.fromEntries(HIDDEN.map((name) => [name, "x"])),
    DOCKER_HOST: "unix:///stand-in.sock",
    ...extra,
    FAKE_SEEN: join(temp, "gh-seen"),
    FAKE_LATER: later ? JSON.stringify({ ...answer, ...later }) : "",
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    GH_TOKEN: "not-for-steps",
    FAKE_STOP: stop ?? "",
    FAKE_PR: JSON.stringify(answer),
  };
  // Set by the outer test run; it would change how the inner one reports.
  delete env.NODE_TEST_CONTEXT;
  return env;
}

/** Runs the gate on that pull request, and gives what it printed. */
function gate({ args = [], passes = false, ...change }) {
  const env = propose(change);
  const run = spawnSync("bash", ["tools/gate/verify-pr.sh", "1", ...args], { cwd: work, encoding: "utf8", env });
  assert.equal(run.status, passes ? 0 : 1, run.stdout + run.stderr);
  return passes ? run.stdout : run.stderr;
}

test("the gate passes a harmless change and names head and base", () => {
  const out = gate({ files: { "web/app.js": "// three\n", "web/new.test.mjs": "\n" }, passes: true });
  assert.match(out, new RegExp(`PASSED head [0-9a-f]{40} base ${git("rev-parse", "main")}`));
});

test("the gate refuses a mixed pull request", () => {
  assert.match(gate({ files: { "web/app.js": "// three\n", "tools/gate/x.mjs": "\n" } }), /mixes product code/);
  assert.match(gate({ files: { "web/app.js": "// three\n", "scenarios/baseline.json": "{}\n" } }), /mixes product code/);
});

const ENTRY = "arena/league/entries/octo/a-colony.json";
const ENTRY_TEXT = JSON.stringify({ format: 1, name: "a", author: "octo", brain: 0, settings: { 5: 0.4 } });

test("the gate refuses a new Arena entry mixed with any other file, as CI does", () => {
  for (const other of ["README.md", "docs/a.md", "web/app.js"]) {
    const out = gate({ files: { [ENTRY]: ENTRY_TEXT, [other]: "// three\n" } });
    assert.match(out, /REFUSED: An Arena pull request changes exactly one file/, other);
  }
  gate({ files: { [ENTRY]: ENTRY_TEXT }, passes: true });
});

test("the gate plays the matches of a new entry, and passes only after they ran", () => {
  const out = gate({ files: { [ENTRY]: ENTRY_TEXT }, passes: true });
  const played = out.indexOf("### Arena: octo/a-colony");
  assert.ok(played > 0 && out.includes("3 matches: seeds 101, 202, 303"), out);
  assert.ok(out.indexOf("PASSED head") > played, out);

  const failed = gate({ files: { [ENTRY]: JSON.stringify({ ...JSON.parse(ENTRY_TEXT), notes: "FAILPLAY" }) } });
  assert.match(failed, /REFUSED: failed: matches of the new entry octo\/a-colony/);
});

/** The script of one step of ci.yml. */
function ciStep(name) {
  const yml = readFileSync(".github/workflows/ci.yml", "utf8");
  return yml.split(`- name: ${name}\n`)[1].split("run: |\n")[1].split(/\n {6}- |\n {2}(?=[a-z])/)[0];
}

test("CI takes the lane and behaviour scripts from the base commit, not from the pull request", () => {
  const root = mkdtempSync(join(temp, "base-"));
  const run = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: root, encoding: "utf8" }).trim();
  const commit = () => (run("add", "-A"), run("commit", "-q", "--allow-empty", "-m", "c"), run("rev-parse", "HEAD"));
  run("init", "-q");
  const without = commit();
  const scripts = ["league/league.mjs", "cli.mjs", "index.js", "loader.mjs", "options.js", "setup.js", "package.json"].map((name) => `arena/${name}`);
  for (const path of [...scripts, "tools/gate/behaviour-needed.mjs"]) cpSync(path, join(root, path));
  const base = commit();
  const decide = (from) => {
    const at = (name) => join(temp, name);
    const both = ["Arena lane", "Did the engine, the scenarios or the Arena change?"].map((name, i) => {
      rmSync(at(`out${i}`), { force: true });
      writeFileSync(at(`out${i}`), "");
      const env = { ...process.env, BASE: from, HEAD: run("rev-parse", "HEAD"), RUNNER_TEMP: temp, GITHUB_OUTPUT: at(`out${i}`) };
      delete env.GITHUB_STEP_SUMMARY;
      const done = spawnSync("bash", ["-ec", ciStep(name)], { cwd: root, encoding: "utf8", env });
      assert.equal(done.status, 0, done.stdout + done.stderr);
      return readFileSync(at(`out${i}`), "utf8");
    });
    return { lane: both[0], behaviour: both[1] };
  };

  write(root, ENTRY, ENTRY_TEXT);
  commit();
  assert.equal(decide(base).lane, "entry=octo/a-colony\n");

  // A pull request that rewrites both scripts to let itself through.
  run("rm", "-q", ENTRY);
  write(root, "arena/league/league.mjs", 'import { appendFileSync } from "node:fs";\nappendFileSync(process.env.GITHUB_OUTPUT, "entry=octo/a-colony\\n");\n');
  write(root, "tools/gate/behaviour-needed.mjs", 'console.log("run=false\\nengine=false");\n');
  write(root, "core/a.blood", "x\n");
  commit();
  assert.deepEqual(decide(base), { lane: "entry=\n", behaviour: "run=true\nengine=true\ntools=true\n" });
  // A base without the scripts: the full checks.
  assert.deepEqual(decide(without), { lane: "", behaviour: "run=true\nengine=true\n" });
});

test("files that steer agents are read, never judged here or mixed with product code", () => {
  for (const path of ["AGENTS.md", "scenarios/CLAUDE.md", ".claude/skills/release/SKILL.md"]) {
    const change = { path, status: "M" };
    assert.throws(() => sortChanges([{ path: "core/a.blood" }, change]), /mixes product code/, path);
    assert.deepEqual(sortChanges([change]), { checks: [change], overlay: [] }, path);
  }
});

test("letter case does not hide a guarded file, or put one file over another", () => {
  for (const path of [".GitHub/scripts/run-tests.mjs", "Tools/gate/x.mjs", "Scenarios/baseline.json", "web/New.TEST.mjs"]) {
    assert.equal(sortChanges([{ path, status: "A" }]).overlay.length, 0, path);
  }
  assert.throws(() => sortChanges([{ path: "Build/ant.wasm", status: "A" }]), /tracked file under build/);
  assert.throws(() => sortChanges([{ path: "web/App.js", status: "A" }], false, ["web/app.js"]), /only in letter case/);
  sortChanges([{ path: "web/app.js", status: "M" }], false, ["web/app.js"]);
});

test("the gate names a missing program before it builds anything", () => {
  const files = { "web/app.js": "// three\n" };
  assert.match(gate({ files, extra: { CHROME: "/nonexistent" } }), /needs Chrome \(set CHROME to its path\): \/nonexistent/);
  assert.match(gate({ files, extra: { FAKE_LOGIN: "none" } }), /needs a gh login/);
});

test("a git that cannot do the revert check is an error, not a no", () => {
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const old = join(temp, "old-git");
  write(old, "git", `#!/bin/sh\nif [ "$1" = merge-tree ]; then exit 129; fi\nexec "${real}" "$@"\n`);
  chmodSync(join(old, "git"), 0o755);
  propose({ files: { "web/app.js": "// three\n" } });
  const before = process.env.PATH;
  process.env.PATH = `${old}${delimiter}${before}`;
  try {
    assert.throws(() => isPureRevert("main", "pr", work), /failed \(129\).*git 2\.40/);
  } finally {
    process.env.PATH = before;
  }
});

test("a step that hangs is stopped and named", () => {
  assert.match(gate({ files: { "web/app.js": "// SLEEP\n" }, args: ["--step-seconds", "3"] }), /failed: engine \(exit none: stopped after 3 s\)/);
});

test("the gate cleans up when it is told to stop", async () => {
  const env = propose({ files: { "web/app.js": "// SLEEP\n" } });
  const child = spawn("bash", ["tools/gate/verify-pr.sh", "1"], { cwd: work, env });
  let out = "";
  child.stderr.on("data", (text) => (out += text));
  child.stdout.on("data", (text) => {
    if (String(text).includes("== engine")) child.kill("SIGTERM");
  });
  const status = await new Promise((done) => child.on("close", done));
  assert.equal(status, 1);
  assert.match(out, /stopped by SIGTERM at: engine/);
  assert.equal(git("worktree", "list").split("\n").length, 1);
});

test("a folder that cannot be removed does not change the result", () => {
  const run = spawnSync("bash", ["tools/gate/verify-pr.sh", "1"], {
    cwd: work,
    encoding: "utf8",
    env: propose({ files: { "web/app.js": "// LOCK\n" } }),
  });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /PASSED head/);
  const left = run.stderr.match(/Could not remove (\S+) \(/)?.[1];
  // Root can remove anything, so there may be nothing left.
  if (process.getuid() === 0) return;
  assert.ok(existsSync(left), run.stderr);
  chmodSync(join(left, "tree/build/locked"), 0o755);
  rmSync(left, { recursive: true });
  git("worktree", "prune");
});

test("the gate refuses a step that changes the tree, and runs main's tests on the new code", () => {
  assert.match(gate({ files: { "web/app.js": "// TAMPER\n" } }), /left "web\/build-site.mjs" different from main/);
  assert.match(gate({ files: { "web/app.js": "// BROKEN\n" } }), /failed: unit tests of main/);
});

test("the gate refuses a weakened, deleted or renamed test beside product code", () => {
  const product = { "web/app.js": "// three\n" };
  assert.match(gate({ files: { ...product, "web/app.test.mjs": "\n" } }), /changes an existing test.*its own pull request/);
  assert.match(gate({ files: product, make: () => git("rm", "--quiet", "web/app.test.mjs") }), /changes an existing test/);
  assert.match(gate({ files: product, make: () => git("mv", "web/app.test.mjs", "web/b.test.mjs") }), /changes an existing test/);
  assert.throws(() => sortChanges([{ path: "core/a.blood" }, { path: "core/x_tests.blood", status: "M" }]), /existing test/);
});

test("the gate refuses tracked build output and names that are not UTF-8", () => {
  assert.match(gate({ files: { "build/scenarios.json": "{}\n" } }), /tracked file under build/);
  const odd = () => writeFileSync(Buffer.concat([Buffer.from(`${work}/web/`), Buffer.from([0xff])]), "");
  assert.match(gate({ make: odd }), /not UTF-8/);
});

test("the gate refuses when main moves during the run", () => {
  const main = git("rev-parse", "main");
  git("push", "--quiet", "origin", `${git("commit-tree", "-p", main, "-m", "later", `${main}^{tree}`)}:refs/heads/later`);
  git("fetch", "--quiet", "origin");
  assert.match(gate({ files: { "web/app.js": "// MOVE\n" } }), /main moved during the run/);
  git("push", "--quiet", "--force", "origin", `${main}:refs/heads/main`);
});

test("the published list may change with the product, only as the site does", () => {
  const list = "tools/release/published.txt";
  const added = { "web/extra.js": "\n" };
  assert.match(gate({ files: added }), /failed: publishable site check/);
  assert.match(gate({ files: { ...added, [list]: "index.html\nsimulation/ant.wasm\nextra.js\nother.js\n" } }), /failed: publishable site check/);
  assert.match(gate({ files: { ...added, [list]: "index.html\nsimulation/ant.wasm\nextra.js\n" }, passes: true }), /"\+extra.js"/);
});

test("the gate refuses a fork and a branch behind main", () => {
  assert.match(gate({ files: { "web/app.js": "// three\n" }, fork: true }), /comes from a fork/);
  assert.match(gate({ make: () => git("reset", "--quiet", "--hard", "main~1") }), /does not hold the head of main/);
});

test("only recovery can bypass the gate's lost-changes check", (t) => {
  const main = git("rev-parse", "main");
  t.after(() => {
    git("reset", "--hard", main);
    git("push", "--quiet", "--force", "origin", "main");
  });
  write(work, "web/app.js", "// a third version\n");
  git("commit", "-qam", "fix: third version (#60)");
  git("push", "--quiet", "origin", "main");
  const make = () => git("revert", "--no-edit", "HEAD");
  assert.match(gate({ make }), /Replaces: #60/);
  gate({ make, pr: { body: "Replaces: #60" }, passes: true });
  assert.match(gate({ make, pr: { body: "Replaces: #60" }, later: { body: "" } }), /body changed during the run/);
  gate({ make, args: ["--recovery"], passes: true });
});

test("the gate refuses while stopped, or when the label cannot be read", () => {
  const files = { "web/app.js": "// three\n" };
  const stop = '[{"number":7}]';
  assert.match(gate({ files, stop }), /stopped by open issue #7/);
  assert.match(gate({ files, stop: "unreadable" }), /cannot read the "stop" label/);
  assert.match(gate({ files, extra: { FAKE_LABELS: '[{"name":"stopped"}]' } }), /has no "stop" label/);
  assert.match(gate({ files, stop, args: ["--recovery"] }), /pure revert/);
  assert.match(gate({ files, args: ["--recovery"] }), /pure revert/);
  const revert = () => git("revert", "--no-edit", "HEAD");
  assert.match(gate({ make: revert, stop }), /stopped by open issue #7/);
  gate({ make: revert, stop, args: ["--recovery"], passes: true });
});

test("a proven revert may mix product and guarded files, and all of it is read", () => {
  write(work, "web/app.js", "// mixed\n");
  write(work, "tools/release/extra.mjs", "\n");
  git("add", "-A");
  git("commit", "--quiet", "-m", "mixed");
  git("push", "--quiet", "origin", "main");
  const out = gate({ make: () => git("revert", "--no-edit", "HEAD"), args: ["--recovery"], passes: true });
  assert.match(out, /read before merging[^]*web\/app.js[^]*PASSED/);
});

test("the gate refuses a step that changes a file of the pull request, the index or HEAD", () => {
  for (const mark of ["RESTORE", "STAGE", "HIDE"]) {
    assert.match(gate({ files: { "web/app.js": `// ${mark}\n` } }), /left "web\/app.js" different/, mark);
  }
  assert.match(gate({ files: { "web/app.js": "// COMMIT\n" } }), /a step moved HEAD/);
});

test("the gate looks at the pull request again, the same way, before it passes", () => {
  const files = { "web/app.js": "// three\n" };
  assert.match(gate({ files, later: { baseRefName: "other" } }), /against other, not main/);
  assert.match(gate({ files, later: { state: "CLOSED" } }), /is CLOSED/);
  assert.match(gate({ files, later: { isDraft: true } }), /is a draft/);
  assert.match(gate({ files, later: { headRefOid: "f".repeat(40) } }), /head moved to f{40}/);
  assert.match(gate({ files, pr: { isDraft: true } }), /is a draft/);
});

test("the gate ignores AI_ANT overrides and refuses a site with another module", () => {
  write(temp, "planted.wasm", "planted");
  gate({ files: { "web/app.js": "// three\n" }, extra: { AI_ANT_WASM: join(temp, "planted.wasm") }, passes: true });
  assert.match(gate({ files: { "web/app.js": "// OTHERWASM\n" } }), /not the module in build\/ant.wasm/);
  assert.match(gate({ files: { "web/app.js": "// SWAPWASM\n" } }), /a step replaced build\/ant.wasm: publishable site/);
});

test("every step of the gate runs without the kept Blood store", () => {
  // The stand-in for ./dev makes the store unless it is off. An engine change also runs the Blood check and tests.
  const files = { "core/step.blood": "// new\n" };
  const out = gate({ files, extra: { AI_ANT_BLOOD_STORE: "on" }, passes: true });
  const calls = out.split("\n").filter((line) => line.startsWith("dev "));
  for (const step of ["wasm", "check", "test"]) assert.ok(calls.includes(`dev ${step} store=off`), step);
  assert.deepEqual(calls.filter((line) => !line.endsWith(" store=off")), []);
});

test("the gate accepts only the scenario runner's documented exit statuses", () => {
  gate({ files: { "arena/exit.txt": "1" }, passes: true });
  for (const exit of ["2", "3"]) assert.match(gate({ files: { "arena/exit.txt": exit } }), /failed: behaviour scenarios/, exit);
});

test("the gate says how far it looks for a revert, and can be told to look further", () => {
  const help = spawnSync("bash", ["tools/gate/verify-pr.sh", "--help"], { cwd: work, encoding: "utf8" }).stdout;
  assert.match(help, /last 50 commits[^]*--revert-depth/);
  const files = { "web/app.js": "// three\n" };
  assert.match(gate({ files, args: ["--recovery"] }), /last 50 commits[^]*--revert-depth/);
  write(work, "web/app.js", "// old change\n");
  git("commit", "--quiet", "-am", "old change");
  const target = git("rev-parse", "HEAD");
  git("commit", "--quiet", "--allow-empty", "-m", "newer");
  git("push", "--quiet", "origin", "main");
  const revert = () => git("revert", "--no-edit", target);
  assert.match(gate({ make: revert, args: ["--recovery", "--revert-depth", "1"] }), /last 1 commits/);
  gate({ make: revert, args: ["--recovery", "--revert-depth", "2"], passes: true });
});
