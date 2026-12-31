// The main run's commands (arena/bench/tries.mjs) against a stand-in service on a free port. No model service is
// called and no real key is used. Most tests play real matches and need ./dev wasm first.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { INPUT_MARGIN } from "../bench/ask.mjs";
import { cutReply, message } from "../bench/tries.mjs";
import { PUBLIC_PRACTICE_KEY, USED_SEEDS, fingerprint, seedsFromKey } from "../bench/worlds.mjs";
import { verdict } from "../../docs/research/main-run.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const TEXT = readFileSync(here("../../web/strategy-rules.txt"), "utf8");
const KEY = randomBytes(16).toString("hex"); // made up for each run
const GOOD = JSON.stringify({ format: 2, name: "stand-in", body: { speed: 0.5 }, start: { outside: 0.5 }, nest: [] });
const TEST_KEY = "11".repeat(32), PRACTICE_KEY = "22".repeat(32);
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const contents = (dir) => Object.fromEntries(readdirSync(dir).map((f) => [f, readFileSync(join(dir, f), "utf8")]));

const chat = (content, more = {}) => JSON.stringify({
  model: "stand-in-1",
  choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }],
  usage: { prompt_tokens: 1200, completion_tokens: 300, total_tokens: 1500 },
  ...more,
});

/** A service whose reply is `answer(body, number of the call)`: a text, or an HTTP status. */
async function standIn(t, answer) {
  const asked = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      asked.push(JSON.parse(body));
      const reply = answer(asked.at(-1), asked.length);
      res.writeHead(typeof reply === "number" ? reply : 200, { "content-type": "application/json" });
      res.end(typeof reply === "number" ? "busy" : reply);
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  return { asked, url: `http://127.0.0.1:${server.address().port}/v1/chat/completions` };
}

async function folder(t, answer, names = ["a", "b"]) {
  const service = await standIn(t, answer);
  const root = mkdtempSync(join(tmpdir(), "tries-"));
  const models = join(root, "models.json");
  writeFileSync(models, JSON.stringify(names.map((name) => ({ name, id: "stand-in-1", url: service.url,
    keyEnv: "STAND_IN_KEY", priceInPerMillion: 2, priceOutPerMillion: 10 }))));
  const practice = join(root, "practice.key");
  writeFileSync(practice, `${PRACTICE_KEY}\n`);
  const dir = join(root, "answers");
  const common = ["--models", models, "--dir", dir];
  return {
    ...service, root, dir, models,
    run: (answers, ...more) => command("ask", ["run", ...common, "--answers", answers, "--max-usd", "5",
      "--retry-wait", "0", ...more]),
    tries: (maxUsd = "5", ...more) => command("tries", ["tries", ...common, "--practice-key-file", practice,
      "--test-fingerprint", fingerprint(TEST_KEY), "--max-usd", maxUsd, "--retry-wait", "0", "--per-world", "1",
      "--matches", join(root, "practice"), ...more]),
  };
}

/** A command, without blocking the stand-in. */
function command(file, args) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [here(`../bench/${file}.mjs`), ...args],
      { env: { ...process.env, STAND_IN_KEY: KEY } });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (status) => done({ status, stdout, stderr }));
  });
}
const ok = (out) => assert.equal(out.status, 0, `${out.stdout}${out.stderr}`);

test("a whole small run: blind, tries, scores, join, verdict", async (t) => {
  // Call 2 is the second blind answer: it is refused.
  const s = await folder(t, (body, n) => chat(n === 2 ? "no idea" : GOOD), ["a"]);
  ok(await s.run("4"));
  ok(await s.tries());
  assert.equal(s.asked.length, 16);

  // Round by answer number: the three tries of answer 1 come first.
  const first = s.asked[4].messages;
  assert.deepEqual(first.map((m) => m.role), ["user", "assistant", "user"]);
  assert.equal(first[0].content, TEXT);
  assert.equal(first[1].content, GOOD);
  assert.match(first[2].content, /^Your setup played 4 practice rounds, 1 in each world\. /);
  assert.match(first[2].content, /\nMeadow: \d+\. Far side: \d+\. .*Average: \d+\.\n/);
  assert.equal(s.asked[6].messages.length, 7);
  assert.match(s.asked[7].messages.at(-1).content,
    /^The checker refused your setup: not JSON\. It scores 0\.\nYou may answer again\./);

  const two = read(join(s.dir, "a-001-try2.json"));
  assert.equal(two.try, 2);
  assert.equal(two.shown.message, first[2].content);
  assert.ok(two.shown.practice > 0 && two.practice > 0);
  assert.equal(two.practiceFingerprint, fingerprint(PRACTICE_KEY));
  assert.equal(read(join(s.dir, "a-002-try2.json")).shown.practice, 0);

  const keyFile = join(s.root, "test.key"), search = join(s.root, "search.json");
  writeFileSync(keyFile, TEST_KEY);
  writeFileSync(search, JSON.stringify({ meal: 1, engineSha256: two.engineSha256,
    search: { fixed: { winner: { file: JSON.parse(GOOD) } } } }));
  const score = (out, ...more) => command("ask", ["score", "--dir", s.dir, "--key-file", keyFile, "--per-world", "2",
    "--matches", join(s.root, "matches"), "--out", join(s.root, out), ...more]);
  ok(await score("test.json", "--tries", "--fixed", search));
  ok(await score("bare.json", "--without-rules"));
  const scores = read(join(s.root, "test.json"));
  assert.equal(scores.answers.length, 16);
  assert.equal(scores.spread.all.count, 4, "the spread is that of the blind answers");

  const out = join(s.root, "scores.json");
  const join_ = () => command("tries", ["join", "--dir", s.dir, "--models", s.models, "--answers", "4", "--scores",
    join(s.root, "test.json"), "--without-rules", join(s.root, "bare.json"), "--out", out]);
  ok(await join_());
  const joined = read(out);
  assert.equal(joined.answers.length, 4);
  assert.equal(joined.reference.meadow.length, 2);
  assert.equal(joined.practiceFingerprint, fingerprint(PRACTICE_KEY));
  const [one, refused] = joined.answers;
  assert.equal(one.practice, two.shown.practice);
  assert.equal(one.tries.length, 3);
  assert.deepEqual([refused.accepted, refused.practice, refused.scores, refused.withoutRules], [false, 0, null, null]);
  assert.match(verdict(joined, { draws: 50 }), /passes for \d of 1 models/);

  // A gap is never filled.
  const partial = read(join(s.root, "test.json"));
  partial.answers = partial.answers.filter((r) => r.file !== "a-003-try4.json");
  writeFileSync(join(s.root, "test.json"), JSON.stringify(partial));
  const missing = await join_();
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /missing: the score of a-003-try4\.json/);
});

test("tries stop and start again, and one limit counts the blind answers and the tries", async (t) => {
  const s = await folder(t, () => chat(GOOD));
  ok(await s.run("1"));
  // Each call costs $0.0054, and one can cost about $0.092 (the output limit is that of the blind answers, 8,000).
  const max = ((Buffer.byteLength(TEXT) + INPUT_MARGIN) * 2 + 8000 * 10) / 1e6;
  ok(await command("ask", ["run", "--models", s.models, "--dir", s.dir, "--answers", "1", "--max-usd", "5",
    "--dry-run"]));
  const stopped = await s.tries(String(max + 0.025));
  assert.equal(stopped.status, 4, stopped.stderr);
  assert.ok(s.asked.length > 2 && s.asked.length < 8);
  // The check after two answers: four calls for each answer at the mean cost, and 3,000 input tokens for its tries.
  ok(await s.run("2"));
  const check = await command("tries", ["estimate", "--dir", s.dir, "--models", s.models, "--answers", "15",
    "--max-usd", "0.5"]);
  ok(check);
  assert.match(check.stdout, /\$0\.8280\. ABOVE \$0\.5000/);
  ok(await s.tries());
  assert.equal(s.asked.length, 16, "4 blind answers and 12 tries, none asked twice");
  const saved = contents(s.dir);
  ok(await s.tries());
  assert.equal(s.asked.length, 16);
  assert.deepEqual(contents(s.dir), saved);
  // The blind answers alone cost $0.0216; with the tries no further call fits under $0.10.
  const full = await s.run("3", "--max-usd", "0.1");
  assert.equal(full.status, 4, full.stderr);
  assert.match(full.stderr, /\$0\.0864 counted as spent/);
});

test("the test key is refused as the practice key, and nothing is sent", async (t) => {
  const s = await folder(t, () => chat(GOOD), ["a"]);
  ok(await s.run("1"));
  const out = await s.tries("5", "--test-fingerprint", fingerprint(PRACTICE_KEY));
  assert.equal(out.status, 2);
  assert.match(out.stderr, /TEST key/);
  assert.equal(s.asked.length, 1);
});

test("an over-limit model is out, and the other one goes on", async (t) => {
  const usage = { prompt_tokens: 1200, completion_tokens: 10, total_tokens: 99_000 };
  const s = await folder(t, (body, n) => chat(GOOD, n === 1 ? { usage } : {}));
  const first = await s.run("2");
  assert.equal(first.status, 2);
  assert.match(first.stderr, /a is out/);
  assert.equal(s.asked.length, 3, "one call of a, two of b");
  ok(await s.run("2"));
  ok(await s.tries());
  assert.equal(s.asked.length, 9);
  assert.ok(!readdirSync(s.dir).some((f) => /^a-001-try/.test(f)));
});

test("a failed blind call is replaced, and the sixth failed answer takes the model out", async (t) => {
  // Every call of the first answer fails; the next number is asked.
  const s = await folder(t, (body, n) => (n <= 3 ? 503 : chat(GOOD)), ["a"]);
  ok(await s.run("2", "--replace-failed"));
  assert.deepEqual(readdirSync(s.dir).filter((f) => /^a-\d{3}\.json$/.test(f)).sort(),
    ["a-001.json", "a-002.json", "a-003.json"]);

  const down = await folder(t, () => 503, ["a"]);
  const out = await down.run("2", "--replace-failed");
  assert.equal(out.status, 2);
  assert.match(out.stderr, /a is out: 6 of its answers got no reply/);
  assert.equal(down.asked.length, 18);
});

test("a try that fails three times counts as refused, and the next one asks the same again", async (t) => {
  const s = await folder(t, (body, n) => (n >= 2 && n <= 4 ? 503 : chat(GOOD)), ["a"]);
  ok(await s.run("1"));
  ok(await s.tries());
  const two = read(join(s.dir, "a-001-try2.json"));
  assert.deepEqual([two.status, two.accepted, two.practice], ["no-answer", false, 0]);
  assert.deepEqual(s.asked[4].messages, s.asked[1].messages);
});

test("six failed tries take the model out, although its blind answers came", async (t) => {
  const s = await folder(t, (body, n) => (n <= 5 ? chat(GOOD) : 503), ["a"]);
  ok(await s.run("5"));
  const out = await s.tries();
  assert.equal(out.status, 2);
  assert.match(out.stderr, /a is out: 6 of its answers got no reply/);
  assert.equal(s.asked.length, 5 + 6 * 3);
});

test("the message after an answer is that of the plan", () => {
  const worlds = { meadow: 1012.2, "far-side": 950.4, "two-routes": 980, feast: 1043.6 };
  const text = message({ accepted: true, practice: 996, practiceWorlds: worlds }, 3);
  assert.equal(text, "Your setup played 12 practice rounds, three in each world. A default colony gets about 1,000. "
    + "More is better.\nMeadow: 1012. Far side: 950. Two routes: 980. Feast and famine: 1044. Average: 996.\n"
    + "You may answer again. Of all your answers, the one with the best average counts.\n"
    + "Reply with one JSON object and nothing else.");
  // The numbers are those of the real count of practice seeds: six in each world in the main run.
  assert.match(message({ accepted: true, practice: 996, practiceWorlds: worlds }, 6),
    /^Your setup played 24 practice rounds, six in each world\. /);
});

test("publish cuts the encrypted blocks and keeps every other byte", async (t) => {
  const data = `${"Ab9/".repeat(60)}==`, signature = "c2lnbmF0dXJl".repeat(20);
  const reply = (details) => `\n   \n${chat(GOOD, { choices: [{ message: { content: GOOD,
    reasoning_details: details } }] })}`;
  const raw = reply([{ type: "x", data }, { type: "y", signature }]);
  const s = await folder(t, () => raw, ["a"]);
  ok(await s.run("1"));
  const out = join(s.root, "public");
  ok(await command("tries", ["publish", "--dir", s.dir, "--out", out, "--models", s.models]));
  assert.deepEqual(readdirSync(out).sort(), readdirSync(s.dir).sort());
  const note = (v) => `[cut: ${v.length} characters, SHA-256 ${sha256(v)}]`;
  const cut = raw.replace(data, note(data)).replace(signature, note(signature));
  for (const file of ["a-001.json", "a-001.try1.end.json"]) {
    const was = readFileSync(join(s.dir, file), "utf8");
    assert.equal(readFileSync(join(out, file), "utf8"), was.replace(JSON.stringify(raw), JSON.stringify(cut)), file);
  }
  assert.equal(cutReply(raw.replaceAll("/", "\\/")).includes("Ab9"), false);

  // What can't be cut, or a key, stops it before anything is written.
  for (const [content, why] of [["x".repeat(100), /unreadable block/], [`sk-${"a1".repeat(12)}`, /a key/]]) {
    const bad = await folder(t, () => chat(content), ["a"]);
    ok(await bad.run("1"));
    const to = join(bad.root, "public");
    const refused = await command("tries", ["publish", "--dir", bad.dir, "--out", to]);
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, why);
    assert.ok(!existsSync(to));
  }
});

test("the pilot's saved replies can be published as they are", async () => {
  const out = join(mkdtempSync(join(tmpdir(), "tries-")), "public");
  const dir = here("../../docs/research/pilot/answers");
  ok(await command("tries", ["publish", "--dir", dir, "--out", out]));
  assert.deepEqual(contents(out), contents(dir));
});

test("36 seeds keep the first 12, for the pilot's key and others", () => {
  const pilot = read(here("../../docs/research/pilot/scores.json"));
  const key = readFileSync(here("../../docs/research/pilot/world-key.txt"), "utf8").trim();
  assert.equal(fingerprint(key), pilot.fingerprint);
  for (const k of [key, PUBLIC_PRACTICE_KEY, TEST_KEY]) {
    const [few, many, most] = [12, 24, 36].map((n) => seedsFromKey(k, USED_SEEDS, n));
    for (const id of Object.keys(few)) {
      assert.deepEqual(most[id].slice(0, 12), few[id]);
      assert.deepEqual(most[id].slice(0, 24), many[id]);
      assert.deepEqual(seedsFromKey(k, USED_SEEDS, 3)[id], few[id].slice(0, 3));
    }
    assert.equal(new Set(Object.values(most).flat()).size, 144);
  }
  assert.deepEqual(seedsFromKey(key, USED_SEEDS, 36).meadow.slice(0, 12), pilot.seeds.meadow);
  assert.deepEqual(seedsFromKey(key), pilot.seeds);
});
