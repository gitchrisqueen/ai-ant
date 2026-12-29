import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { layoutProblems, listProblems, problems } from "./check-site.mjs";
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

test("site layout: one page, or a home page without the engine and the simulation under simulation/", () => {
  const site = (files) => {
    const root = mkdtempSync(join(tmpdir(), "layout-"));
    mkdirSync(join(root, "simulation"), { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
    return root;
  };
  const home = '<a href="simulation/">Start</a> <a href="https://example.com/">elsewhere</a> <!-- ant.wasm -->';
  const play = '<script src="app.js"></script>';
  const flags = "export const AI_MODELS = false;\n";
  const good = { "index.html": home, "simulation/index.html": play, "simulation/app.js": 'fetch("ant.wasm")' };
  assert.deepEqual(layoutProblems(site(good)), []);
  assert.deepEqual(layoutProblems(site({ ...good, "simulation/flags.js": flags })), []);

  const cases = [
    [{ "index.html": home }, /page is missing/],
    [{ "simulation/index.html": play, "simulation/app.js": "" }, /page is missing/],
    [{ ...good, "index.html": '<link href="ant.wasm">', "ant.wasm": "" }, /home page refers to a \.wasm/],
    [{ ...good, "index.html": '<script src="home.js"></script>', "home.js": 'fetch("simulation/ant.wasm")' }, /home page refers to a \.wasm/],
    [{ ...good, "simulation/index.html": '<script src="gone.js"></script>' }, /gone\.js is not in the site/],
    [{ ...good, "index.html": '<a href="/simulation/">Start</a>' }, /server root/],
    [{ ...good, "index.html": '<img srcset="a.webp 1x, gone.webp 2x" src="a.webp">', "a.webp": "" }, /gone\.webp is not in the site/],
    [{ ...good, "simulation/flags.js": "export const AI_MODELS = true;\n" }, /AI_MODELS = false/],
    [{ ...good, "simulation/flags.js": "// AI_MODELS = false\nexport const AI_MODELS = 1;\n" }, /AI_MODELS = false/],
    [{ ...good, "simulation/app.js": 'fetch("https://huggingface.co/model")' }, /model host or runtime/],
    [{ ...good, "simulation/app.js": 'import("https://cdn.jsdelivr.net/npm/@wllama/wllama")' }, /model host or runtime/],
  ];
  for (const [files, expected] of cases) assert.match(layoutProblems(site(files)).join("\n"), expected);
});

test("every published page carries our licence and Blood's notice", () => {
  const root = mkdtempSync(join(tmpdir(), "notice-"));
  mkdirSync(join(root, "build", "site", "simulation"), { recursive: true });
  const pages = ["build/site/index.html", "build/site/simulation/index.html", "build/ai-ant.html"];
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

test("a repository with a home page must build both pages, one without may build one", () => {
  const root = mkdtempSync(join(tmpdir(), "tree-"));
  const site = join(root, "build", "site");
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, "index.html"), "<p>x</p>");
  assert.deepEqual(layoutProblems(site), []);
  mkdirSync(join(root, "web", "home"), { recursive: true });
  assert.match(layoutProblems(site).join("\n"), /simulation\/index\.html: page is missing/);
});

test("video is allowed, and a page that can load a model is refused", () => {
  const root = mkdtempSync(join(tmpdir(), "media-"));
  writeFileSync(join(root, "a.mp4"), "x");
  writeFileSync(join(root, "a.webm"), "x");
  writeFileSync(join(root, "a.jpg"), "x");
  assert.deepEqual(problems(root), []);
  for (const [name, text] of [
    ["ai-ant.html", "<script>const AI_MODELS = true;</script>"],
    ["ai-ant.html", '<button data-strat-mode="ai">AI model</button>'],
    ["ai-ant.html", '<script>const u = "https://huggingface.co/x";</script>'],
    ["ai-ant.html", '<script>// AI_MODELS = false\nfetch("https://huggingface.co/x");</script>'],
    ["ai-ant.html", '<!-- AI_MODELS = false --><script>const u = "https://huggingface.co/x";</script>'],
    ["ai-ant.html", '<script>const r = "transformers.js";</script>'],
    ["ai-ant.html", '<script>const r = "wllama";</script>'],
    ["strategist/worker.js", ""],
    ["strategist/adapters/index.js", ""],
  ]) {
    const bad = mkdtempSync(join(tmpdir(), "model-"));
    mkdirSync(join(bad, "strategist", "adapters"), { recursive: true });
    writeFileSync(join(bad, name), text);
    assert.equal(problems(bad).length > 0, true, name);
  }
});

test("external scripts, styles, workers, imports and fetches are refused, even beside flags.js; ordinary links stay allowed", () => {
  const site = (files) => {
    const root = mkdtempSync(join(tmpdir(), "origin-"));
    mkdirSync(join(root, "simulation"), { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
    return root;
  };
  const home = '<link rel="canonical" href="https://example.com/"><script type="application/ld+json">{"url":"https://example.com/"}</script><a href="simulation/">Start</a> <a href="https://example.com/">elsewhere</a>';
  const play = '<script src="app.js"></script><link rel="stylesheet" href="styles.css">';
  const good = { "index.html": home, "simulation/index.html": play, "simulation/app.js": 'fetch("./ant.wasm");', "simulation/styles.css": "body{}" };
  const checkBoth = (files) => [...problems(site(files)), ...layoutProblems(site(files))];
  assert.deepEqual(checkBoth(good), []);

  const flagged = { ...good, "simulation/flags.js": "export const AI_MODELS = false;\n" };
  assert.deepEqual(checkBoth(flagged), []);

  const badCases = [
    ["hf fetch in app.js beside flags.js", { ...flagged, "simulation/app.js": 'fetch("https://huggingface.co/model.bin");' }],
    ["hf host in another js file beside flags.js", { ...flagged, "simulation/extra.js": 'export const h = "huggingface.co";' }],
    ["external script src", { ...good, "simulation/index.html": '<script src="https://example.org/model.js"></script>' }],
    ["external script src after data-src", { ...good, "simulation/index.html": '<script data-src="./app.js" src="https://example.com/helper.js"></script>' }],
    ["external base href", { ...good, "simulation/index.html": '<base href="https://example.com/"><script src="./app.js"></script>' }],
    ["external stylesheet link", { ...good, "simulation/index.html": `${play}<link rel="stylesheet" href="https://example.org/s.css">` }],
    ["external css @import", { ...good, "simulation/styles.css": '@import "https://example.org/s.css";' }],
    ["external css url()", { ...good, "simulation/styles.css": 'body { background: url("https://example.org/bg.png"); }' }],
    ["external gguf fetch", { ...good, "simulation/app.js": 'fetch("https://example.org/model.gguf");' }],
    ["external worker", { ...good, "simulation/app.js": 'new Worker("https://example.org/w.js");' }],
    ["external dynamic import", { ...good, "simulation/app.js": 'import("https://example.org/m.js");' }],
    ["external static import", { ...good, "simulation/app.js": 'import { m } from "https://example.org/m.js";' }],
    ["external src set in code", { ...good, "simulation/app.js": 'el.src = "https://example.org/m.js";' }],
  ];
  for (const [label, files] of badCases) {
    assert.ok(problems(site(files)).length > 0, `problems() should refuse: ${label}`);
    assert.ok(layoutProblems(site(files)).length > 0, `layoutProblems() should refuse: ${label}`);
  }

  const okCases = [
    ["doc URL in JS string and comment", { ...good, "simulation/app.js": '// See https://example.com/docs\nconst help = "See https://example.com/docs";\n' }],
    ["data URL in srcset", { ...good, "index.html": `${home}<img srcset="data:image/png;base64,AAAA 1x" src="data:image/png;base64,AAAA">` }],
  ];
  for (const [label, files] of okCases) {
    assert.deepEqual(checkBoth(files), [], `should allow: ${label}`);
  }
});

test("the published site is exactly the listed files", () => {
  const root = mkdtempSync(join(tmpdir(), "list-"));
  const site = join(root, "build", "site");
  mkdirSync(join(site, "simulation"), { recursive: true });
  mkdirSync(join(root, "tools", "release"), { recursive: true });
  // The tree that built the site brings its own list.
  writeFileSync(join(root, "tools", "release", "published.txt"), "# comment\nindex.html\nsimulation/app.js\nTHIRD-PARTY-NOTICES.txt\n");
  writeFileSync(join(site, "index.html"), "<p>x</p>");
  writeFileSync(join(site, "simulation", "app.js"), "");
  assert.deepEqual(listProblems(site), []);

  for (const extra of ["simulation/notes.json", "simulation/extra.js"]) {
    writeFileSync(join(site, extra), "{}");
    assert.deepEqual(listProblems(site), [`${join(site, extra)}: not on the list of published files`]);
    unlinkSync(join(site, extra));
  }
  // Once the licence notes are in the page, the notices file has to be there too.
  writeFileSync(join(site, "index.html"), "<!-- Copyright (c) 2026 Anomaly -->");
  assert.match(listProblems(site).join("\n"), /THIRD-PARTY-NOTICES\.txt: listed as published, but missing/);
  unlinkSync(join(site, "simulation", "app.js"));
  assert.match(listProblems(site).join("\n"), /simulation\/app\.js: listed as published, but missing/);
});
