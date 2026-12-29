// A release that stopped halfway is finished by the next run: precheck.mjs and the workflow's own attach script,
// against a stand-in for gh.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");
const attachScript = workflow
  .split("- name: Attach the files to the GitHub Release\n")[1]
  .split("        run: |\n")[1]
  .split(/^  # Off unless the owner/m)[0]
  .replace(/^ {10}/gm, "");

const BOT = "github-actions[bot]";
const PAGE = "ai-ant.html";
const SUM = "ai-ant.html.sha256";
const SITE = "ai-ant-site.tar.gz";
const TAG = "v0.2.0";
const hex = (bytes) => createHash("sha256").update(bytes).digest("hex");
const BUILT = { [PAGE]: "page", [SUM]: `${hex("page")}  ${PAGE}\n`, [SITE]: "site" };

// The state of GitHub is one JSON file. Each call is logged. `--jq` is run by the real jq.
const FAKE_GH = `#!/usr/bin/env node
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { execFileSync } = require("child_process");
const args = process.argv.slice(2);
const after = (flag) => args[args.indexOf(flag) + 1];
const fail = (text) => { console.error(text); process.exit(1); };
const state = JSON.parse(fs.readFileSync(process.env.STATE, "utf8"));
const save = () => fs.writeFileSync(process.env.STATE, JSON.stringify(state));
state.calls.push(args.slice(0, 2).join(" "));
save();
const jq = (value) => process.stdout.write(execFileSync("jq", ["-c", "-r", after("--jq")], { input: JSON.stringify(value) }));
const digest = (text) => "sha256:" + crypto.createHash("sha256").update(text).digest("hex");
const release = state.release;
if (args[0] === "api") {
  const url = args[1];
  if (url.endsWith("/labels/stop")) jq({ name: "stop" });
  else if (url.includes("/issues?labels=stop")) process.stdout.write(JSON.stringify([state.stops]));
  else if (url.includes("/workflows/ci.yml/runs")) jq({ total_count: state.ci });
  else if (url.includes("/workflows/release.yml/runs"))
    jq({ total_count: state.runs.length, workflow_runs: state.runs.map((display_title) => ({ display_title })) });
  else if (url.includes("/git/ref/notes/")) {
    if (!state.note) fail("gh: Not Found (HTTP 404)");
    jq({ ref: "refs/" + url.split("/git/ref/")[1] });
  } else {
    if (!release || release.draft) fail("gh: Not Found (HTTP 404)");
    jq({ draft: false, published_at: "2026-01-01T00:00:00Z", author: { login: release.author },
      assets: Object.entries(release.assets).map(([name, a]) => ({ name, digest: a.digest, uploader: { login: a.uploader } })) });
  }
} else {
  const [, verb, , ...rest] = args;
  if (verb === "create") {
    if (release) fail("already exists");
    state.release = { author: "${BOT}", assets: {} };
    save();
  } else {
    if (!release) fail("release not found");
    if (verb === "view") {
      if (args.includes("isDraft")) jq({ isDraft: Boolean(release.draft) });
      else console.log(Object.keys(release.assets).join("\\n"));
    }
    if (verb === "download") {
      const name = after("--pattern");
      if (args.includes("--output")) process.stdout.write(release.assets[name].text);
      else {
        fs.mkdirSync(after("--dir"), { recursive: true });
        fs.writeFileSync(path.join(after("--dir"), name), release.assets[name].text);
      }
    }
    if (verb === "upload") {
      for (const file of rest) {
        const name = path.basename(file);
        if (file.startsWith("--") || name in release.assets) fail("refusing to replace " + name);
        const text = fs.readFileSync(file, "utf8");
        release.assets[name] = { text, digest: digest(text), uploader: "${BOT}" };
      }
      save();
    }
  }
}
`;

const asset = (name, more) => ({ text: BUILT[name], digest: `sha256:${hex(BUILT[name])}`, uploader: BOT, ...more });
const released = (...names) => ({ author: BOT, assets: Object.fromEntries(names.map((name) => [name, asset(name)])) });

// A repository with the tag, plus a docs commit, or a fix when `fix` is set. `release: null` is a tag without one.
function world({ release = released(), fix = false, ...github } = {}) {
  const root = mkdtempSync(join(tmpdir(), "finish-"));
  const [bin, repo] = ["bin", "repo"].map((name) => join(root, name));
  for (const dir of [bin, repo]) mkdirSync(dir);
  writeFileSync(join(bin, "gh"), FAKE_GH);
  chmodSync(join(bin, "gh"), 0o755);
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", ...args], { cwd: repo, encoding: "utf8" }).trim();
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "feat: a");
  git("tag", TAG);
  const tagged = git("rev-parse", "HEAD");
  git("commit", "-q", "--allow-empty", "-m", fix ? "fix: b" : "docs: b");

  const file = join(root, "state.json");
  writeFileSync(file, JSON.stringify({ release, stops: [], runs: [], note: true, ci: 1, calls: [], ...github }));
  const state = () => JSON.parse(readFileSync(file, "utf8"));
  const env = { PATH: `${bin}:${process.env.PATH}`, STATE: file, HOME: root, GITHUB_REPOSITORY: "o/r", GH_REPO: "o/r" };

  const precheck = ({ pages = "true", paused = "false" } = {}) => {
    const output = join(root, "output");
    writeFileSync(output, "");
    const run = spawnSync(process.execPath, [fileURLToPath(new URL("./precheck.mjs", import.meta.url))], {
      cwd: repo,
      encoding: "utf8",
      env: { ...env, GITHUB_OUTPUT: output, PAGES_ENABLED: pages, RELEASES_PAUSED: paused },
    });
    const outputs = Object.fromEntries(readFileSync(output, "utf8").split("\n").filter(Boolean).map((line) => line.split("=")));
    return { status: run.status, message: run.stdout.trim(), ...outputs };
  };
  // What the `assets` job does after the build, and after `pages` ended as `deploy`.
  const attach = ({ create = "false", deploy = "success" } = {}) => {
    const dir = mkdtempSync(join(root, "assets-"));
    for (const [name, text] of Object.entries(BUILT)) writeFileSync(join(dir, name), text);
    const run = spawnSync("bash", ["-e", "-c", attachScript], {
      cwd: dir,
      encoding: "utf8",
      env: { ...env, TAG, PAGES: deploy, CREATE: create },
    });
    return { status: run.status, output: run.stdout + run.stderr };
  };
  return { precheck, attach, state, tagged };
}

const attached = (planted) => Object.keys(planted.state().release.assets).sort();
const nothing = (result) => {
  assert.equal(result.status, 0, result.message);
  assert.equal(result.should_release, "false");
  assert.equal(result.tag, "", result.message);
};

for (const [name, release] of [
  ["after the tag was pushed", null],
  ["after the GitHub Release, before its files", released()],
  ["after one file", released(PAGE)],
  ["after the files, before the deploy", released(PAGE, SUM)],
]) {
  test(`a run that stopped ${name} is finished by the next run, and the run after that does nothing`, () => {
    const planted = world({ release });
    const first = planted.precheck();
    assert.equal(first.status, 0, first.message);
    assert.deepEqual(
      [first.should_release, first.tag, first.sha, first.create],
      ["false", TAG, planted.tagged, String(release === null)],
    );
    const result = planted.attach({ create: first.create });
    assert.equal(result.status, 0, result.output);
    assert.deepEqual(attached(planted), [SITE, PAGE, SUM].sort());
    nothing(planted.precheck());
  });
}

test("a failed deploy leaves no site file, so the next run tries again", () => {
  const planted = world({ release: null });
  assert.equal(planted.attach({ create: planted.precheck().create, deploy: "failure" }).status, 0);
  assert.deepEqual(attached(planted), [PAGE, SUM]);
  assert.equal(planted.precheck().tag, TAG);
});

// The same after a failed live check, and after an older version was restored from a complete release.
test("a complete release costs one question and nothing is downloaded or deployed", () => {
  const planted = world({ release: released(PAGE, SUM, SITE), runs: ["rebuild v0.1.0"] });
  nothing(planted.precheck());
  assert.ok(planted.state().calls.every((call) => /^api repos\/o\/r\/releases\/tags\/v0\.2\.0$/.test(call)), String(planted.state().calls));
});

test("with Pages off, the two files make a release complete", () => {
  nothing(world({ release: released(PAGE, SUM) }).precheck({ pages: "" }));
  assert.equal(world({ release: released(PAGE) }).precheck({ pages: "" }).tag, TAG);
});

test("a release that had its site live and lost a file is left to a person", () => {
  const result = world({ release: released(SITE) }).precheck();
  nothing(result);
  assert.match(result.message, /a person has to look at/);
});

test("a new releasable commit is released first", () => {
  const result = world({ fix: true }).precheck();
  assert.deepEqual([result.should_release, result.tag], ["true", ""]);
});

for (const release of [null, released()]) {
  const name = release ? "a release without files" : "a tag without a release";

  test(`an open stop issue holds ${name}`, () => {
    const result = world({ release, stops: [{ number: 7 }] }).precheck();
    nothing(result);
    assert.match(result.message, /stopped by open issue #7/);
  });

  test(`paused releases hold ${name}`, () => {
    const result = world({ release }).precheck({ paused: "true" });
    nothing(result);
    assert.match(result.message, /Releases are paused/);
  });
}

test("after an older version was put back by hand, the newer one is not pushed again", () => {
  const planted = world({ release: released(PAGE, SUM), runs: ["release", "rebuild v0.1.0"] });
  const result = planted.precheck();
  nothing(result);
  assert.match(result.message, /an older version was put back by hand/);

  const bare = world({ release: null, runs: ["rebuild v0.1.0"] }).precheck();
  assert.equal(bare.status, 1);
  assert.match(bare.message, /has no GitHub Release/);

  // A rebuild of the newest tag itself is no rollback.
  assert.equal(world({ runs: [`rebuild ${TAG}`, "release"] }).precheck().tag, TAG);
});

test("a release or a file that this workflow did not make is left alone", () => {
  for (const release of [
    { ...released(), author: "someone" },
    { author: BOT, assets: { [PAGE]: asset(PAGE, { uploader: "someone" }) } },
  ]) {
    const result = world({ release }).precheck();
    nothing(result);
    assert.match(result.message, /this workflow did not make all of it/);
  }
  const tag = world({ release: null, note: false }).precheck();
  assert.equal(tag.status, 1);
  assert.match(tag.message, /has no GitHub Release/);
});

test("a wrong or missing digest, or a checksum of another page, is refused", () => {
  for (const [assets, message] of [
    [{ [PAGE]: asset(PAGE, { digest: `sha256:${"0".repeat(64)}` }) }, /ai-ant\.html of v0\.2\.0 does not match/],
    [{ [PAGE]: asset(PAGE, { digest: null }) }, /does not match a recorded digest/],
    [{ [PAGE]: asset(PAGE), [SUM]: asset(SUM, { text: "x", digest: `sha256:${hex("x")}` }) }, /is not the checksum/],
  ]) {
    const result = world({ release: { author: BOT, assets } }).precheck();
    assert.equal(result.status, 1, result.message);
    assert.match(result.message, message);
    assert.equal(result.tag, undefined);
  }
});

test("a tag whose commit has no successful ci run is not built", () => {
  const result = world({ ci: 0 }).precheck();
  nothing(result);
  assert.match(result.message, /ci has not succeeded/);
});

test("a draft release is not published or filled by the create step", () => {
  const planted = world({ release: { author: BOT, draft: true, assets: {} } });
  const result = planted.attach({ create: "true" });
  assert.notEqual(result.status, 0);
  assert.match(result.output, /has a draft release/);
  assert.deepEqual(attached(planted), []);
});

test("the workflow looks every hour and passes on what the finishing run needs", () => {
  assert.match(workflow, /^    - cron: "17 \* \* \* \*"$/m);
  assert.match(workflow, /PAGES_ENABLED: \$\{\{ vars\.PAGES_ENABLED \}\}/);
  assert.match(workflow, /create: \$\{\{ steps\.check\.outputs\.create \}\}/);
  assert.match(workflow, /CREATE: \$\{\{ needs\.precheck\.outputs\.create \}\}/);
  assert.match(workflow, /^concurrency:\n  group: release\n  cancel-in-progress: false$/m);
});
