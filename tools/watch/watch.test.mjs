import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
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

// The whole program with --act, as a server runs it: a stand-in `gh` on the PATH answers the API and keeps every
// write, and a preloaded `fetch` answers for the site and, without --act, for the API.
const FAKE_GH = `#!/usr/bin/env node
const fs = require("fs");
const state = JSON.parse(fs.readFileSync(process.env.STATE, "utf8"));
const args = process.argv.slice(2);
fs.appendFileSync(process.env.STATE + ".calls", JSON.stringify(args) + "\\n");
const out = (value) => process.stdout.write(JSON.stringify(value));
const field = (name) => args.find((a) => a.startsWith(name + "="))?.slice(name.length + 1);
if (args.includes("--method")) {
  if (args[2] === "POST") state.issues.push({ number: 100 + state.issues.length, state: "open", user: { login: "watcher" }, body: field("body") });
  else state.issues.find((i) => args[3].endsWith("/issues/" + i.number)).state = field("state");
  fs.writeFileSync(process.env.STATE, JSON.stringify(state));
  out({});
} else if (args[1] === "user") out({ login: "watcher" });
else {
  const url = args[1];
  const jobs = url.match(/actions\\/runs\\/(\\d+)\\/jobs/);
  if (jobs) out({ jobs: state.jobs[jobs[1]] });
  else if (url.includes("/issues?")) out(state.issues.filter((i) => url.includes("state=all") || i.state === "open"));
  else if (url.endsWith("/releases/latest")) out({ tag_name: "v0.10.0" });
  else if (url.includes("/commits/")) out({ sha: state.sha });
  else if (url.includes("ci.yml/runs")) out({ workflow_runs: state.ci });
  else if (url.includes("release.yml/runs")) out({ workflow_runs: state.runs.filter((r) => !url.includes("status=completed") || r.status === "completed").map((r) => ({ ...r, created_at: new Date().toISOString() })) });
  else if (url.endsWith("/workflows/release.yml")) out({ state: "active" });
  else if (url.includes("/tags?")) out([{ name: "v0.10.0" }]);
  else out({ draft: false, assets: [{ name: "ai-ant.html", state: "uploaded" }, { name: "ai-ant.html.sha256", state: "uploaded" }] });
}
`;
const FAKE_FETCH = `globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(process.env.SITE_VERSION) });`;

const job = (name, conclusion) => ({ name, conclusion });
const failedRun = [job("live", "failure"), job("redeploy", "success")];
const passedRun = [job("live", "success"), job("redeploy", "skipped")];
const idle = [job("live", "skipped")];
const success = [{ status: "completed", conclusion: "success" }];
const release = (id, conclusion = "success") => ({ id, run_attempt: 1, status: "completed", conclusion });

function server({ jobs = { 7: idle, 6: failedRun }, issues = [], ci = success, version = "0.10.0" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "watch-"));
  const [state, fetched] = [join(dir, "state.json"), join(dir, "fetch.mjs")];
  writeFileSync(join(dir, "gh"), FAKE_GH);
  chmodSync(join(dir, "gh"), 0o755);
  writeFileSync(fetched, FAKE_FETCH);
  const load = () => JSON.parse(readFileSync(state, "utf8"));
  const save = (changes) => writeFileSync(state, JSON.stringify({ ...load(), ...changes }));
  writeFileSync(state, "{}");
  const runs = (of) => Object.keys(of).map(Number).sort((a, b) => b - a).map((id) => release(id));
  save({ jobs, runs: runs(jobs), issues, ci, sha: SHA });

  const calls = () => (existsSync(`${state}.calls`) ? readFileSync(`${state}.calls`, "utf8").trim().split("\n").map(JSON.parse) : []);
  return {
    set: (changes) => save(changes.jobs ? { ...changes, runs: runs(changes.jobs) } : changes),
    issues: () => load().issues,
    calls,
    writes: () => calls().filter((args) => args.includes("--method")),
    run(flags = ["--act"], site = version) {
      const script = fileURLToPath(new URL("./watch.mjs", import.meta.url));
      const done = spawnSync(process.execPath, ["--import", fetched, script, ...flags], {
        encoding: "utf8",
        env: { PATH: `${dir}:${process.env.PATH}`, STATE: state, SITE_VERSION: JSON.stringify({ version: site, commit: "abcdef1" }) },
      });
      return done.stdout + done.stderr;
    },
  };
}

const theirs = (body = "broken, see the log", login = "somebody") => ({ number: 4, state: "open", user: { login }, body });

test("without --act, gh is never started, so nothing is written", () => {
  const host = server();
  const out = host.run([]);
  assert.doesNotMatch(out, /stop switch/);
  assert.deepEqual(host.calls(), []);
});

test("opens one stop issue for a restored run, with fixed text, and not a second one", () => {
  const host = server({ version: "0.9.0" });
  assert.match(host.run(), /OK {3}stop switch: opened a stop issue for run 6/);
  assert.equal(host.writes().length, 1);
  const [write] = host.writes();
  assert.deepEqual(write.slice(0, 4), ["api", "--method", "POST", "repos/gitchrisqueen/ai-ant/issues"]);
  assert.ok(write.includes("title=Stopped: a release failed its live check"));
  assert.ok(write.includes("labels[]=stop"));
  const body = host.issues()[0].body;
  assert.match(body, /\nRun: https:\/\/github\.com\/gitchrisqueen\/ai-ant\/actions\/runs\/6\n/);
  assert.match(body, /<!-- ai-ant-watch run=6 attempt=1 -->$/);

  assert.match(host.run(), /stop stays/);
  assert.equal(host.writes().length, 1);

  // Somebody closed it by hand: the same run does not get another.
  host.set({ issues: host.issues().map((issue) => ({ ...issue, state: "closed" })) });
  assert.match(host.run(), /run 6 already had its stop issue/);
  assert.equal(host.writes().length, 1);
});

for (const [name, jobs] of [
  ["a failed live check without a restore", [job("live", "failure")]],
  ["a restore after a timed out check", [job("live", "timed_out"), job("redeploy", "success")]],
]) {
  test(`opens for ${name}`, () => {
    assert.match(server({ jobs: { 6: jobs } }).run(), /opened a stop issue for run 6/);
  });
}

test("an answer of more than 1 MiB is read to its end", () => {
  const host = server();
  host.set({ runs: [7, 6].map((id) => ({ ...release(id), padding: "x".repeat(1024 * 1024) })) });
  assert.match(host.run(), /OK {3}stop switch: opened a stop issue for run 6/);
});

test("a newer run that passed, or runs that deployed nothing, open nothing", () => {
  for (const jobs of [{ 8: passedRun, 6: failedRun }, { 8: idle }, {}]) {
    const host = server({ jobs });
    assert.match(host.run(), /nothing to do/);
    assert.deepEqual(host.writes(), []);
  }
});

test("closes its own issue only when CI is green, a later release passed and the live site passes", () => {
  const host = server({ version: "0.9.0" });
  host.run();
  const stays = (changes, why, site) => {
    host.set(changes);
    assert.match(host.run(["--act"], site), why);
    assert.equal(host.writes().length, 1);
  };
  const later = { 8: passedRun, 6: failedRun };
  stays({ jobs: later, ci: [{ status: "completed", conclusion: "failure" }] }, /CI run is not green/, "0.10.0");
  stays({ ci: [{ status: "in_progress", conclusion: null }] }, /CI run is not green/, "0.10.0");
  stays({ ci: success, jobs: { 6: failedRun } }, /did not pass its live check/, "0.10.0");
  stays({ jobs: later }, /live site does not pass/, "0.9.0");

  assert.match(host.run(["--act"], "0.10.0"), /closed stop issue #100/);
  assert.equal(host.writes().length, 2);
  assert.deepEqual(host.writes()[1], ["api", "--method", "PATCH", "repos/gitchrisqueen/ai-ant/issues/100", "-f", "state=closed"]);
});

test("never touches an issue that it did not open", () => {
  const marked = "<!-- ai-ant-watch run=5 attempt=1 -->";
  // A person's issue, one with the marker from another author, and one by the same login without the marker.
  for (const issue of [theirs(), theirs(marked), theirs("opened by hand", "watcher")]) {
    for (const jobs of [{ 8: passedRun }, { 6: failedRun }]) {
      const host = server({ jobs, issues: [issue] });
      assert.match(host.run(), /not one this program opened/);
      assert.deepEqual(host.writes(), []);
      assert.equal(host.issues().length, 1);
    }
  }
});

test("one write a run: with its own and another's issue open, it closes only its own", () => {
  const own = { number: 9, state: "open", user: { login: "watcher" }, body: "<!-- ai-ant-watch run=6 attempt=1 -->" };
  const host = server({ jobs: { 8: passedRun }, issues: [theirs(), own] });
  assert.match(host.run(), /closed stop issue #9/);
  assert.equal(host.writes().length, 1);
  assert.deepEqual(host.issues().map((i) => i.state), ["open", "closed"]);
});

test("a pull request with the label is not a stop issue", () => {
  const pull = { ...theirs(), pull_request: {} };
  assert.match(server({ issues: [pull] }).run(), /opened a stop issue for run 6/);
});

test("a live site that is not judged, because a release run is going, closes nothing", () => {
  const own = { number: 9, state: "open", user: { login: "watcher" }, body: "<!-- ai-ant-watch run=6 attempt=1 -->" };
  const host = server({ jobs: { 8: passedRun }, issues: [own] });
  host.set({ runs: [{ ...release(9, null), status: "in_progress" }, release(8)] });
  const out = host.run(["--act"], "0.9.0");
  assert.match(out, /live site: not judged/);
  assert.match(out, /live site does not pass/);
  assert.deepEqual(host.writes(), []);
});

test("a cancelled or skipped run does not turn a green one red", async () => {
  for (const conclusion of ["cancelled", "skipped"]) assert.deepEqual(await failed({ ci: [run(conclusion), run("success", 2)] }), []);
});
