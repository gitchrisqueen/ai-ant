import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { checkEntry, playMatch } from "../index.js";
import { loadArenaEngine } from "../loader.mjs";
import {
  COPY_REFUSAL,
  LEAGUE_RULES,
  MATCH_RULES,
  MAX_OPPONENTS,
  PULL_REQUEST_SEEDS,
  Refused,
  checkSchedule,
  madeWith,
  opponents,
  playEntry,
  playKey,
  schedule,
  readRanking,
  readSetups,
  sortPullRequest,
  standings,
} from "../league/league.mjs";

const REPO = resolve(import.meta.dirname, "..", "..");
const CLI = join(REPO, "arena", "league", "league.mjs");
const MINE = "arena/league/entries/octo/my-colony.json";
const entry = (extra = {}) =>
  JSON.stringify({ format: 1, name: "my-colony", author: "octo", brain: 0, settings: { 5: 0.4 }, ...extra });

/** A small repository with a base commit: the shipped setups and one merged entry of another author. */
function repository(t) {
  const root = mkdtempSync(join(tmpdir(), "ai-ant-league-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const piped = { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] };
  const git = (...args) => execFileSync("git", args, piped).trim();
  const put = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const commit = () => {
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "--allow-empty", "-m", "c");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  for (const name of ["default-rules", "fast-scouts"]) {
    mkdirSync(join(root, "arena", "entries"), { recursive: true });
    copyFileSync(join(REPO, "arena", "entries", `${name}.json`), join(root, "arena", "entries", `${name}.json`));
  }
  put("core/defaults.json", '{ "defaultsVersion": 7 }');
  put("arena/league/entries/other/their-colony.json", entry({ author: "other", settings: { 5: 0.9 } }));
  const base = commit();
  const sort = (options = { login: "Octo", fork: true }) => sortPullRequest(base, commit(), { root, ...options });
  return { root, git, put, commit, base, sort };
}

const refused = (run, pattern) => assert.throws(run, (err) => err instanceof Refused && pattern.test(err.message));

test("one new entry in your own folder takes the light lane", (t) => {
  const { put, sort } = repository(t);
  put(MINE, entry());
  assert.equal(sort(), "octo/my-colony");
});

test("everything but a new entry is an ordinary pull request", async (t) => {
  const theirs = "arena/league/entries/other/their-colony.json";
  const changes = {
    "no entry at all": ({ put }) => put("README.md", "hello"),
    "a changed entry": ({ put }) => put(theirs, entry({ author: "other" })),
    "a changed entry and other files": ({ put }) => (put(theirs, entry()), put("README.md", "hello")),
    "a removed entry": ({ git }) => git("rm", "-q", theirs),
    "a renamed entry": ({ root }) => {
      mkdirSync(join(root, "arena/league/entries/octo"));
      renameSync(join(root, theirs), join(root, MINE));
    },
    "a mode change": ({ root }) => chmodSync(join(root, theirs), 0o755),
  };
  for (const [what, change] of Object.entries(changes)) {
    await t.test(what, (sub) => {
      const repo = repository(sub);
      change(repo);
      assert.equal(repo.sort(), null);
    });
  }
});

test("a new entry file with another mode than 100644 is refused", async (t) => {
  const changes = {
    "a symbolic link": ({ root }) => {
      mkdirSync(join(root, "arena/league/entries/octo"));
      symlinkSync("/etc/passwd", join(root, MINE));
    },
    "an executable file": ({ root, put }) => (put(MINE, entry()), chmodSync(join(root, MINE), 0o755)),
  };
  for (const [what, change] of Object.entries(changes)) {
    await t.test(what, (sub) => {
      const repo = repository(sub);
      change(repo);
      refused(repo.sort, /plain file/);
    });
  }
  await t.test("a submodule", (sub) => {
    const { git, base, root } = repository(sub);
    git("update-index", "--add", "--cacheinfo", `160000,${base},${MINE}`);
    git("-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "c");
    refused(() => sortPullRequest(base, git("rev-parse", "HEAD"), { root }), /plain file/);
  });
  await t.test("a link in place of a folder", (sub) => {
    const { root, sort } = repository(sub);
    symlinkSync("other", join(root, "arena/league/entries/octo"));
    refused(sort, /exactly one file/);
  });
});

test("a new entry may come with no delete and no rename", async (t) => {
  const theirs = "arena/league/entries/other/their-colony.json";
  const changes = {
    "a delete of another entry": ({ git, put }) => (git("rm", "-q", theirs), put(MINE, entry())),
    "a rename of another entry": ({ root, put }) => {
      renameSync(join(root, theirs), join(root, "arena/league/entries/other/moved.json"));
      put(MINE, entry());
    },
  };
  for (const [what, change] of Object.entries(changes)) {
    await t.test(what, (sub) => {
      const repo = repository(sub);
      change(repo);
      refused(repo.sort, /exactly one file/);
    });
  }
});

test("the folder limit counts what is on the base branch now, not on the old branch", (t) => {
  const { git, put, commit, root, base } = repository(t);
  put(MINE, entry());
  const head = commit();
  // The base branch moved on after the pull request began.
  git("checkout", "-q", "--detach", base);
  put("arena/league/entries/octo/one.json", entry({ settings: { 5: 0.1 } }));
  put("arena/league/entries/octo/two.json", entry({ settings: { 5: 0.2 } }));
  const moved = commit();
  refused(() => sortPullRequest(moved, head, { root }), /at most 2 entries/);
});

test("an entry with another file, or two entries, is refused", (t) => {
  const { put, sort } = repository(t);
  put(MINE, entry());
  put("core/step.blood", "x");
  refused(sort, /exactly one file/);
});

test("two entries are refused", (t) => {
  const { put, sort } = repository(t);
  put(MINE, entry());
  put("arena/league/entries/octo/second.json", entry());
  refused(sort, /exactly one file/);
});

test("a fork cannot add an entry to another author's folder", (t) => {
  const { put, sort } = repository(t);
  put("arena/league/entries/other/second.json", entry());
  refused(sort, /your own GitHub login/);
});

test("a branch in the repository may add an entry for someone else", (t) => {
  const { put, sort } = repository(t);
  put(MINE, entry());
  assert.equal(sort({ login: "maintainer", fork: false }), "octo/my-colony");
});

test("path tricks are refused", async (t) => {
  const paths = [
    "arena/league/entries/my-colony.json",
    "arena/league/entries/octo/deeper/my-colony.json",
    "arena/league/entries/Octo/my-colony.json",
    "Arena/League/Entries/octo/my-colony.json",
    "arena/league/entries/octo/My-Colony.json",
    "arena/league/entries/octo/my-colony.JSON",
    "arena/league/entries/octo/my-colony.json.mjs",
    "arena/league/entries/octo/x.test.mjs",
    "arena/league/entries/octo/a.json",
    "arena/league/entries/octo/a-name-that-is-far-too-long.json",
    "arena/league/entries/octo/$(id).json",
    "arena/league/entries/octo/x\n::warning::y.json",
    "arena/league/entries/octo/<b>.json",
    "arena/league/entries/..%2f/my-colony.json",
    "arena/league/entries/house/default-rules.json",
  ];
  for (const path of paths) {
    await t.test(JSON.stringify(path), (sub) => {
      const { root, put, sort } = repository(sub);
      put(path, entry());
      // On a disk that ignores case, "Arena/League/Entries/..." is the lower-case folder: a valid path.
      if (path.startsWith("Arena/") && existsSync(join(root, "ARENA"))) {
        return sub.skip("this disk ignores case, so the path is the valid one");
      }
      refused(sort, /exactly one file/);
    });
  }
});

test("a huge file is refused", (t) => {
  const { put, sort } = repository(t);
  put(MINE, entry({ notes: "x".repeat(5_000_000) }));
  refused(sort, /at most 16384 bytes/);
});

test("a bad file is refused with codes only, never its text", (t) => {
  const { put, sort } = repository(t);
  put(MINE, '{"format":1,"name":"##[error]hi","author":"a","brain":0,"brain":1,"\\n::warning::":1}');
  refused(sort, /duplicate_key \(brain\)/);
  try {
    sort();
  } catch (err) {
    assert.doesNotMatch(err.message, /##|::warning/);
  }
});

test("a third entry in one folder is refused", (t) => {
  const { root, put, commit } = repository(t);
  put("arena/league/entries/octo/one.json", entry({ settings: { 5: 0.1 } }));
  put("arena/league/entries/octo/two.json", entry({ settings: { 5: 0.2 } }));
  const base = commit();
  put(MINE, entry());
  refused(() => sortPullRequest(base, commit(), { root }), /at most 2 entries/);
});

test("the command line gives one plain message and exit 1 for a mixed pull request", (t) => {
  const { put, commit, base, root } = repository(t);
  put(MINE, entry());
  put("notes.txt", "x");
  const head = commit();
  mkdirSync(join(root, "arena", "league"), { recursive: true });
  // The command looks at its own repository, so give the copy of it the test repository.
  // These files and no others: the checker must not need the engine or the page.
  const files = ["cli.mjs", "index.js", "loader.mjs", "package.json", "scoring/rules.mjs", "league/league.mjs"];
  for (const file of files.map((name) => `arena/${name}`)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    copyFileSync(join(REPO, file), join(root, file));
  }
  const args = [join(root, "arena/league/league.mjs"), "check", base, head];
  const run = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
  assert.equal(run.status, 1);
  assert.equal(run.stderr.trim().split("\n").length, 1);
  assert.match(run.stderr, /Split this pull request/);
});

test("an exact copy of a shipped setup or of an entry on the base branch is refused", async (t) => {
  const shipped = JSON.parse(readFileSync(join(REPO, "arena", "entries", "fast-scouts.json"), "utf8"));
  const copies = {
    "a shipped setup under another name": { ...shipped, name: "new", author: "me", notes: "mine" },
    "a merged entry": JSON.parse(entry({ name: "new", settings: { 5: 0.9 } })),
    "defaults written out": { format: 1, name: "new", author: "me", brain: 0, settings: { 5: 0.35, 6: 1, 7: 0.5 } },
    "a change the brain never reads": { ...shipped, genes: shipped.genes.map((g, i) => (i === 20 ? 1 : g)) },
  };
  for (const [what, copy] of Object.entries(copies)) {
    await t.test(what, (sub) => {
      const { put, sort } = repository(sub);
      put(MINE, JSON.stringify(copy));
      assert.throws(sort, { message: COPY_REFUSAL });
    });
  }
});

test("playKey agrees with the engine", async () => {
  const { module } = await loadArenaEngine({ modulePath: join(REPO, "build", "ant.wasm") });
  const shipped = JSON.parse(readFileSync(join(REPO, "arena", "entries", "fast-scouts.json"), "utf8"));
  const plays = (change) => {
    const options = { seed: 101, ticks: 1800, rules: MATCH_RULES };
    const match = playMatch(module, { ...shipped, ...change }, shipped, options);
    // Stats 11 to 18 are the average genes. They name the genes and are not something the colony did.
    const done = [match.a.rawStats, match.b.rawStats];
    return JSON.stringify(done.map((stats) => stats.filter((_, i) => i < 11 || i > 18)));
  };
  const changed = (brain, from, to) => ({ brain, genes: shipped.genes.map((g, i) => (i >= from && i <= to ? 1 : g)) });
  const same = (a, b) => {
    assert.equal(playKey({ ...shipped, ...a }), playKey({ ...shipped, ...b }));
    assert.equal(plays(a), plays(b));
  };
  same({ settings: {} }, { settings: { 5: 0.35, 6: 1, 7: 0.5 } });
  same({ brain: 0 }, changed(0, 8, 66));
  same({ brain: 1 }, changed(1, 6, 7));
  // And a change the brain does read is a different setup.
  for (const other of [changed(0, 6, 7), { settings: { 5: 0.36, 6: 0.8, 7: 0.7 } }]) {
    assert.notEqual(playKey(shipped), playKey({ ...shipped, ...other }));
    assert.notEqual(plays({}), plays(other));
  }
});

test("madeWith takes only a value from the fixed list", () => {
  assert.equal(madeWith("An idea.\nmade-with: ai"), "ai");
  assert.equal(madeWith("made-with: ai-assisted"), "ai-assisted");
  assert.equal(madeWith("made-with: <img src=x>"), "not said");
  assert.equal(madeWith(undefined), "not said");
});

test("a standings file that cannot be used is like no file", async (t) => {
  const texts = ["not JSON", "null", "{}", '{"rows":5}', '{"rows":[null],"engine":{}}'];
  for (const text of texts) {
    await t.test(text, async (sub) => {
      const { root, put } = repository(sub);
      put(MINE, entry());
      put("arena/league/standings.json", text);
      assert.match(await playEntry("octo/my-colony", { root, fake: true }), /9 matches/);
    });
  }
  await t.test("a folder in its place", async (sub) => {
    const { root, put } = repository(sub);
    put(MINE, entry());
    put("arena/league/standings.json/x", "");
    assert.match(await playEntry("octo/my-colony", { root, fake: true }), /9 matches/);
  });
});

// A changed entry gets the full checks, so this is what holds it to the rules.
test("every entry in this repository is valid, and no two setups play the same", () => {
  const { house, league } = readSetups(REPO);
  const keys = [...house, ...league].map((setup) => playKey(setup.entry));
  assert.equal(new Set(keys).size, keys.length);
});

test("one bad row means the standings file counts as no file", (t) => {
  const { root, put } = repository(t);
  const good = { entry: "other/their-colony" };
  for (const bad of [null, 5, "x", {}, { entry: 5 }, { entry: "" }, [good]]) {
    put("arena/league/standings.json", JSON.stringify({ engine: {}, rows: [good, bad] }));
    assert.equal(readRanking(root), null, JSON.stringify(bad));
  }
  put("arena/league/standings.json", JSON.stringify({ engine: {}, rows: [good] }));
  assert.equal(readRanking(root).rows.length, 1);
});

test("no opponent at all is a failure, not zero matches", async (t) => {
  const { root, put } = repository(t);
  put(MINE, entry());
  const files = ["arena/entries/default-rules.json", "arena/entries/fast-scouts.json"];
  for (const file of [...files, "arena/league/entries/other/their-colony.json"]) {
    rmSync(join(root, file));
  }
  await assert.rejects(playEntry("octo/my-colony", { root, fake: true }), /no setup to play against/);
});

test("standings show no text from a file, and the same input gives the same bytes", async (t) => {
  const { root, put } = repository(t);
  const words = { name: "<img src=x onerror=alert(1)>", author: "[x](javascript:1) | @octo" };
  put(MINE, entry({ ...words, notes: "**bold**\nmade-with: ai" }));
  // The same name as another entry must not mix the two up.
  put("arena/league/entries/octo/second.json", entry({ name: "default-rules" }));
  const options = { root, fake: true, seeds: [101, 202], date: "2026-01-31" };
  const first = await standings({ ...options, jobs: 1 });
  const second = await standings({ ...options, jobs: 2 });
  assert.deepEqual(first, second);
  for (const text of [first.json, first.markdown]) assert.doesNotMatch(text, /<img|javascript:|@octo|bold/);
  const data = JSON.parse(first.json);
  assert.equal(data.date, "2026-01-31");
  assert.equal(data.engine.defaultsVersion, 7);
  await assert.rejects(standings({ ...options, date: "<b>" }), /A date looks like/);
  assert.match(data.engine.moduleSha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(data.rows.map((r) => r.entry).sort(), [
    "house/default-rules",
    "house/fast-scouts",
    "octo/my-colony",
    "octo/second",
    "other/their-colony",
  ]);
  assert.equal(data.match.played, 10 * 2);
  assert.deepEqual(data.match.worlds.slice(0, 4), ["meadow", "far-side", "two-routes", "feast"]);
  assert.equal(data.engine.rules, LEAGUE_RULES);
  assert.equal(data.engine.matchRules, 2);
  assert.equal(data.rows.find((r) => r.entry === "octo/my-colony").madeWith, "ai");
});

test("an unexpected file in the entries folder stops the standings", (t) => {
  const { root, put } = repository(t);
  put("arena/league/entries/octo/readme.txt", "x");
  assert.throws(() => readSetups(root), /Unexpected file/);
});

test("a pull request plays at most ten opponents, ranked ones first, only from this engine", () => {
  const list = (prefix, n) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}/s${i}` }));
  const setups = { house: list("house", 5), league: list("octo", 20) };
  const table = {
    engine: { moduleSha256: "abc", rules: LEAGUE_RULES },
    rows: [{ entry: "octo/s19" }, { entry: "octo/s0" }, { entry: "gone/x" }],
  };
  const ids = (sha) => opponents("octo/s0", setups, table, sha).map((s) => s.id);
  assert.equal(ids("abc").length, MAX_OPPONENTS);
  assert.equal(ids("abc")[0], "octo/s19");
  assert.ok(!ids("abc").includes("octo/s0"));
  assert.equal(ids("another engine")[0], "house/s0");
  const older = { ...table, engine: { moduleSha256: "abc", rules: 1 } };
  assert.equal(opponents("octo/s0", setups, older, "abc")[0].id, "house/s0");
  assert.equal(MAX_OPPONENTS * PULL_REQUEST_SEEDS.length, 30);
});

test("a new entry plays each opponent on each seed with both sides", async (t) => {
  const { root, put } = repository(t);
  put(MINE, entry());
  const report = await playEntry("octo/my-colony", { root, fake: true });
  assert.match(report, /9 matches: seeds 101, 202, 303\. A match is /);
  assert.equal(report.split("\n").filter((line) => /^\| (house|other)\//.test(line)).length, 3);
});

// The example in issue 14: each seed with sides swapped is four rounds, and four rows can still miss one.
test("a round played twice does not hide a missing round", () => {
  const planned = schedule([["a", "b"]], [101, 202], ["meadow"]);
  const shared = { a: "a", b: "b", world: "meadow", moduleSha256: "abc", rules: LEAGUE_RULES };
  const row = (seed, left) => ({ ...shared, seed, left });
  const good = [row(101, "a"), row(101, "b"), row(202, "a"), row(202, "b")];
  checkSchedule(planned, good, "abc");
  assert.throws(() => checkSchedule(planned, [...good.slice(0, 3), row(202, "a")], "abc"), {
    message:
      "Not ranked. played 2 times: a against b, seed 202, meadow, a on the left; " +
      "missing: a against b, seed 202, meadow, b on the left.",
  });
  assert.throws(() => checkSchedule(planned, good.slice(1), "abc"), /missing: a against b, seed 101/);
  assert.throws(() => checkSchedule(planned, [...good, row(303, "a")], "abc"), /not in the schedule/);
  // A row of another engine, or of other league rules, is never counted.
  for (const other of [{ moduleSha256: "def" }, { rules: LEAGUE_RULES - 1 }]) {
    const mixed = [...good.slice(0, 3), { ...good[3], ...other }];
    assert.throws(() => checkSchedule(planned, mixed, "abc"), /another engine or rules/);
  }
});

test("a name, author or note over its limit or with a control character is refused", async (t) => {
  const changes = {
    "a long name": { name: "n".repeat(65) },
    "a long author": { author: "n".repeat(65) },
    "long notes": { notes: "n".repeat(501) },
    "a new line in the name": { name: "a\n::warning::b" },
    "an escape in the author": { author: "a\u001b[31m" },
    "a null in the notes": { notes: "a\u0000b" },
  };
  for (const [what, change] of Object.entries(changes)) {
    await t.test(what, (sub) => {
      const { put, sort } = repository(sub);
      put(MINE, entry(change));
      refused(sort, /entry checker refused/);
    });
  }
});

test("the command line refuses an unknown command", () => {
  const run = spawnSync(process.execPath, [CLI, "merge"], { encoding: "utf8" });
  assert.equal(run.status, 2);
});

const strategy = (extra = {}) => ({
  format: 2,
  name: "hungry-first",
  author: "octo",
  body: { speed: 0.7 },
  start: { outside: 0.6 },
  nest: [{ if: ["hungry_larvae > 0.2"], do: { outside: 0.2 }, for: 20 }],
  ...extra,
});

test("standings with an empty --out stops before any match", () => {
  const run = spawnSync(process.execPath, [CLI, "standings", "--fake", "--out"], { encoding: "utf8" });
  assert.equal(run.status, 2);
  assert.equal(run.stdout, "");
});

test("a commit name that git would read as an option is refused", () => {
  assert.throws(() => sortPullRequest("--output=x", "HEAD"), /cannot start with a dash/);
  assert.throws(() => sortPullRequest("HEAD", "-O"), /cannot start with a dash/);
});

test("a new strategy with rules takes the light lane", (t) => {
  const { put, sort } = repository(t);
  put(MINE, JSON.stringify(strategy()));
  assert.equal(sort(), "octo/my-colony");
});

test("an exact copy of a strategy is refused under other words, and another threshold is not one", async (t) => {
  const theirs = "arena/league/entries/other/their-colony.json";
  const rule = strategy().nest[0];
  const sorted = (sub, mine) => {
    const { root, put, commit } = repository(sub);
    put(theirs, JSON.stringify(strategy()));
    const base = commit();
    put(MINE, JSON.stringify(mine));
    return () => sortPullRequest(base, commit(), { root });
  };
  const copy = strategy({ name: "new", author: "me", why: "mine", nest: [{ ...rule, why: "also mine" }] });
  await t.test("other words", (sub) => assert.throws(sorted(sub, copy), { message: COPY_REFUSAL }));
  const other = strategy({ nest: [{ ...rule, if: ["hungry_larvae > 0.3"] }] });
  await t.test("another threshold", (sub) => assert.equal(sorted(sub, other)(), "octo/my-colony"));
});

test("a strategy with no rules is a copy of the slider setup it compiles to", () => {
  const plain = checkEntry(JSON.stringify(strategy({ nest: [] }))).entry;
  const genes = [0.7, 0.55, 0.5, 0.55, 0.25, 0.65, 0.7, 0.75, ...new Array(64).fill(0)];
  const slider = { format: 1, name: "s", author: "a", brain: 0, genes, settings: { 5: 0.6, 6: 1 } };
  assert.equal(playKey(plain), playKey(slider));
});

test("a hostile strategy with rules is played, and none of its words are shown", async (t) => {
  const { root, put, sort } = repository(t);
  const hostile = strategy({
    name: "<img src=x onerror=alert(1)>",
    author: "[x](javascript:1) | @octo",
    why: "$(touch pwned) `id` **bold** ##[error]\n::warning::x\nmade-with: ai",
    nest: [{ ...strategy().nest[0], why: "| <script> | ../../etc/passwd" }],
  });
  put(MINE, JSON.stringify(hostile));
  assert.equal(sort(), "octo/my-colony");
  const report = await playEntry("octo/my-colony", { root, fake: true });
  const made = await standings({ root, fake: true, seeds: [101], date: "2026-01-31" });
  for (const text of [report, made.json, made.markdown]) {
    assert.doesNotMatch(text, /<img|<script|javascript:|@octo|bold|##\[|::warning|passwd|pwned/);
  }
  assert.equal(JSON.parse(made.json).rows.find((r) => r.entry === "octo/my-colony").madeWith, "ai");
});

test("a strategy with a hidden character in its name is refused", (t) => {
  const { put, sort } = repository(t);
  put(MINE, JSON.stringify(strategy({ name: "a\u202eb" })));
  refused(sort, /entry checker refused/);
});
