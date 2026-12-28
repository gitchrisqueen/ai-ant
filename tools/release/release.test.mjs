import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { layoutProblems, problems } from "./check-site.mjs";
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

test("site layout: one page, or a home page without the engine and the simulation under play/", () => {
  const site = (files) => {
    const root = mkdtempSync(join(tmpdir(), "layout-"));
    mkdirSync(join(root, "play"), { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
    return root;
  };
  const home = '<a href="play/">Play</a> <a href="https://example.com/">elsewhere</a> <!-- ant.wasm -->';
  const play = '<script src="app.js"></script>';
  const good = { "index.html": home, "play/index.html": play, "play/app.js": 'fetch("ant.wasm")' };
  assert.deepEqual(layoutProblems(site(good)), []);

  const cases = [
    [{ "index.html": home }, /page is missing/],
    [{ "play/index.html": play, "play/app.js": "" }, /page is missing/],
    [{ ...good, "index.html": '<link href="ant.wasm">', "ant.wasm": "" }, /home page refers to a \.wasm/],
    [{ ...good, "index.html": '<script src="home.js"></script>', "home.js": 'fetch("play/ant.wasm")' }, /home page refers to a \.wasm/],
    [{ ...good, "play/index.html": '<script src="gone.js"></script>' }, /gone\.js is not in the site/],
    [{ ...good, "index.html": '<a href="/play/">Play</a>' }, /server root/],
  ];
  for (const [files, expected] of cases) assert.match(layoutProblems(site(files)).join("\n"), expected);
});

test("every published page carries our licence and Blood's notice", () => {
  const root = mkdtempSync(join(tmpdir(), "notice-"));
  mkdirSync(join(root, "build", "site", "play"), { recursive: true });
  const pages = ["build/site/index.html", "build/site/play/index.html", "build/ai-ant.html"];
  for (const page of pages) writeFileSync(join(root, page), "<!DOCTYPE html>\n<title>x</title>\n");
  for (const file of ["LICENSE", "THIRD-PARTY-NOTICES.md"]) {
    writeFileSync(join(root, file), readFileSync(new URL(`../../${file}`, import.meta.url)));
  }
  execFileSync(process.execPath, [fileURLToPath(new URL("./prepare-site.mjs", import.meta.url)), root]);
  for (const page of pages) {
    const html = readFileSync(join(root, page), "utf8");
    for (const expected of ["Christopher Queen", "Copyright (c) 2026 Anomaly", "Permission is hereby granted"]) {
      assert.ok(html.includes(expected), `${page}: ${expected}`);
    }
  }
  assert.ok(readFileSync(join(root, "build/site/THIRD-PARTY-NOTICES.txt"), "utf8").includes("Anomaly"));
});
