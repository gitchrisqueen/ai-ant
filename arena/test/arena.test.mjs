import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

import {
  GENE_COUNT,
  MAX_ENTRY_BYTES,
  QUICK_TOURNAMENT_SEEDS,
  REPORT_TOURNAMENT_SEEDS,
  checkEntry,
  createMatch,
  DEFAULT_MATCH_OPTIONS,
  playMatch,
  runTournament,
  verifyResults,
  fitBradleyTerry,
  scoreColonies,
  isColonyAlive,
  sha256Hex,
} from "../index.js";
import { loadEngine as loadFakeEngine } from "./fake_module.mjs";
import { tuneEntry, assertDisjointSeeds } from "../tune.mjs";

const ARENA_DIR = resolve(import.meta.dirname, "..");
const ENTRIES_DIR = join(ARENA_DIR, "entries");
const CLI_PATH = join(ARENA_DIR, "cli.mjs");

function validGenes(fill0to7 = 0.5, fill8to66 = 0) {
  const g = new Array(GENE_COUNT).fill(0);
  for (let i = 0; i <= 7; i++) g[i] = fill0to7;
  for (let i = 8; i <= 66; i++) g[i] = fill8to66;
  return g;
}

function baseEntry(overrides = {}) {
  return {
    format: 1,
    name: "test-colony",
    author: "tester",
    brain: 0,
    ...overrides,
  };
}

// ---------- 1. SHA-256 verification ----------

test("pure-JS sha256Hex matches node:crypto on standard inputs", () => {
  const samples = [
    "",
    "abc",
    "The quick brown fox jumps over the lazy dog",
    "x".repeat(55),
    "x".repeat(56),
    "x".repeat(64),
    "x".repeat(1000),
    "ant colony 🐜 café UTF-8",
  ];
  for (const s of samples) {
    const expected = createHash("sha256").update(s, "utf8").digest("hex");
    assert.equal(sha256Hex(s), expected, `mismatch for length ${s.length}`);
  }
});

// ---------- 2. checkEntry validation ----------

test("all shipped baseline entries pass checkEntry", () => {
  const files = readdirSync(ENTRIES_DIR).filter((f) => f.endsWith(".json")).sort();
  assert.ok(files.length >= 4, `expected at least 4 baseline entries, found ${files.length}`);
  const seenNames = new Set();
  for (const f of files) {
    const raw = readFileSync(join(ENTRIES_DIR, f), "utf8");
    const res = checkEntry(raw);
    assert.equal(res.ok, true, `${f} failed checkEntry: ${res.error}`);
    assert.ok(!seenNames.has(res.entry.name), `duplicate baseline name: ${res.entry.name}`);
    seenNames.add(res.entry.name);
    assert.ok(res.entry.notes && res.entry.notes.length > 0, `${f} should include a plain note`);
  }
  assert.ok(seenNames.has("default-rules"));
  assert.ok(seenNames.has("default-network"));
});

test("checkEntry accepts valid boundary values and optional fields", () => {
  const minimal = checkEntry(baseEntry());
  assert.equal(minimal.ok, true);
  assert.equal(minimal.entry.genes, undefined);
  assert.equal(minimal.entry.settings, undefined);

  const genes = new Array(GENE_COUNT).fill(0);
  genes[0] = 0;
  genes[7] = 1;
  genes[8] = -4;
  genes[66] = 4;
  const full = checkEntry(
    JSON.stringify(
      baseEntry({
        brain: 1,
        genes,
        settings: { 5: 0, 6: 2, 7: 1 },
        notes: "Line 1\nLine 2",
      }),
    ),
  );
  assert.equal(full.ok, true, full.error ?? "");
  assert.equal(full.entry.genes.length, 72);
  assert.equal(full.entry.settings["6"], 2);
});

test("checkEntry refuses bad entries with clear messages", () => {
  const cases = [
    ["empty string", "", /empty/i],
    ["invalid JSON", "{bad json", /invalid json/i],
    ["oversized payload", JSON.stringify(baseEntry({ notes: "a".repeat(MAX_ENTRY_BYTES) })), /maximum size/i],
    ["oversized multibyte UTF-8 before JSON parse", "{" + "🐜".repeat(5000), /maximum size/i],
    ["NUL byte", JSON.stringify(baseEntry()) + "\0", /nul/i],
    ["non-object JSON", "[1,2,3]", /plain json object/i],
    ["null JSON", "null", /plain json object/i],
    ["missing format", { name: "a", author: "b", brain: 0 }, /format/i],
    ["wrong format", baseEntry({ format: 2 }), /format/i],
    ["unknown extra field", baseEntry({ script: "alert(1)" }), /unexpected field "script"/i],
    ["prototype pollution key", '{"format":1,"name":"x","author":"y","brain":0,"__proto__":{"polluted":true}}', /unexpected field "__proto__"/i],
    ["empty name", baseEntry({ name: "   " }), /name/i],
    ["overlong name", baseEntry({ name: "a".repeat(65) }), /name.*64/i],
    ["control char in name", baseEntry({ name: "bad\nname" }), /control/i],
    ["bidi override in name", baseEntry({ name: "ant\u202eevil" }), /control/i],
    ["empty author", baseEntry({ author: "" }), /author/i],
    ["overlong notes", baseEntry({ notes: "n".repeat(501) }), /notes.*500/i],
    ["bad brain kind", baseEntry({ brain: 2 }), /brain/i],
    ["string brain kind", baseEntry({ brain: "0" }), /brain/i],
    ["genes wrong length (71)", baseEntry({ genes: new Array(71).fill(0) }), /exactly 72/i],
    ["genes wrong length (73)", baseEntry({ genes: new Array(73).fill(0) }), /exactly 72/i],
    ["genes null", baseEntry({ genes: null }), /array of 72/i],
    ["gene 0..7 out of range", baseEntry({ genes: validGenes(1.05, 0) }), /Gene \[0\].*between 0 and 1/i],
    ["gene 0..7 negative", baseEntry({ genes: validGenes(-0.1, 0) }), /Gene \[0\].*between 0 and 1/i],
    ["gene 8..66 out of range", baseEntry({ genes: validGenes(0.5, 4.1) }), /Gene \[8\].*between -4 and 4/i],
    ["gene 8..66 below -4", baseEntry({ genes: validGenes(0.5, -4.1) }), /Gene \[8\].*between -4 and 4/i],
    [
      "unused gene 67..71 non-zero",
      baseEntry({
        genes: (() => {
          const g = validGenes();
          g[67] = 0.1;
          return g;
        })(),
      }),
      /Gene \[67\].*unused.*0/i,
    ],
    [
      "non-finite gene NaN",
      baseEntry({
        genes: (() => {
          const g = validGenes();
          g[3] = NaN;
          return g;
        })(),
      }),
      /Gene \[3\].*finite/i,
    ],
    ["world setting key 1 in entry", baseEntry({ settings: { 1: 0.5 } }), /Setting "1" is not allowed/i],
    ["starting adults key 8 in entry", baseEntry({ settings: { 8: 5000 } }), /Setting "8" is not allowed/i],
    ["setting 5 out of range", baseEntry({ settings: { 5: 1.5 } }), /Setting "5".*between 0 and 1/i],
    ["setting 6 out of range", baseEntry({ settings: { 6: 2.1 } }), /Setting "6".*between 0 and 2/i],
    ["setting 7 out of range", baseEntry({ settings: { 7: -0.1 } }), /Setting "7".*between 0 and 1/i],
    ["settings null", baseEntry({ settings: null }), /plain object/i],
  ];

  for (const [label, input, pattern] of cases) {
    const res = checkEntry(input);
    assert.equal(res.ok, false, `case "${label}" should have been refused`);
    assert.ok(res.errors.length > 0, `case "${label}" must provide refusal error(s)`);
    assert.match(res.error, pattern, `case "${label}" error message mismatch: ${res.error}`);
  }
});

// ---------- 3. Contract alive & scoring rules ----------

test("isColonyAlive follows contract: died out only when no adults AND no brood", () => {
  const dead = new Float32Array(20);
  assert.equal(isColonyAlive(dead), false);

  const adultsOnly = new Float32Array(20);
  adultsOnly[1] = 1;
  assert.equal(isColonyAlive(adultsOnly), true);

  // 0 adults, 1 pupa -> still alive per contract!
  const pupaOnly = new Float32Array(20);
  pupaOnly[4] = 1;
  assert.equal(isColonyAlive(pupaOnly), true);

  const scored = scoreColonies(pupaOnly, dead);
  assert.equal(scored.winner, "a");
  assert.equal(scored.scoreA, 1);
  assert.equal(scored.scoreB, 0);

  // Both dead -> draw
  const bothDead = scoreColonies(dead, dead);
  assert.equal(bothDead.winner, "draw");
  assert.equal(bothDead.scoreA, 0.5);
  assert.equal(bothDead.scoreB, 0.5);
});

// ---------- 4. playMatch determinism, replay & cleanup ----------

test("same match gives identical ant_hash and stats; different inputs change ant_hash", async () => {
  const engine = await loadFakeEngine();
  const a = checkEntry(readFileSync(join(ENTRIES_DIR, "default-rules.json"), "utf8")).entry;
  const b = checkEntry(readFileSync(join(ENTRIES_DIR, "trail-harvesters.json"), "utf8")).entry;

  const r1 = playMatch(engine, a, b, { seed: 777, ticks: 900 });
  const r2 = playMatch(engine, a, b, { seed: 777, ticks: 900 });
  const rDiffSeed = playMatch(engine, a, b, { seed: 778, ticks: 900 });
  const rSwapped = playMatch(engine, b, a, { seed: 777, ticks: 900 });

  assert.equal(r1.ant_hash, r2.ant_hash);
  assert.equal(r1.ant_hash.length, 16);
  assert.deepEqual(r1.a.rawStats, r2.a.rawStats);
  assert.deepEqual(r1.b.rawStats, r2.b.rawStats);
  assert.notEqual(r1.ant_hash, rDiffSeed.ant_hash);
  assert.notEqual(r1.ant_hash, rSwapped.ant_hash);
});

test("createMatch chunk sizes 1, 7, and 3600 match playMatch bit-for-bit, and cancel() frees world", async () => {
  const engine = await loadFakeEngine();
  const a = checkEntry(readFileSync(join(ENTRIES_DIR, "default-rules.json"), "utf8")).entry;
  const b = checkEntry(readFileSync(join(ENTRIES_DIR, "trail-harvesters.json"), "utf8")).entry;

  const opts = { seed: 314, ticks: 3600 };
  const ref = playMatch(engine, a, b, opts);

  for (const chunkSize of [1, 7, 3600]) {
    const m = createMatch(engine, a, b, opts);
    let progress;
    do {
      progress = m.step(chunkSize);
      assert.equal(progress.ticksTotal, 3600);
      assert.ok(progress.ticksDone <= 3600);
    } while (!progress.done);
    assert.equal(progress.ticksDone, 3600);

    const res = m.result();
    assert.equal(res.ant_hash, ref.ant_hash, `chunk size ${chunkSize} ant_hash mismatch`);
    assert.equal(res.a.score, ref.a.score);
    assert.equal(res.b.score, ref.b.score);
    assert.deepEqual(res.a.rawStats, ref.a.rawStats);
    assert.deepEqual(res.b.rawStats, ref.b.rawStats);
  }

  // cancel() frees the underlying world and rejects further step/result calls.
  let freeCount = 0;
  const trackedEngine = {
    create(cOpts) {
      const inner = engine.create(cOpts);
      return {
        ...inner,
        free() {
          freeCount += 1;
          return inner.free();
        },
      };
    },
  };
  const live = createMatch(trackedEngine, a, b, { seed: 99, ticks: 100 });
  const p1 = live.step(10);
  assert.equal(p1.done, false);
  assert.equal(p1.ticksDone, 10);
  assert.throws(() => live.result(), /not finished/i);
  assert.equal(freeCount, 0);
  assert.equal(live.cancel(), true);
  assert.equal(freeCount, 1);
  // Second cancel is idempotent and does not double-free.
  assert.equal(live.cancel(), false);
  assert.equal(freeCount, 1);
  assert.throws(() => live.step(1), /cancelled/i);
  assert.throws(() => live.result(), /cancelled/i);
});

test("playMatch always calls world.free() even if step throws", async () => {
  let freed = false;
  const throwingEngine = {
    create() {
      return {
        set: () => true,
        setFounder: () => true,
        step() {
          throw new Error("boom");
        },
        readStats: () => 1,
        hash: () => 0n,
        free() {
          freed = true;
          return true;
        },
      };
    },
  };
  assert.throws(
    () => playMatch(throwingEngine, baseEntry({ name: "a" }), baseEntry({ name: "b" }), { ticks: 10 }),
    /boom/,
  );
  assert.equal(freed, true);
});

// ---------- 5. Mirror fairness & uncertainty ----------

test("an entry against itself comes out even and identical entries are reported as not separated", async () => {
  const engine = await loadFakeEngine();
  const cloneA = baseEntry({ name: "mirror-a" });
  const cloneB = baseEntry({ name: "mirror-b" });
  const seeds = [101, 202, 303, 404, 505, 606, 707, 808, 909, 1010];

  const results = runTournament(engine, [cloneA, cloneB], { seeds, ticks: 1800 });
  assert.equal(results.matches.length, seeds.length * 2);

  // With sides swapped on every seed, identical entries must tie exactly!
  assert.equal(results.ranking[0].points, results.ranking[1].points);
  assert.equal(results.ranking[0].scoreRate, 0.5);
  assert.match(results.ranking[0].rankLabel, /not separated/);
  assert.equal(results.ranking[0].confidence, 0.95);
  assert.equal(results.uncertainty.jointClaim, false);
  assert.ok(results.ranking[0].indistinguishableFrom.includes(results.ranking[1].name));
  assert.equal(results.pairwise[0].separable, false);
  assert.equal(results.pairwise[0].confidence, 0.95);

  // Custom confidence level is stored alongside eloCi/pointsCi/rateCi/eloDiffCi.
  const results80 = runTournament(engine, [cloneA, cloneB], {
    seeds,
    ticks: 600,
    confidence: 0.8,
  });
  assert.equal(results80.ranking[0].confidence, 0.8);
  assert.equal(results80.pairwise[0].confidence, 0.8);
  assert.ok(Array.isArray(results80.ranking[0].eloCi));
  assert.ok(Array.isArray(results80.ranking[0].pointsCi));
  assert.ok(Array.isArray(results80.ranking[0].rateCi));
  assert.ok(Array.isArray(results80.pairwise[0].eloDiffCi));

  // Also check single-side mirror balance across 20 seeds (no systematic side bias).
  let side0Wins = 0;
  let side1Wins = 0;
  for (let s = 1; s <= 20; s++) {
    const m = playMatch(engine, cloneA, cloneA, { seed: s * 37, ticks: 1800 });
    if (m.winner === "a") side0Wins++;
    else if (m.winner === "b") side1Wins++;
  }
  assert.ok(
    Math.abs(side0Wins - side1Wins) <= 8,
    `unexpected side bias in mirror matches: side0=${side0Wins}, side1=${side1Wins}`,
  );
});

// Wraps an engine and logs, per world in creation order, the seed it received and
// the forager share (key 5) each side was given, which identifies the entry there.
function recordingEngine(inner) {
  const worlds = [];
  return {
    worlds,
    sha256: inner.sha256,
    create(options) {
      const world = inner.create(options);
      const seen = { seed: options.seed, sides: [null, null] };
      worlds.push(seen);
      return {
        ...world,
        set(colony, key, value) {
          if (key === 5) seen.sides[colony] = value;
          return world.set(colony, key, value);
        },
      };
    },
  };
}

test("the engine receives every ordered pair once per seed, in schedule order", async () => {
  const engine = recordingEngine(await loadFakeEngine());
  const entries = [0.2, 0.4, 0.6].map((share) =>
    baseEntry({ name: `share-${share}`, settings: { 5: share } }),
  );
  runTournament(engine, entries, { seeds: [909, 7], ticks: 60 });

  const expected = [];
  for (const [x, y] of [[0.2, 0.4], [0.2, 0.6], [0.4, 0.6]]) {
    for (const seed of [909, 7]) {
      expected.push({ seed, sides: [x, y] }, { seed, sides: [y, x] });
    }
  }
  assert.deepEqual(engine.worlds, expected);
});

test("swapping sides cancels a deliberate side advantage", async () => {
  const engine = await loadFakeEngine(undefined, { sideBias: 0.3 });
  const cloneA = baseEntry({ name: "mirror-a" });
  const cloneB = baseEntry({ name: "mirror-b" });
  const seeds = [101, 202, 303, 404, 505];

  // The advantage is real: colony 0 wins every single-sided match.
  for (const seed of seeds) {
    assert.equal(playMatch(engine, cloneA, cloneB, { seed, ticks: 1800 }).winner, "a");
  }

  const results = runTournament(engine, [cloneA, cloneB], { seeds, ticks: 1800 });
  assert.equal(results.sideSummary.side0Wins, seeds.length * 2);
  assert.equal(results.sideSummary.side1Wins, 0);
  assert.equal(results.ranking[0].points, seeds.length);
  assert.equal(results.ranking[1].points, seeds.length);
  assert.equal(results.ranking[0].elo, results.ranking[1].elo);
  assert.equal(results.pairwise[0].separable, false);
});

test("runTournament separates a clearly stronger entry from a non-foraging entry", async () => {
  const engine = await loadFakeEngine();
  const active = checkEntry(readFileSync(join(ENTRIES_DIR, "default-rules.json"), "utf8")).entry;
  const idle = baseEntry({
    name: "idle-colony",
    genes: validGenes(0, 0),
    settings: { 5: 0, 6: 0, 7: 0 },
  });

  const results = runTournament(engine, [active, idle], {
    seeds: [11, 22, 33, 44, 55, 66],
    ticks: 1800,
  });

  assert.equal(results.ranking[0].name, "default-rules");
  assert.equal(results.ranking[0].elo, 1000);
  assert.equal(results.ranking[0].isAnchor, true);
  assert.ok(Number.isFinite(results.ranking[1].elo), "unbeaten/winless Elo must stay finite");
  assert.ok(results.ranking[1].elo < 1000, "idle colony should rate below default-rules");
  assert.equal(results.ranking[0].rankLabel, "1");
  assert.equal(results.ranking[1].rankLabel, "2");
  assert.equal(results.pairwise[0].separable, true);
  // Plain points must still be stored alongside Elo.
  assert.equal(results.ranking[0].points, 12);
  assert.equal(results.ranking[1].points, 0);
});

test("fitBradleyTerry handles unbeaten entries finitely and recovers expected Elo gaps", () => {
  assert.equal(QUICK_TOURNAMENT_SEEDS.length, 10);
  assert.equal(REPORT_TOURNAMENT_SEEDS.length, 25);

  // 3 players: A beats B 90-10, B beats C 90-10, A beats C 99-1.
  // 90% win prob corresponds to ~382 Elo; A-C gap should be ~764 Elo.
  const n = 3;
  const wins = new Float64Array([
    0, 90, 99,
    10, 0, 90,
    1, 10, 0,
  ]);
  const games = new Float64Array([
    0, 100, 100,
    100, 0, 100,
    100, 100, 0,
  ]);
  const bt = fitBradleyTerry(n, wins, games, { priorDraws: 0.5, anchorIndex: 1 });
  assert.equal(bt.elo[1], 1000);
  assert.ok(bt.elo[0] > 1350 && bt.elo[0] < 1420, `expected A ~1382 Elo, got ${bt.elo[0]}`);
  assert.ok(bt.elo[2] > 580 && bt.elo[2] < 650, `expected C ~618 Elo, got ${bt.elo[2]}`);

  // Unbeaten sweep (20-0) stays finite thanks to the small prior.
  const sweepWins = new Float64Array([0, 20, 0, 0]);
  const sweepGames = new Float64Array([0, 20, 20, 0]);
  const sweep = fitBradleyTerry(2, sweepWins, sweepGames, { priorDraws: 0.5, anchorIndex: 1 });
  assert.ok(Number.isFinite(sweep.elo[0]) && sweep.elo[0] > 1500 && sweep.elo[0] < 2000);
});

// ---------- 6. Strict verifyResults tamper detection & CLI ----------

test("runTournament requires a module digest and verifyResults catches every tamper vector", async () => {
  const engine = await loadFakeEngine();
  const a = checkEntry(readFileSync(join(ENTRIES_DIR, "default-rules.json"), "utf8")).entry;
  const b = checkEntry(readFileSync(join(ENTRIES_DIR, "trail-harvesters.json"), "utf8")).entry;

  // Refuses to produce a verifiable result when digest cannot be determined.
  const noDigestEngine = { create: engine.create };
  assert.throws(
    () => runTournament(noDigestEngine, [a, b], { seeds: [11, 22], ticks: 300 }),
    /module SHA-256 digest/i,
  );

  // Accepts moduleBytes and computes moduleSha256 automatically.
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const resWithBytes = runTournament(noDigestEngine, [a, b], {
    seeds: [11, 22],
    ticks: 300,
    moduleBytes: bytes,
  });
  assert.equal(resWithBytes.moduleSha256, sha256Hex(bytes));

  // Baseline valid results object.
  const valid = runTournament(engine, [a, b], { seeds: [11, 22, 33], ticks: 300 });
  const okReport = verifyResults(engine, valid);
  assert.equal(okReport.ok, true, okReport.errors.join("; "));
  assert.equal(okReport.checkedMatches, 6);

  // 1. Duplicated match replacing its side swap -> refused BEFORE replaying.
  const dupSwap = structuredClone(valid);
  dupSwap.matches[1] = structuredClone(dupSwap.matches[0]);
  const dupReport = verifyResults(engine, dupSwap);
  assert.equal(dupReport.ok, false);
  assert.equal(dupReport.checkedMatches, 0, "schedule error must fail before replaying");
  assert.match(dupReport.errors.join(" "), /duplicate match/i);
  assert.match(dupReport.errors.join(" "), /missing required match/i);

  // 2. Undeclared seed in matches -> refused BEFORE replaying.
  const badSeed = structuredClone(valid);
  badSeed.matches[0].seed = 9999;
  const badSeedReport = verifyResults(engine, badSeed);
  assert.equal(badSeedReport.ok, false);
  assert.equal(badSeedReport.checkedMatches, 0);
  assert.match(badSeedReport.errors.join(" "), /not in declared/i);

  // 3. Missing ranking -> refused.
  const noRank = structuredClone(valid);
  delete noRank.ranking;
  const noRankReport = verifyResults(engine, noRank);
  assert.equal(noRankReport.ok, false);
  assert.match(noRankReport.errors.join(" "), /missing required ranking/i);

  // 4. Missing moduleSha256 digest -> refused.
  const noDigest = structuredClone(valid);
  noDigest.moduleSha256 = null;
  const noDigestReport = verifyResults(engine, noDigest);
  assert.equal(noDigestReport.ok, false);
  assert.match(noDigestReport.errors.join(" "), /missing a valid 64-character hex moduleSha256/i);

  // 5. Edited confidence interval in ranking & pairwise -> refused.
  const editedRankingCi = structuredClone(valid);
  const nonAnchor = editedRankingCi.ranking.find((r) => !r.isAnchor);
  nonAnchor.eloCi = [0, 9999];
  const editedCiReport = verifyResults(engine, editedRankingCi);
  assert.equal(editedCiReport.ok, false);
  assert.match(editedCiReport.errors.join(" "), /ranking\[\d\]\.eloCi\[0\] mismatch/);

  const editedPairCi = structuredClone(valid);
  editedPairCi.pairwise[0].eloDiffCi = [-1, 1];
  const editedPairReport = verifyResults(engine, editedPairCi);
  assert.equal(editedPairReport.ok, false);
  assert.match(editedPairReport.errors.join(" "), /pairwise\[0\]\.eloDiffCi\[0\] mismatch/);

  // 6. Edited food total (per-match and summary) -> refused.
  const editedMatchFood = structuredClone(valid);
  editedMatchFood.matches[0].foodA += 50;
  const editedMatchFoodReport = verifyResults(engine, editedMatchFood);
  assert.equal(editedMatchFoodReport.ok, false);
  assert.match(editedMatchFoodReport.errors.join(" "), /matches\[0\]\.foodA mismatch/);

  const editedMeanFood = structuredClone(valid);
  editedMeanFood.ranking[0].meanFoodDelivered += 10;
  const editedMeanFoodReport = verifyResults(engine, editedMeanFood);
  assert.equal(editedMeanFoodReport.ok, false);
  assert.match(editedMeanFoodReport.errors.join(" "), /ranking\[0\]\.meanFoodDelivered mismatch/);

  // 7. Edited sideSummary -> refused.
  const editedSide = structuredClone(valid);
  editedSide.sideSummary.side0Wins += 1;
  const editedSideReport = verifyResults(engine, editedSide);
  assert.equal(editedSideReport.ok, false);
  assert.match(editedSideReport.errors.join(" "), /sideSummary\.side0Wins mismatch/);

  // 8. Every other recorded summary field is checked too.
  for (const [edit, pattern] of [
    [(r) => (r.uncertainty.jointClaim = true), /uncertainty\.jointClaim mismatch/],
    [(r) => delete r.uncertainty, /missing required uncertainty/],
    [(r) => (r.uncertainty.samples = 1), /Cannot recompute the summary/],
    [(r) => (r.entries[0].author = "someone-else"), /author .* does not match/],
    [(r) => (r.ranking[0].extraClaim = "best"), /ranking\[0\]\.extraClaim mismatch/],
    [(r) => (r.moduleSha256 = "0".repeat(64)), /Module SHA-256 mismatch/],
  ]) {
    const edited = structuredClone(valid);
    edit(edited);
    const report = verifyResults(engine, edited);
    assert.equal(report.ok, false);
    assert.match(report.errors.join(" "), pattern);
  }

  // A caller cannot label a result with a digest the loaded module contradicts.
  assert.throws(
    () => runTournament(engine, [a, b], { seeds: [11], ticks: 60, moduleSha256: "0".repeat(64) }),
    /Conflicting SHA-256/,
  );
});

test("CLI check, run, and verify work end-to-end and changed results fail verify", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-arena-test-"));
  try {
    const resultsPath = join(tmp, "results.json");
    const badEntryPath = join(tmp, "bad.json");
    writeFileSync(badEntryPath, JSON.stringify({ format: 1, name: "bad", author: "x", brain: 99 }));

    // 1. cli check accepts valid baseline
    const checkOk = execFileSync(
      process.execPath,
      [CLI_PATH, "check", join(ENTRIES_DIR, "default-rules.json")],
      { encoding: "utf8" },
    );
    assert.match(checkOk, /^OK/m);

    // 2. cli check refuses bad entry with exit code 1
    assert.throws(
      () => execFileSync(process.execPath, [CLI_PATH, "check", badEntryPath], { stdio: "pipe" }),
      (err) => err.status === 1,
    );

    // 3. cli run produces results file
    execFileSync(
      process.execPath,
      [CLI_PATH, "run", "--fake", "--seeds", "11,22,33", "--ticks", "600", "--out", resultsPath],
      { encoding: "utf8" },
    );

    // A parallel run refuses duplicate seeds, as a serial run does.
    assert.throws(
      () =>
        execFileSync(process.execPath, [CLI_PATH, "run", "--fake", "--jobs", "2", "--seeds", "11,11", "--ticks", "60"], {
          stdio: "pipe",
        }),
      (err) => err.status === 1 && /Duplicate seed/.test(String(err.stderr)),
    );

    // 4. cli verify passes on untouched results
    const verifyOk = execFileSync(
      process.execPath,
      [CLI_PATH, "verify", resultsPath, "--fake"],
      { encoding: "utf8" },
    );
    assert.match(verifyOk, /VERIFIED/);

    // The parallel verify path passes on the same file.
    const parallelOk = execFileSync(
      process.execPath,
      [CLI_PATH, "verify", resultsPath, "--fake", "--jobs", "2"],
      { encoding: "utf8" },
    );
    assert.match(parallelOk, /VERIFIED/);

    // 5. Tampering with ant_hash fails verify
    const original = JSON.parse(readFileSync(resultsPath, "utf8"));
    const tamperedHash = structuredClone(original);
    tamperedHash.matches[0].ant_hash = "0000000000000000";
    const tamperedHashPath = join(tmp, "tampered-hash.json");
    writeFileSync(tamperedHashPath, JSON.stringify(tamperedHash));
    assert.throws(
      () => execFileSync(process.execPath, [CLI_PATH, "verify", tamperedHashPath, "--fake"], { stdio: "pipe" }),
      (err) => err.status === 1 && /matches\[0\]\.ant_hash mismatch/.test(String(err.stderr)),
    );

    // 6. Tampering with score fails verify
    const tamperedScore = structuredClone(original);
    tamperedScore.matches[0].scoreA = tamperedScore.matches[0].scoreA === 1 ? 0 : 1;
    tamperedScore.matches[0].scoreB = 1 - tamperedScore.matches[0].scoreA;
    const tamperedScorePath = join(tmp, "tampered-score.json");
    writeFileSync(tamperedScorePath, JSON.stringify(tamperedScore));
    assert.throws(
      () => execFileSync(process.execPath, [CLI_PATH, "verify", tamperedScorePath, "--fake"], { stdio: "pipe" }),
      (err) => err.status === 1 && /matches\[0\]\.scoreA mismatch/.test(String(err.stderr)),
    );

    // 7. Tampering with ranking fails verify
    const tamperedRank = structuredClone(original);
    tamperedRank.ranking[0].points = 999;
    const tamperedRankPath = join(tmp, "tampered-rank.json");
    writeFileSync(tamperedRankPath, JSON.stringify(tamperedRank));
    assert.throws(
      () => execFileSync(process.execPath, [CLI_PATH, "verify", tamperedRankPath, "--fake"], { stdio: "pipe" }),
      (err) => err.status === 1 && /ranking\[0\]\.points mismatch/.test(String(err.stderr)),
    );

    // 8. Tampering with entry hash fails verify
    const tamperedEntry = structuredClone(original);
    tamperedEntry.entries[0].entry.name = "renamed-after-run";
    const tamperedEntryPath = join(tmp, "tampered-entry.json");
    writeFileSync(tamperedEntryPath, JSON.stringify(tamperedEntry));
    assert.throws(
      () => execFileSync(process.execPath, [CLI_PATH, "verify", tamperedEntryPath, "--fake"], { stdio: "pipe" }),
      (err) => err.status === 1 && /mismatch/i.test(String(err.stderr)),
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI fairness no-brood arm changes setting key 7 and nothing else", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-arena-test-"));
  try {
    // An engine that records every setting and founder call the fairness audit makes.
    const logPath = join(tmp, "calls.log");
    const enginePath = join(tmp, "recording.mjs");
    writeFileSync(
      enginePath,
      `import { appendFileSync } from "node:fs";
import { loadEngine as load } from ${JSON.stringify(pathToFileURL(join(ARENA_DIR, "test", "fake_module.mjs")).href)};
export async function loadEngine() {
  const engine = await load();
  return {
    create(options) {
      const world = engine.create(options);
      return {
        ...world,
        set(colony, key, value) {
          appendFileSync(${JSON.stringify(logPath)}, key + "=" + value + "\\n");
          return world.set(colony, key, value);
        },
        setFounder(colony, genes) {
          appendFileSync(${JSON.stringify(logPath)}, "founder=" + genes[0] + "\\n");
          return world.setFounder(colony, genes);
        },
      };
    },
  };
}
`,
    );
    execFileSync(process.execPath, [CLI_PATH, "fairness", "--module", enginePath, "--seeds", "11", "--ticks", "60"]);
    // The do-nothing arm sets 5=0, 6=0, 7=0 and zero genes in two tournaments
    // of two matches. The no-brood arm adds only 7=0, in two more tournaments.
    const counts = {};
    for (const call of readFileSync(logPath, "utf8").trim().split("\n")) {
      counts[call] = (counts[call] ?? 0) + 1;
    }
    assert.deepEqual(counts, { "2=0": 2, "5=0": 4, "6=0": 4, "7=0": 8, "founder=0": 4 });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------- 7. tune.mjs train/test discipline ----------

test("tuneEntry rejects overlapping train/test seeds and evaluates on held-out test seeds", async () => {
  assert.throws(() => assertDisjointSeeds([1, 2, 3], [3, 4, 5]), /disjoint/i);

  const engine = await loadFakeEngine();
  const opp = checkEntry(readFileSync(join(ENTRIES_DIR, "default-rules.json"), "utf8")).entry;

  for (const [train, held, pattern] of [
    [[11, 11], [101, 202], /Duplicate train seeds: 11/],
    [[11, 22], [101, 101], /Duplicate test seeds: 101/],
    [[11, 22], [22, 101], /disjoint/],
  ]) {
    assert.throws(
      () => tuneEntry(engine, { opponents: [opp], trainSeeds: train, testSeeds: held, steps: 1, ticks: 60 }),
      pattern,
    );
  }

  const recorder = recordingEngine(engine);
  const report = tuneEntry(recorder, {
    brain: 0,
    opponents: [opp],
    trainSeeds: [11, 22],
    testSeeds: [101, 202, 303, 404],
    steps: 4,
    ticks: 600,
    seed: 7,
  });

  assert.equal(checkEntry(report.entry).ok, true);
  assert.deepEqual(report.trainSeeds, [11, 22]);
  assert.deepEqual(report.testSeeds, [101, 202, 303, 404]);
  assert.equal(report.testResult.tuned.games, 8);
  assert.equal(report.testResult.baseline.games, 8);
  // Two games per seed. The start and 4 candidates see training seeds only; then
  // the start and the tuned entry see the held-out seeds only.
  const twice = (list) => list.flatMap((seed) => [seed, seed]);
  assert.deepEqual(
    recorder.worlds.map((w) => w.seed),
    [
      ...Array.from({ length: 5 }, () => twice([11, 22])).flat(),
      ...Array.from({ length: 2 }, () => twice([101, 202, 303, 404])).flat(),
    ],
  );
  assert.equal(report.testResult.confidence, 0.95);
  assert.equal(report.testResult.rateDeltaCi.length, 2);
});

test("an ant limit below the number of colonies is refused, and the default is 5000", async () => {
  assert.equal(DEFAULT_MATCH_OPTIONS.maxAnts, 5000);
  const module = await loadFakeEngine();
  const entry = { format: 1, name: "a", author: "t", brain: 0 };
  assert.throws(() => createMatch(module, entry, entry, { maxAnts: 1, ticks: 10 }), /below the number of colonies in a match \(2\)/);
  assert.throws(() => runTournament(module, [entry, { ...entry, name: "b" }], { maxAnts: 1 }), /below the number of colonies/);
  assert.doesNotThrow(() => createMatch(module, entry, entry, { maxAnts: 2, ticks: 10 }).cancel());
});
