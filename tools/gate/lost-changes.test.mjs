import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { findLostChanges, inspectMerge, lostChangesMessage } from "./lost-changes.mjs";

function repo(t, initial = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "ai-ant-lost-changes-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  let time = 0;
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.name", "test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  const write = (file, value) => {
    const path = join(cwd, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, value);
  };
  const save = (title, files = {}, authored = "") => {
    for (const [file, value] of Object.entries(files)) write(file, value);
    git("add", "-A");
    const date = `@170000${String(time++).padStart(4, "0")} +0000`;
    execFileSync("git", ["commit", "-qm", title, "--allow-empty"], {
      cwd, env: { ...process.env, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: authored || date },
    });
    return git("rev-parse", "HEAD");
  };
  const base = save("base", { "web/app.js": "first\n", ...initial });
  git("switch", "-qc", "branch");
  const inspect = (extra) => inspectMerge("main", "branch", { cwd, ...extra });
  const findings = (opts) => findLostChanges(inspect(), { cwd, ...opts }).findings;
  return { cwd, git, save, base, inspect, findings };
}

test("a branch behind main can merge independent files and keep the newer main file", (t) => {
  const r = repo(t);
  const head = r.save("branch", { "web/branch.js": "new branch file\n" });
  assert.equal(r.inspect().tree, r.git("rev-parse", head + "^{tree}"), "up-to-date branches give exactly the head tree");
  r.git("switch", "-q", "main");
  r.save("fix: keep this (#10)", { "web/app.js": "newer main work\n" });
  const result = r.inspect({ gateBase: r.base });
  assert.deepEqual(result.reasons, []);
  assert.equal(r.git("show", result.tree + ":web/app.js"), "newer main work");
  assert.equal(r.git("show", result.tree + ":web/branch.js"), "new branch file");
});

test("the same file needs an update even if Git can merge it", (t) => {
  const r = repo(t, { "web/app.js": "first\n\nmiddle\n\nlast\n" });
  r.save("branch", { "web/app.js": "edit first\n\nmiddle\n\nlast\n" });
  r.git("switch", "-q", "main");
  r.save("main", { "web/app.js": "first\n\nmiddle\n\nedit last\n" });
  assert.deepEqual(r.inspect().reasons, ['shared files: "web/app.js"']);
});

test("Git conflicts also block when the two sides have no exact path in common", (t) => {
  const r = repo(t);
  r.save("branch", { "new/path": "file in a directory\n" });
  r.git("switch", "-q", "main");
  r.save("main", { new: "file where branch adds a directory\n" });
  assert.deepEqual(r.inspect().reasons, ["Git reports a merge conflict"]);
  assert.throws(() => r.findings(), /until Git can merge/);
});

test("behaviour and main-side check changes require a branch update", (t) => {
  const r = repo(t);
  r.save("branch", { "core/step.blood": "new engine code\n" });
  r.git("switch", "-q", "main");
  r.save("docs", { "AGENTS.md": "more documentation\n" });
  assert.deepEqual(r.inspect().reasons, []);
  r.save("main", { "arena/entry.json": "{}\n", ".github/workflows/test.yml": "name: new checks\n" });
  assert.match(r.inspect().reasons.join("\n"), /behaviour|engine, scenarios or Arena/);
  assert.match(r.inspect().reasons.join("\n"), /main changed checks or build files/);
});

function undone(t) {
  const r = repo(t);
  r.save("start branch", { "web/new.js": "start other work\n" }, "@1800000000 +0000");
  r.git("switch", "-q", "main");
  r.save("fix: add a guard (#60)", { "web/app.js": "first\n  enforceNewLimit(newLimit);\n}\n" });
  r.git("switch", "-q", "branch");
  r.git("merge", "-q", "--no-edit", "main");
  r.save("accidentally copy old file over guard", { "web/app.js": "    first\n\n" });
  return r;
}

test("blame identifies undone lines by committer time and ignores whitespace and brackets", (t) => {
  const r = undone(t);
  assert.deepEqual(r.inspect().reasons, []);
  const found = r.findings();
  assert.deepEqual(found.map(({ kind, file, pr, lines }) => ({ kind, file, pr, lines })), [
    { kind: "undone", file: "web/app.js", pr: "60", lines: ["  enforceNewLimit(newLimit);"] },
  ]);
  assert.match(lostChangesMessage(found), /fix: add a guard \(#60\)[\s\S]*web\/app.js[\s\S]*Replaces: #60/);
});

test("a path changing from a file to a directory still attributes the removed lines", (t) => {
  const r = undone(t);
  r.git("reset", "--hard", "HEAD^");
  r.git("rm", "web/app.js");
  r.save("replace file with directory", { "web/app.js/child": "new content\n" });
  assert.deepEqual(r.findings().map(({ file, lines }) => ({ file, lines })), [
    { file: "web/app.js", lines: ["  enforceNewLimit(newLimit);"] },
  ]);
});

test("an exact Replaces line acknowledges only the named squash PRs", (t) => {
  const r = undone(t);
  assert.equal(lostChangesMessage(r.findings({ body: "Intentional.\r\n\r\nReplaces: #60, #64\r\n" })), "");
  for (const body of ["> Replaces: #60", "text Replaces: #60", "Replaces: #64", "Replaces: #600", "Replaces: #60 "]) {
    assert.match(lostChangesMessage(r.findings({ body })), /Replaces: #60/, body);
  }
});

test("the check detects revived lines only when main no longer has them in the file", (t) => {
  const retired = "return useTheOldScoringFunction();";
  const duplicate = "return useTheSharedScoringFunction();";
  const r = repo(t, { "web/app.js": `first\n  ${retired}\n  ${duplicate}\n  x();\n\nlast\n${duplicate}\n` });
  r.save("start branch", { "web/new.js": "start other work\n" });
  r.git("switch", "-q", "main");
  r.save("fix: retire old scoring (#64)", { "web/app.js": `first\n\nlast\n${duplicate}\n` });
  r.git("switch", "-q", "branch");
  r.git("merge", "-q", "--no-edit", "main");
  r.save("revive old implementation", { "web/app.js": `first\n    ${retired}\n  ${duplicate}\n  x();\n\nlast\n${duplicate}\n` });
  assert.deepEqual(r.findings().map(({ kind, pr, lines }) => ({ kind, pr, lines })), [
    { kind: "revived", pr: "64", lines: [`    ${retired}`] },
  ]);
});

test("a reused branch starts after its old squash-merged prefix", (t) => {
  const r = repo(t);
  r.save("first PR work", { "web/new.js": "old PR work\n" });
  r.save("more first PR work", { "web/other.js": "more old PR work\n" });
  r.git("switch", "-q", "main");
  r.save("docs: an independent change before the squash (#9)", { "other.md": "independent main work\n" });
  r.git("merge", "-q", "--squash", "branch");
  r.save("feat: the first PR landed (#10)");
  r.save("fix: old guard (#11)", { "web/app.js": "first\noldGuardShouldRemain();\n" });
  r.git("switch", "-q", "branch");
  r.git("merge", "-q", "--no-edit", "main");
  r.save("second PR starts", { "web/other.js": "second PR work\n" });
  r.git("switch", "-q", "main");
  r.save("fix: recent guard (#12)", { "web/app.js": "first\noldGuardShouldRemain();\nnewGuardShouldRemain();\n" });
  r.git("switch", "-q", "branch");
  r.git("merge", "-q", "--no-edit", "main");
  r.save("remove both guards", { "web/app.js": "first\n" });
  assert.deepEqual(r.findings().map(({ pr }) => pr), ["12"]);
});

test("the exact revert of a recent squash is exempt", (t) => {
  const r = repo(t);
  r.save("start branch");
  r.git("switch", "-q", "main");
  r.save("fix: add a guard (#60)", { "web/app.js": "first\n  enforceNewLimit(newLimit);\n" });
  r.git("switch", "-q", "branch");
  r.git("merge", "-q", "--no-edit", "main");
  r.git("revert", "--no-edit", "main");
  assert.deepEqual(findLostChanges(r.inspect(), { cwd: r.cwd }), { revert: true, findings: [] });
});

const cli = fileURLToPath(new URL("./lost-changes.mjs", import.meta.url));
test("the CI entry point treats hostile PR text as data", (t) => {
  const r = undone(t);
  const run = (body) => spawnSync(process.execPath, [cli, r.git("rev-parse", "main"), r.git("rev-parse", "branch")], {
    cwd: r.cwd, env: { ...process.env, PR_BODY: body }, encoding: "utf8",
  });
  const bad = run('Replaces: #60; touch injected\n$(touch injected)\n::error::fake annotation');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Removes work from/);
  assert.equal(r.git("status", "--porcelain"), "");
  assert.equal(run("Replaces: #60").status, 0);
});

test("the CI entry point fails closed when git cannot answer", (t) => {
  const r = repo(t);
  const result = spawnSync(process.execPath, [cli, "f".repeat(40), r.base], { cwd: r.cwd, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Lost-changes check failed:/);
});
