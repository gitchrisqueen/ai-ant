import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { decide } from "./precheck.mjs";

const releaseRules = createRequire(import.meta.url)("./rules.cjs");
const HEAD = "a".repeat(40);
const TAGGED = "b".repeat(40);

const fakeGit = (tags, log = "fix: a\0") => (args) => {
  if (args[0] === "rev-parse") return args.includes("HEAD") ? HEAD : TAGGED;
  if (args[0] === "tag") return tags;
  if (args[0] === "log") return log;
  return "";
};

function fakeApi({ runs = "1", release = "false" } = {}) {
  const asked = [];
  const api = (path) => {
    asked.push(path);
    if (path.includes("/releases/tags/")) {
      if (release === null) throw Object.assign(new Error("failed"), { stderr: "gh: Not Found (HTTP 404)" });
      return release;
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
