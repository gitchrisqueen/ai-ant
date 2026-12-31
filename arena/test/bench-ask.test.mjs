// arena/bench/ask.mjs against a stand-in service on a free port. No model service is called and no real key is used.
// The score test plays real matches and needs ./dev wasm first.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { INPUT_MARGIN, judge, readModels, spread } from "../bench/ask.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const TEXT = readFileSync(here("../../web/strategy-rules.txt"), "utf8");
const KEY = randomBytes(16).toString("hex"); // made up for each run
const GOOD = JSON.stringify({ format: 2, name: "stand-in", body: { speed: 0.5 }, start: { outside: 0.5 }, nest: [] });
const folder = () => mkdtempSync(join(tmpdir(), "ask-"));

const chat = (content, more = {}) => ({
  status: 200,
  body: JSON.stringify({
    model: "stand-in-1",
    choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1200, completion_tokens: 300, total_tokens: 1500 },
    ...more,
  }),
});

/** A service that gives the replies in order, the last one again and again, and keeps what it was asked. */
async function standIn(t, ...replies) {
  const asked = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const reply = replies[Math.min(asked.length, replies.length - 1)];
      asked.push({ headers: req.headers, body: JSON.parse(body) });
      if (reply === "hang up") return req.socket.destroy();
      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end(reply.body);
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  return { asked, url: `http://127.0.0.1:${server.address().port}/v1/chat/completions` };
}

function modelFile(dir, url, models = [{}]) {
  const file = join(dir, "models.json");
  writeFileSync(file, JSON.stringify(models.map((m) => ({
    name: "Stand In", id: "stand-in-1", url, keyEnv: "STAND_IN_KEY", priceInPerMillion: 2, priceOutPerMillion: 10, ...m,
  }))));
  return file;
}

/** The command, without blocking the stand-in. */
function ask(args, env = { STAND_IN_KEY: KEY }) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [here("../bench/ask.mjs"), ...args], { env: { ...process.env, ...env } });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (status) => done({ status, stdout, stderr }));
  });
}

async function setup(t, replies, { answers = "1", maxUsd = "5", models, more = [] } = {}) {
  const service = await standIn(t, ...replies);
  const root = folder(), dir = join(root, "answers");
  const args = ["run", "--models", modelFile(root, service.url, models), "--answers", answers, "--dir", dir,
    "--max-usd", maxUsd, "--retry-wait", "0", ...more];
  return { ...service, root, dir, args };
}

const record = (dir, name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const contents = (dir) => Object.fromEntries(readdirSync(dir).map((f) => [f, readFileSync(join(dir, f), "utf8")]));

test("one call per answer, the same text for every model, and nothing is overwritten", async (t) => {
  const s = await setup(t, [chat(GOOD)], {
    answers: "2", models: [{}, { name: "Other", limitField: "max_completion_tokens" }],
  });
  const first = await ask(s.args);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(s.asked.length, 4);
  for (const { body, headers } of s.asked) {
    assert.deepEqual(body.messages, [{ role: "user", content: TEXT }]);
    assert.equal(body.tools, undefined);
    assert.equal(body.max_tokens ?? body.max_completion_tokens, 8000);
    assert.equal(headers.authorization, `Bearer ${KEY}`);
  }
  const saved = record(s.dir, "stand-in-001.json");
  assert.equal(saved.accepted, true);
  assert.equal(saved.modelAsked, "stand-in-1");
  assert.equal(saved.modelReported, "stand-in-1");
  assert.equal(saved.modelMismatch, false);
  assert.equal(saved.textSha256, createHash("sha256").update(TEXT).digest("hex"));
  assert.equal(saved.rawReply, chat(GOOD).body);
  assert.deepEqual([saved.tokensIn, saved.tokensOut], [1200, 300]);
  assert.equal(saved.costUsd, (1200 * 2 + 300 * 10) / 1e6);
  assert.match(saved.dateUtc, /Z$/);

  const before = contents(s.dir);
  const again = await ask(s.args);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(s.asked.length, 4, "a saved answer is not asked for again");
  assert.deepEqual(contents(s.dir), before);
});

test("a reply saved before a run stopped is used, not asked for again", async (t) => {
  const s = await setup(t, [chat(GOOD)]);
  assert.equal((await ask(s.args)).status, 0);
  // What a run leaves if it is killed after the reply, before the answer file.
  const cut = join(s.root, "cut");
  mkdirSync(cut);
  for (const end of ["sent", "end"]) {
    const file = `stand-in-001.try1.${end}.json`;
    copyFileSync(join(s.dir, file), join(cut, file));
  }
  const out = await ask(s.args.with(s.args.indexOf("--dir") + 1, cut));
  assert.equal(out.status, 0, out.stderr);
  assert.equal(s.asked.length, 1);
  assert.equal(record(cut, "stand-in-001.json").rawReply, chat(GOOD).body);
});

test("a dry run prints the plan, calls nothing, writes nothing and needs no key", async (t) => {
  const s = await setup(t, [chat(GOOD)], { answers: "10" });
  const out = await ask([...s.args, "--dry-run"], { STAND_IN_KEY: "" });
  assert.equal(out.status, 0, out.stderr);
  const call = ((Buffer.byteLength(TEXT) + INPUT_MARGIN) * 2 + 8000 * 10) / 1e6;
  const [one, all] = [10 * call, 30 * call].map((x) => `$${x.toFixed(4)}`);
  assert.ok(out.stdout.includes(`${one} with one call each, ${all} with every retry`));
  assert.equal(s.asked.length, 0);
  assert.ok(!existsSync(s.dir));
});

test("there is no run without --max-usd", async (t) => {
  const s = await setup(t, [chat(GOOD)]);
  const at = s.args.indexOf("--max-usd");
  const out = await ask(s.args.toSpliced(at, 2));
  assert.equal(out.status, 2);
  assert.match(out.stderr, /--max-usd/);
  assert.equal(s.asked.length, 0);
});

test("it stops before a call could pass the limit, and counts earlier runs", async (t) => {
  // One call can cost about $0.0913, and the stand-in's reply costs $0.0054.
  const s = await setup(t, [chat(GOOD)], { answers: "3", maxUsd: "0.1" });
  const first = await ask(s.args);
  assert.equal(first.status, 4, first.stderr);
  assert.match(first.stderr, /stopped/);
  assert.equal(s.asked.length, 2, "$0.0054 spent leaves room for one more call, $0.0108 does not");
  const again = await ask(s.args);
  assert.equal(again.status, 4);
  assert.equal(s.asked.length, 2);
});

test("a call that no reply ended counts as the most it could cost", async (t) => {
  const s = await setup(t, ["hang up"], { maxUsd: "0.2" });
  const out = await ask(s.args);
  assert.equal(out.status, 4, out.stderr);
  assert.equal(s.asked.length, 2, "two calls of $0.0913 are counted; a third would pass $0.20");
});

test("a bad reply is kept, scores 0 and is not asked for again", async (t) => {
  const fenced = `\`\`\`json\n${GOOD}\n\`\`\``;
  const s = await setup(t, [chat(fenced), chat("")], { answers: "2" });
  assert.equal((await ask(s.args)).status, 0);
  assert.equal(s.asked.length, 2);
  const one = record(s.dir, "stand-in-001.json");
  assert.deepEqual([one.status, one.accepted, one.fenced, one.checkerMessage], ["reply", false, true, "not JSON"]);
  assert.equal(one.rawReply, chat(fenced).body);
  const two = record(s.dir, "stand-in-002.json");
  assert.deepEqual([two.status, two.accepted], ["empty-reply", false]);
});

test("a retry only when no answer came back, at most twice, and it is recorded", async (t) => {
  const s = await setup(t, ["hang up", { status: 503, body: "busy" }, chat(GOOD)]);
  assert.equal((await ask(s.args)).status, 0);
  assert.equal(s.asked.length, 3);
  const saved = record(s.dir, "stand-in-001.json");
  assert.deepEqual(saved.attempts.map((a) => a.status), ["network-error", "http-error", "reply"]);
  assert.equal(saved.costIsUpperBound, true);

  const down = await setup(t, [{ status: 500, body: "down" }]);
  assert.equal((await ask(down.args)).status, 0);
  assert.equal(down.asked.length, 3);
  const none = record(down.dir, "stand-in-001.json");
  assert.deepEqual([none.status, none.accepted, none.rawReply], ["no-answer", false, "down"]);
});

test("a refused request stops the run without an answer and costs nothing", async (t) => {
  const s = await setup(t, [{ status: 401, body: `{"error":"bad key ${KEY}"}` }, chat(GOOD)], { answers: "3" });
  const out = await ask(s.args);
  assert.equal(out.status, 2);
  assert.match(out.stderr, /HTTP 401/);
  assert.equal(s.asked.length, 1);
  assert.ok(!existsSync(join(s.dir, "stand-in-001.json")));
  assert.equal(record(s.dir, "stand-in-001.try1.end.json").costUsd, 0);
  assert.ok(!`${out.stdout}${out.stderr}${Object.values(contents(s.dir)).join("")}`.includes(KEY));
});

test("the key is in no file and no output, even if the service repeats it", async (t) => {
  const s = await setup(t, [{ status: 503, body: KEY }, chat(`${KEY}`)]);
  const out = await ask(s.args);
  assert.equal(out.status, 0, out.stderr);
  assert.equal(record(s.dir, "stand-in-001.json").keyRemoved, true);
  assert.ok(!`${out.stdout}${out.stderr}${Object.values(contents(s.dir)).join("")}`.includes(KEY));

  // A key that cannot go into a header, and a key in the place of the variable's name.
  const bad = await setup(t, [chat(GOOD)]);
  const broken = await ask(bad.args, { STAND_IN_KEY: `${KEY}\nsecond-line` });
  assert.equal(broken.status, 2);
  assert.ok(!`${broken.stdout}${broken.stderr}`.includes(KEY));
  assert.throws(() => readModels(JSON.stringify([{ name: "a", id: "b", url: "https://x.example/", keyEnv: KEY }])),
    (err) => /keyEnv/.test(err.message) && !err.message.includes(KEY));
});

test("another model ID than the one asked for is recorded and flagged", async (t) => {
  const s = await setup(t, [chat(GOOD, { model: "something-else" })]);
  const out = await ask(s.args);
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /WRONG MODEL ID/);
  const saved = record(s.dir, "stand-in-001.json");
  assert.deepEqual([saved.modelAsked, saved.modelReported, saved.modelMismatch],
    ["stand-in-1", "something-else", true]);
});

test("more tokens than the limit stops the run", async (t) => {
  const usage = { prompt_tokens: 1200, completion_tokens: 10, total_tokens: 99_000 };
  const s = await setup(t, [chat(GOOD, { usage })], { answers: "3" });
  const out = await ask(s.args);
  assert.equal(out.status, 2);
  assert.equal(s.asked.length, 1);
  assert.equal(record(s.dir, "stand-in-001.json").tokensOut, 97_800);
});

test("the model list refuses a plain address and a key in the address", () => {
  const model = { name: "a", id: "b", keyEnv: "K", priceInPerMillion: 1, priceOutPerMillion: 1 };
  for (const url of ["http://example.com/v1", "https://u:p@example.com/v1", "https://example.com/v1?key=x"]) {
    assert.throws(() => readModels(JSON.stringify([{ ...model, url }])), /url/);
  }
});

test("the setup is the whole reply, and nothing is cut out of it", () => {
  assert.equal(judge(`\n  ${GOOD}\n`).accepted, true);
  assert.equal(judge(`Here it is: ${GOOD}`).accepted, false);
  assert.equal(judge(`${GOOD}\nGood luck!`).accepted, false);
});

test("the spread is in percent of the best", () => {
  assert.deepEqual(spread([500, 1000, 800]), { count: 3, best: 1000, worst: 500, percent: 50, atLeast10: true });
  assert.equal(spread([950, 1000]).atLeast10, false);
  assert.equal(spread([]), null);
});

test("score plays the accepted setups and gives a refused one 0", async (t) => {
  const s = await setup(t, [chat(GOOD), chat("no idea")], { answers: "2" });
  assert.equal((await ask(s.args)).status, 0);
  const before = contents(s.dir);
  const matches = join(s.root, "matches");
  const out = await ask(["score", "--dir", s.dir, "--matches", matches, "--per-world", "1", "--worlds", "meadow"]);
  assert.equal(out.status, 0, out.stderr);
  const result = JSON.parse(readFileSync(join(matches, "answers-result.json"), "utf8"));
  assert.ok(result.answers[0].score > 0);
  assert.equal(result.answers[1].score, 0);
  assert.equal(result.spread.all.percent, 100);
  assert.equal(result.spread.accepted.count, 1);
  assert.equal(result.practice, true);
  assert.deepEqual(contents(s.dir), before);
  const inside = await ask(["score", "--dir", s.dir, "--out", join(s.dir, "stand-in-001.json")]);
  assert.equal(inside.status, 2);
});
