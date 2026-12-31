import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { fingerprint, readKeyFile, seedsFromKey } from "../../arena/bench/worlds.mjs";
import { chart, report } from "./pilot.mjs";

const file = (name) => new URL(`pilot/${name}`, import.meta.url);
const text = (name) => readFileSync(file(name), "utf8");
// From issue 104, before the first answer.
const FINGERPRINT = "17aff463e7796d04035a052a391da27f423a82a60571610cdeed1a719a9a7d25";

test("the saved report and picture come from the saved data", () => {
  assert.equal(report(), text("report.txt"));
  assert.equal(chart(), text("scores.svg"));
});

test("the key fits the fingerprint, and makes the worlds of the scores and times", () => {
  const key = readKeyFile(file("world-key.txt"));
  const scores = JSON.parse(text("scores.json"));
  const times = JSON.parse(text("times.json"));
  assert.equal(fingerprint(key), FINGERPRINT);
  assert.equal(scores.fingerprint, FINGERPRINT);
  assert.equal(times.fingerprint, FINGERPRINT);
  assert.equal(scores.engineSha256, times.engineSha256);
  assert.equal(scores.practice, false);
  assert.deepEqual(scores.seeds, seedsFromKey(key));
  const compare = JSON.parse(text("compare.json"));
  assert.deepEqual([compare.fingerprint, compare.engineSha256], [FINGERPRINT, scores.engineSha256]);
  assert.deepEqual(compare.seeds, scores.seeds);
});

test("30 answers to one text, each accepted, and none counted that was left out", () => {
  const names = readdirSync(file("answers")).sort();
  assert.equal(names.length, 30);
  assert.deepEqual(JSON.parse(text("scores.json")).answers.map((a) => a.file), names);
  const all = names.map((name) => JSON.parse(text(`answers/${name}`)));
  assert.equal(new Set(all.map((a) => a.textSha256)).size, 1);
  assert.ok(all.every((a) => a.accepted && !a.modelMismatch && !a.keyRemoved));
  assert.ok(!names.some((name) => name.startsWith("grok")));
});

test("no published reply holds a block that nobody can read", () => {
  for (const folder of ["answers", "not-counted"]) {
    for (const name of readdirSync(file(folder))) {
      const { rawReply } = JSON.parse(text(`${folder}/${name}`));
      assert.doesNotMatch(rawReply, /[A-Za-z0-9+/=_-]{100}/, name);
      assert.match(rawReply, /\[cut: \d+ characters, SHA-256 [0-9a-f]{64}\]/, name);
    }
  }
});
