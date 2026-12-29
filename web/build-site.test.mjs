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
  collectModules,
  assembleSingleHtml,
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

test("buildSite publishes the league standings when the file exists, byte for byte", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-standings-"));
  try {
    const arenaDir = join(tmp, "arena");
    mkdirSync(join(arenaDir, "league"), { recursive: true });
    cpSync(resolve(dirname(fileURLToPath(import.meta.url)), "..", "arena", "index.js"), join(arenaDir, "index.js"));
    const siteDir = join(tmp, "site");
    const published = join(siteDir, "simulation", "standings.json");
    const build = () => buildSite({ arenaDir, buildDir: tmp, siteDir, singleHtmlPath: join(tmp, "out.html") });
    await build();
    assert.equal(existsSync(published), false);
    writeFileSync(join(arenaDir, "league", "standings.json"), '{"rows":[]}\n');
    await build();
    assert.equal(readFileSync(published, "utf8"), '{"rows":[]}\n');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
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

const MINIMAL_HTML = '<!doctype html><html><head><link rel="stylesheet" href="./styles.css"></head><body><script type="module" src="./app.js"></script></body></html>';

async function withFixture(files, run, extra = {}) {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-mod-"));
  try {
    const webDir = join(tmp, "web");
    mkdirSync(webDir, { recursive: true });
    writeFileSync(join(webDir, "index.html"), MINIMAL_HTML, "utf8");
    writeFileSync(join(webDir, "styles.css"), "body{}", "utf8");
    for (const [rel, content] of Object.entries(files)) {
      const full = join(webDir, rel);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content, "utf8");
    }
    const buildDir = join(tmp, "build");
    const opts = {
      webDir,
      buildDir,
      siteDir: join(buildDir, "site"),
      singleHtmlPath: join(buildDir, "ai-ant.html"),
      hostPath: join(tmp, "no-host.mjs"),
      wasmPath: join(tmp, "no.wasm"),
      arenaDir: join(tmp, "no-arena"),
      ...extra,
    };
    return await run(opts, tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

test("buildSite picks up a new page module and nested imports without a hand-written list", async () => {
  await withFixture(
    {
      "shared.js": 'export const PREFIX = "nest";\n',
      "sub/part.js": 'import { PREFIX } from "../shared.js";\nexport const LABEL = PREFIX + "-ant";\nexport function tag(n) { return `${LABEL}:${n}`; }\n',
      "extra.js": 'import { tag as makeTag } from "./sub/part.js";\nexport class Box { constructor(v) { this.v = makeTag(v); } }\nexport async function wrap(v) { return new Box(v).v; }\n',
      "app.js": 'import { Box } from "./extra.js";\nglobalThis.__TEST_OUT__ = new Box(7).v;\n',
    },
    async (opts) => {
      await buildSite(opts);
      assert.equal(existsSync(join(opts.siteDir, "simulation", "shared.js")), true);
      assert.equal(existsSync(join(opts.siteDir, "simulation", "extra.js")), true);
      assert.equal(existsSync(join(opts.siteDir, "simulation", "sub", "part.js")), true);
      const html = readFileSync(opts.singleHtmlPath, "utf8");
      const script = html.match(/<script>\n([\s\S]*?)\n  <\/script>/)[1];
      delete globalThis.__TEST_OUT__;
      try {
        new Function(script)();
        assert.equal(globalThis.__TEST_OUT__, "nest-ant:7");
      } finally {
        delete globalThis.__TEST_OUT__;
      }
    },
  );
});

test("buildSite never drops an import that stands after other code, such as a regular expression with a quote", async () => {
  const late = 'import { VAL } from "./helper.js";\n';
  for (const before of ['const quote = /"/g;\n', "const single = /'/g;\n", "console.log(VAL);\n", "/* a */ const s = `\n`;\n"]) {
    await withFixture({ "helper.js": 'export const VAL = "ok";\n', "app.js": before + late }, async (opts) => {
      await assert.rejects(() => buildSite(opts), /Import after other code in \.\/app\.js \(move it to the top\)/);
    });
  }
  await withFixture(
    { "helper.js": 'export const VAL = "ok";\n', "app.js": "// one\n/* two\n * three */\n\n" + late + "const quote = /\"/g;\n" },
    async (opts) => {
      await buildSite(opts);
      assert.match(readFileSync(opts.singleHtmlPath, "utf8"), /^const \{ VAL \} = __mods\["\.\/helper\.js"\];$/m);
    },
  );
});

test("buildSite fails when a static import does not exist or leaves the web directory", async () => {
  await withFixture(
    { "app.js": 'import { nope } from "./missing.js";\nconsole.log(nope);\n' },
    async (opts) => {
      await assert.rejects(() => buildSite(opts), /Imported module does not exist: \.\/missing\.js/);
    },
  );
  await withFixture(
    { "app.js": 'import { nope } from "../outside.js";\nconsole.log(nope);\n' },
    async (opts) => {
      await assert.rejects(() => buildSite(opts), /leaves the web directory/);
    },
  );
});

test("buildSite fails when an imported name is not exported by the target module", async () => {
  await withFixture(
    {
      "helper.js": "export const present = 1;\n",
      "app.js": 'import { present, missing as alias } from "./helper.js";\nconsole.log(present, alias);\n',
    },
    async (opts) => {
      await assert.rejects(() => buildSite(opts), /imports "missing" from \.\/helper\.js, which does not export it/);
    },
  );
});

test("buildSite and assembleSingleHtml fail when two modules clash in the single-file build", async () => {
  await withFixture(
    {
      "app.js": 'import { checkEntry } from "./arena/index.js";\nconsole.log(checkEntry);\n',
    },
    async (opts, tmp) => {
      const fakeArena = join(tmp, "arena");
      mkdirSync(fakeArena, { recursive: true });
      cpSync(join(ROOT, "arena", "index.js"), join(fakeArena, "index.js"));
      await assert.rejects(
        () => buildSite({ ...opts, arenaDir: fakeArena }),
        /Module "\.\/arena\/index\.js" clashes/,
      );
    },
  );

  assert.throws(
    () =>
      assembleSingleHtml({
        htmlTemplate: MINIMAL_HTML,
        cssText: "",
        modules: [
          { id: "./dup.js", src: "export const a = 1;", exports: ["a"] },
          { id: "./Dup.js", src: "export const b = 2;", exports: ["b"] },
        ],
      }),
    /Module "\.\/Dup\.js" clashes with "\.\/dup\.js"/,
  );
});

test("buildSite fails on an unhandled dynamic import, including in template strings or comments", async () => {
  for (const src of [
    'const load = () => import("./lazy.js");\n',
    "const load = (p) => import(p);\n",
    'const s = `${import("./lazy.js")}`;\n',
    '// import("./commented.js")\n',
    'const load = () => import /* lazy */ ("./lazy.js");\n',
    'const load = () => import // lazy\n("./lazy.js");\n',
  ]) {
    await withFixture({ "app.js": src }, async (opts) => {
      await assert.rejects(() => buildSite(opts), /Unsupported (dynamic import|import form).*reword/);
    });
  }
});

test("export const inside a template string fails rather than being silently changed", async () => {
  await withFixture(
    { "app.js": "const s = `\nexport const x = 1;\n`;\nconsole.log(s);\n" },
    async (opts) => {
      await assert.rejects(() => buildSite(opts), /inside a string or comment.*reword/);
    },
  );
});

test("collectModules rejects case-clashing module files on case-sensitive filesystems", (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-case-"));
  try {
    writeFileSync(join(tmp, "dup.js"), "export const a = 1;\n", "utf8");
    writeFileSync(join(tmp, "Dup.js"), "export const b = 2;\n", "utf8");
    const files = readdirSync(tmp);
    if (!files.includes("dup.js") || !files.includes("Dup.js")) {
      t.skip("filesystem does not distinguish dup.js and Dup.js");
      return;
    }
    writeFileSync(
      join(tmp, "app.js"),
      'import { a } from "./dup.js";\nimport { b } from "./Dup.js";\nconsole.log(a, b);\n',
      "utf8",
    );
    assert.throws(() => collectModules(tmp, "./app.js"), /Module "\.\/Dup\.js" clashes with "\.\/dup\.js"/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("assembleSingleHtml fails on bad bundle order", () => {
  assert.throws(
    () =>
      assembleSingleHtml({
        htmlTemplate: MINIMAL_HTML,
        cssText: "",
        modules: [
          { id: "./app.js", src: 'import { x } from "./late.js";\nconsole.log(x);\n', exports: [] },
          { id: "./late.js", src: "export const x = 1;\n", exports: ["x"] },
        ],
      }),
    /Bundle order error: \.\/app\.js imports \.\/late\.js before it is defined/,
  );
  assert.throws(
    () =>
      assembleSingleHtml({
        htmlTemplate: MINIMAL_HTML,
        cssText: "",
        modules: [{ id: "./app.js", src: 'import { x } from "./absent.js";\nconsole.log(x);\n', exports: [] }],
      }),
    /Bundle order error: \.\/app\.js imports \.\/absent\.js before it is defined/,
  );
});

test("an exported name that ends in $ is not cut short", async () => {
  await withFixture(
    { "dep.js": "const x = 1;\nexport const x$ = x + 1;\n", "app.js": 'import { x } from "./dep.js";\nconsole.log(x);\n' },
    async (opts) => {
      await assert.rejects(() => buildSite(opts), /imports "x" from \.\/dep\.js, which does not export it/);
      assert.deepEqual(collectModules(opts.webDir, "./dep.js")[0].exports, ["x$"]);
    },
  );
});

test("buildSite fails on import or export forms it does not understand, and on circular imports", async () => {
  const badExports = [
    "export default 42;\n",
    "const a = 1;\nexport { a };\n",
    'export * from "./other.js";\n',
    "export const { a } = { a: 1 };\n",
    "export let a = 1;\n",
    "export var a = 1;\n",
    "const a = 1;\nexport const a\u00e9 = 2;\n",
    "const a = 1;\nexport const a\\u0062 = 2;\n",
  ];
  for (const src of badExports) {
    await withFixture(
      {
        "bad.js": src,
        "app.js": 'import { a } from "./bad.js";\nconsole.log(a);\n',
      },
      async (opts) => {
        await assert.rejects(() => buildSite(opts), /Unsupported export form/);
      },
    );
  }

  const badImports = [
    'import x from "./other.js";\n',
    'import * as x from "./other.js";\n',
    'import "./other.js";\n',
    'import { x } from "bare-pkg";\n',
    'import { default as x } from "./other.js";\n',
  ];
  for (const src of badImports) {
    await withFixture(
      {
        "other.js": "export const x = 1;\n",
        "app.js": src,
      },
      async (opts) => {
        await assert.rejects(() => buildSite(opts), /Unsupported import/);
      },
    );
  }

  await withFixture(
    {
      "a.js": 'import { b } from "./b.js";\nexport const a = b;\n',
      "b.js": 'import { a } from "./a.js";\nexport const b = a;\n',
      "app.js": 'import { a } from "./a.js";\nconsole.log(a);\n',
    },
    async (opts) => {
      await assert.rejects(() => buildSite(opts), /Circular import/);
    },
  );
});
