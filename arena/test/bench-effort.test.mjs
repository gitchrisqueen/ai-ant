// The thinking setting of the main run (--effort), and the cost that a service reports. A stand-in service on a free
// port answers. No model service is called and no real key is used. No match is played.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { run } from "../bench/ask.mjs";
import { tries } from "../bench/tries.mjs";

const KEY = randomBytes(16).toString("hex"); // made up for each run
const env = { STAND_IN_KEY: KEY };
const quiet = () => {};

async function folder(t, usage = {}) {
  const asked = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      asked.push(JSON.parse(body));
      res.end(JSON.stringify({ model: "stand-in-1",
        choices: [{ message: { content: "no idea" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1000, completion_tokens: 100, ...usage } }));
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const root = mkdtempSync(join(tmpdir(), "effort-"));
  const models = join(root, "models.json"), dir = join(root, "answers"), practice = join(root, "practice.key");
  writeFileSync(practice, `${"22".repeat(32)}\n`);
  writeFileSync(models, JSON.stringify([{ name: "a", id: "stand-in-1", keyEnv: "STAND_IN_KEY",
    url: `http://127.0.0.1:${server.address().port}/v1`, priceInPerMillion: 1, priceOutPerMillion: 10 }]));
  const args = { models, dir, answers: "1", "max-usd": "5", "retry-wait": "0" };
  return { asked, dir, args, tries: { models, dir, "max-usd": "5", "practice-key-file": practice,
    "test-fingerprint": "0".repeat(64), "per-world": "1", matches: join(root, "practice") } };
}
const read = (dir, file) => JSON.parse(readFileSync(join(dir, file), "utf8"));

test("--effort is sent, saved, and the same for the whole folder", async (t) => {
  const s = await folder(t);
  await run({ ...s.args, effort: "low" }, env, quiet);
  assert.deepEqual(s.asked[0].reasoning, { effort: "low" });
  assert.equal(read(s.dir, "a-001.json").request.effort, "low");
  await assert.rejects(run({ ...s.args, answers: "2" }, env, quiet), /another --effort/);
  await assert.rejects(run({ ...s.args, answers: "2", effort: "high" }, env, quiet), /another --effort/);
  assert.equal(s.asked.length, 1);
});

test("without --effort nothing is sent about it, and a wrong word is refused", async (t) => {
  const s = await folder(t);
  await assert.rejects(run({ ...s.args, effort: "tiny" }, env, quiet), /--effort is low, medium, high/);
  await run(s.args, env, quiet);
  assert.equal(s.asked.length, 1);
  assert.ok(!("reasoning" in s.asked[0]));
  assert.ok(!("effort" in read(s.dir, "a-001.json").request));
});

test("the tries use the effort of the blind answers (needs ./dev wasm)", async (t) => {
  const s = await folder(t);
  await run({ ...s.args, effort: "low" }, env, quiet);
  await tries(s.tries, env, quiet);
  assert.equal(s.asked.length, 4);
  assert.ok(s.asked.every((body) => body.reasoning.effort === "low"));
  assert.equal(readdirSync(s.dir).filter((f) => /^a-001-try\d\.json$/.test(f)).length, 3);
});

test("the cost counted is the reported one if that is higher", async (t) => {
  // 1000 x 1 + 100 x 10 dollars for a million tokens is 0.002 dollars.
  for (const [cost, counted] of [[0.5, 0.5], [0.001, 0.002], [undefined, 0.002], ["0.5", 0.002], [-1, 0.002]]) {
    const s = await folder(t, { cost });
    await run(s.args, env, quiet);
    assert.ok(Math.abs(read(s.dir, "a-001.json").costUsd - counted) < 1e-9, `${cost}`);
  }
});
