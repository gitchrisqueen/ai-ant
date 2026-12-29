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
      PAGES_ENABLED: "true",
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

const named = "gh workflow run release.yml --ref main -f tag=v0.3.0";

for (const [name, release, text] of [
  ["a tag without a release", null, `gh release create v0.3.0 --verify-tag --generate-notes && ${named}`],
  ["a release without files", released(), `lacks ${PAGE}, ${SUM}, ${SITE}.`],
  ["no page", released(SUM, SITE), `lacks ${PAGE}.`],
  ["no checksum", released(PAGE, SITE), `lacks ${SUM}.`],
  ["no site file", released(PAGE, SUM), `lacks ${SITE}.`],
]) {
  test(`${name} turns the run red and says how to finish it`, () => {
    const result = precheck({ release });
    red(result, text);
    red(result, named);
    assert.doesNotMatch(result.calls, /release (create|upload|edit|delete)|workflow run/);
  });
}

const LOOK = "First look at https://gitchrisqueen.github.io/ai-ant/simulation/version.json.";
const ONLY = "only if the live version is lower than v0.3.0 and nobody rolled the site back on purpose";

// The instruction stands before the first command that changes anything.
const guarded = (result) => {
  const [before] = result.log.split(/gh (?:release (?:create|edit|delete-asset)|workflow run) /);
  assert.ok(before.includes(LOOK) && before.includes(ONLY), result.log);
};

const stuck = { draft: false, assets: [...released(PAGE, SUM).assets, { name: SITE, state: "starter" }] };

test("every repair command comes after the look at the live version", () => {
  for (const release of [null, { draft: true, assets: [] }, released(), stuck]) {
    guarded(precheck({ release }));
    guarded(precheck({ release, fix: true }));
  }
});

test("a draft release is published, not created again", () => {
  const result = precheck({ release: { draft: true, assets: [] } });
  red(result, "v0.3.0 has no GitHub Release, only a draft");
  red(result, "gh release list");
  red(result, "gh release edit v0.3.0 --draft=false");
  assert.doesNotMatch(result.log, /release create/);
});

test("a release that is not found may be a draft, and the message says how to check", () => {
  const result = precheck({ release: null });
  red(result, "a draft may exist, which this check cannot see: look with gh release list");
  assert.ok(result.log.indexOf("release edit v0.3.0 --draft=false") < result.log.indexOf("release create"), result.log);
});

test("a file that did not finish uploading is deleted before the rebuild", () => {
  const result = precheck({ release: stuck });
  red(result, `lacks ${SITE}.`);
  red(result, `gh release delete-asset v0.3.0 ${SITE} --yes && ${named}`);
  assert.doesNotMatch(precheck({ release: released(PAGE, SUM) }).log, /delete-asset/);
});

test("an asset without a text name and state makes the answer unreadable", () => {
  for (const asset of [{}, { name: PAGE }, { state: "uploaded" }, { name: 1, state: "uploaded" }]) {
    const result = precheck({ release: { draft: false, assets: [asset] } });
    red(result, "Cannot read the release of v0.3.0.");
    assert.doesNotMatch(result.log, /Half-done/);
  }
});

test("a tag that is not a version is not the newest, and is named only escaped", () => {
  for (const odd of ["v0.3.0&notes", "v9.0.0;id", "v9<img>", "v9.0.0-rc1", "v9`id`"]) {
    const result = precheck({ release: released(), extra: [odd] });
    assert.equal(result.status, 1, result.log);
    assert.ok(result.log.includes("::error::Half-done: the release v0.3.0 lacks"), result.log);
    assert.ok(result.summary.includes("tag=v0.3.0"), result.summary);
    const shown = odd.replace(/[^\w.-]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
    const line = `Ignored, not a version tag: ${shown}`;
    assert.ok(result.log.includes(`${line}\n`) && result.summary.includes(`${line}\n`), result.log);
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

const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");

test("a warned run that makes no new tag ends red with the same report", () => {
  const warned = precheck({ release: released(), fix: true });
  const report = warned.output.match(/^report=(.+)$/m)?.[1];
  assert.ok(report && warned.log.includes(`::warning::${report}\n`), warned.output);
  assert.match(precheck({ fix: true }).output, /^report=$/m);

  const step = workflow.split("- name: Fail if nothing replaced a half-done release\n")[1].split("\n\n")[0];
  const condition = step.match(/^        if: (.*)$/m)[1];
  const holds = new Function("needs", "steps", `return (${condition});`);
  const runs = (text, tag) => holds({ precheck: { outputs: { report: text } } }, { release: { outputs: { tag } } });
  assert.deepEqual([runs(report, ""), runs(report, "v0.3.1"), runs("", "")], [true, false, false]);
  assert.match(step, /REPORT: \$\{\{ needs\.precheck\.outputs\.report \}\}/);
  assert.match(workflow, /report: \$\{\{ steps\.check\.outputs\.report \}\}/);

  const summary = join(mkdtempSync(join(tmpdir(), "summary-")), "summary");
  const script = step.split("        run: |\n")[1].replace(/^ {10}/gm, "");
  const env = { PATH: process.env.PATH, REPORT: report, GITHUB_STEP_SUMMARY: summary };
  const run = spawnSync("bash", ["-e", "-c", script], { encoding: "utf8", env });
  assert.equal(run.status, 1);
  assert.equal(run.stdout, `::error::${report}\n`);
  assert.equal(readFileSync(summary, "utf8"), `${report}\n`);
});

test("the release job reports only a version tag as its new release", () => {
  const line = workflow.match(/^ +echo "tag=\$\((git tag --points-at HEAD .*)\)" >> "\$GITHUB_OUTPUT"$/m)[1];
  for (const [tags, expected] of [["v9&x\nv0.3.0", "v0.3.0"], ["v9&x", ""]]) {
    const script = `git() { printf '%s\\n' "$TAGS"; }\nprintf %s "$(${line})"`;
    assert.equal(spawnSync("bash", ["-e", "-c", script], { encoding: "utf8", env: { TAGS: tags } }).stdout, expected);
  }
});

test("a complete release is nothing to do", () => {
  nothing(precheck());
});

test("up to v0.2.0, and while Pages is off, a release is complete without the site file", () => {
  for (const tag of ["v0.1.0", "v0.2.0"]) nothing(precheck({ tag, release: released(PAGE, SUM) }));
  nothing(precheck({ release: released(PAGE, SUM), env: { PAGES_ENABLED: "" } }));
  for (const tag of ["v0.2.1", "v1.0.0"]) assert.equal(precheck({ tag, release: released(PAGE, SUM) }).status, 1, tag);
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

test("the workflow looks every hour, away from minute 0", () => {
  assert.match(workflow, /^    - cron: "17 \* \* \* \*"$/m);
  assert.match(workflow, /PAGES_ENABLED: \$\{\{ vars\.PAGES_ENABLED \}\}/);
});

test("the jobs and the permissions of each are exactly these", () => {
  const [head, jobs] = workflow.split("\njobs:\n");
  const granted = (block, indent) => {
    const found = block.match(new RegExp(`^${indent}permissions:(.*)\\n((?:${indent}  .*\\n)*)`, "m"));
    if (!found) return null;
    const lines = found[2].split("\n").map((line) => line.replace(/#.*/, "").trim());
    return [found[1].trim(), ...lines].filter(Boolean);
  };
  const parts = jobs.split(/^  ([A-Za-z0-9_-]+):\n/m).slice(1);
  const found = {};
  for (let i = 0; i < parts.length; i += 2) found[parts[i]] = granted(parts[i + 1], "    ");
  assert.deepEqual(granted(head, ""), ["contents: read"]);
  assert.deepEqual(found, {
    precheck: ["contents: read", "actions: read", "issues: read"],
    release: ["contents: write", "issues: read"],
    build: null,
    restore: null,
    assets: ["contents: write", "issues: read"],
    pages: ["issues: read", "pages: write", "id-token: write"],
    live: ["contents: read"],
  });
});
