import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { Refused, sortPullRequest } from "../league/league.mjs";

const entry = JSON.stringify({ format: 1, name: "my-colony", author: "octo", brain: 0, settings: { 5: 0.4 } });

/** The message the check gives for a pull request that adds these files. */
function message(t, paths) {
  const root = mkdtempSync(join(tmpdir(), "ai-ant-league-name-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const piped = { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] };
  const git = (...args) => execFileSync("git", args, piped).trim();
  const commit = () => {
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "c");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  const base = commit();
  for (const path of paths) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), entry);
  }
  try {
    sortPullRequest(base, commit(), { root, login: "octo", fork: true });
  } catch (err) {
    assert.ok(err instanceof Refused);
    return err.message;
  }
  return assert.fail("the check accepted the pull request");
}

test("a wrong name in a one-file pull request is not told to split it", async (t) => {
  const paths = [
    "arena/league/entries/Octo/my-colony.json",
    "arena/league/entries/octo/My-Colony.json",
    "arena/league/entries/octo/ab.json",
  ];
  for (const path of paths) {
    await t.test(path, (sub) => {
      const text = message(sub, [path]);
      assert.match(text, /exactly one file/);
      assert.match(text, /3 to 24 characters/);
      assert.doesNotMatch(text, /Split this pull request/);
    });
  }
});

test("a pull request with two files is still told to split it", (t) => {
  assert.match(message(t, ["arena/league/entries/octo/my-colony.json", "notes.txt"]), /Split this pull request/);
});
