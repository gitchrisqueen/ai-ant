// The browser check, against small stand-in sites. In its own file, so that it runs beside gate.test.mjs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

import { check, serve } from "./browser-check.mjs";

const temp = mkdtempSync(join(tmpdir(), "ai-ant-browser-test-"));
after(() => rmSync(temp, { recursive: true, force: true }));
const write = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

const hasChrome = spawnSync(process.env.CHROME || "google-chrome", ["--version"]).status === 0;
const skip = !hasChrome && !process.env.CI && "no Chrome on this machine";

// (module (func (export "ant_step") (param i32) (result i32) local.get 0))
const WASM = Buffer.from("0061736d0100000001060160017f017f03020100070c0108616e745f7374657000000a0601040020000b", "hex");
const HOME = '<!doctype html><link rel="icon" href="data:,"><p>home</p><script>document.documentElement.dataset.ready = "yes";</script>';

const page = ({ standin = false, extra = "", engine = true, style = "", paint = true } = {}) => `<!doctype html><link rel="icon" href="data:,">
<style>${style}</style><canvas id="colony-canvas" width="200" height="100"></canvas>
<button id="btn-pause">Pause</button><script>
const pen = document.getElementById("colony-canvas").getContext("2d");
pen.fillStyle = "#963"; pen.fillRect(0, 0, 200, 100);
${paint ? 'pen.fillStyle = "#222"; pen.fillRect(50, 25, 40, 30);' : ""}
let tick = 0, paused = false, step = (n) => n;
${engine ? 'fetch("./s.wasm").then((r) => r.arrayBuffer()).then((b) => { step = new WebAssembly.Instance(new WebAssembly.Module(b)).exports.ant_step; });' : ""}
setInterval(() => { if (!paused) tick += step(1); }, 20);
document.getElementById("btn-pause").onclick = () => { paused = !paused; };
window.__AI_ANT__ = { getInfo: () => ({ isStandin: ${standin}, tick }) };
${extra}
</script>`;

async function problemsOf(name, simulation, expect = { commit: "abc1234" }, { home = HOME, deadline } = {}) {
  const site = join(temp, name);
  write(site, "index.html", home);
  write(site, "simulation/s.wasm", WASM);
  write(site, "simulation/index.html", simulation);
  write(site, "simulation/version.json", '{"version":"dev","commit":"abc1234"}');
  const server = await serve(site);
  try {
    return (await check(server.url, expect, deadline)).join("\n");
  } finally {
    server.close();
  }
}

test("browser check: a good site passes", { skip }, async () => {
  assert.equal(await problemsOf("good", page()), "");
});

// Independent cases that mostly wait, run a few at a time. Each is its own subtest, so a failure names its case.
const AT_ONCE = 4;
const together = async (t, cases) => {
  await Promise.all(Object.entries(cases).map(([name, run]) => t.test(name, run)));
};

test("browser check: a colony that nobody can see", { skip, concurrency: AT_ONCE }, async (t) => {
  const hidden = {
    visibility: "#colony-canvas { visibility: hidden; }",
    opacity: "#colony-canvas { opacity: 0; }",
    display: "#colony-canvas { display: none; }",
    size: "#colony-canvas { width: 0; height: 0; }",
    outside: "#colony-canvas { position: fixed; left: -900px; }",
  };
  const framed = "#colony-canvas { border: 10px solid #000; padding: 5px; background: #fff; }";
  const scaled = (by) => framed.replace("}", `transform: scale(${by}); transform-origin: 0 0; }`);
  const covered = page({ style: "body::after { content: ''; position: fixed; inset: 0; background: #fff; }" });
  const flat = /colony canvas is one flat colour/;
  const unseen = Object.entries(hidden).map(([name, style]) => [
    name,
    async () => assert.match(await problemsOf(`unseen-${name}`, page({ style })), /colony canvas is not visible/, name),
  ]);
  await together(t, {
    ...Object.fromEntries(unseen),
    flat: async () => assert.match(await problemsOf("flat", page({ paint: false })), flat),
    framed: async () => assert.match(await problemsOf("framed", page({ paint: false, style: framed })), flat),
    "framed-good": async () => assert.equal(await problemsOf("framed-good", page({ style: framed })), ""),
    small: async () => assert.equal(await problemsOf("small", page({ style: scaled(0.3) })), ""),
    large: async () => assert.match(await problemsOf("large", page({ paint: false, style: scaled(2) })), flat),
    covered: async () => assert.match(await problemsOf("covered", covered), flat),
  });
});

test("browser check: a page that throws", { skip }, async () => {
  assert.match(await problemsOf("throws", page({ extra: 'setTimeout(() => { throw new Error("broken"); }, 50);' })), /uncaught: Error: broken/);
});

test("browser check: the stand-in", { skip }, async () => {
  assert.match(await problemsOf("standin", page({ standin: true })), /stand-in/);
});

test("browser check: a missing file, a root path and the wrong build", { skip }, async () => {
  const found = await problemsOf("missing", page({ extra: 'fetch("./gone.json"); fetch("/version.json");' }), { commit: "fff0000" });
  assert.match(found, /request failed: 404 .*\/ai-ant\/simulation\/gone\.json/);
  assert.match(found, /request failed: 404 .*:\d+\/version\.json/);
  assert.match(found, /built from commit abc1234, expected fff0000/);
});

test("browser check: a page that only claims to run the engine", { skip }, async () => {
  assert.match(await problemsOf("claims", page({ engine: false })), /no WebAssembly engine was seen/);
});

test("browser check: a shorter or longer commit is another build", { skip }, async () => {
  assert.match(await problemsOf("short", page(), { commit: "abc12345" }), /built from commit abc1234, expected abc12345/);
});

test("browser check: a home page that never gets ready, and a page that hangs", { skip, concurrency: AT_ONCE }, async (t) => {
  const hung = page({ extra: "setTimeout(() => { for (;;); }, 200);" });
  const unready = '<!doctype html><link rel="icon" href="data:,">';
  await together(t, {
    hangs: async () => assert.match(await problemsOf("hangs", hung, undefined, { deadline: 8000 }), /did not finish within 8 s/),
    unready: async () =>
      assert.match(await problemsOf("unready", page(), undefined, { home: unready, deadline: 8000 }), /did not finish within|never said it was ready/),
  });
});

test("browser check: a clock that stands still", { skip }, async () => {
  assert.match(await problemsOf("still", page({ extra: "paused = true;" })), /tick count does not rise/);
});

test("browser check: cleanup does not wait for ever on a pipe that stays open", async () => {
  // The helper leaves the process group and keeps Chrome's stderr open.
  write(temp, "stuck-chrome", "#!/bin/sh\nsetsid sleep 25 &\nsleep 1\nexit 1\n");
  chmodSync(join(temp, "stuck-chrome"), 0o755);
  const before = process.env.CHROME;
  process.env.CHROME = join(temp, "stuck-chrome");
  const started = Date.now();
  try {
    await assert.rejects(check("http://127.0.0.1:9/", { commit: "abc1234" }), /Chrome stopped/);
  } finally {
    if (before === undefined) delete process.env.CHROME;
    else process.env.CHROME = before;
  }
  assert.ok(Date.now() - started < 4000, `took ${Date.now() - started} ms`);
});
