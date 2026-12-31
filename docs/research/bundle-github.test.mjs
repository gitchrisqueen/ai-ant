// Test seed 970001 of the bundle test was played again on GitHub's machines, with the script that the search for a second
// bundle changed. Every match must be the same as the one played before. No engine is needed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";

const read = (name) => gunzipSync(readFileSync(new URL(name, import.meta.url))).toString().trim().split("\n")
  .map((line) => JSON.parse(line));
// The processor time may differ. Nothing else may.
const played = ({ cpu, ...match }) => match;

test("test seed 970001 plays the same on GitHub's machines", () => {
  const before = new Map(read("bundle/test.jsonl.gz").filter((m) => m.key.endsWith("|970001")).map((m) => [m.key, m]));
  const again = read("bundle/github-970001.jsonl.gz");
  assert.equal(before.size, 216);
  assert.equal(again.length, 216);
  assert.equal(new Set(again.map((m) => m.key)).size, 216);
  for (const match of again) assert.deepEqual(played(match), played(before.get(match.key)), match.key);
});
