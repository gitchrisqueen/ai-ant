// Tests for web/build-site.mjs: hostile Arena entry HTML/script injection,
// String.replace $&/$' safety, preset validation through Arena's checkEntry, and final HTML parsing.

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  safeJsonForScript,
  sanitizeScriptForHtml,
  loadValidatedArenaEntries,
  buildSite,
  readVersion,
  stampVersion,
} from "./build-site.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

test("safeJsonForScript escapes every <, >, &, and JS line separator", () => {
  const payload = {
    notes: "</script><script>alert(1)</script> </SCRIPT\t> </script/> <!-- <script> --> $& $' $` $$ \u2028 \u2029",
  };
  const encoded = safeJsonForScript(payload);
  assert.equal(encoded.includes("<"), false, "raw < must never appear in script JSON");
  assert.equal(encoded.includes(">"), false, "raw > must never appear in script JSON");
  assert.equal(encoded.includes("\u2028"), false);
  assert.equal(encoded.includes("\u2029"), false);
  assert.deepEqual(JSON.parse(encoded), payload);
});

test("sanitizeScriptForHtml neutralizes all HTML5 closing script spellings and HTML comments", () => {
  const hostile = [
    'const a = "</script>";',
    'const b = "</SCRIPT >";',
    'const c = "</ScRiPt\\t>";',
    'const d = "</script/foo>";',
    'const e = "<!-- <script> -->";',
  ].join("\n");
  const safe = sanitizeScriptForHtml(hostile);
  assert.equal(/<\/script(?=[\s/>]|$)/i.test(safe), false);
  assert.equal(safe.includes("<!--"), false);
  // Must remain valid executable JavaScript
  new Function(safe);
});

test("buildSite safely embeds hostile Arena entries and parses back cleanly from the final HTML", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-bundler-test-"));
  try {
    const fakeArena = join(tmp, "arena");
    mkdirSync(join(fakeArena, "entries"), { recursive: true });
    cpSync(join(ROOT, "arena", "index.js"), join(fakeArena, "index.js"));

    const hostileEntry = {
      format: 1,
      name: "hostile-</script >-<!--",
      author: "tester-$&-$'-$$",
      brain: 0,
      notes: "</script><script>alert(1)</script> </SCRIPT > </script/> <!-- <script> --> $& $' $` $$",
    };
    writeFileSync(join(fakeArena, "entries", "hostile.json"), JSON.stringify(hostileEntry), "utf8");

    const buildDir = join(tmp, "build");
    const singleHtmlPath = join(buildDir, "ai-ant.html");
    await buildSite({
      webDir: join(ROOT, "web"),
      buildDir,
      siteDir: join(buildDir, "site"),
      singleHtmlPath,
      arenaDir: fakeArena,
      hostPath: join(tmp, "nonexistent-host.mjs"),
      wasmPath: join(tmp, "nonexistent.wasm"),
    });

    const html = readFileSync(singleHtmlPath, "utf8");

    // Extract inline <script> blocks using HTML5-aware script-tag boundaries
    const scriptMatches = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script[\s/>][^>]*>|<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
    assert.equal(scriptMatches.length, 1, "final HTML must contain exactly one <script> block");
    const scriptBody = scriptMatches[0][1] ?? scriptMatches[0][2];

    // No raw closing script spelling or HTML comment opener inside the <script> body
    assert.equal(/<\/script(?=[\s/>]|$)/i.test(scriptBody), false, "no raw </script inside inline script");
    assert.equal(scriptBody.includes("<!--"), false, "no raw <!-- inside inline script");

    // Verify `$&` and `$'` were NOT expanded into `<script type="module" src="./app.js">`
    assert.equal(scriptBody.includes('src="./app.js"'), false, "replacement tokens must not expand");

    // Parse the full inline script as valid JavaScript
    new Function(scriptBody);

    // Extract the embedded __AI_ANT_ARENA_ENTRIES__ assignment and verify exact round-trip equality
    const m = scriptBody.match(/globalThis\.__AI_ANT_ARENA_ENTRIES__\s*=\s*(\[.*?\]);/s);
    assert.ok(m, "__AI_ANT_ARENA_ENTRIES__ assignment must exist");
    const parsedEntries = JSON.parse(m[1]);
    assert.equal(parsedEntries.length, 1);
    assert.equal(parsedEntries[0].name, hostileEntry.name);
    assert.equal(parsedEntries[0].author, hostileEntry.author);
    assert.equal(parsedEntries[0].notes, hostileEntry.notes);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("loadValidatedArenaEntries rejects malformed and oversized (>16 KiB) preset files", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-bundler-reject-"));
  try {
    const fakeArena = join(tmp, "arena");
    mkdirSync(join(fakeArena, "entries"), { recursive: true });
    cpSync(join(ROOT, "arena", "index.js"), join(fakeArena, "index.js"));

    // 1. Malformed JSON must throw (never silently skip)
    writeFileSync(join(fakeArena, "entries", "broken.json"), "{ not valid json", "utf8");
    await assert.rejects(() => loadValidatedArenaEntries(fakeArena), /Invalid Arena preset broken\.json/);

    // 2. Oversized >16 KiB entry must be rejected by Arena's checkEntry
    rmSync(join(fakeArena, "entries", "broken.json"));
    const huge = JSON.stringify({
      format: 1,
      name: "oversized",
      author: "tester",
      brain: 0,
      notes: "x".repeat(20 * 1024),
    });
    writeFileSync(join(fakeArena, "entries", "huge.json"), huge, "utf8");
    await assert.rejects(() => loadValidatedArenaEntries(fakeArena), /Invalid Arena preset huge\.json/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("version comes from the environment, else dev, and is escaped into the header", () => {
  assert.deepEqual(readVersion({ AI_ANT_VERSION: "0.2.0", AI_ANT_COMMIT: "abc1234" }), {
    version: "0.2.0",
    commit: "abc1234",
  });
  assert.equal(readVersion({}).version, "dev");
  assert.equal(readVersion({}, tmpdir()).commit, "");
  const badge = '<span id="app-version" class="engine-badge" hidden>dev</span>';
  assert.equal(stampVersion(badge, { version: "dev", commit: "abc" }), badge, "an unreleased build shows no badge");
  const html = stampVersion(badge, {
    version: "<b>$&",
    commit: "",
  });
  assert.equal(html, '<span id="app-version" class="engine-badge">&#60;b&#62;$&#38;</span>');
});

test("the published site holds no Node-only Arena files or package manifests", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-site-"));
  try {
    const siteDir = join(tmp, "site");
    await buildSite({ buildDir: tmp, siteDir, singleHtmlPath: join(tmp, "ai-ant.html") });
    const play = join(siteDir, "simulation");
    assert.deepEqual(readdirSync(join(play, "arena")), ["index.js"]);
    assert.equal(existsSync(join(play, "strategist", "package.json")), false);
    // The test bench downloads models and can run an unhealthy one: local use only.
    assert.equal(existsSync(join(__dirname, "strategist", "bench.html")), true);
    assert.equal(existsSync(join(play, "strategist", "bench.html")), false);
    assert.equal(existsSync(join(play, "strategist", "models.json")), true);
    assert.equal(existsSync(join(play, "home")), false, "the home page's sources are not published");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("the licence is linked in the site, carried in the single file, and never a dead link", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-licence-"));
  try {
    const siteDir = join(tmp, "site");
    const singleHtmlPath = join(tmp, "ai-ant.html");
    const licencePath = join(tmp, "LICENSE");
    writeFileSync(licencePath, "MIT License <test>\n", "utf8");
    await buildSite({ buildDir: tmp, siteDir, singleHtmlPath, licencePath });
    for (const dir of [siteDir, join(siteDir, "simulation")]) {
      assert.match(readFileSync(join(dir, "index.html"), "utf8"), /href="\.\/LICENSE\.txt">MIT licence</);
      assert.equal(readFileSync(join(dir, "LICENSE.txt"), "utf8"), "MIT License <test>\n");
    }
    assert.match(readFileSync(singleHtmlPath, "utf8"), /<summary>MIT licence<\/summary><pre>MIT License &#60;test&#62;/);

    await buildSite({ buildDir: tmp, siteDir, singleHtmlPath, licencePath: join(tmp, "none") });
    assert.doesNotMatch(readFileSync(join(siteDir, "simulation", "index.html"), "utf8"), /licence-link/);
    assert.doesNotMatch(readFileSync(join(siteDir, "index.html"), "utf8"), /LICENSE/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("the public build offers no AI model, and a local build can", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-flag-"));
  const before = process.env.AI_ANT_AI_MODELS;
  delete process.env.AI_ANT_AI_MODELS;
  try {
    const build = async (options) => {
      const siteDir = join(tmp, "site");
      const single = join(tmp, "ai-ant.html");
      await buildSite({ buildDir: tmp, siteDir, singleHtmlPath: single, ...options });
      const play = join(siteDir, "simulation");
      const read = (path) => readFileSync(join(play, path), "utf8");
      return { siteDir: play, html: read("index.html"), flags: read("flags.js"), single: readFileSync(single, "utf8") };
    };

    const off = await build({});
    assert.match(off.flags, /AI_MODELS = false/);
    assert.match(off.single, /AI_MODELS = false/);
    for (const html of [off.html, off.single.replace(/<script>[\s\S]*<\/script>/, "")]) {
      assert.doesNotMatch(html, /data-strat-mode="ai"/);
      assert.doesNotMatch(html, /\d MB/);
      assert.match(html, /data-strat-mode="scripted"/);
      assert.equal(html.split("The AI adviser is being tested and can be tried from a local copy.").length, 2);
    }
    for (const path of ["worker.js", "adapters", "bench.html", "sensible.js"]) {
      assert.equal(existsSync(join(off.siteDir, "strategist", path)), false, path);
    }
    assert.equal(existsSync(join(off.siteDir, "strategist", "scripted.js")), true);

    const on = await build({ aiModels: true });
    assert.match(on.flags, /AI_MODELS = true/);
    assert.match(on.html, /data-strat-mode="ai"/);
    assert.equal(existsSync(join(on.siteDir, "strategist", "worker.js")), true);

    process.env.AI_ANT_AI_MODELS = "1";
    assert.match((await build({})).flags, /AI_MODELS = true/);
  } finally {
    if (before === undefined) delete process.env.AI_ANT_AI_MODELS;
    else process.env.AI_ANT_AI_MODELS = before;
    rmSync(tmp, { recursive: true, force: true });
  }
});
