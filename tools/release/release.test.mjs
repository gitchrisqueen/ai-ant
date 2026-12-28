import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { problems } from "./check-site.mjs";
import { releasable } from "./precheck.mjs";

test("releasable commit messages", () => {
  for (const message of ["fix: a", "feat(web): a", "perf: a", "revert: a", "docs!: a", "chore: a\n\nBREAKING CHANGE: b"]) {
    assert.equal(releasable(message), true, message);
  }
  for (const message of ["docs: a", "ci(deps): a", "chore: fix: a", "Merge branch 'x'"]) {
    assert.equal(releasable(message), false, message);
  }
});

test("site check accepts plain files and refuses the rest", () => {
  const dir = () => mkdtempSync(join(tmpdir(), "site-"));
  const good = dir();
  writeFileSync(join(good, "a.js"), "export const a = 1;\n");
  assert.deepEqual(problems(good), []);

  for (const [name, text] of [
    ["a.md", "x"],
    ["a.js.map", "{}"],
    [".env", "x"],
    ["a.js", "//# sourceMappingURL=a.js.map"],
    ["a.json", '"/home/someone/project"'],
  ]) {
    const bad = dir();
    writeFileSync(join(bad, name), text);
    assert.equal(problems(bad).length > 0, true, name);
  }

  for (const name of ["arena/cli.mjs", "arena/tune.mjs", "arena/loader.mjs", "arena/worker.mjs", "arena/package.json"]) {
    const bad = dir();
    mkdirSync(join(bad, "arena"));
    writeFileSync(join(bad, name), "{}");
    assert.equal(problems(bad).length, 1, name);
  }

  const linked = dir();
  symlinkSync(good, join(linked, "link"));
  assert.equal(problems(linked).length, 1);
});
