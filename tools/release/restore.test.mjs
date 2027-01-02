// Packs, attaches and restores a site with the release workflow's own commands, against a stand-in for gh.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { decide } from "./precheck.mjs";

const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");
const job = (name) => workflow.split(`\n  ${name}:\n`)[1].split(/\n\n(?:  #.*\n)?  [a-z]+:\n/)[0];
const scriptOf = (jobName, stepName) =>
  job(jobName)
    .split(`- name: ${stepName}\n`)[1]
    .split(/        run: (?:&\w+ )?\|\n/)[1]
    .split(/^      (?:- |#)/m)[0]
    .replace(/^ {10}/gm, "");
const attachScript = scriptOf("assets", "Attach the files to the GitHub Release");
const restoreScript = scriptOf("restore", "Fetch the site of that release and check its digest");
const packLine = job("build").match(/tar -czf ai-ant-site\.tar\.gz .*/)[0];
const SITE = "ai-ant-site.tar.gz";
// The workflow lists an archive with `tar -tzif`, and only GNU tar has -i. macOS has bsdtar: these cases fail there.
const gnuTar = /GNU tar/.test(spawnSync("tar", ["--version"], { encoding: "utf8" }).stdout ?? "");
const needsGnuTar = { skip: !gnuTar && "needs GNU tar: macOS bsdtar has no -i" };

// Releases live in $STORE/<tag>/. As on GitHub, the digest of an asset is recorded when it is uploaded.
const FAKE_GH = `#!/usr/bin/env node
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { execFileSync } = require("child_process");
const args = process.argv.slice(2);
const after = (flag) => args[args.indexOf(flag) + 1];
const fail = (text) => { console.error(text); process.exit(1); };
const answer = (value) => process.stdout.write(execFileSync("jq", ["-r", after("--jq")], { input: JSON.stringify(value) }));
function release(tag) {
  const dir = path.join(process.env.STORE, tag);
  if (!fs.existsSync(dir)) fail("gh: Not Found (HTTP 404)");
  const file = (name) => path.join(dir, name);
  const meta = JSON.parse(fs.readFileSync(file("release.json"), "utf8"));
  return { file, meta, save: () => fs.writeFileSync(file("release.json"), JSON.stringify(meta)) };
}
if (args[0] === "api") {
  if (args[1].includes("/actions/workflows/ci.yml/runs")) answer({ total_count: 1 });
  else if (args[1].includes("/releases?")) process.stdout.write("[[]]");
  else {
    const { meta } = release(args[1].split("/releases/tags/")[1]);
    answer({ draft: meta.draft, assets: Object.entries(meta.assets).map(([name, digest]) => ({ name, digest })) });
  }
} else {
  const [, verb, tag, ...rest] = args;
  const { file, meta, save } = release(tag);
  if (verb === "view") console.log(Object.keys(meta.assets).join("\\n"));
  if (verb === "download") {
    const name = after("--pattern");
    if (!(name in meta.assets)) fail("no assets match the file pattern");
    fs.mkdirSync(after("--dir"), { recursive: true });
    fs.copyFileSync(file(name), path.join(after("--dir"), name));
  }
  if (verb === "upload") {
    for (const source of rest) {
      const name = path.basename(source);
      if (source.startsWith("--") || name in meta.assets) fail("refusing to replace " + name);
      fs.copyFileSync(source, file(name));
      meta.assets[name] = "sha256:" + crypto.createHash("sha256").update(fs.readFileSync(source)).digest("hex");
    }
    save();
  }
}
`;

const PLANTED = {
  "index.html": "<!doctype html>\n<p>good</p>\n",
  "simulation/version.json": '{"version":"0.2.0"}\n',
  "simulation/ant.wasm": Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 255]),
  "media/a b.webp": Buffer.alloc(70_000, 7),
};

const files = (dir) =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true })
      .filter((name) => statSync(join(dir, name)).isFile())
      .sort()
      .map((name) => [name, readFileSync(join(dir, name))]),
  );

// A repository with a tag, a release for it, and a built site packed as the build job packs it.
function world({ pages = "success", live = "success", draft = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "restore-"));
  const [bin, repo, built, store] = ["bin", "repo", "built", "store"].map((name) => join(root, name));
  for (const dir of [bin, repo, built, join(store, "v0.2.0")]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(bin, "gh"), FAKE_GH);
  chmodSync(join(bin, "gh"), 0o755);
  writeFileSync(join(store, "v0.2.0", "release.json"), JSON.stringify({ draft, assets: {} }));

  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@invalid", ...args], { cwd: repo });
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "feat: a");
  git("tag", "v0.2.0");

  for (const [name, content] of Object.entries(PLANTED)) {
    mkdirSync(dirname(join(built, "site", name)), { recursive: true });
    writeFileSync(join(built, "site", name), content);
  }
  writeFileSync(join(built, "ai-ant.html"), "page");
  writeFileSync(join(built, "ai-ant.html.sha256"), "sum");
  execFileSync("bash", ["-e", "-c", packLine], { cwd: built });

  const env = { PATH: `${bin}:${process.env.PATH}`, STORE: store, GH_REPO: "o/r", GITHUB_REPOSITORY: "o/r", HOME: root };
  const bash = (script, cwd, more) => spawnSync("bash", ["-e", "-c", script], { cwd, encoding: "utf8", env: { ...env, ...more } });
  const attach = () => {
    const dir = mkdtempSync(join(root, "assets-"));
    cpSync(built, dir, { recursive: true, filter: (path) => !path.endsWith("/site") });
    return bash(attachScript, dir, { TAG: "v0.2.0", PAGES: pages, LIVE: live });
  };
  const attached = attach();
  assert.equal(attached.status, 0, attached.stderr);

  // As the jobs run: `restore` needs `precheck`, and the deploy needs `restore`.
  const restore = (tag = "v0.2.0") => {
    const precheck = spawnSync(process.execPath, [fileURLToPath(new URL("./precheck.mjs", import.meta.url))], {
      cwd: repo,
      encoding: "utf8",
      env: { ...env, GIVEN_TAG: tag, RELEASES_PAUSED: "true" },
    });
    if (precheck.status !== 0) return { deploys: false, output: precheck.stdout + precheck.stderr };
    const dir = mkdtempSync(join(root, "restore-job-"));
    const run = bash(restoreScript, dir, { TAG: tag });
    return { deploys: run.status === 0, output: run.stdout + run.stderr, site: join(dir, "site") };
  };
  const release = () => JSON.parse(readFileSync(join(store, "v0.2.0", "release.json"), "utf8"));
  return { attach, restore, release, store, built };
}

test("a planted good release is restored byte for byte", needsGnuTar, () => {
  const { restore, built, release, attach } = world();
  const result = restore();
  assert.ok(result.deploys, result.output);
  assert.deepEqual(files(result.site), files(join(built, "site")));
  assert.deepEqual(Object.keys(files(result.site)), Object.keys(PLANTED).sort());

  // A later run adds nothing and replaces nothing.
  const before = release();
  assert.equal(attach().status, 0);
  assert.deepEqual(release(), before);
});

test("the site file is attached only after its deploy succeeded", () => {
  for (const pages of ["skipped", "failure", ""]) {
    const { release, restore } = world({ pages });
    assert.deepEqual(Object.keys(release().assets), ["ai-ant.html", "ai-ant.html.sha256"], pages);
    const result = restore();
    assert.equal(result.deploys, false);
    assert.match(result.output, /has no ai-ant-site\.tar\.gz with a recorded digest/);
  }
});

test("the site file is attached only after the live check passed", () => {
  for (const live of ["skipped", "failure", "cancelled", ""]) {
    const { release } = world({ live });
    assert.deepEqual(Object.keys(release().assets), ["ai-ant.html", "ai-ant.html.sha256"], live);
  }
});

test("a missing file, or one without a recorded digest, stops before the deploy", () => {
  const missing = world();
  const meta = missing.release();
  for (const digest of [undefined, null]) {
    meta.assets[SITE] = digest;
    writeFileSync(join(missing.store, "v0.2.0", "release.json"), JSON.stringify(meta));
    const result = missing.restore();
    assert.equal(result.deploys, false);
    assert.match(result.output, /has no ai-ant-site\.tar\.gz with a recorded digest/);
  }
});

test("one changed byte stops before the deploy, and nothing is unpacked", () => {
  const { restore, store } = world();
  const file = join(store, "v0.2.0", SITE);
  const bytes = readFileSync(file);
  bytes[bytes.length - 1] ^= 1;
  writeFileSync(file, bytes);
  const result = restore();
  assert.equal(result.deploys, false);
  assert.match(result.output, /does not match its recorded digest/);
  assert.equal(existsSync(result.site), false);
});

test("an unknown tag, no tag and a draft release stop before the deploy", () => {
  const good = world();
  const unknown = good.restore("v9.9.9");
  assert.equal(unknown.deploys, false);
  assert.match(unknown.output, /::error::Command failed: git rev-parse/);
  const none = good.restore("none");
  assert.equal(none.deploys, false);
  assert.match(none.output, /not a version tag/);

  const draft = world({ draft: true }).restore();
  assert.equal(draft.deploys, false);
  assert.match(draft.output, /v0\.2\.0 has no GitHub Release/);
});

// Swaps the attached site file for one made by `python`, and records its digest, so only its members are wrong.
function replaceSite(planted, python) {
  const { store } = planted;
  const file = join(store, "v0.2.0", SITE);
  const script = `import io, sys, tarfile
def add(archive, name, type=tarfile.REGTYPE, link="", data=b""):
    info = tarfile.TarInfo(name)
    info.type, info.linkname, info.size = type, link, len(data)
    archive.addfile(info, io.BytesIO(data))
with tarfile.open(sys.argv[1], "w:gz") as archive:
    add(archive, "index.html", data=b"good")
${python.replace(/^/gm, "    ")}
`;
  execFileSync("python3", ["-I", "-c", script, file]);
  record(planted);
}

// Records the digest of the site file as it is now.
function record({ store, release }) {
  const file = join(store, "v0.2.0", SITE);
  const meta = release();
  meta.assets[SITE] = `sha256:${createHash("sha256").update(readFileSync(file)).digest("hex")}`;
  writeFileSync(join(store, "v0.2.0", "release.json"), JSON.stringify(meta));
}

for (const [name, python] of [
  ["a symbolic link to outside", 'add(archive, "leak", tarfile.SYMTYPE, "/etc/hostname")'],
  ["a symbolic link to inside", 'add(archive, "copy", tarfile.SYMTYPE, "index.html")'],
  ["a hard link", 'add(archive, "copy", tarfile.LNKTYPE, "index.html")'],
  ["a path with ..", 'add(archive, "../escaped", data=b"x")'],
  ["an absolute path", 'add(archive, "/escaped", data=b"x")'],
  ["a named pipe", 'add(archive, "pipe", tarfile.FIFOTYPE)'],
]) {
  test(`an archive with ${name} and a matching digest is refused before anything is unpacked`, needsGnuTar, () => {
    const planted = world();
    replaceSite(planted, python);
    const result = planted.restore();
    assert.equal(result.deploys, false);
    assert.match(result.output, /Refused a link, a special file or an outside path/);
    assert.equal(existsSync(result.site), false);
  });
}

test("an archive of plain files and folders, made the same way, passes", needsGnuTar, () => {
  const planted = world();
  const version = '{"version":"0.2.0"}';
  const named = `add(archive, "./simulation/version.json", data=b'${version}')`;
  replaceSite(planted, `add(archive, "a", tarfile.DIRTYPE)\nadd(archive, "a/b..c", data=b"x")\n${named}`);
  const result = planted.restore();
  assert.ok(result.deploys, result.output);
  assert.deepEqual(files(result.site), {
    "a/b..c": Buffer.from("x"),
    "index.html": Buffer.from("good"),
    "simulation/version.json": Buffer.from(version),
  });
});

const flip = (bytes, at) => {
  bytes[at] ^= 1;
  return bytes;
};
// The second header starts at byte 1024: one header and one block of data come before it.
const inTar = (change) => (bytes) => gzipSync(change(gunzipSync(bytes)));

for (const [name, damage] of [
  ["a cut-off file", (bytes) => bytes.subarray(0, bytes.length - 20)],
  ["a wrong gzip checksum", (bytes) => flip(bytes, bytes.length - 8)],
  ["a damaged second header", inTar((tar) => flip(tar, 1024))],
  ["a zeroed second header", inTar((tar) => tar.fill(0, 1024, 1536))],
  // Cut exactly after the last member's data, 4 blocks after the first member's 2: only the end marker is missing.
  ["no end marker", inTar((tar) => tar.subarray(0, 6 * 512))],
  // Both readers succeed here. Only the count differs: tar reads on past the zeros, Python stops.
  ["a zeroed second member", inTar((tar) => tar.fill(0, 1024, 2048))],
]) {
  test(`${name} with a matching digest is refused before anything is unpacked`, () => {
    const planted = world();
    replaceSite(planted, 'add(archive, "a", data=b"x")\nadd(archive, "b", data=b"y")');
    const file = join(planted.store, "v0.2.0", SITE);
    writeFileSync(file, damage(readFileSync(file)));
    record(planted);
    const result = planted.restore();
    assert.equal(result.deploys, false);
    assert.match(result.output, /is damaged|member count that differs/);
    assert.equal(existsSync(result.site), false);
  });
}

for (const [name, python, message] of [
  ["one path written two ways", 'add(archive, "./index.html", data=b"other")', /two members with one path/],
  ["a file and a folder at one path", 'add(archive, "index.html", tarfile.DIRTYPE)', /two members with one path/],
  ["the site of another version", 'add(archive, "simulation/version.json", data=b\'{"version":"0.1.0"}\')', /this tag as its version/],
  ["no version", 'add(archive, "a", data=b"x")', /this tag as its version/],
  ["a version file that is not an object", 'add(archive, "simulation/version.json", data=b"[]")', /this tag as its version/],
  ["5,001 members", 'for n in range(5000):\n    add(archive, str(n))', /more than 5,000 members/],
  ["over 200 MB unpacked", 'add(archive, "big", data=bytes(200_000_000))', /more than 200 MB unpacked/],
]) {
  test(`an archive with ${name} is refused before anything is unpacked`, needsGnuTar, () => {
    const planted = world();
    replaceSite(planted, python);
    const result = planted.restore();
    assert.equal(result.deploys, false);
    assert.match(result.output, message);
    assert.equal(existsSync(result.site), false);
  });
}

// Which jobs a run starts, read from the workflow's own `needs` and `if` lines. As on GitHub, a condition
// without a status function also needs success from every job before it.
function ran({ inputs = {}, vars = {}, outputs, live = "success", attempt = 1 }) {
  const needs = {};
  const before = (name) => {
    const line = job(name).match(/^    needs: (.*)$/m)?.[1] ?? "";
    const direct = line.replace(/[[\]\s]/g, "").split(",").filter(Boolean);
    return [...direct, ...direct.flatMap(before)];
  };
  for (const name of ["precheck", "release", "build", "restore", "pages", "live", "assets", "fallback", "redeploy", "recheck"]) {
    const condition = (job(name).match(/^    if: (.*)$/m)?.[1] ?? "true").replace(/^\$\{\{|\}\}$/g, "");
    const implicit = !condition.includes("cancelled()") && before(name).some((n) => needs[n].result !== "success");
    const holds = new Function("needs", "inputs", "vars", "github", "cancelled", `return (${condition});`);
    const runs = !implicit && holds(needs, inputs, vars, { ref: "refs/heads/main", run_attempt: attempt }, () => false);
    needs[name] = { result: !runs ? "skipped" : name === "live" ? live : "success", outputs: outputs[name] ?? {} };
  }
  return Object.keys(needs).filter((name) => needs[name].result === "success");
}

test("each kind of run starts the expected jobs", () => {
  const on = { PAGES_ENABLED: "true" };
  const named = { precheck: { should_release: "false", tag: "v0.2.0" } };
  const normal = { precheck: { should_release: "true", tag: "" }, release: { tag: "v0.3.0" } };
  assert.deepEqual(ran({ inputs: { tag: "v0.2.0" }, vars: on, outputs: named }), ["precheck", "build", "pages", "live", "assets"]);
  assert.deepEqual(ran({ inputs: { tag: "v0.2.0", restore: true }, vars: on, outputs: named }), ["precheck", "restore", "pages", "live"]);
  assert.deepEqual(ran({ vars: on, outputs: normal }), ["precheck", "release", "build", "pages", "live", "assets"]);
  assert.deepEqual(ran({ outputs: normal }), ["precheck", "release", "build", "assets"]);
  assert.match(job("assets"), /^    if: \$\{\{ !cancelled\(\) && needs\.build\.result == 'success' \}\}$/m);
});

test("only a failed live check of a new release puts the last good site back, once", () => {
  const vars = { PAGES_ENABLED: "true" };
  const outputs = (verdict) => ({ precheck: { should_release: "true", tag: "" }, release: { tag: "v0.3.0" }, live: { verdict } });
  const chain = ["fallback", "redeploy", "recheck"];
  const started = (more) => ran({ vars, outputs: outputs("broken"), live: "failure", ...more }).filter((name) => chain.includes(name));

  assert.deepEqual(started(), chain);
  assert.deepEqual(started({ outputs: outputs("not-updated") }), chain);
  // No look at the site, a passed check, a second attempt, a rollback by hand or a named tag: nothing is put back.
  assert.deepEqual(started({ outputs: outputs("not-run") }), []);
  assert.deepEqual(started({ live: "success" }), []);
  assert.deepEqual(started({ outputs: outputs(undefined) }), []);
  assert.deepEqual(started({ outputs: outputs("passed"), live: "success" }), []);
  assert.deepEqual(started({ attempt: 2 }), []);
  assert.deepEqual(started({ vars: { ...vars, RELEASES_PAUSED: "true" } }), []);
  // On GitHub the output of a skipped job is empty. The model above needs that said.
  const named = { precheck: { should_release: "false", tag: "v0.2.0" }, release: { tag: "" }, live: { verdict: "broken" } };
  assert.deepEqual(started({ inputs: { tag: "v0.2.0" }, outputs: named }), []);
});

test("nothing follows the second look, so it cannot loop", () => {
  assert.doesNotMatch(workflow, /needs:.*\brecheck\b/);
  assert.equal(workflow.match(/uses: actions\/deploy-pages@/g).length, 2);
  assert.match(job("fallback"), /run: \*unpack\n/);
  assert.doesNotMatch(job("fallback"), /permissions:|actions\/checkout|tools\/|\.\/dev/);
  assert.doesNotMatch(job("redeploy"), /actions\/checkout|actions\/setup-node|tools\/|contents:/);
});

const pick = scriptOf("fallback", "Find the last good release");
const release = (tag, { site = true, draft = false, state = "uploaded" } = {}) => ({
  tag_name: tag,
  draft,
  prerelease: false,
  assets: site ? [{ name: SITE, state }] : [{ name: "ai-ant.html", state }],
});

// The job's own script, with a stand-in for gh that lists these releases.
function picked(releases, failed = "v0.10.0") {
  const dir = mkdtempSync(join(tmpdir(), "pick-"));
  writeFileSync(join(dir, "releases.json"), JSON.stringify([releases]));
  writeFileSync(join(dir, "gh"), `#!/bin/sh\ncase "$*" in *releases?*) cat "${dir}/releases.json" ;; *) echo abc ;; esac\n`, { mode: 0o755 });
  const [output, summary] = [join(dir, "output"), join(dir, "summary")];
  const env = { PATH: `${dir}:${process.env.PATH}`, GH_REPO: "o/r", FAILED: failed, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary };
  const run = spawnSync("bash", ["-e", "-c", pick], { cwd: dir, encoding: "utf8", env });
  return { status: run.status, log: run.stdout, output: existsSync(output) ? readFileSync(output, "utf8") : "" };
}

test("the last good release is the highest earlier one with a stored site", () => {
  const good = picked([
    release("v0.10.0", { site: false }),
    release("v0.9.0", { site: false }),
    release("v0.8.0", { state: "starter" }),
    release("v0.7.0", { draft: true }),
    release("v0.2.0"),
    release("v0.6.0"),
  ]);
  assert.equal(good.status, 0, good.log);
  assert.equal(good.output, "tag=v0.6.0\nsha=abc\n");
});

test("a stop issue does not hold the site that fallback puts back", () => {
  // The failed release has no site file, as `assets` leaves it.
  const releases = [release("v0.10.0", { site: false }), release("v0.9.0"), release("v0.2.0")];
  const tag = picked(releases).output.match(/^tag=(.*)$/m)[1];
  const api = (path) => {
    if (path.endsWith("/labels/stop")) return "stop";
    if (path.includes("/issues?")) return JSON.stringify([[{ number: 7 }]]);
    if (path.includes("/releases?")) return JSON.stringify([releases]);
    return path.includes("/releases/tags/") ? "false" : "1";
  };
  const git = () => "a".repeat(40);
  assert.equal(decide({ given: tag, repo: "o/r", git, api }).tag, "v0.9.0");
  assert.throws(() => decide({ given: "v0.2.0", repo: "o/r", git, api }), /only the last good release, v0\.9\.0/);
  for (const name of ["restore", "fallback", "redeploy"]) assert.doesNotMatch(job(name), /labels\/stop/, name);
});

test("nothing is put back over a newer release, or without a stored site", () => {
  for (const [releases, message] of [
    [[release("v0.11.0", { site: false }), release("v0.2.0")], /newer than v0\.10\.0 exists/],
    [[release("v0.10.0"), release("v0.2.0", { site: false })], /No earlier release has a stored site/],
  ]) {
    const result = picked(releases);
    assert.equal(result.status, 1, result.log);
    assert.match(result.log, message);
    assert.equal(result.output, "");
  }
});

test("the workflow deploys a restore only after its checks, without a build or a new permission", () => {
  assert.match(workflow, /GIVEN_TAG: \$\{\{ inputs\.tag \|\| \(inputs\.restore && 'none'\) \|\| '' \}\}/);
  assert.match(job("restore"), /^    needs: precheck\n    if: inputs\.restore\n/);
  assert.doesNotMatch(job("restore"), /permissions:|continue-on-error|actions\/checkout|tools\/|\.\/dev/);
  assert.ok(job("restore").indexOf("actions/upload-pages-artifact@") > job("restore").indexOf("archive.extractall("));
  assert.match(job("build"), /if: \$\{\{ !cancelled\(\) && !inputs\.restore && /);
  assert.match(job("pages"), /needs: \[precheck, release, build, restore\]/);
  assert.match(job("pages"), /\(needs\.build\.result == 'success' \|\| needs\.restore\.result == 'success'\) &&/);
  assert.match(job("assets"), /needs: \[precheck, release, build, pages, live\]/);
  assert.match(job("assets"), /PAGES: \$\{\{ needs\.pages\.result \}\}/);
});
