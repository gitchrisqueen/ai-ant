// Recordings, match links and results files from when workers bred are refused. Needs build/ant.wasm.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as arena from "../arena/index.js";
import { decodeLink, encodeLink, readResults } from "./arena-match.js";
import { readRecording } from "./recording.js";

const BRED = /workers still bred, and this version has one queen per colony\. Nothing was changed\.$/;
const size = { width: 1024, height: 640, maxAnts: 5000 };
const keys = { 1: 0.04, 2: 0.4, 3: 0.1, 4: 0.65, 5: 0.35, 6: 1, 7: 0.5, 9: 2 };
const start = { seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys };
const file = { format: 1, start, commands: [], endTick: 300, hash: "1" };
const read = (change) => readRecording(JSON.stringify({ ...file, ...change }), size);

test("a recording is read only with one queen", () => {
  assert.equal(read({}).error, undefined);
  assert.equal(read({ commands: [{ type: "set", colony: 0, key: 9, value: 2, tick: 0 }] }).error, undefined);
  for (const value of [0, 1]) {
    assert.match(read({ start: { ...start, keys: { ...keys, 9: value } } }).error, BRED);
    assert.match(read({ commands: [{ type: "set", colony: 0, key: 9, value, tick: 5 }] }).error, BRED);
  }
});

test("a match link and a results file are read only with one queen", () => {
  const entry = JSON.parse(readFileSync(new URL("../arena/entries/default-rules.json", import.meta.url), "utf8"));
  const spec = { seed: 101, ticks: 900, maxAnts: 5000, startingAdults: null, worldSettings: {} };
  const link = (worldSettings) => decodeLink(arena, encodeLink(entry, entry, { ...spec, worldSettings }));
  assert.equal(link({ 9: 2 }).error, undefined);
  const hash = arena.checkEntry(entry).hash;
  const results = (worldSettings) => {
    const score = { winner: "draw", scoreA: 0, scoreB: 0, foodA: 0, foodB: 0 };
    const match = { aHash: hash, bHash: hash, seed: 101, ticks: 900, ant_hash: "0".repeat(16), ...score };
    const matchSettings = { width: 1024, height: 640, worldSettings };
    return readResults(arena, JSON.stringify({ format: 1, matchSettings, entries: [{ entry }], matches: [match] }));
  };
  assert.equal(results({ 9: 2 }).error, undefined);
  for (const value of [0, 1]) {
    assert.match(link({ 9: value }).error, BRED);
    assert.match(results({ 9: value }).error, BRED);
  }
});
