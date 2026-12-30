import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { findLostChanges, lostChangesMessage } from "./lost-changes.mjs";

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

  const findings = (options) => findLostChanges("main", "branch", { cwd, ...options });
  return { cwd, base, git, save, findings };
}

const file = "web/app.js";
const guard = "  enforceNewLimit(newLimit);";
const fixed = `first\n${guard}\nlast\n`;
const has = (findings, kind = "undone", pr = "60") => findings.some((f) => f.kind === kind && f.pr === pr);
function fix(r, text = fixed) {
  r.git("switch", "-q", "main");
  r.save("fix: enforce the limit (#60)", { [file]: text });
  r.git("switch", "-q", "branch");
}

test("A: a first commit made on a stale checkout sees a fix landed before it", (t) => {
  const r = repo(t);
  fix(r);
  r.save("own on stale main", { other: "work\n" });
  r.git("merge", "-q", "--no-edit", "main");
  r.save("bad resolution", { [file]: "first\nlast\n// own\n" });
  assert.ok(has(r.findings()));
});

test("B: a rebased commit still uses its older author date", (t) => {
  const r = repo(t);
  fix(r);
  r.git("reset", "--hard", "main");
  r.save("old work with bad rebased content", { [file]: "first\nlast\n// own\n" }, "@1699999999 +0000");
  assert.ok(has(r.findings()));
});

test("C: restarting from a squash still checks main changes made after the squash", (t) => {
  const r = repo(t);
  r.save("first PR", { other: "first work\n" });
  r.git("switch", "-q", "main");
  r.git("merge", "--squash", "branch");
  r.save("feat: first PR (#10)");
  fix(r);
  // Simulate a mistaken ours merge after main moved beyond the squash.
  r.git("merge", "-q", "-s", "ours", "--no-edit", "main");
  r.save("second PR", { other: "second work\n" });
  assert.ok(has(r.findings()));
});

test("D: an exact old file is flagged on a fresh branch from current main", (t) => {
  const r = repo(t);
  fix(r);
  r.git("reset", "--hard", "main");
  r.save("copy old file", { [file]: "first\n" });
  assert.ok(has(r.findings(), "old-file"));
  assert.equal(lostChangesMessage(r.findings({ body: "Replaces: #60" })), "");
});

test("E: a binary restored to an older blob is flagged", (t) => {
  const old = Buffer.from([0, 1, 2, 3, 10, 0, 5]);
  const r = repo(t, { "sprite.png": old });
  r.git("switch", "-q", "main");
  r.save("fix: update sprite (#60)", { "sprite.png": Buffer.from([0, 9, 9, 9, 10, 0, 7]) });
  r.git("switch", "-q", "branch");
  r.git("reset", "--hard", "main");
  r.save("copy old sprite", { "sprite.png": old });
  assert.ok(has(r.findings(), "old-file"));
});

test("F: the branch cannot disable line checks with gitattributes", (t) => {
  const r = repo(t);
  r.save("first work", { other: "work\n" });
  fix(r);
  r.git("merge", "-q", "--no-edit", "main");
  r.save("disable diff and lose guard", { ".gitattributes": "* -diff\n", [file]: "    first\nlast\n// own\n" });
  assert.ok(has(r.findings()));
});

test("G: CI requires Replaces even for a pure revert", (t) => {
  const r = repo(t);
  fix(r);
  r.git("reset", "--hard", "main");
  r.git("revert", "--no-edit", "main");
  assert.match(lostChangesMessage(r.findings()), /Replaces: #60/);
  assert.equal(lostChangesMessage(r.findings({ body: "Intentional.\r\nReplaces: #60, #64\r\n" })), "");
  for (const body of ["> Replaces: #60", "text Replaces: #60", "Replaces: #600", "Replaces: #60; touch injected"]) {
    assert.match(lostChangesMessage(r.findings({ body })), /Replaces: #60/, body);
  }
});

test("a commit that has no pull request number is named by its full SHA", (t) => {
  const r = repo(t);
  r.git("switch", "-q", "main");
  const direct = r.save("fix pushed straight to main", { [file]: fixed });
  r.git("switch", "-q", "branch");
  r.git("reset", "--hard", "main");
  r.save("copy old file", { [file]: "first\n" });
  assert.match(lostChangesMessage(r.findings()), new RegExp(`Replaces: ${direct}\\.$`));
  assert.equal(lostChangesMessage(r.findings({ body: `Replaces: #7, ${direct}` })), "");
  for (const body of [`Replaces: ${direct.slice(0, 12)}`, `Replaces: ${"0".repeat(40)}`, "Replaces: #undefined"]) {
    assert.match(lostChangesMessage(r.findings({ body })), /Replaces: /, body);
  }
});

test("a fresh revert with later edits in the same file still needs Replaces", (t) => {
  const tail = "last\nmore\nkeep\nthese\nlines\n";
  const r = repo(t, { [file]: `first\n${tail}` });
  fix(r, `first\n${guard}\n${tail}`);
  const fixedAt = r.git("rev-parse", "main");
  r.git("switch", "-q", "main");
  r.save("fix: independent later edit (#61)", { [file]: `first\n${guard}\n${tail}follow-up\n` });
  r.git("switch", "-q", "branch");
  r.git("reset", "--hard", "main");
  r.git("revert", "--no-edit", fixedAt);
  assert.ok(has(r.findings(), "revert"));
});

test("K: blame follows main's first parent and names the merge PR", (t) => {
  const r = repo(t);
  r.save("first work", { other: "work\n" });
  r.git("switch", "-qc", "fix", "main");
  r.save("add guard", { [file]: fixed });
  r.git("switch", "-q", "main");
  r.git("merge", "-q", "--no-ff", "-m", "Merge pull request #60 from contributor/fix", "fix");
  r.git("switch", "-q", "branch");
  r.git("merge", "-q", "--no-edit", "main");
  r.save("lose guard", { [file]: "first\nlast\n// own\n" });
  assert.ok(has(r.findings()));
});

test("revivals exclude short lines and text still in the file", (t) => {
  const retired = "return useTheOldScoringFunction();";
  const duplicate = "return useTheSharedScoringFunction();";
  const r = repo(t, { [file]: `first\n${retired}\n${duplicate}\nx();\nlast\n${duplicate}\n` });
  r.save("first work", { other: "work\n" });
  fix(r, `first\nlast\n${duplicate}\n`);
  r.git("merge", "-q", "--no-edit", "main");
  r.save("restore lines", { [file]: `first\n  ${retired}\n${duplicate}\nx();\nlast\n${duplicate}\n// own\n` });
  assert.deepEqual(r.findings().flatMap(({ lines }) => lines), [`  ${retired}`]);
});

test("the CLI refuses stale heads, missing commits and hostile PR text", (t) => {
  const r = repo(t);
  fix(r);
  const cli = fileURLToPath(new URL("./lost-changes.mjs", import.meta.url));
  const run = (base = "main", body = "") => spawnSync(process.execPath, [
    cli, base === "main" ? r.git("rev-parse", base) : base, r.git("rev-parse", "branch"),
  ], { cwd: r.cwd, env: { ...process.env, PR_BODY: body }, encoding: "utf8" });
  const stale = run();
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /Update it first/);
  assert.equal(stale.stderr.trim().split("\n").length, 1);
  assert.equal(run("f".repeat(40)).status, 1);
  r.git("reset", "--hard", "main");
  r.git("revert", "--no-edit", "main");
  assert.equal(run("main", "Replaces: #60; touch injected\n$(touch injected)").status, 1);
  assert.equal(r.git("status", "--porcelain"), "");
  assert.equal(run("main", "Replaces: #60").status, 0);
});
