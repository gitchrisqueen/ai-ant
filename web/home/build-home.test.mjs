// The home page: what it says comes from the sources, it loads nothing but its own files, and the
// engine stays on /simulation/.

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildSite } from "../build-site.mjs";
import { EXCERPTS, countBloodTests, extract, statusNote, stepTime, themeTokens, token } from "./build-home.mjs";
import { createHighlighter } from "./highlight.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");
const read = (...parts) => readFileSync(join(...parts), "utf8");
const grammar = JSON.parse(read(HERE, "vendor", "blood", "blood.tmLanguage.json"));
const facts = JSON.parse(read(HERE, "facts.json"));
const text = (html) => html.replace(/<[^>]*>/g, "").replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(n));

async function built(run) {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-home-"));
  try {
    const siteDir = join(tmp, "site");
    await buildSite({ buildDir: tmp, siteDir, singleHtmlPath: join(tmp, "ai-ant.html") });
    run(siteDir, read(siteDir, "index.html"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

test("both code excerpts are still in the engine's source", () => {
  for (const excerpt of Object.values(EXCERPTS)) {
    const { code } = extract(read(ROOT, excerpt.file), excerpt);
    assert.ok(code.split("\n").length >= 5, code);
    assert.ok(read(ROOT, excerpt.file).includes(code.split("\n")[0].trim()));
  }
});

test("a missing excerpt stops the build", () => {
  for (const excerpt of Object.values(EXCERPTS)) {
    assert.throws(() => extract("fn unrelated() {}\n", excerpt), /excerpt is gone from core\//);
  }
});

test("highlighting keeps every character of the source and marks keywords, numbers and comments", () => {
  const highlight = createHighlighter(grammar);
  for (const excerpt of Object.values(EXCERPTS)) {
    const { code } = extract(read(ROOT, excerpt.file), excerpt);
    assert.equal(text(highlight(code)), code);
  }
  const html = highlight('let x: f32 = 0.5 // if a < b\nif x > 1.0 { "s" }');
  assert.match(html, /<span class="k">let<\/span>/);
  assert.match(html, /<span class="t">f32<\/span>/);
  assert.match(html, /<span class="n">0\.5<\/span>/);
  assert.match(html, /<span class="c">\/\/ if a &#60; b<\/span>/);
  assert.match(html, /<span class="k">if<\/span>/);
  assert.match(html, /<span class="s">"s"<\/span>/);
});

test("the home page shows the code as it is in the source, and the status from one file", async () => {
  await built((_siteDir, html) => {
    assert.doesNotMatch(html, /\{\{/);
    const blocks = [...html.matchAll(/<pre[^>]*><code>([\s\S]*?)<\/code><\/pre>/g)].map((m) => text(m[1]));
    assert.deepEqual(blocks, [EXCERPTS.TURN, EXCERPTS.FADE].map((e) => extract(read(ROOT, e.file), e).code));
    const passed = facts.behaviourTests.filter((t) => t.pass).length;
    assert.ok(html.includes(`${passed} of ${facts.behaviourTests.length} behaviour tests pass`));
    assert.ok(html.includes(`<dt>Blood tests</dt><dd>${countBloodTests(join(ROOT, "core"))}</dd>`));
    const bench = JSON.parse(read(ROOT, "scenarios", "launch-bench.json"));
    assert.ok(html.includes(`${stepTime(bench).ms} ms: benchmark results`));
    assert.doesNotMatch(JSON.stringify(bench), /\/home\/|\/Users\//);
    // The failing tests are in view; the passing ones wait in a closed block.
    const closed = html.match(/<details>[\s\S]*?<\/details>/)[0];
    assert.equal(closed.match(/class="pass"/g).length, passed);
    assert.doesNotMatch(closed, /class="fail"/);
    assert.doesNotMatch(html, /<details[^>]*\bopen\b/);
    assert.match(html, /Blood is pre-alpha/);
  });
});

test("the sentence about the tests reads right for any number of failures", () => {
  const tests = (failing) => Array.from({ length: 9 }, (_, i) => ({ pass: i >= failing }));
  assert.equal(
    statusNote("Prototype", tests(1)),
    "This is a prototype. One test still fails, and nothing here shows that colonies evolve.",
  );
  assert.match(statusNote("Prototype", tests(3)), /3 tests still fail, and nothing here shows/);
  assert.equal(statusNote("Prototype", tests(0)), "This is a prototype. Nothing here shows that colonies evolve.");
});

test("the home page has no engine, no canvas and nothing from another server", async () => {
  await built((siteDir, html) => {
    assert.doesNotMatch(html, /<canvas|getContext|requestAdapter|\.wasm["')]|WebAssembly\.|setInterval/);
    // Everything the page loads by itself is a file beside it. Links the visitor may follow are not loads.
    const loads = [...html.matchAll(/(?:\ssrc|\ssrcset)="([^"]+)"|<link rel="(?:icon|stylesheet)" href="([^"]+)"/g)]
      .map((m) => m[1] ?? m[2])
      // The icon is inline data, so it is not a load, and its commas are not a list.
      .filter((value) => !value.startsWith("data:"))
      .flatMap((value) => value.split(",").map((s) => s.trim().split(" ")[0]));
    assert.ok(loads.length > 8);
    for (const url of loads) {
      assert.match(url, /^\.\//, `not a relative file: ${url}`);
      assert.ok(existsSync(join(siteDir, url)), `missing: ${url}`);
    }
    assert.doesNotMatch(html, /url\(\s*["']?https?:|@import/);
    assert.doesNotMatch(html, /(href|src)="\//, "a root path would break under /ai-ant/");
    assert.match(html, /href="\.\/simulation\/"/);
    assert.ok(existsSync(join(siteDir, "simulation", "index.html")));
    assert.doesNotMatch(html, /<video[^>]*\s(src|autoplay|poster)\b|<source[^>]*video/);
  });
});

test("the pictures stay within their limits", async () => {
  await built((siteDir, html) => {
    // Everything a visit can fetch, both themes counted once, without the recording.
    const light = [...new Set([...html.matchAll(/(?:\ssrc|\ssrcset)="\.\/(media\/[^" ,]+-light\.webp)/g)].map((m) => m[1]))];
    const total = light.reduce((n, file) => n + statSync(join(siteDir, file)).size, Buffer.byteLength(html));
    assert.ok(total < 500_000, `first load is ${total} bytes`);
    assert.ok(statSync(join(siteDir, "share.jpg")).size < 300_000);
    for (const theme of ["light", "dark"]) {
      for (const ext of ["mp4", "webm"]) {
        assert.ok(statSync(join(siteDir, "media", `demo-${theme}.${ext}`)).size < 1_000_000);
      }
    }
    assert.match(html, /property="og:image" content="https:\/\/gitchrisqueen\.github\.io\/ai-ant\/share\.jpg"/);
  });
});

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test("text and code colours reach 4.5 to 1 in light and dark", () => {
  const css = read(HERE, "home.css");
  const numbers = [...css.matchAll(/--code-number: (#[0-9a-f]{6})/g)].map((m) => m[1]);
  assert.equal(numbers.length, 2);
  Object.values(themeTokens(read(ROOT, "web", "styles.css"))).forEach((block, i) => {
    const colour = (name) => token(block, name);
    for (const back of ["bg", "panel"]) {
      for (const ink of ["ink", "muted", "accent-a", "accent-b"]) {
        const ratio = contrast(colour(ink), colour(back));
        assert.ok(ratio >= 4.5, `${i ? "dark" : "light"} --${ink} on --${back}: ${ratio.toFixed(2)}`);
      }
      // Numbers in the code sample, and the word "passes"
      assert.ok(contrast(numbers[i], colour(back)) >= 4.5, `numbers on --${back}, theme ${i}`);
    }
    assert.ok(contrast(colour("warn-ink"), colour("warn-bg")) >= 4.5);
    assert.ok(contrast(colour("btn-active-ink"), colour("btn-active-bg")) >= 4.5);
  });
});

test("the footer says what is counted, and nothing about tracking by the host", () => {
  const source = read(HERE, "index.html");
  // Either nothing is counted, or the footer says what the page does without and links to the list.
  const none = source.includes("No cookies, no analytics.");
  const listed = source.includes("No cookies, recordings or visitor IDs.") && source.includes("/docs/usage-data.md");
  assert.ok(none || listed, "the footer must say that nothing is counted, or link to what is");
  assert.doesNotMatch(source, /no tracking/i);
});
