// The watched match, the results file and the match link. Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as arena from "../arena/index.js";
import { loadArenaEngine } from "../arena/loader.mjs";
import { createWatch, compareResult, engineProblem, replayVerdict, standing, outcome, readResults, encodeLink, decodeLink, MATCH_MAX_ANTS, MAX_LINK_CHARS, MAX_ROWS, MAX_RESULTS_BYTES } from "./arena-match.js";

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

// A results file written by hand, so that reading it needs no match run
const resultsFile = ({ rows = 1, matchSettings = {}, entries = [A, B] } = {}) => {
  const hashes = entries.map((e) => arena.checkEntry(e).hash);
  const match = { aHash: hashes[0], bHash: hashes[1], seed: 1, ticks: 300, winner: "draw", ant_hash: "0".repeat(16), scoreA: 0, scoreB: 0, foodA: 0, foodB: 0 };
  return {
    format: 1,
    matchSettings: { width: 1024, height: 640, ...matchSettings },
    entries: entries.map((entry) => ({ entry })),
    matches: Array.from({ length: rows }, () => ({ ...match })),
  };
};

test("the largest results file that is read is read in well under a second", () => {
  const extra = Object.fromEntries(Array.from({ length: 20000 }, (_, i) => [`x${i}`, 0]));
  const text = JSON.stringify(resultsFile({ rows: MAX_ROWS, matchSettings: extra }));
  assert.ok(text.length <= MAX_RESULTS_BYTES);
  const start = performance.now();
  const read = readResults(arena, text);
  const ms = performance.now() - start;
  assert.equal(read.rows?.length, MAX_ROWS);
  assert.ok(ms < 500, `took ${Math.round(ms)} ms`);
  assert.match(readResults(arena, JSON.stringify(resultsFile({ rows: MAX_ROWS + 1 }))).error, /matches/);
});

test("a setup that makes the check throw is refused in plain words", () => {
  const hostile = JSON.stringify({ ...A, settings: { 5: { toString: 0, valueOf: 0, secretword: 1 } } });
  // As deep as a link can hold, and far deeper for a file
  const nested = (depth) => JSON.stringify({ ...A, brain: 0 }).replace('"brain":0', () => `"brain":${"[".repeat(depth)}${"]".repeat(depth)}`);
  const link = (bad) => `#match=${Buffer.from(`{"seed":1,"ticks":300,"a":${bad},"b":${JSON.stringify(B)}}`).toString("base64url")}`;
  const file = (bad) => JSON.stringify(resultsFile()).replace(JSON.stringify(A), () => bad);
  for (const bad of [link(hostile), link(nested(2500))]) assert.ok(bad.length <= MAX_LINK_CHARS);
  const read = [
    decodeLink(arena, link(hostile)),
    decodeLink(arena, link(nested(2500))),
    readResults(arena, file(hostile)),
    readResults(arena, file(nested(100000))),
  ];
  for (const { error } of read) {
    assert.match(error, /cannot be used: a setup in it is refused\.$/);
    assert.ok(!error.includes("secretword"));
  }
});

test("a refusal repeats nothing from the input", () => {
  const link = encodeLink({ ...A, secretword: 1 }, B, SPEC);
  assert.ok(!decodeLink(arena, link).error.includes("secretword"));
  const file = resultsFile();
  file.entries[0].entry = { ...A, secretword: 1 };
  assert.ok(!readResults(arena, JSON.stringify(file)).error.includes("secretword"));
});

test("a changed winner is not a match, and the recorded engine hash is kept", async () => {
  const { module } = await loadArenaEngine();
  const file = arena.runTournament(module, [A, B], { seeds: [101], ticks: 300, bootstrapSamples: 100 });
  const replay = (change) => {
    const copy = structuredClone(file);
    change(copy);
    const read = readResults(arena, JSON.stringify(copy));
    const row = read.rows[0];
    const watch = createWatch(arena, module, row.a, row.b, row.spec);
    watch.world.step(row.spec.ticks);
    const compared = compareResult(watch.result(), row.recorded);
    watch.cancel();
    return { ...compared, moduleSha256: read.moduleSha256 };
  };
  assert.deepEqual(replay(() => {}), { same: true, why: "", moduleSha256: module.sha256 });
  assert.equal(replay((f) => { f.matches[0].winner = f.matches[0].winner === "a" ? "b" : "a"; }).same, false);
  assert.equal(replay((f) => { f.moduleSha256 = 7; }).moduleSha256, null);
});

test("a recording from another or an unnamed engine build cannot be checked", () => {
  assert.equal(engineProblem("a".repeat(64), "a".repeat(64)), "");
  assert.match(engineProblem("b".repeat(64), "a".repeat(64)), /different engine build/);
  assert.match(engineProblem(null, "a".repeat(64)), /does not say/);
  const side = { score: 1, foodDelivered: 2 };
  const result = { ant_hash: "1", a: side, b: side, winner: "draw" };
  const recorded = { hash: "1", scoreA: 1, scoreB: 1, foodA: 2, foodB: 2, winner: "draw", moduleSha256: null };
  assert.match(replayVerdict(result, recorded, "x").text, /^\? Could not check: .*world, score and winner here are the same/);
  assert.deepEqual(replayVerdict(result, { ...recorded, winner: "a" }, "x"), {
    same: "unknown",
    text: "? Could not check: the file does not say which engine build recorded it. Here the world is the same, but the file's winner is different.",
  });
  assert.match(replayVerdict(result, { ...recorded, moduleSha256: "x" }, "x").text, /^✓ Same as the recording/);
  assert.match(replayVerdict(result, { ...recorded, hash: "2", moduleSha256: "x" }, "x").text, /^✗ Different from the recording: the final world differs/);
});

test("the end of a match says who won and why, by the scoring rule", () => {
  const names = ["Trail", "Default"];
  const stats = (ants, food) => Object.assign(new Float32Array(20), { 1: ants, 10: food });
  const score = (a, b) => arena.scoreColonies(stats(...a), stats(...b));
  assert.equal(outcome(score([5, 42], [5, 37]), names), "Finished: colony A (Trail) wins, with 42 food brought home to 37.");
  assert.equal(outcome(score([5, 3], [5, 37]), names), "Finished: colony B (Default) wins, with 37 food brought home to 3.");
  assert.equal(outcome(score([0, 42], [5, 3]), names), "Finished: colony B (Default) wins, because the other colony died out.");
  assert.equal(outcome(score([0, 1], [0, 2]), names), "Finished: a draw. Both colonies died out.");
  assert.equal(outcome(score([5, 7], [5, 7]), names), "Finished: a draw. Both colonies brought home 7 food.");
  assert.equal(standing(score([5, 7], [5, 7]), names), "Level.");
  assert.equal(standing(score([5, 8], [5, 7]), names), "Ahead: colony A (Trail).");
});
