// The live-site check, with stand-ins for the site, the browser and the clock. The last tests use a real Chrome
// against small local servers.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check, OTHER_BUILD } from "../gate/browser-check.mjs";
import { liveCheck, served } from "./live-check.mjs";

const SHA = "abc1234".padEnd(40, "0");
const OLD = { version: "0.1.0", commit: "fff0000" };
const NEW = { version: "0.2.0", commit: "abc1234" };

/** `sites` are the answers in order, and `results` those of the browser check. The last one repeats. */
function run({ sites, results = [[]], waitSeconds = 600, tag = "v0.2.0" }) {
  let clock = 0;
  const lines = [];
  const next = (list) => (list.length > 1 ? list.shift() : list[0]);
  const asked = [];
  return liveCheck({
    base: "http://x/ai-ant/",
    tag,
    sha: SHA,
    waitSeconds,
    read: async () => next(sites),
    browse: async (base, expect) => {
      asked.push(expect);
      const result = next(results);
      if (result instanceof Error) throw result;
      return result;
    },
    sleep: async (ms) => (clock += ms),
    now: () => clock,
    log: (line) => lines.push(line),
  }).then((answer) => ({ ...answer, lines, asked, seconds: clock / 1000 }));
}

test("it waits for the new version, then runs the browser check with it", async () => {
  const answer = await run({ sites: [OLD, { error: "HTTP 404" }, NEW] });
  assert.equal(answer.ok, true, answer.message);
  assert.deepEqual(answer.asked, [{ version: "0.2.0", commit: "abc1234", readyMark: true, live: true }]);
  assert.equal(answer.seconds, 30);
});

test("an old version after the limit is NOT UPDATED, and the browser is not started", async () => {
  const answer = await run({ sites: [OLD], waitSeconds: 120 });
  assert.equal(answer.ok, false);
  assert.match(answer.message, /^NOT UPDATED: after 2 minutes /);
  assert.equal(answer.seconds, 120);
  assert.match(answer.lines.at(-1), /the site has version 0\.1\.0, commit fff0000/);
  assert.deepEqual(answer.asked, []);
});

test("the same version number from another commit, or without one, is not the new site", async () => {
  for (const commit of ["fff0000", "", "abc", "abc123", "ABC1234", "abc1234x"]) {
    const answer = await run({ sites: [{ version: "0.2.0", commit }], waitSeconds: 15 });
    assert.match(answer.message, /^NOT UPDATED/);
  }
});

test("the right version with a broken page is BROKEN, after three attempts", async () => {
  const answer = await run({ sites: [NEW], results: [["http://x/ai-ant/: uncaught: Error"]] });
  assert.equal(answer.ok, false);
  assert.match(answer.message, /^BROKEN: .* failed 3 time\(s\)/);
  assert.equal(answer.asked.length, 3);
  assert.equal(answer.seconds, 120);
});

test("one failure that passes on a later attempt is a pass", async () => {
  const answer = await run({ sites: [NEW], results: [["request failed"], new Error("Chrome did not start"), []] });
  assert.equal(answer.ok, true, answer.message);
});

test("a browser that never starts is CHECK DID NOT RUN, not BROKEN", async () => {
  const answer = await run({ sites: [NEW], results: [new Error("Chrome did not start: no such file")] });
  assert.equal(answer.ok, false);
  assert.match(answer.message, /^CHECK DID NOT RUN/);
  assert.equal(answer.verdict, "not-run");
  assert.equal(answer.asked.length, 3);
});

test("run as the workflow runs it, the verdict reaches the job's output", () => {
  const output = join(mkdtempSync(join(tmpdir(), "verdict-")), "output");
  const script = fileURLToPath(new URL("./live-check.mjs", import.meta.url));
  // Nothing listens on port 1, so the site cannot be read.
  const env = { PATH: process.env.PATH, TAG: "v0.2.0", SHA, LIVE_WAIT_SECONDS: "1", GITHUB_OUTPUT: output };
  const done = spawnSync(process.execPath, [script, "http://127.0.0.1:1/"], { encoding: "utf8", env });
  assert.equal(done.status, 1, done.stdout);
  assert.equal(readFileSync(output, "utf8"), "verdict=not-updated\n");
});

test("only the baseline is excused from the ready mark", async () => {
  const baseline = await run({ sites: [{ version: "0.1.0", commit: "abc1234" }], tag: "v0.1.0" });
  assert.equal(baseline.asked[0].readyMark, false);
  assert.equal((await run({ sites: [NEW] })).asked[0].readyMark, true);
});

test("each read of version.json is limited by the time that is left", async () => {
  let clock = 0;
  const limits = [];
  await liveCheck({
    base: "http://x/",
    tag: "v0.2.0",
    sha: SHA,
    waitSeconds: 20,
    read: async (base, timeout) => (limits.push(timeout), OLD),
    sleep: async (ms) => (clock += ms),
    now: () => clock,
    log: () => {},
  });
  assert.deepEqual(limits, [15_000, 5000, 1000]);
});

test("another version, commit or stamp is NOT UPDATED, never BROKEN", async () => {
  for (const at of ["http://x/ai-ant/", "http://x/ai-ant/simulation/"]) {
    const answer = await run({ sites: [NEW], results: [[`${at}: ${OTHER_BUILD}the page links commit fff0000`, `${at}: uncaught: Error`]] });
    assert.match(answer.message, /^NOT UPDATED/);
  }
  // Seen once, it counts for the whole run, also when later attempts fail in another way.
  const once = [[`http://x/ai-ant/: ${OTHER_BUILD}the page links commit fff0000`], ["http://x/ai-ant/simulation/: the simulation never started"]];
  assert.match((await run({ sites: [NEW], results: once })).message, /^NOT UPDATED/);
  const claimed = await run({ sites: [NEW], results: [[`http://x/ai-ant/: console error: ${OTHER_BUILD}`]] });
  assert.match(claimed.message, /^BROKEN/);
});

test("text from the site or the browser cannot become a log command", async () => {
  const bad = "a ::error::one ##[error]two\r\n::stop-commands::x :::add-mask::y ###[group]z";
  const answers = [
    await run({ sites: [{ version: bad, commit: bad }], waitSeconds: 15 }),
    await run({ sites: [{ error: bad }, NEW], results: [[`http://x/ai-ant/: console error: ${bad}`]] }),
    await run({ sites: [NEW], results: [new Error(bad)] }),
  ];
  for (const { lines, message } of answers) {
    for (const line of [...lines, message]) assert.doesNotMatch(line, /::|##\[|[\r\n]/);
  }
});

// --- against local servers ---

const skip = spawnSync(process.env.CHROME || "google-chrome", ["--version"]).status !== 0 && !process.env.CI && "no Chrome on this machine";

const home = (commit) => `<!doctype html><link rel="icon" href="data:,">
<a href="https://github.com/gitchrisqueen/ai-ant/blob/${commit}/README.md">source</a>
<script>document.documentElement.dataset.ready = "yes";</script>`;
const simulation = (version, commit) => `<!doctype html><link rel="icon" href="data:,">
<span id="app-version" title="commit ${commit}">${version}</span><canvas id="colony-canvas" width="200" height="100"></canvas>
<button id="btn-pause">Pause</button><script>
const pen = document.getElementById("colony-canvas").getContext("2d");
pen.fillRect(50, 25, 40, 30);
let tick = 0, paused = false, step = (n) => n;
fetch("./s.wasm").then((r) => r.arrayBuffer()).then((b) => { step = new WebAssembly.Instance(new WebAssembly.Module(b)).exports.ant_step; });
setInterval(() => { if (!paused) tick += step(1); }, 20);
document.getElementById("btn-pause").onclick = () => { paused = !paused; };
window.__AI_ANT__ = { getInfo: () => ({ isStandin: false, tick }) };
</script>`;
// (module (func (export "ant_step") (param i32) (result i32) local.get 0))
const WASM = Buffer.from("0061736d0100000001060160017f017f03020100070c0108616e745f7374657000000a0601040020000b", "hex");
const FILES = {
  "/": [home("abc1234"), "text/html"],
  "/simulation/": [simulation("0.2.0", "abc1234"), "text/html"],
  "/simulation/s.wasm": [WASM, "application/wasm"],
  "/simulation/version.json": ['{"version":"0.2.0","commit":"abc1234"}', "application/json"],
};

/** A good site under /ai-ant/. `moved` names where an address is redirected to, and `files` replaces pages. */
async function site(moved, use, files = {}) {
  const server = createServer((request, response) => {
    const [, prefix, path] = new URL(request.url, "http://x").pathname.match(/^\/(ai-ant|other)(\/.*)$/) ?? [];
    const location = prefix === "ai-ant" && moved(path, request.url);
    if (location) return response.writeHead(302, { location }).end();
    const [body, type] = { ...FILES, ...files }[path] ?? [];
    response.writeHead(body ? 200 : 404, { "content-type": type ?? "text/plain" }).end(body);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  try {
    return await use(`http://127.0.0.1:${server.address().port}/ai-ant/`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

const expect = { version: "0.2.0", commit: "abc1234" };

test("a redirected version.json is not read", async () => {
  await site((path) => path.endsWith("version.json") && `/other${path}`, async (base) => assert.ok((await served(base, 5000)).error));
});

test("browser check: the local site passes as it is", { skip }, async () => {
  await site(() => false, async (base) => assert.deepEqual(await check(base, expect), []));
});

test("browser check: a redirected page or version.json is a problem", { skip }, async () => {
  const cases = [
    [(path) => path === "/" && "/other/", /\/ai-ant\/: ended on another address, .*\/other\/$/m],
    [(path) => path === "/simulation/" && "/other/simulation/", /simulation\/: ended on another address, .*\/other\/simulation\/$/m],
    [(path) => path.endsWith("version.json") && `/other${path}`, /Failed to fetch/],
  ];
  for (const [moved, problem] of cases) {
    await site(moved, async (base) => assert.match((await check(base, expect)).join("\n"), problem));
  }
});

test("live: a redirect that only adds a query is a problem", { skip }, async () => {
  const moved = (path, url) => path === "/" && !url.includes("?") && "/ai-ant/?new";
  await site(moved, async (base) => {
    assert.deepEqual(await check(base, expect), []);
    assert.deepEqual(await check(base, { ...expect, live: true }), [`${base}: ended on another address, ${base}?new`]);
  });
});

test("live: an old page beside a current version.json is another build", { skip }, async () => {
  const live = { ...expect, live: true };
  await site(() => false, async (base) => assert.deepEqual(await check(base, live), []));
  const stale = { "/": [home("fff0000"), "text/html"], "/simulation/": [simulation("0.1.0", "fff0000"), "text/html"] };
  await site(
    () => false,
    async (base) => {
      assert.deepEqual(await check(base, live), [
        `${base}: ${OTHER_BUILD}the page links commit fff0000`,
        `${base}simulation/: ${OTHER_BUILD}the page shows version 0.1.0, commit fff0000`,
      ]);
    },
    stale,
  );
  const half = { "/simulation/": [simulation("0.1.0", ""), "text/html"] };
  await site(
    () => false,
    async (base) => assert.deepEqual(await check(base, live), [`${base}simulation/: ${OTHER_BUILD}the page shows version 0.1.0, commit (none)`]),
    half,
  );
});

test("a browser that gets another commit than the read did fails the check", { skip }, async () => {
  // The read asks with a query and gets the new file; the browser asks without one and gets the cached one.
  await site(() => false, async (base) => {
    const answer = await liveCheck({
      base,
      tag: "v0.2.0",
      sha: "def5678".padEnd(40, "0"),
      waitSeconds: 1,
      read: async () => ({ version: "0.2.0", commit: "def5678" }),
      log: () => {},
    });
    assert.match(answer.message, /^NOT UPDATED/);
  });
});

test("the job runs after a successful deploy only, with read access and values from env", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");
  const job = workflow.split("\n  live:\n")[1];
  assert.match(job, /verdict: \$\{\{ steps\.check\.outputs\.verdict \}\}\n/);
  assert.match(job, /needs: \[precheck, release, pages\]\n/);
  assert.match(job, /if: \$\{\{ !cancelled\(\) && needs\.pages\.result == 'success' \}\}\n/);
  assert.match(job, /timeout-minutes: \d+\n/);
  assert.match(job, /permissions:\n      contents: read\n    env:/);
  assert.match(job, /TAG: \$\{\{ needs\.release\.outputs\.tag \|\| needs\.precheck\.outputs\.tag \}\}/);
  assert.match(job, /SHA: \$\{\{ needs\.precheck\.outputs\.sha \}\}/);
  assert.match(job, /run: node tools\/release\/live-check\.mjs "\$LIVE_URL"\n/);
  assert.doesNotMatch(job, /environment:|secrets\.|github\.token/);
});
