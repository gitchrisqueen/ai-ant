import assert from "node:assert/strict";
import { test } from "node:test";
import { get, line, watch } from "./watch.mjs";

const NOW = Date.parse("2030-01-01T12:00:00Z");
const ago = (hours) => new Date(NOW - hours * 3_600_000).toISOString();
const SHA = `abcdef1${"0".repeat(33)}`;
const run = (conclusion, hours = 1, status = "completed") => ({ conclusion, status, created_at: ago(hours), html_url: "https://run" });
const assets = (...names) => names.map((name) => ({ name, state: "uploaded" }));

// Each answer can be replaced. An Error is thrown, as `get` throws for an HTTP error.
function world(changes = {}) {
  const a = {
    version: { version: "0.10.0", commit: "abcdef1" },
    latest: { tag_name: "v0.10.0" },
    ci: [run("success")],
    release: [run("success")],
    scheduled: [run("success")],
    state: { state: "active" },
    tags: [{ name: "v0.9.0" }, { name: "v0.10.0" }, { name: "v9" }],
    tagged: { draft: false, assets: assets("ai-ant.html", "ai-ant.html.sha256") },
    ...changes,
  };
  const pick = (url) => {
    if (url.includes("version.json")) return a.version;
    if (url.endsWith("/releases/latest")) return a.latest;
    if (url.includes("/commits/")) return { sha: SHA };
    if (url.includes("ci.yml/runs")) return { workflow_runs: a.ci };
    if (url.includes("release.yml/runs")) return { workflow_runs: url.includes("event=schedule") ? a.scheduled : a.release };
    if (url.endsWith("/workflows/release.yml")) return a.state;
    if (url.includes("/tags?")) return a.tags;
    assert.match(url, /releases\/tags\/v0\.10\.0$/);
    return a.tagged;
  };
  return watch({
    now: NOW,
    get: async (url) => {
      const answer = pick(url);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  });
}

const failed = async (changes) => (await world(changes)).filter((r) => !r.ok).map((r) => r.name);
const LIVE = "live site";
const CI = "last ci.yml run on main";
const RELEASE = "last release.yml run on main";
const SCHEDULE = "release schedule";
const DONE = "no unfinished release";

test("all is well: five checks pass", async () => {
  const results = await world();
  assert.deepEqual(results.map((r) => [r.name, r.ok]), [LIVE, CI, RELEASE, SCHEDULE, DONE].map((name) => [name, true]));
});

for (const [name, changes, expected] of [
  ["a site that does not answer", { version: new Error("HTTP 404") }, [LIVE]],
  ["an older version on the site", { version: { version: "0.9.0", commit: "abcdef1" } }, [LIVE]],
  ["another commit on the site", { version: { version: "0.10.0", commit: "1234567" } }, [LIVE]],
  ["a site without a commit", { version: { version: "0.10.0" } }, [LIVE]],
  ["a red ci run", { ci: [run("failure"), run("success", 2)] }, [CI]],
  ["a red release run", { release: [run("timed_out")] }, [RELEASE]],
  ["a cancelled run after a red one", { ci: [run("cancelled"), run("failure", 2)] }, [CI]],
  ["no run at all", { ci: [] }, [CI]],
  ["a switched-off workflow", { state: { state: "disabled_manually" } }, [SCHEDULE]],
  ["a silent schedule", { scheduled: [run("success", 7)] }, [SCHEDULE]],
  ["a tag without a release", { tagged: new Error("HTTP 404") }, [DONE]],
  ["a release without its checksum", { tagged: { draft: false, assets: assets("ai-ant.html") } }, [DONE]],
  ["a draft release", { tagged: { draft: true, assets: assets("ai-ant.html", "ai-ant.html.sha256") } }, [DONE]],
  ["a run list that cannot be read", { release: new Error("HTTP 403") }, [RELEASE]],
]) {
  test(`fails on ${name}`, async () => {
    assert.deepEqual(await failed(changes), expected);
  });
}

test("a release run that is going excuses the site and the files, a stuck one does not", async () => {
  const half = { version: { version: "0.9.0", commit: "abcdef1" }, tagged: new Error("HTTP 404") };
  const going = (hours) => ({ ...half, release: [run(null, hours, "in_progress"), run("success", 3)] });
  assert.deepEqual(await failed(going(0.5)), []);
  assert.deepEqual(await failed(going(3)), [LIVE, DONE]);
});

test("a printed line stays one line", () => {
  assert.equal(line({ name: "n", ok: false, text: "a\nOK  b\u2028c" }), "FAIL n: a OK  b c");
});

test("a token goes to the API only, and an HTTP error is thrown", async () => {
  const sent = [];
  const request = async (url, { headers }) => (sent.push(headers.authorization), { ok: true, json: async () => 1 });
  await get("https://api.github.com/repos/gitchrisqueen/ai-ant/tags", { token: "t", request });
  await get("https://gitchrisqueen.github.io/ai-ant/simulation/version.json", { token: "t", request });
  assert.deepEqual(sent, ["Bearer t", undefined]);
  const refused = async () => ({ ok: false, status: 403 });
  await assert.rejects(get("https://api.github.com/x", { request: refused }), /HTTP 403 from \/x/);
});
