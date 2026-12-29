// The live-site check, with stand-ins for the site, the browser and the clock. No network and no Chrome.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { liveCheck, NOT_READY } from "./live-check.mjs";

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
  assert.deepEqual(answer.asked, [{ version: "0.2.0" }]);
  assert.equal(answer.seconds, 30);
});

test("an old version after the limit is NOT UPDATED, and the browser is not started", async () => {
  const answer = await run({ sites: [OLD], waitSeconds: 120 });
  assert.equal(answer.ok, false);
  assert.match(answer.message, /^NOT UPDATED: after 2 minutes .* It has version 0\.1\.0, commit fff0000\./);
  assert.match(answer.message, /tag=v0\.2\.0/);
  assert.equal(answer.seconds, 120);
  assert.deepEqual(answer.asked, []);
});

test("the same version number from another commit, or without one, is not the new site", async () => {
  for (const commit of ["fff0000", ""]) {
    const answer = await run({ sites: [{ version: "0.2.0", commit }], waitSeconds: 15 });
    assert.match(answer.message, /^NOT UPDATED/);
  }
});

test("the right version with a broken page is BROKEN, after three attempts", async () => {
  const answer = await run({ sites: [NEW], results: [["http://x/ai-ant/: uncaught: Error"]] });
  assert.equal(answer.ok, false);
  assert.match(answer.message, /^BROKEN: .* failed 3 times/);
  assert.equal(answer.asked.length, 3);
  assert.equal(answer.seconds, 120);
});

test("one failure that passes on a later attempt is a pass", async () => {
  const answer = await run({ sites: [NEW], results: [["request failed"], new Error("Chrome did not start"), []] });
  assert.equal(answer.ok, true, answer.message);
});

test("only the baseline is excused from the ready mark, and from nothing else", async () => {
  const unready = `http://x/ai-ant/: ${NOT_READY}`;
  const baseline = { sites: [{ version: "0.1.0", commit: "abc1234" }], tag: "v0.1.0" };
  assert.equal((await run({ ...baseline, results: [[unready]] })).ok, true);
  assert.equal((await run({ ...baseline, results: [[unready, "request failed"]] })).ok, false);
  assert.equal((await run({ sites: [NEW], results: [[unready]] })).ok, false);
  const browser = readFileSync(new URL("../gate/browser-check.mjs", import.meta.url), "utf8");
  assert.ok(browser.includes(`\`\${url}: ${NOT_READY}\``), "the browser check words this line differently now");
});

test("the job runs after a successful deploy only, with read access and values from env", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");
  const job = workflow.split("\n  live:\n")[1];
  assert.match(job, /needs: \[precheck, release, pages\]\n/);
  assert.match(job, /if: \$\{\{ !cancelled\(\) && needs\.pages\.result == 'success' \}\}\n/);
  assert.match(job, /timeout-minutes: \d+\n/);
  assert.match(job, /permissions:\n      contents: read\n    env:/);
  assert.match(job, /TAG: \$\{\{ needs\.release\.outputs\.tag \|\| needs\.precheck\.outputs\.tag \}\}/);
  assert.match(job, /SHA: \$\{\{ needs\.precheck\.outputs\.sha \}\}/);
  assert.match(job, /run: node tools\/release\/live-check\.mjs "\$LIVE_URL"\n/);
  assert.doesNotMatch(job, /environment:|secrets\.|github\.token/);
});
