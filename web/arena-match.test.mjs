// The watched match, the results file and the match link. Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as arena from "../arena/index.js";
import { loadArenaEngine } from "../arena/loader.mjs";
import { createWatch, compareResult, readResults, encodeLink, decodeLink, MATCH_MAX_ANTS, MAX_LINK_CHARS } from "./arena-match.js";

const entry = (name) => arena.checkEntry(readFileSync(new URL(`../arena/entries/${name}.json`, import.meta.url), "utf8")).entry;
const A = entry("trail-harvesters");
const B = entry("default-network");
const SPEC = { seed: 101, ticks: 900, maxAnts: MATCH_MAX_ANTS, startingAdults: null, worldSettings: {} };

test("a watched match ends on the same hash and score as a fast one", async () => {
  const { module } = await loadArenaEngine();
  const fast = arena.playMatch(module, A, B, SPEC);
  const seen = [];
  const watch = createWatch(arena, module, A, B, SPEC, (step) => seen.push(step.tick));
  const ants = new Float32Array(20000 * 8);
  const things = new Float32Array(256 * 5);
  const field = new Uint8Array(256 * 160);
  const genes = new Float32Array(72);
  // Uneven steps, with everything the page reads read in between, and changes tried
  let tick = 0;
  for (let i = 0; !watch.result(); i++) {
    tick = watch.world.step([1, 4, 1, 16, 7][i % 5]);
    const n = watch.world.readAnts(ants);
    watch.world.readThings(things);
    watch.world.readField(i % 2, i % 2, field);
    if (n > 0) watch.world.readGenes(Math.round(ants[7]), genes);
    assert.equal(watch.world.set(0, 5, 1), false);
    assert.equal(watch.world.input(1, 100, 100, 500), false);
  }
  const watched = watch.result();
  assert.equal(tick, SPEC.ticks);
  assert.equal(seen.at(-1), SPEC.ticks);
  assert.equal(watched.ant_hash, fast.ant_hash);
  for (const side of ["a", "b"]) {
    assert.equal(watched[side].score, fast[side].score);
    assert.deepEqual(watched[side].rawStats, fast[side].rawStats);
  }
  // The field stays readable after the last tick, and more steps do nothing
  assert.ok(watch.world.readAnts(ants) > 0);
  assert.equal(watch.world.step(10), SPEC.ticks);
  watch.cancel();
});

test("a results file replays to its recorded hash, and an altered one says so", async () => {
  const { module } = await loadArenaEngine();
  const file = arena.runTournament(module, [A, B], { seeds: [101], ticks: 300, bootstrapSamples: 100 });
  const read = readResults(arena, JSON.stringify(file));
  assert.equal(read.error, undefined);
  assert.equal(read.rows.length, 2);
  const row = read.rows[1];
  const watch = createWatch(arena, module, row.a, row.b, row.spec);
  watch.world.step(row.spec.ticks);
  assert.deepEqual(compareResult(watch.result(), row.recorded), { same: true, why: "" });
  assert.equal(compareResult(watch.result(), { ...row.recorded, hash: "0".repeat(16) }).same, false);
  assert.equal(compareResult(watch.result(), { ...row.recorded, foodA: row.recorded.foodA + 1 }).same, false);
  watch.cancel();

  const refused = (change) => {
    const copy = structuredClone(file);
    change(copy);
    return readResults(arena, JSON.stringify(copy)).error;
  };
  assert.match(refused((f) => { f.entries[0].entry.extra = 1; }), /refused/);
  assert.match(refused((f) => { f.entries[0].entry.brain = 1 - f.entries[0].entry.brain; }), /not the ones in the file/);
  assert.match(refused((f) => { f.matchSettings.width = 512; }), /only draw/);
  assert.match(refused((f) => { f.matches[0].ticks = 1e9; }), /ticks/);
  assert.match(refused((f) => { f.matchSettings.worldSettings = { 8: 1 }; }), /world settings/);
  assert.match(readResults(arena, "{").error, /not JSON/);
  assert.match(readResults(arena, " ".repeat(9 * 1024 * 1024)).error, /8 MB/);
});

test("a match link holds the seed and both setups, and a bad one is refused", () => {
  const named = { ...A, name: "Ünïcode <img src=x>" };
  const link = encodeLink(named, B, SPEC);
  assert.ok(link.length <= MAX_LINK_CHARS);
  const { notes: _a, ...a } = named;
  const { notes: _b, ...b } = B;
  assert.deepEqual(decodeLink(arena, link), { a, b, spec: SPEC });
  assert.equal(decodeLink(arena, "#section"), null);
  assert.match(decodeLink(arena, "#match=%%%").error, /damaged/);
  assert.match(decodeLink(arena, `#match=${"A".repeat(MAX_LINK_CHARS)}`).error, /too long/);
  assert.match(decodeLink(arena, encodeLink({ ...A, extra: 1 }, B, SPEC)).error, /refused/);
  assert.match(decodeLink(arena, encodeLink(A, B, { ...SPEC, ticks: -1 })).error, /ticks/);
  const huge = { ...A, genes: Array.from({ length: 72 }, (_, i) => (i > 7 && i < 67 ? -1 / 3 : 0.1234567890123456)) };
  const big = encodeLink(huge, huge, SPEC);
  assert.ok(big === null || big.length <= MAX_LINK_CHARS);
});
