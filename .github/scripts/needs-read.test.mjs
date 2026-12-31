import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { needsRead } from "./needs-read.mjs";

// Includes files that do not exist yet, so that they are covered on the day they arrive.
const MUST_READ = [
  ".github/workflows/ci.yml",
  ".github/workflows/release.yml",
  ".github/actions/toolchain/action.yml",
  ".github/scripts/needs-read.mjs",
  ".github/scripts/run-tests.mjs",
  ".github/scripts/check-docs.mjs",
  ".github/markdownlint.jsonc",
  ".github/dependabot.yml",
  "dev",
  "Dockerfile",
  "bench/Dockerfile",
  "Dockerfile.bake",
  ".dockerignore",
  "LICENSE",
  "THIRD-PARTY-NOTICES.md",
  "tools/release/package.json",
  "tools/release/package-lock.json",
  "tools/release/release.config.cjs",
  "tools/release/rules.cjs",
  "tools/release/precheck.mjs",
  "tools/release/check-site.mjs",
  "tools/release/prepare-site.mjs",
  "package.json",
  "bench/package-lock.json",
  "bun.lock",
  "pnpm-lock.yaml",
  ".npmrc",
  "core/package.blood",
  "arena/package.json",
  "web/strategist/package.json",
  "web/build-site.mjs",
  "bench/build.mjs",
  "assets/bake.mjs",
  "arena/index.js",
  "arena/loader.mjs",
  "arena/cli.mjs",
  "arena/worker.mjs",
  "arena/scoring/rules.mjs",
  "arena/league/league.mjs",
  "arena/league/worker.mjs",
  "web/arena-rounds.js",
  "web/arena-worlds.js",
  "smoke/smoke.mjs",
  "scenarios/run.mjs",
  "scenarios/scenarios.mjs",
  "scenarios/lib.mjs",
  "scenarios/host.mjs",
  "scenarios/baseline.json",
  "scenarios/check-baseline.mjs",
  "tools/gate/verify-pr.sh",
  "tools/gate/verify-pr.mjs",
  "tools/gate/browser-check.mjs",
  "tools/watch/watch.mjs",
  "web/home/highlight.mjs",
  "arena/test/fake_module.mjs",
  "web/standin.test.mjs",
  "core/engine_tests.blood",
  "vite.config.js",
  ".gitignore",
  ".gitattributes",
  ".gitleaks.toml",
  ".gitleaksignore",
  "docs/.markdownlint.json",
  ".markdownlint-cli2.cjs",
  "AGENTS.md",
  "CLAUDE.md",
  "scenarios/CLAUDE.md",
  "web/x/AGENTS.md",
  ".claude/skills/release/SKILL.md",
  ".claude/settings.json",
  ".GitHub/scripts/run-tests.mjs",
  "Scenarios/baseline.json",
];

test("every file that steers the checks, the build or publishing is flagged", () => {
  for (const path of MUST_READ) assert.equal(needsRead(path), true, path);
});

test("product source and documents are not flagged", () => {
  for (const path of ["core/step.blood", "web/app.js", "web/strategist/models.json", "arena/entries/a.json", "core/defaults.json", "docs/design.md", "README.md"]) {
    assert.equal(needsRead(path), false, path);
  }
});

test("every file a workflow or ./dev names is flagged", () => {
  const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
  const text = [".github/workflows/ci.yml", ".github/workflows/release.yml", ".github/actions/toolchain/action.yml", "dev"]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n")
    .replace(/#.*$/gm, "");
  const named = tracked.filter((path) => path.includes("/") && text.includes(path));
  assert.ok(named.length > 0);
  for (const path of named) assert.equal(needsRead(path), true, path);
});

test("ci runs this list", () => {
  assert.match(readFileSync(".github/workflows/ci.yml", "utf8"), /node \.github\/scripts\/needs-read\.mjs/);
});
