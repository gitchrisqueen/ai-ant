// The start length of a match, and results files made with the older one (5,400 ticks).
import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_MATCH_OPTIONS, runTournament, verifyResults } from "../index.js";
import { WORLD_TICKS } from "../../web/arena-worlds.js";
import { loadEngine } from "./fake_module.mjs";

test("a match lasts as long as a league match when nothing else is asked", () => {
  assert.equal(DEFAULT_MATCH_OPTIONS.ticks, WORLD_TICKS);
});

test("a results file of 5,400 ticks keeps its length and replays to the same hashes", async () => {
  const engine = { ...(await loadEngine()), sha256: "a".repeat(64) };
  const entries = ["one", "two"].map((name, i) => ({ format: 1, name, author: "test", brain: 0, settings: { 5: 0.3 + i / 2 } }));
  const saved = JSON.parse(JSON.stringify(runTournament(engine, entries, { seeds: [101, 202], ticks: 5400, moduleSha256: engine.sha256 })));
  assert.equal(saved.matchSettings.ticks, 5400);
  const report = verifyResults(engine, saved);
  assert.ok(report.ok, JSON.stringify(report).slice(0, 400));
});
