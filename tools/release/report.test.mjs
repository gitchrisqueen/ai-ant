// A release that stopped halfway is reported, not finished: precheck.mjs run as the workflow runs it, against a
// stand-in for gh.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const PAGE = "ai-ant.html";
const SUM = "ai-ant.html.sha256";
const SITE = "ai-ant-site.tar.gz";

// The answers are one JSON file, each call is logged, and `--jq` is run by the real jq. A number is an HTTP error.
const FAKE_GH = `#!/usr/bin/env node
const fs = require("fs"), { execFileSync } = require("child_process");
const args = process.argv.slice(2), state = JSON.parse(fs.readFileSync(process.env.STATE, "utf8"));
const url = args[1];
fs.appendFileSync(process.env.STATE + ".calls", args.join(" ") + "\\n");
const jq = (value) => process.stdout.write(execFileSync("jq", ["-c", "-r", args[args.indexOf("--jq") + 1]], { input: JSON.stringify(value) }));
const fail = (status) => { console.error("gh: failed (HTTP " + status + ")"); process.exit(1); };
if (url.endsWith("/labels/stop")) jq({ name: "stop" });
else if (url.includes("/issues?labels=stop")) process.stdout.write(JSON.stringify([state.stops]));
else if (url.includes("/actions/workflows/ci.yml/runs")) jq(state.ci === "absent" ? {} : { total_count: state.ci });
else if (typeof state.release === "number") fail(state.release);
else if (typeof state.release === "string") process.stdout.write(state.release);
else if (!state.release) fail(404);
else jq(state.release);
`;

const released = (...names) => ({ draft: false, assets: names.map((name) => ({ name, state: "uploaded" })) });

// A repository with the tag, then a docs commit, or a fix when `fix` is set. `release: null` is a tag without one.
function precheck({ release = released(PAGE, SUM, SITE), tag = "v0.3.0", fix = false, stops = [], ci = 1, env = {}, extra = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), "report-"));
  const [bin, repo] = ["bin", "repo"].map((name) => join(root, name));
  for (const dir of [bin, repo]) mkdirSync(dir);
  writeFileSync(join(bin, "gh"), FAKE_GH);
  chmodSync(join(bin, "gh"), 0o755);
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", ...args], { cwd: repo });
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "feat: a");
  git("tag", tag);
  git("commit", "-q", "--allow-empty", "-m", fix ? "fix: b" : "docs: b");
  for (const name of extra) git("tag", name);

  const [state, output, summary] = ["state", "output", "summary"].map((name) => join(root, name));
  writeFileSync(state, JSON.stringify({ release, stops, ci }));
  for (const file of [output, summary, `${state}.calls`]) writeFileSync(file, "");
  const run = spawnSync(process.execPath, [fileURLToPath(new URL("./precheck.mjs", import.meta.url))], {
    cwd: repo,
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: root,
      STATE: state,
      GITHUB_REPOSITORY: "o/r",
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: summary,
      ...env,
    },
  });
  const read = (file) => readFileSync(file, "utf8");
  return { status: run.status, log: run.stdout, output: read(output), summary: read(summary), calls: read(`${state}.calls`) };
}

const nothing = (result) => {
  assert.equal(result.status, 0, result.log);
  assert.match(result.output, /^should_release=false\n/);
  assert.doesNotMatch(result.log, /::warning::|::error::/);
};

// Red, with no output for a later job to act on.
const red = (result, text) => {
  assert.equal(result.status, 1, result.log);
  assert.equal(result.output, "");
  assert.ok(result.log.startsWith("::error::") && result.log.includes(text), result.log);
  assert.ok(result.summary.includes(text), result.summary);
};

const TAG_SECTION = 'Read "A tag without a release" in .claude/skills/release/SKILL.md.';
const FILE_SECTION = 'Read "Files missing after the site was deployed" in .claude/skills/release/SKILL.md.';
const stuck = { draft: false, assets: [...released(PAGE).assets, { name: SUM, state: "starter" }] };
const skill = readFileSync(new URL("../../.claude/skills/release/SKILL.md", import.meta.url), "utf8");

for (const [name, release, text, section] of [
  ["a tag without a release", null, "tag v0.3.0 has no GitHub Release that is published.", TAG_SECTION],
  ["a draft release", { draft: true, assets: [] }, "tag v0.3.0 has no GitHub Release that is published.", TAG_SECTION],
  ["a release without files", released(), `the release v0.3.0 lacks ${PAGE}, ${SUM}.`, FILE_SECTION],
  ["no page", released(SUM, SITE), `the release v0.3.0 lacks ${PAGE}.`, FILE_SECTION],
  ["no checksum", released(PAGE, SITE), `the release v0.3.0 lacks ${SUM}.`, FILE_SECTION],
  ["a file that did not finish uploading", stuck, `the release v0.3.0 lacks ${SUM}.`, FILE_SECTION],
]) {
  test(`${name} turns the run red, names the section and prints no command`, () => {
    const result = precheck({ release });
    red(result, `::error::Half-done: ${text} ${section}\n`.slice("::error::".length, -1));
    assert.equal(result.log, `::error::Half-done: ${text} ${section}\n`);
    assert.ok(skill.includes(`\n## ${section.split('"')[1]}\n`), section);
    assert.doesNotMatch(result.log, /\bgh /);
    assert.doesNotMatch(result.calls, /release (create|upload|edit|delete)|workflow run/);
  });
}

test("the page and its checksum are enough, with or without the site file", () => {
  nothing(precheck());
  for (const tag of ["v0.1.0", "v0.2.0", "v0.3.0"]) nothing(precheck({ tag, release: released(PAGE, SUM) }));
});

for (const release of [null, released()]) {
  const name = release ? "a release without files" : "a tag without a release";

  test(`a newer releasable commit goes first, and ${name} is only a warning`, () => {
    const result = precheck({ release, fix: true });
    assert.equal(result.status, 0, result.log);
    assert.match(result.output, /^should_release=true\n/);
    assert.ok(result.log.includes("::warning::Half-done:") && result.summary.includes("Half-done:"), result.log);

    const waiting = precheck({ release, fix: true, ci: 0 });
    assert.equal(waiting.status, 0, waiting.log);
    assert.match(waiting.output, /^should_release=false\n/);
    assert.match(waiting.summary, /Half-done:[\s\S]*ci has not succeeded/);
  });
}

test("an asset without a text name and state makes the answer unreadable", () => {
  for (const asset of [{}, { name: PAGE }, { state: "uploaded" }, { name: 1, state: "uploaded" }]) {
    const result = precheck({ release: { draft: false, assets: [asset] } });
    red(result, "Cannot read the release of v0.3.0.");
    assert.doesNotMatch(result.log, /Half-done/);
  }
});

test("only the newest version tag counts, and the others are named once and escaped", () => {
  // The last two sort first or last in the list, and end in characters that trim() would cut off.
  for (const odd of ["v0.3.0&notes", "v9.0.0;id", "v9<img>", "v9.0.0-rc1", "v9`id`", "v9.0.0\u00a0", "v0.0.1\u00a0"]) {
    const result = precheck({ release: released(), extra: [odd] });
    assert.equal(result.status, 1, result.log);
    assert.ok(result.log.includes("::error::Half-done: the release v0.3.0 lacks"), result.log);
    const shown = odd.replace(/[^\w.-]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
    const line = `Ignored, not a version tag: ${shown}\n`;
    assert.equal(result.log.split(line).length, 2, result.log);
    assert.ok(result.summary.includes(line), result.summary);
    if (shown !== odd) assert.ok(!(result.log + result.summary).includes(odd), result.log);
  }
});

test("only a whole number of ci runs above 0 goes on", () => {
  for (const ci of [null, "1", "absent", -1, 1.5, {}]) {
    const result = precheck({ fix: true, ci });
    assert.equal(result.status, 1, `${JSON.stringify(ci)}: ${result.log}`);
    assert.equal(result.output, "");
    assert.match(result.log, /Cannot read the ci runs/);
  }
  nothing(precheck({ fix: true, ci: 0 }));
});

test("an API error or an odd answer is an error, not complete and not half-done", () => {
  const odd = [{ assets: released(PAGE, SUM, SITE).assets }, { draft: "false", assets: [] }];
  for (const release of [500, 403, "false", "{}", "", '{"draft":false}', { draft: false, assets: null }, ...odd]) {
    for (const fix of [false, true]) {
      const result = precheck({ release, fix });
      assert.equal(result.status, 1, `${JSON.stringify(release)}: ${result.log}`);
      assert.equal(result.output, "");
      assert.doesNotMatch(result.log, /Half-done/);
    }
  }
});

test("while a stop issue is open, a run does what it did before", () => {
  const stops = [{ number: 7 }];
  nothing(precheck({ release: released(), stops }));
  const fix = precheck({ release: released(), stops, fix: true });
  nothing(fix);
  assert.match(fix.log, /stopped by open issue #7/);
  red(precheck({ release: null, stops }), "Tag v0.3.0 has no GitHub Release.");
});

test("while releases are paused, nothing is asked or reported", () => {
  for (const release of [null, released()]) {
    const result = precheck({ release, env: { RELEASES_PAUSED: "true" } });
    nothing(result);
    assert.equal(result.calls, "");
  }
});

const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");

test("the workflow looks every hour, away from minute 0", () => {
  assert.match(workflow, /^    - cron: "17 \* \* \* \*"$/m);
});

// There is no YAML reader here. So every line of two spaces, a name and a colon counts as a job, whatever follows.
test("the jobs and the permissions of each are exactly these", () => {
  const [head, jobs] = workflow.split(/^jobs:.*\n/m);
  const granted = (block, indent) => {
    const all = [...block.matchAll(new RegExp(`^${indent}permissions:(.*)\\n((?:${indent}  .*\\n)*)`, "gm"))];
    return all.length ? all.flatMap((found) => [found[1], ...found[2].split("\n")])
      .map((line) => line.replace(/#.*/, "").trim()).filter(Boolean) : null;
  };
  const parts = jobs.split(/^  ([^ #\n][^:\n]*):.*\n/m).slice(1);
  const found = [];
  for (let i = 0; i < parts.length; i += 2) found.push([parts[i], granted(parts[i + 1], "    ")]);
  assert.deepEqual(granted(head, ""), ["contents: read"]);
  assert.deepEqual(found, [
    ["precheck", ["contents: read", "actions: read", "issues: read"]],
    ["release", ["contents: write", "issues: read"]],
    ["build", null],
    ["restore", null],
    ["assets", ["contents: write", "issues: read"]],
    ["pages", ["issues: read", "pages: write", "id-token: write"]],
    ["fallback", null],
    ["redeploy", ["pages: write", "id-token: write"]],
    ["recheck", ["contents: read"]],
    ["live", ["contents: read"]],
  ]);
});
