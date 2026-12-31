import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { beforeRelease, decide } from "./precheck.mjs";

const releaseRules = createRequire(import.meta.url)("./rules.cjs");
const HEAD = "a".repeat(40);
const TAGGED = "b".repeat(40);

const fakeGit = (tags, log = "fix: a\0") => (args) => {
  if (args[0] === "rev-parse") return args.includes("HEAD") ? HEAD : TAGGED;
  if (args[0] === "tag") return tags;
  if (args[0] === "log") return log;
  return "";
};

const FILES = ["ai-ant.html", "ai-ant.html.sha256", "ai-ant-site.tar.gz"];
const complete = (draft) => JSON.stringify({ draft, assets: FILES.map((name) => ({ name, state: "uploaded" })) });

const httpError = (status) => Object.assign(new Error("failed"), { stderr: `gh: failed (HTTP ${status})` });

// `label`, `stops` and `list` stand in for GitHub's answers about "stop"; a number is an HTTP error.
function fakeApi({ runs = "1", release = "false", label = "stop", stops = "[[]]" } = {}) {
  const asked = [];
  const answer = (value) => {
    if (typeof value === "number") throw httpError(value);
    return value;
  };
  const api = (path, jq) => {
    asked.push(path);
    if (path.endsWith("/labels/stop")) return answer(label);
    if (path.includes("/issues?labels=stop&state=open")) return answer(stops);
    if (path.includes("/releases?")) return "[[]]";
    if (path.includes("/releases/tags/")) {
      if (release === null) throw Object.assign(new Error("failed"), { stderr: "gh: Not Found (HTTP 404)" });
      return jq === ".draft" ? release : complete(release === "true");
    }
    return runs;
  };
  return { api, asked };
}

test("a rebuild needs a successful ci run on main for the tag's own commit, and uses that commit", () => {
  const passed = fakeApi();
  const result = decide({ given: "v0.1.1", repo: "o/r", git: fakeGit("v0.1.1"), api: passed.api });
  assert.equal(result.sha, TAGGED);
  assert.equal(result.tag, "v0.1.1");
  assert.ok(passed.asked.some((p) => p.includes(`head_sha=${TAGGED}&branch=main&event=push&status=success`)));

  const failed = fakeApi({ runs: "0" });
  assert.throws(() => decide({ given: "v0.1.1", repo: "o/r", git: fakeGit("v0.1.1"), api: failed.api }), /ci has not succeeded/);
  assert.throws(() => decide({ given: "main", repo: "o/r", git: fakeGit("v0.1.1"), api: passed.api }), /not a version tag/);
});

test("the workflow builds the commit the pre-check approved, not the tag name", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");
  assert.match(workflow, /ref: \$\{\{ needs\.precheck\.outputs\.sha \}\}\n\s+path: src/);
  assert.doesNotMatch(workflow, /ref: refs\/tags/);
});

test("a tag without a release fails the run instead of passing with nothing to do", () => {
  for (const release of [null, "true"]) {
    for (const given of ["", "v0.1.1"]) {
      const { api } = fakeApi({ release });
      assert.throws(() => decide({ given, repo: "o/r", git: fakeGit("v0.1.1", ""), api }), /v0\.1\.1 has no GitHub Release/);
    }
  }
});

test("other API errors are not mistaken for a missing release", () => {
  const api = () => {
    throw Object.assign(new Error("failed"), { stderr: "HTTP 502" });
  };
  assert.throws(() => decide({ given: "", repo: "o/r", git: fakeGit("v0.1.1"), api }), /failed/);
});

test("a normal run releases only with a releasable commit and a green head", () => {
  const run = (git, api) => decide({ given: "", repo: "o/r", git, api }).release;
  assert.equal(run(fakeGit("v0.1.0"), fakeApi().api), true);
  assert.equal(run(fakeGit("v0.1.0", "docs: a\0"), fakeApi().api), false);
  assert.equal(run(fakeGit("v0.1.0"), fakeApi({ runs: "0" }).api), false);
  assert.equal(run(fakeGit(""), fakeApi().api), false);
});

test("a revert releases a patch, and a breaking change stays below 1.0.0 while 0.x", () => {
  for (const [latest, breaking] of [["v0.1.0", "minor"], ["v1.0.0", "major"]]) {
    const rules = releaseRules(latest);
    assert.ok(rules.some((r) => r.type === "revert" && r.release === "patch"));
    assert.equal(rules.find((r) => r.breaking).release, breaking);
  }
});

test("a rebuild run is named after its tag, which is how the rollback steps find it", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(read("../../.github/workflows/release.yml"), /^run-name: \$\{\{ inputs\.tag && format\('rebuild \{0\}', inputs\.tag\) \|\| 'release' \}\}$/m);
  assert.match(read("../../.claude/skills/release/SKILL.md"), /title="rebuild \$tag"/);
});

test("a run with nothing to release writes the reason to the job summary", () => {
  // A repository with one commit and no tag, so nothing is asked of GitHub.
  const dir = mkdtempSync(join(tmpdir(), "precheck-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", ...args], { cwd: dir });
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "fix: a");
  const summary = join(dir, "summary.md");
  execFileSync(process.execPath, [fileURLToPath(new URL("./precheck.mjs", import.meta.url))], {
    cwd: dir,
    env: { PATH: process.env.PATH, HOME: dir, GITHUB_STEP_SUMMARY: summary },
  });
  assert.match(readFileSync(summary, "utf8"), /^No release: there is no v\* tag yet/);
});

test("paused releases stop a run without a tag, and a run for a given tag still works", () => {
  const asked = fakeApi();
  const paused = decide({ given: "", paused: "true", repo: "o/r", git: fakeGit("v0.1.0"), api: asked.api });
  assert.equal(paused.release, false);
  assert.equal(paused.message, "Releases are paused: a rollback is open.");
  assert.deepEqual(asked.asked, []);
  assert.equal(decide({ given: "v0.1.0", paused: "true", repo: "o/r", git: fakeGit("v0.1.0"), api: fakeApi().api }).tag, "v0.1.0");
  for (const value of ["false", "", undefined]) {
    assert.equal(decide({ given: "", paused: value, repo: "o/r", git: fakeGit("v0.1.0"), api: fakeApi().api }).release, true);
  }

  const dir = mkdtempSync(join(tmpdir(), "paused-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", ...args], { cwd: dir });
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "fix: a");
  const summary = join(dir, "summary.md");
  execFileSync(process.execPath, [fileURLToPath(new URL("./precheck.mjs", import.meta.url))], {
    cwd: dir,
    env: { PATH: process.env.PATH, HOME: dir, GITHUB_STEP_SUMMARY: summary, RELEASES_PAUSED: "true" },
  });
  assert.equal(readFileSync(summary, "utf8"), "Releases are paused: a rollback is open.\n");
  const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");
  assert.match(workflow, /RELEASES_PAUSED: \$\{\{ vars\.RELEASES_PAUSED \}\}/);
});

const page = (...items) => JSON.stringify([items]);
// The answers about "stop" that the pre-check and the workflow steps must read the same way.
const unread = /Cannot read|cannot read/;
const answers = [
  ["an empty list", "[[]]", null],
  ["a pull request with the label", page({ number: 8, pull_request: {} }), null],
  ["an issue beside a pull request", page({ number: 8, pull_request: {} }, { number: 7 }), "#7"],
  ["an issue with an empty pull request mark", page({ number: 7, pull_request: null }, { number: 9, pull_request: [] }), "#7, #9"],
  ["an issue on a later page", JSON.stringify([[], [{ number: 7 }, { number: 9 }]]), "#7, #9"],
  ["an empty body", "", unread],
  ["no pages", "[]", unread],
  ["text that is not JSON", "some text", unread],
  ["an answer that is not a list", "{}", unread],
  ["a page that is not a list", '[[], {"message":"x"}]', unread],
  ["an empty object for a page", "[[], {}]", unread],
  ["an issue without a number", page({ title: "x" }), unread],
  ["a number that is not whole", page({ number: 1.5 }), unread],
  ["a pull request without a number", page({ pull_request: {} }), unread],
];
const normal = (api) => decide({ given: "", repo: "o/r", git: fakeGit("v0.1.0"), api, reverts: () => false });
const again = (api) => beforeRelease({ repo: "o/r", api });

for (const [name, body, expected] of answers) {
  test(`pre-check and release job: ${name}`, () => {
    const api = () => fakeApi({ stops: body }).api;
    if (expected === null) {
      assert.equal(normal(api()).release, true);
      assert.match(again(api()), /releasing/);
    } else if (typeof expected === "string") {
      assert.equal(normal(api()).message, `No release: stopped by open issue ${expected}.`);
      assert.throws(() => again(api()), { message: `Not releasing: stopped by open issue ${expected}. Nothing was created.` });
    } else {
      assert.throws(() => normal(api()), expected);
      assert.throws(() => again(api()), expected);
    }
  });
}

for (const [name, fails, message] of [
  ["the label is missing", { label: 404 }, /has no "stop" label/],
  ["the label has another letter case", { label: "Stop" }, /has no "stop" label/],
  ["the label cannot be read", { label: 403 }, unread],
  ["a page of issues cannot be read", { stops: 502 }, unread],
]) {
  test(`nothing is released when ${name}`, () => {
    assert.throws(() => normal(fakeApi(fails).api), message);
    assert.throws(() => again(fakeApi(fails).api), message);
  });
}

const stored = (...tags) =>
  JSON.stringify([tags.map((tag) => ({ tag_name: tag, draft: false, prerelease: false, assets: [{ name: FILES[2], state: "uploaded" }] }))]);

test("while stopped, only the last good release may be deployed by name", () => {
  const given = (tag, fails = {}) => {
    const { api } = fakeApi({ stops: page({ number: 7 }), ...fails });
    const listing = (path, jq) => (path.includes("/releases?") ? stored("v0.2.0", "v0.10.0") : api(path, jq));
    return decide({ given: tag, repo: "o/r", git: fakeGit("v0.10.0"), api: listing });
  };
  assert.equal(given("v0.10.0").tag, "v0.10.0");
  assert.throws(() => given("v0.2.0"), /open issue #7: only the last good release, v0\.10\.0/);
  assert.equal(given("v0.2.0", { stops: "[[]]" }).tag, "v0.2.0");
  assert.equal(given("v0.10.0", { label: 403 }).tag, "v0.10.0");
  assert.throws(() => given("v0.2.0", { label: 403 }), /Cannot read/);
});

test("the last good release is published, not a prerelease, and its site file finished uploading", () => {
  const release = (tag_name, more = {}, state = "uploaded") => ({ tag_name, draft: false, prerelease: false, assets: [{ name: FILES[2], state }], ...more });
  const listed = [release("v0.2.0"), release("v0.3.0", { draft: true }), release("v0.4.0", { prerelease: true }), release("v0.5.0", {}, "starter")];
  const { api } = fakeApi({ stops: page({ number: 7 }) });
  const listing = (path, jq) => (path.includes("/releases?") ? JSON.stringify([listed]) : api(path, jq));
  for (const given of ["v0.3.0", "v0.4.0", "v0.5.0"]) {
    assert.throws(() => decide({ given, repo: "o/r", git: fakeGit(given), api: listing }), /only the last good release, v0\.2\.0/);
  }
});

test("a release list that cannot be read deploys nothing by name", () => {
  const { api } = fakeApi();
  for (const answer of ["some text", "{}"]) {
    const listing = (path, jq) => (path.includes("/releases?") ? answer : api(path, jq));
    assert.throws(() => decide({ given: "v0.1.0", repo: "o/r", git: fakeGit("v0.1.0"), api: listing }));
  }
});

test("a long release list does not stop a run for a named tag", () => {
  const dir = mkdtempSync(join(tmpdir(), "long-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", ...args], { cwd: dir });
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "feat: a");
  git("tag", "v0.1.0");
  const [[release]] = JSON.parse(stored("v0.1.0"));
  // More than the 1 MiB at which Node stops reading by default.
  writeFileSync(join(dir, "releases.json"), JSON.stringify([[{ ...release, body: "x".repeat(2 * 1024 * 1024) }]]));
  const script = `#!/bin/sh
case "$*" in
  *releases?per_page=100*) cat "${join(dir, "releases.json")}" ;;
  *releases/tags/v0.1.0*) echo false ;;
  *ci.yml/runs*) echo 1 ;;
  *) exit 9 ;;
esac
`;
  writeFileSync(join(dir, "gh"), script, { mode: 0o755 });
  const out = execFileSync(process.execPath, [fileURLToPath(new URL("./precheck.mjs", import.meta.url))], {
    cwd: dir,
    env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir, GITHUB_REPOSITORY: "o/r", GIVEN_TAG: "v0.1.0" },
    encoding: "utf8",
  });
  assert.match(out, /^Rebuilding v0\.1\.0 from /);
});

test("while stopped, a release goes out only as a pure revert of the newest one", () => {
  const stopped = (pure) => {
    const asked = [];
    const reverts = (...args) => (asked.push(args), pure);
    const result = decide({ given: "", repo: "o/r", git: fakeGit("v0.1.0"), api: fakeApi({ stops: page({ number: 7 }) }).api, reverts });
    assert.deepEqual(asked, [["v0.1.0", HEAD]]);
    return result;
  };
  assert.equal(stopped(false).release, false);
  assert.deepEqual([stopped(true).release, stopped(true).recovery], [true, true]);

  const api = () => fakeApi({ stops: page({ number: 7 }) }).api;
  assert.match(beforeRelease({ repo: "o/r", api: api(), recovery: "true" }), /pure revert/);
  for (const recovery of ["false", "", undefined]) {
    assert.throws(() => beforeRelease({ repo: "o/r", api: api(), recovery }), /Not releasing/);
  }
});

test("with a real history, only the newest release with one commit taken back goes out while stopped", () => {
  const dir = mkdtempSync(join(tmpdir(), "revert-"));
  const git = (args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", ...args], { cwd: dir, encoding: "utf8" }).trim();
  const commit = (name, text, message) => {
    writeFileSync(join(dir, name), text);
    git(["add", name]);
    git(["commit", "-q", "-m", message]);
  };
  git(["init", "-q"]);
  commit("a", "1", "feat: a");
  commit("a", "2", "feat: bad");
  git(["tag", "v0.2.0"]);
  git(["revert", "--no-edit", "HEAD"]);
  git(["commit", "--amend", "-q", "-m", "revert: bad"]);
  const here = process.cwd();
  const stopped = () => decide({ given: "", repo: "o/r", git, api: fakeApi({ stops: page({ number: 7 }) }).api });
  process.chdir(dir);
  try {
    assert.equal(stopped().recovery, true);
    commit("b", "new", "feat: more");
    assert.equal(stopped().release, false);
  } finally {
    process.chdir(here);
  }
});

test("workflow step: a pure revert goes on while stopped, and still needs the label to be readable", () => {
  for (const name of ["assets", "pages"]) {
    const env = { ...fakeGh(), PAGES: page({ number: 7 }), RECOVERY: "true" };
    assert.match(askStep(name, env), /pure revert: going on/);
    assert.throws(() => askStep(name, { ...env, RECOVERY: "false" }), exits(/stopped by open issue #7/));
    assert.throws(() => askStep(name, { ...env, LABEL_EXIT: "1" }), exits(unread));
  }
});

test("a rebuild of a named, published tag does not ask about stop, so a rollback still works", () => {
  const asked = fakeApi({ stops: page({ number: 7 }) });
  assert.equal(decide({ given: "v0.1.0", repo: "o/r", git: fakeGit("v0.1.0"), api: asked.api }).tag, "v0.1.0");
  assert.ok(!asked.asked.some((path) => /stop/.test(path)));
});

// A stand-in for `gh`. A list request must ask for every page as one value. A failure can follow partial output.
function fakeGh() {
  const dir = mkdtempSync(join(tmpdir(), "gh-"));
  writeFileSync(
    join(dir, "gh"),
    `#!/bin/sh
case "$*" in
  *"/labels/stop --jq .name"*) printf %s "\${LABEL-stop}"; exit "\${LABEL_EXIT-0}" ;;
  *issues?labels=stop*)
    case "$*" in *--paginate*) ;; *) exit 9 ;; esac
    case "$*" in *--slurp*) ;; *) exit 9 ;; esac
    case "$*" in *--jq*) exit 9 ;; esac
    printf %s "\${PAGES-[[]]}"; exit "\${PAGES_EXIT-0}" ;;
esac
exit 9
`,
    { mode: 0o755 },
  );
  return { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: "o/r" };
}

const exits = (pattern) => (error) => error.status === 1 && pattern.test(error.stdout);

test("run as the release job's step, it exits by what gh answers", () => {
  const base = fakeGh();
  const step = (env) =>
    execFileSync(process.execPath, [fileURLToPath(new URL("./precheck.mjs", import.meta.url)), "--before-release"], {
      env: { ...base, ...env },
      encoding: "utf8",
    });
  assert.match(step({}), /releasing/);
  assert.throws(() => step({ PAGES: page({ number: 7 }) }), exits(/^::error::Not releasing: .* #7\./));
  assert.throws(() => step({ PAGES_EXIT: "1" }), exits(unread));
});

const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");
const job = (name) => workflow.split(`\n  ${name}:\n`)[1].split(/\n\n(?:  #.*\n)?  [a-z]+:\n/)[0];
const steps = (name) => job(name).split("\n    steps:\n")[1].split(/^      - /m).slice(1);
const ASK = "name: Ask again about the stop label";

// The script of a job's step, taken out of the workflow and run as GitHub runs it.
function askStep(name, env) {
  const step = steps(name).find((s) => s.startsWith(ASK));
  const script = step.split("        run: |\n")[1].split("\n").filter((l) => l.startsWith("          "));
  return execFileSync("bash", ["-e", "-c", script.map((l) => l.slice(10)).join("\n")], {
    env: { ...env, GIVEN_TAG: env.GIVEN_TAG ?? "", GITHUB_JOB: name },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

for (const [name, body, expected] of answers) {
  test(`workflow step: ${name}`, () => {
    const run = () => askStep("pages", { ...fakeGh(), PAGES: body });
    if (expected === null) assert.match(run(), /No open "stop" issue: going on/);
    else if (typeof expected === "string") assert.throws(run, exits(new RegExp(`Held in pages: stopped by open issue ${expected}\\.`)));
    else assert.throws(run, exits(unread));
  });
}

test("workflow step: a label that is missing, odd or unreadable, or a failed page, holds the job", () => {
  const base = fakeGh();
  for (const env of [{ LABEL: "", LABEL_EXIT: "1" }, { LABEL: "Stop" }, { LABEL_EXIT: "1" }, { PAGES_EXIT: "1" }]) {
    assert.throws(() => askStep("pages", { ...base, ...env }), exits(unread), JSON.stringify(env));
  }
});

test("workflow step: a named tag skips the question", () => {
  const env = { ...fakeGh(), GIVEN_TAG: "v0.1.0", PAGES: page({ number: 7 }), LABEL_EXIT: "1" };
  assert.match(askStep("pages", env), /Named tag/);
  assert.match(steps("pages")[0], /GIVEN_TAG: \$\{\{ inputs\.tag \}\}/);
});

test("each question comes right before its action, and a failed question stops the job", () => {
  const actions = [
    ["release", /^name: Tag and GitHub Release\n/],
    ["assets", /^name: Attach the files to the GitHub Release\n/],
    ["pages", /^id: deploy\n/],
  ];
  for (const [name, action] of actions) {
    const all = steps(name);
    const at = all.findIndex((s) => action.test(s));
    assert.ok(at > 0 && all[at - 1].startsWith(ASK), name);
    for (const step of [all[at - 1], all[at]]) assert.doesNotMatch(step, /^\s+["']?if["']?\s*:/m, name);
    assert.doesNotMatch(job(name), /continue-on-error/, name);
  }
  assert.match(steps("release").find((s) => s.startsWith(ASK)), /run: node tools\/release\/precheck\.mjs --before-release\n/);
});

test("the jobs that attach files and deploy ask with the same step", () => {
  const ask = (name) => steps(name).find((s) => s.startsWith(ASK)).split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  assert.equal(ask("assets"), ask("pages"));
  assert.throws(() => askStep("assets", { ...fakeGh(), PAGES: page({ number: 7 }) }), exits(/Held in assets: stopped by open issue #7\./));
});

test("the jobs that ask may read issues, and the jobs that attach and deploy run no repository code", () => {
  for (const name of ["precheck", "release", "assets", "pages"]) assert.match(job(name), /^      issues: read\b/m);
  assert.equal(workflow.match(/^\s+issues: /gm).length, 4);
  assert.doesNotMatch(job("assets"), /actions\/checkout|actions\/setup-node|tools\//m);
  assert.doesNotMatch(job("pages"), /actions\/checkout|actions\/setup-node|^\s+contents:|tools\//m);
});
