#!/usr/bin/env node
// Small evolutionary / hill-climbing entry tuner for AI_ANT Arena.
// Trains on --train-seeds ONLY, then reports held-out evaluation on disjoint --test-seeds.
// Never reports the training score as the final result.

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  GENE_COUNT,
  DEFAULT_MATCH_OPTIONS,
  checkEntry,
  geneRange,
  playMatch,
  SETTING_RANGES,
} from "./index.js";
import { loadArenaEngine } from "./loader.mjs";

const DEFAULT_TRAIN_SEEDS = [11, 22, 33, 44];
const DEFAULT_TEST_SEEDS = [101, 202, 303, 404, 505, 606, 707, 808];

const USAGE = `Usage:
  node arena/tune.mjs [options]

Options:
  --brain <0|1>            Brain kind to tune: 0=rules, 1=network (default: 0)
  --base <file>            Starting entry JSON (optional)
  --opponents <csv>        Comma-separated opponent entry JSON paths (default: default-rules,default-network)
  --train-seeds <csv>      Training seeds (default: ${DEFAULT_TRAIN_SEEDS.join(",")})
  --test-seeds <csv>       Held-out test seeds, must be disjoint from train (default: ${DEFAULT_TEST_SEEDS.join(",")})
  --steps <n>              Optimization steps (default: 12)
  --ticks <n>              Ticks per match (default: ${DEFAULT_MATCH_OPTIONS.ticks})
  --max-ants <n>           Max ants (default: ${DEFAULT_MATCH_OPTIONS.maxAnts})
  --seed <n>               Tuner RNG seed (default: 42)
  --name <str>             Output entry name (default: tuned-rules or tuned-network)
  --author <str>           Output entry author (default: arena-tuner)
  --out <file>             Write the tuned entry JSON to file
  --module <path>          Engine module (.wasm via scenarios/host.mjs, or JS engine module)
  --host <path>            Path to scenarios/host.mjs loader (default: scenarios/host.mjs)
  --fake                   Use arena/test/fake_module.mjs test stand-in
  --json                   Output report as JSON
`;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round4(v) {
  return Math.round(v * 10000) / 10000;
}

function parseSeeds(str) {
  return str
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const n = Number(s);
      if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) {
        throw new Error(`Invalid seed "${s}": must be uint32.`);
      }
      return n;
    });
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--fake" || arg === "--json" || arg === "--help" || arg === "-h") {
      opts[arg.replace(/^--?/, "")] = true;
    } else if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new Error(`Missing value for --${key}`);
      }
      opts[key] = next;
      i++;
    }
  }
  return opts;
}

export function assertDisjointSeeds(trainSeeds, testSeeds) {
  if (trainSeeds.length === 0 || testSeeds.length === 0) {
    throw new Error("Both trainSeeds and testSeeds must be non-empty.");
  }
  for (const [name, list] of [["train", trainSeeds], ["test", testSeeds]]) {
    const repeated = list.filter((s, i) => list.indexOf(s) !== i);
    if (repeated.length > 0) {
      // A repeated seed replays one match and narrows the interval with no new evidence.
      throw new Error(`Duplicate ${name} seeds: ${repeated.join(", ")}.`);
    }
  }
  const trainSet = new Set(trainSeeds);
  const overlap = testSeeds.filter((s) => trainSet.has(s));
  if (overlap.length > 0) {
    throw new Error(
      `Train and test seeds must be disjoint! Overlapping seeds: ${overlap.join(", ")}.`,
    );
  }
}

function defaultStartEntry(brain, name, author, rng) {
  const genes = new Array(GENE_COUNT).fill(0);
  // Trait genes 0..7 start at neutral 0.5
  for (let i = 0; i <= 7; i++) genes[i] = 0.5;
  if (brain === 1) {
    // Small seeded initial weights for the 10-4-3 tanh network (genes 8..66).
    for (let i = 8; i <= 66; i++) {
      genes[i] = round4((rng() * 2 - 1) * 0.6);
    }
  }
  return {
    format: 1,
    name,
    author,
    brain,
    genes,
    settings: { 5: 0.7, 6: 1.0, 7: 0.5 },
    notes: "Starting point for arena/tune.mjs.",
  };
}

function mutateCandidate(entry, rng, stepScale) {
  const genes = entry.genes ? entry.genes.slice() : new Array(GENE_COUNT).fill(0);
  const maxGeneIdx = entry.brain === 1 ? 66 : 7;
  // Mutate a subset of active genes each step.
  const mutateCount = entry.brain === 1 ? 8 : 3;
  for (let m = 0; m < mutateCount; m++) {
    const idx = Math.floor(rng() * (maxGeneIdx + 1));
    const [lo, hi] = geneRange(idx);
    const span = hi - lo;
    const delta = (rng() * 2 - 1) * span * 0.25 * stepScale;
    genes[idx] = round4(clamp(genes[idx] + delta, lo, hi));
  }
  // Keep unused genes strictly 0 per contract.
  for (let i = 67; i < GENE_COUNT; i++) genes[i] = 0;

  const settings = {
    5: entry.settings?.["5"] ?? 0.7,
    6: entry.settings?.["6"] ?? 1.0,
    7: entry.settings?.["7"] ?? 0.5,
  };
  const settingKeys = ["5", "6", "7"];
  const sKey = settingKeys[Math.floor(rng() * settingKeys.length)];
  const [sLo, sHi] = SETTING_RANGES[sKey];
  const sDelta = (rng() * 2 - 1) * (sHi - sLo) * 0.25 * stepScale;
  settings[sKey] = round4(clamp(settings[sKey] + sDelta, sLo, sHi));

  return {
    format: 1,
    name: entry.name,
    author: entry.author,
    brain: entry.brain,
    genes,
    settings,
    notes: entry.notes,
  };
}

function evaluateAgainstOpponents(module, candidate, opponents, seeds, matchOpts) {
  let totalPoints = 0;
  let totalGames = 0;
  let totalFood = 0;
  let survived = 0;
  const perSeedPoints = new Float64Array(seeds.length);

  for (let sIdx = 0; sIdx < seeds.length; sIdx++) {
    const seed = seeds[sIdx];
    for (const opp of opponents) {
      const m1 = playMatch(module, candidate, opp, { ...matchOpts, seed });
      const m2 = playMatch(module, opp, candidate, { ...matchOpts, seed });
      const pts = m1.a.score + m2.b.score;
      perSeedPoints[sIdx] += pts;
      totalPoints += pts;
      totalGames += 2;
      totalFood += m1.a.foodDelivered + m2.b.foodDelivered;
      survived += (m1.a.alive ? 1 : 0) + (m2.b.alive ? 1 : 0);
    }
  }

  return {
    points: totalPoints,
    games: totalGames,
    scoreRate: totalPoints / Math.max(1, totalGames),
    survivalRate: survived / Math.max(1, totalGames),
    meanFoodDelivered: totalFood / Math.max(1, totalGames),
    perSeedPoints,
  };
}

function pairedBootstrapDiffCi(seedPtsA, seedPtsB, gamesPerSeed, rngSeed = 9991, samples = 2000) {
  const s = seedPtsA.length;
  const rng = mulberry32(rngSeed);
  const diffs = new Float64Array(samples);
  const totalGames = Math.max(1, s * gamesPerSeed);
  for (let b = 0; b < samples; b++) {
    let diff = 0;
    for (let k = 0; k < s; k++) {
      const idx = Math.floor(rng() * s);
      diff += seedPtsA[idx] - seedPtsB[idx];
    }
    diffs[b] = diff / totalGames;
  }
  diffs.sort();
  const lo = diffs[Math.floor(0.025 * (samples - 1))];
  const hi = diffs[Math.floor(0.975 * (samples - 1))];
  return {
    rateDiffCi: [round4(lo), round4(hi)],
    confidence: 0.95,
    improvedSignificantly: s >= 2 && lo > 0,
  };
}

export function tuneEntry(module, options = {}) {
  const brain = options.brain ?? 0;
  if (brain !== 0 && brain !== 1) {
    throw new RangeError(`brain must be 0 or 1 (got ${brain}).`);
  }
  const trainSeeds = options.trainSeeds ?? DEFAULT_TRAIN_SEEDS;
  const testSeeds = options.testSeeds ?? DEFAULT_TEST_SEEDS;
  assertDisjointSeeds(trainSeeds, testSeeds);

  const steps = options.steps ?? 12;
  const rng = mulberry32(options.seed ?? 42);
  const name = options.name ?? (brain === 0 ? "tuned-rules" : "tuned-network");
  const author = options.author ?? "arena-tuner";
  const matchOpts = {
    ticks: options.ticks ?? DEFAULT_MATCH_OPTIONS.ticks,
    maxAnts: options.maxAnts ?? DEFAULT_MATCH_OPTIONS.maxAnts,
    width: options.width ?? DEFAULT_MATCH_OPTIONS.width,
    height: options.height ?? DEFAULT_MATCH_OPTIONS.height,
    worldSettings: options.worldSettings ?? {},
  };

  const opponents = options.opponents;
  if (!Array.isArray(opponents) || opponents.length === 0) {
    throw new Error("tuneEntry requires at least one opponent entry.");
  }
  for (const opp of opponents) {
    const chk = checkEntry(opp);
    if (!chk.ok) throw new Error(`Invalid opponent entry: ${chk.error}`);
  }

  let baseline;
  if (options.baseEntry) {
    const chk = checkEntry(options.baseEntry);
    if (!chk.ok) throw new Error(`Invalid base entry: ${chk.error}`);
    baseline = {
      ...chk.entry,
      name,
      author,
      brain,
      genes: chk.entry.genes ?? defaultStartEntry(brain, name, author, rng).genes,
      settings: chk.entry.settings ?? { 5: 0.7, 6: 1.0, 7: 0.5 },
    };
  } else {
    baseline = defaultStartEntry(brain, name, author, rng);
  }

  // Evaluate starting candidate on training seeds only.
  let best = baseline;
  let bestTrain = evaluateAgainstOpponents(module, best, opponents, trainSeeds, matchOpts);
  let acceptedSteps = 0;

  for (let step = 0; step < steps; step++) {
    const scale = 1 - (step / Math.max(1, steps)) * 0.5;
    const candidate = mutateCandidate(best, rng, scale);
    const checked = checkEntry(candidate);
    if (!checked.ok) {
      throw new Error(`Internal tuner bug produced invalid candidate: ${checked.error}`);
    }
    const candTrain = evaluateAgainstOpponents(module, checked.entry, opponents, trainSeeds, matchOpts);
    const better =
      candTrain.points > bestTrain.points ||
      (candTrain.points === bestTrain.points && candTrain.meanFoodDelivered > bestTrain.meanFoodDelivered);
    if (better) {
      best = checked.entry;
      bestTrain = candTrain;
      acceptedSteps += 1;
    }
  }

  const finalEntry = {
    ...best,
    notes: `Tuned (${brain === 0 ? "rules" : "network"}) over ${steps} steps on training seeds [${trainSeeds.join(", ")}]; evaluated separately on held-out test seeds.`,
  };
  const finalCheck = checkEntry(finalEntry);
  if (!finalCheck.ok) {
    throw new Error(`Final tuned entry failed checkEntry: ${finalCheck.error}`);
  }

  // Held-out evaluation on disjoint test seeds (the ONLY score reported as the result).
  const baselineTest = evaluateAgainstOpponents(module, baseline, opponents, testSeeds, matchOpts);
  const tunedTest = evaluateAgainstOpponents(module, finalCheck.entry, opponents, testSeeds, matchOpts);
  const diffBoot = pairedBootstrapDiffCi(
    tunedTest.perSeedPoints,
    baselineTest.perSeedPoints,
    opponents.length * 2,
  );

  return {
    entry: finalCheck.entry,
    entryHash: finalCheck.hash,
    trainSeeds,
    testSeeds,
    steps,
    acceptedSteps,
    // Held-out test result is the reported result.
    testResult: {
      baseline: {
        points: baselineTest.points,
        games: baselineTest.games,
        scoreRate: round4(baselineTest.scoreRate),
        survivalRate: round4(baselineTest.survivalRate),
        meanFoodDelivered: round4(baselineTest.meanFoodDelivered),
      },
      tuned: {
        points: tunedTest.points,
        games: tunedTest.games,
        scoreRate: round4(tunedTest.scoreRate),
        survivalRate: round4(tunedTest.survivalRate),
        meanFoodDelivered: round4(tunedTest.meanFoodDelivered),
      },
      rateDelta: round4(tunedTest.scoreRate - baselineTest.scoreRate),
      rateDeltaCi: diffBoot.rateDiffCi,
      confidence: diffBoot.confidence,
      statisticallyImprovedOnTest: diffBoot.improvedSignificantly,
    },
    // Diagnostic only — never reported as the result.
    trainDiagnostic: {
      bestTrainScoreRate: round4(bestTrain.scoreRate),
      overfitGap: round4(bestTrain.scoreRate - tunedTest.scoreRate),
    },
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || opts.h) {
    console.log(USAGE);
    return;
  }

  const brain = opts.brain !== undefined ? Number(opts.brain) : 0;
  const trainSeeds = opts["train-seeds"] ? parseSeeds(opts["train-seeds"]) : DEFAULT_TRAIN_SEEDS;
  const testSeeds = opts["test-seeds"] ? parseSeeds(opts["test-seeds"]) : DEFAULT_TEST_SEEDS;
  assertDisjointSeeds(trainSeeds, testSeeds);

  const opponentPaths = opts.opponents
    ? opts.opponents.split(",").map((p) => resolve(p.trim()))
    : [
        resolve(import.meta.dirname, "entries", "default-rules.json"),
        resolve(import.meta.dirname, "entries", "default-network.json"),
      ];

  const opponents = opponentPaths.map((p) => {
    const chk = checkEntry(readFileSync(p, "utf8"));
    if (!chk.ok) throw new Error(`Invalid opponent ${p}: ${chk.error}`);
    return chk.entry;
  });

  let baseEntry = null;
  if (opts.base) {
    const chk = checkEntry(readFileSync(resolve(opts.base), "utf8"));
    if (!chk.ok) throw new Error(`Invalid --base entry: ${chk.error}`);
    baseEntry = chk.entry;
  }

  const loaded = await loadArenaEngine({
    modulePath: opts.module,
    hostPath: opts.host,
    useFake: Boolean(opts.fake),
  });

  const report = tuneEntry(loaded.module, {
    brain,
    baseEntry,
    opponents,
    trainSeeds,
    testSeeds,
    steps: opts.steps ? Number(opts.steps) : 12,
    ticks: opts.ticks ? Number(opts.ticks) : DEFAULT_MATCH_OPTIONS.ticks,
    maxAnts: opts["max-ants"] ? Number(opts["max-ants"]) : DEFAULT_MATCH_OPTIONS.maxAnts,
    seed: opts.seed ? Number(opts.seed) : 42,
    name: opts.name,
    author: opts.author,
  });

  if (opts.out) {
    writeFileSync(resolve(opts.out), JSON.stringify(report.entry, null, 2) + "\n", "utf8");
  }

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const tr = report.testResult;
    console.log(`Engine: ${loaded.kind} (${loaded.source})`);
    console.log(
      `Search: brain=${brain === 0 ? "rules" : "network"}, ${report.steps} steps (${report.acceptedSteps} accepted) on train seeds [${trainSeeds.join(", ")}]`,
    );
    console.log("");
    console.log(`HELD-OUT TEST RESULT (test seeds [${testSeeds.join(", ")}]):`);
    console.log(
      `  Start baseline: ${tr.baseline.points}/${tr.baseline.games} pts (${(tr.baseline.scoreRate * 100).toFixed(1)}%), alive ${(tr.baseline.survivalRate * 100).toFixed(0)}%, mean food ${tr.baseline.meanFoodDelivered.toFixed(1)}`,
    );
    console.log(
      `  Tuned entry:    ${tr.tuned.points}/${tr.tuned.games} pts (${(tr.tuned.scoreRate * 100).toFixed(1)}%), alive ${(tr.tuned.survivalRate * 100).toFixed(0)}%, mean food ${tr.tuned.meanFoodDelivered.toFixed(1)}`,
    );
    console.log(
      `  Test change:    ${tr.rateDelta >= 0 ? "+" : ""}${(tr.rateDelta * 100).toFixed(1)} pp, ${(tr.confidence * 100).toFixed(0)}% CI [${(tr.rateDeltaCi[0] * 100).toFixed(1)}, ${(tr.rateDeltaCi[1] * 100).toFixed(1)}] pp (${tr.statisticallyImprovedOnTest ? "statistically improved on test seeds" : "not separated from start on test seeds"})`,
    );
    console.log(
      `  (Overfitting check only — do NOT report train score as result: train-minus-test gap = ${(report.trainDiagnostic.overfitGap * 100).toFixed(1)} pp)`,
    );
    if (opts.out) {
      console.log(`Wrote tuned entry to ${resolve(opts.out)} (sha256=${report.entryHash.slice(0, 12)})`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
