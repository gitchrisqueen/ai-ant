// Valleys: between-colony selection experiment for AI_ANT.
//
// Question: Does choosing which colonies have daughters move the genes further
// than chance does?
//
// Settings come from docs/design.md (section 1 "Trial B", "Staged plan" stage 1,
// "Proposed changes to docs/contract.md", and "How the numbers were made").
// Where docs/design.md leaves a setting open, the choice is recorded below in
// CHOICES and frozen before the first full run.
//
// A colony has one queen. ant_set_founder gives her all three gene sets (A, B and the
// mate's M) the colony's 72 numbers. With key 3 = 0 every worker is (cell + M) / 2,
// which is exactly those numbers. So "the genes of a colony" are its queen's numbers,
// and choosing colonies chooses queens. The next generation's queen still has three
// equal sets: each daughter colony's numbers are bred here, not inside the engine.
//
// Usage:
//   node scenarios/valleys.mjs [--jobs N] [--out scenarios/valleys-results.json] [--wasm build/ant.wasm]

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

import { BRAIN, GENES, loadEngine, SETTING, STAT, STATS_LEN } from "./host.mjs";
import {
  assertAddFood,
  assertEraseAllFood,
  assertNoSpawnedFood,
  assertSet,
  findNest,
  fmt,
  mean,
  median,
  readStatsOrThrow,
} from "./lib.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const GENE_NAMES = Object.freeze([
  "speed",
  "senseDist",
  "senseAngle",
  "turnRate",
  "wander",
  "scentLaid",
  "scentPull",
  "trailLeave",
]);

export const WORLD_KINDS = Object.freeze(["near", "far"]);

// Fixed pass rule, written before the first full run. Do not loosen after seeing results.
export const PASS_RULE = Object.freeze({
  evolution:
    "20 new lines, 8 generations (Trial B settings): in both near and far worlds, the selected line's mean speed gene (gene 0) and the random-parent control's mean speed gene differ in the same direction in at least 16 of 20 lines.",
  adaptation:
    "Swap test (printed either way): each line's generation-8 average genes play 6 new near seeds and 6 new far seeds. Adapted to this place holds only if the evolution rule passes AND the near line beats the far line on near worlds in at least 16 of 20 lines AND the far line beats the near line on far worlds in at least 16 of 20 lines.",
});

// Trial B settings from docs/design.md plus explicit choices where design.md does not specify a value.
export const VALLEYS_CONFIG = Object.freeze({
  // --- From docs/design.md (Stage 1 / Trial B) ---
  width: 512,
  height: 320,
  seasonTicks: 1800, // 60 simulated seconds
  coloniesPerGen: 10,
  parentsPerGen: 3,
  generations: 8, // 8 evaluated seasons (gen 0..7) -> gen 8 population
  lines: 20,
  costK: 3, // Trial B: adults = round(foodBudget / (1 + k * speed^2))
  startSpeed: 0.8, // Trial B starting speed gene
  mutationMax: 0.075, // Trial B: at most +/-0.075 per gene
  nearHeaps: 14,
  nearHeapFood: 60,
  nearMinDist: 60,
  nearMaxDist: 145,
  farHeapFood: 3000,
  farDist: 200,
  swapSeedsPerWorld: 6, // design.md: "6 new seeds" for swap test
  minConsistentLines: 16, // Fixed rule: at least 16 of 20

  // --- Explicit choices (frozen before the first full run) ---
  foodBudget: 175, // round(175 / (1 + 3 * 0.8^2)) = 60 adults at startSpeed 0.8; 44 at 1.0; 175 at 0.0
  brain: BRAIN.RULES, // kind 0 rules; traits 0..7 are active, weights 8..71 stay 0
  maxAnts: 500, // safely above max 175 adults + unhatched brood
  startTraits: Object.freeze([0.8, 0.55, 0.5, 0.55, 0.25, 0.65, 0.7, 0.75]), // speed 0.8 + core/brain.blood FOUNDER_TRAITS[1..7]
  initJitterMax: 0.075, // gen-0 standing variation around startTraits, symmetric triangular in [-0.075, +0.075]
  mutationShape: "triangular", // symmetric triangular (u1 - u2) * 0.075, matching core/brain.blood rng_tri
  elitism: false, // all 10 daughters bred by 2-parent crossover + mutation (no unchanged clones)
  nearMargin: 20, // keeps radius-15.5 near heaps strictly inside 512x320
  nearMinSpacing: 24, // keeps the 14 near heaps separated
  farMaxAngleRad: 0.55, // east/west cone keeping radius-40 far heap at dist 200 inside [48,464]x[48,272]
  primaryGene: 0, // gene 0 (speed), where Trial B's cost acts
  lineSeeds: Object.freeze(Array.from({ length: 20 }, (_, i) => 3001 + i)), // not used by the first run (2001..2020) or scenarios.mjs (101..110)
});

// Human-readable record of every setting we chose ourselves (where docs/design.md did not fix a value).
export const CHOICES = Object.freeze({
  foodBudget: "175 food units (gives 60 adults at starting speed 0.8 with k=3, 44 at 1.0, 175 at 0.0)",
  brainAndMaxAnts: "brain kind 0 (rules), maxAnts 500, keys 2/3/7 set to 0, keys 1/4/5/6 left at engine defaults",
  startTraits: "gene 0 = 0.80 (Trial B); genes 1..7 from core/brain.blood FOUNDER_TRAITS [0.55, 0.50, 0.55, 0.25, 0.65, 0.70, 0.75]; genes 8..71 = 0",
  initVariation: "gen-0 colonies draw independent triangular jitter in [-0.075, +0.075] on genes 0..7; selected and control share the exact same gen-0 colonies",
  breeding: "for each of 10 daughters, pick 2 distinct parents uniformly from the 3 chosen, 50/50 per-gene crossover on genes 0..7, add symmetric triangular mutation in [-0.075, +0.075] (matching core/brain.blood), clamp to [0, 1], no elitism",
  generationsAccounting: "8 evaluated seasons (gen 0..7), each followed by parent choice and breeding to form gen 8; final line genes are the mean of gen 8's 10 colonies",
  foodPlacement: "default food erased; near places 14 heaps of 60 at uniform angle and dist [60, 145] inside margin 20 with min spacing 24; far places 1 heap of 3000 at dist 200 on a seeded east/west side with angle offset in [-0.55, +0.55] rad",
  primaryGene: "gene 0 (speed) tested in both near and far worlds for the 16/20 same-direction rule; all 8 traits reported",
  tieBreaking: "top-3 ties in FOOD_STORED break by lower colony index",
  colonyGenes: "one gene set per colony, given with ant_set_founder, which fills the queen's sets A, B and M with it; a real queen's three sets differ, and these do not",
  seeds: "20 line seeds 3001..3020 (the first run, on the earlier engine, used 2001..2020); generation world seeds, parent-lot seeds, breeding seeds and 6 swap seeds per world kind derived deterministically via mix32",
});

// ---------------------------------------------------------------------------
// Deterministic PRNG (Weyl + Murmur3 fmix32, matching core/brain.blood)
// ---------------------------------------------------------------------------

export function mix32(v) {
  let x = v >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x === 0 ? 0x9e3779b9 : x;
}

export function deriveSeed(...parts) {
  let h = 0x9e3779b9;
  for (const p of parts) {
    h = mix32((h ^ (p >>> 0)) >>> 0);
  }
  return h >>> 0;
}

export function makeRng(seed) {
  let state = seed >>> 0;
  return {
    nextU32() {
      state = (state + 0x9e3779b9) >>> 0;
      let z = state;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
      return (z ^ (z >>> 16)) >>> 0;
    },
    nextFloat() {
      return (this.nextU32() >>> 8) / 16777216;
    },
    nextTri() {
      const w = this.nextU32();
      const a = w & 0xffff;
      const b = w >>> 16;
      return (a - b) / 65535;
    },
  };
}

function clamp01(x) {
  if (x < 0) return 0;
  if (x > 1) return 1;
  return x;
}

function worldKindId(worldKind) {
  if (worldKind === "near") return 1;
  if (worldKind === "far") return 2;
  throw new Error(`Unknown world kind: ${worldKind}`);
}

// ---------------------------------------------------------------------------
// Colony genetics, budget, worlds and parent selection
// ---------------------------------------------------------------------------

/** Key 8 (START_ADULTS) from Trial B's equal food budget: round(budget / (1 + k * speed^2)). */
export function adultsForSpeed(speed, config = VALLEYS_CONFIG) {
  const s = clamp01(speed);
  const raw = Math.round(config.foodBudget / (1 + config.costK * s * s));
  return Math.max(1, Math.min(config.maxAnts, raw));
}

/** Creates the 10 Generation-0 colony genomes (72 floats each), shared by selected and control. */
export function makeInitialColonies(lineSeed, worldKind, config = VALLEYS_CONFIG) {
  const rng = makeRng(deriveSeed(lineSeed, worldKindId(worldKind), 0x494e4954)); // "INIT"
  const colonies = [];
  for (let c = 0; c < config.coloniesPerGen; c++) {
    const g = new Float32Array(GENES);
    for (let k = 0; k < 8; k++) {
      g[k] = clamp01(config.startTraits[k] + rng.nextTri() * config.initJitterMax);
    }
    colonies.push(g);
  }
  return colonies;
}

/** Element-wise average of a set of 72-gene Float32Arrays. */
export function meanGenes(colonies) {
  const out = new Float32Array(GENES);
  if (colonies.length === 0) return out;
  for (let k = 0; k < GENES; k++) {
    let sum = 0;
    for (let i = 0; i < colonies.length; i++) sum += colonies[i][k];
    out[k] = sum / colonies.length;
  }
  return out;
}

/** Deterministic food heap layout for one world seed and kind ("near" or "far"). */
export function buildFoodLayout(worldKind, worldSeed, nest, config = VALLEYS_CONFIG) {
  const rng = makeRng(deriveSeed(worldSeed, worldKindId(worldKind), 0x464f4f44)); // "FOOD"
  if (worldKind === "near") {
    const heaps = [];
    const minX = config.nearMargin;
    const maxX = config.width - config.nearMargin;
    const minY = config.nearMargin;
    const maxY = config.height - config.nearMargin;
    const minSpace2 = config.nearMinSpacing * config.nearMinSpacing;
    for (let h = 0; h < config.nearHeaps; h++) {
      let placed = null;
      for (let tries = 0; tries < 200; tries++) {
        const angle = rng.nextFloat() * Math.PI * 2;
        const dist = config.nearMinDist + rng.nextFloat() * (config.nearMaxDist - config.nearMinDist);
        const x = nest.x + Math.cos(angle) * dist;
        const y = nest.y + Math.sin(angle) * dist;
        if (x < minX || x > maxX || y < minY || y > maxY) continue;
        // Require separation unless we are in fallback retries.
        if (tries < 120 && heaps.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < minSpace2)) {
          continue;
        }
        placed = { x, y, amount: config.nearHeapFood };
        break;
      }
      if (!placed) {
        throw new Error(`Failed to place near food heap ${h} for seed ${worldSeed}`);
      }
      heaps.push(placed);
    }
    return heaps;
  }
  if (worldKind === "far") {
    const side = (rng.nextU32() & 1) === 0 ? 1 : -1;
    const offset = (rng.nextFloat() * 2 - 1) * config.farMaxAngleRad;
    const x = nest.x + side * Math.cos(offset) * config.farDist;
    const y = nest.y + Math.sin(offset) * config.farDist;
    return [{ x, y, amount: config.farHeapFood }];
  }
  throw new Error(`Unknown world kind: ${worldKind}`);
}

/** Runs one colony for one season of `config.seasonTicks` and returns its stored food score. */
export function evaluateColony(engine, genes, worldKind, worldSeed, config = VALLEYS_CONFIG) {
  const statsBuf = new Float32Array(STATS_LEN);
  const adults = adultsForSpeed(genes[0], config);
  const w = engine.create({
    seed: worldSeed,
    width: config.width,
    height: config.height,
    maxAnts: config.maxAnts,
    colonies: 1,
    brain0: config.brain,
  });
  if (!w) {
    throw new Error(`engine.create failed for valleys world seed ${worldSeed}`);
  }
  try {
    assertSet(w, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
    assertSet(w, 0, SETTING.MUTATION_RATE, 0, "MUTATION_RATE");
    assertSet(w, 0, SETTING.BROOD_FEED, 0, "BROOD_FEED");
    assertSet(w, 0, SETTING.START_ADULTS, adults, "START_ADULTS", statsBuf);
    if (!w.setFounder(0, genes)) {
      throw new Error("Intervention failed: setFounder returned false");
    }
    const nest = findNest(w, 0);
    assertEraseAllFood(w, "valleys clear default food");
    const heaps = buildFoodLayout(worldKind, worldSeed, nest, config);
    for (let i = 0; i < heaps.length; i++) {
      assertAddFood(w, heaps[i].x, heaps[i].y, heaps[i].amount, `valleys ${worldKind} food ${i}`);
    }
    w.step(config.seasonTicks);
    assertNoSpawnedFood(w, heaps.length, "valleys FOOD_SPAWN=0");
    readStatsOrThrow(w, 0, statsBuf);
    return {
      score: statsBuf[STAT.FOOD_STORED],
      delivered: statsBuf[STAT.TOTAL_FOOD_DELIVERED],
      adultsStart: adults,
      adultsEnd: statsBuf[STAT.ANTS_ALIVE],
      hash: w.hash().toString(16),
    };
  } finally {
    w.free();
  }
}

/** Selected arm parent choice: top `count` colonies by stored food (ties broken by index). */
export function pickTopParents(scores, count) {
  const order = scores.map((score, idx) => ({ score, idx }));
  order.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return order.slice(0, count).map((e) => e.idx);
}

/** Control arm parent choice: `count` distinct colonies drawn uniformly by lot. */
export function pickRandomParents(scores, count, rng) {
  const pool = scores.map((_, idx) => idx);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(rng.nextFloat() * (pool.length - i));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, count);
}

/**
 * Breeds `config.coloniesPerGen` daughters from `parentIndices`.
 * Consumes the same `breedRng` draws regardless of which parent indices were chosen.
 */
export function breedNextGeneration(colonies, parentIndices, breedRng, config = VALLEYS_CONFIG) {
  const pCount = parentIndices.length;
  if (pCount < 2) {
    throw new Error(`Need at least 2 parents to breed, got ${pCount}`);
  }
  const next = [];
  for (let d = 0; d < config.coloniesPerGen; d++) {
    const s0 = Math.floor(breedRng.nextFloat() * pCount);
    const s1 = (s0 + 1 + Math.floor(breedRng.nextFloat() * (pCount - 1))) % pCount;
    const pA = colonies[parentIndices[s0]];
    const pB = colonies[parentIndices[s1]];
    const child = new Float32Array(GENES);
    for (let k = 0; k < 8; k++) {
      const fromA = (breedRng.nextU32() & 1) === 0;
      const base = fromA ? pA[k] : pB[k];
      const delta = breedRng.nextTri() * config.mutationMax;
      child[k] = clamp01(base + delta);
    }
    next.push(child);
  }
  return next;
}

/**
 * Runs one evolutionary arm (either selected or control).
 * The ONLY input that differs between selected and control is `pickParents`.
 */
export function runArm(engine, { lineSeed, worldKind, initColonies, pickParents, config = VALLEYS_CONFIG }) {
  const kindId = worldKindId(worldKind);
  const pickRng = makeRng(deriveSeed(lineSeed, kindId, 0x5049434b)); // "PICK"
  const breedRng = makeRng(deriveSeed(lineSeed, kindId, 0x42524545)); // "BREE"
  let colonies = initColonies.map((g) => new Float32Array(g));

  const history = [];
  for (let gen = 0; gen < config.generations; gen++) {
    const worldSeed = deriveSeed(lineSeed, kindId, 0x574f524c, gen); // "WORL"
    const evals = colonies.map((genes) => evaluateColony(engine, genes, worldKind, worldSeed, config));
    const scores = evals.map((e) => e.score);
    const parents = pickParents(scores, config.parentsPerGen, pickRng);
    history.push({
      gen,
      worldSeed,
      meanTraits: Array.from(meanGenes(colonies).subarray(0, 8)),
      meanScore: mean(scores),
      topScore: Math.max(...scores),
      scores,
      parents,
      firstHash: evals[0].hash,
    });
    colonies = breedNextGeneration(colonies, parents, breedRng, config);
  }

  const finalMean = meanGenes(colonies);
  return {
    initialMeanTraits: history[0].meanTraits,
    finalMeanGenes: finalMean,
    finalMeanTraits: Array.from(finalMean.subarray(0, 8)),
    history,
  };
}

/** Evaluates near-evolved vs far-evolved average genes on new near and far seeds. */
export function runSwapTest(engine, lineSeed, nearGenes, farGenes, config = VALLEYS_CONFIG) {
  const testWorld = (worldKind) => {
    const kindId = worldKindId(worldKind);
    const seeds = [];
    const nearLineScores = [];
    const farLineScores = [];
    for (let s = 0; s < config.swapSeedsPerWorld; s++) {
      const seed = deriveSeed(lineSeed, kindId, 0x53574150, s); // "SWAP"
      seeds.push(seed);
      nearLineScores.push(evaluateColony(engine, nearGenes, worldKind, seed, config).score);
      farLineScores.push(evaluateColony(engine, farGenes, worldKind, seed, config).score);
    }
    const nearLineMean = mean(nearLineScores);
    const farLineMean = mean(farLineScores);
    return {
      seeds,
      nearLineScores,
      farLineScores,
      nearLineMean,
      farLineMean,
      homeWins: worldKind === "near" ? nearLineMean > farLineMean : farLineMean > nearLineMean,
    };
  };

  return {
    onNear: testWorld("near"),
    onFar: testWorld("far"),
  };
}

/** Runs one complete line: near (selected + control), far (selected + control), and swap test. */
export function runLine(engine, lineSeed, config = VALLEYS_CONFIG) {
  const runWorldKind = (worldKind) => {
    const initColonies = makeInitialColonies(lineSeed, worldKind, config);
    const selected = runArm(engine, {
      lineSeed,
      worldKind,
      initColonies,
      pickParents: (scores, count) => pickTopParents(scores, count),
      config,
    });
    const control = runArm(engine, {
      lineSeed,
      worldKind,
      initColonies,
      pickParents: (scores, count, rng) => pickRandomParents(scores, count, rng),
      config,
    });
    const deltaTraits = selected.finalMeanTraits.map((v, k) => v - control.finalMeanTraits[k]);
    return {
      selected: {
        initialMeanTraits: selected.initialMeanTraits,
        finalMeanTraits: selected.finalMeanTraits,
        history: selected.history,
      },
      control: {
        initialMeanTraits: control.initialMeanTraits,
        finalMeanTraits: control.finalMeanTraits,
        history: control.history,
      },
      deltaTraits,
      _finalSelectedGenes: selected.finalMeanGenes,
    };
  };

  const near = runWorldKind("near");
  const far = runWorldKind("far");
  const swap = runSwapTest(engine, lineSeed, near._finalSelectedGenes, far._finalSelectedGenes, config);

  delete near._finalSelectedGenes;
  delete far._finalSelectedGenes;

  return {
    lineSeed,
    near,
    far,
    swap,
  };
}

// ---------------------------------------------------------------------------
// Aggregation and pass-rule verdict
// ---------------------------------------------------------------------------

function summarizeGene(perLine, worldKind, geneIdx, minConsistent) {
  const sel = perLine.map((r) => r[worldKind].selected.finalMeanTraits[geneIdx]);
  const ctrl = perLine.map((r) => r[worldKind].control.finalMeanTraits[geneIdx]);
  const deltas = perLine.map((r) => r[worldKind].deltaTraits[geneIdx]);
  const lower = deltas.filter((d) => d < 0).length;
  const higher = deltas.filter((d) => d > 0).length;
  const tied = deltas.length - lower - higher;
  const consistent = Math.max(lower, higher);
  const direction = lower > higher ? "lower" : higher > lower ? "higher" : "tied";
  return {
    gene: GENE_NAMES[geneIdx],
    meanSelected: mean(sel),
    meanControl: mean(ctrl),
    meanDelta: mean(deltas),
    medianDelta: median(deltas),
    lower,
    higher,
    tied,
    consistent,
    direction,
    pass: consistent >= minConsistent,
  };
}

export function aggregateValleys(perLine, config = VALLEYS_CONFIG) {
  const summarizeWorld = (worldKind) => {
    const genes = GENE_NAMES.map((_, k) =>
      summarizeGene(perLine, worldKind, k, config.minConsistentLines),
    );
    const primary = genes[config.primaryGene];
    return {
      primary,
      pass: primary.pass,
      genes,
    };
  };

  const near = summarizeWorld("near");
  const far = summarizeWorld("far");
  const evolved = near.pass && far.pass;

  const swapNearWins = perLine.filter((r) => r.swap.onNear.homeWins).length;
  const swapFarWins = perLine.filter((r) => r.swap.onFar.homeWins).length;
  const swapNearDiffs = perLine.map((r) => r.swap.onNear.nearLineMean - r.swap.onNear.farLineMean);
  const swapFarDiffs = perLine.map((r) => r.swap.onFar.farLineMean - r.swap.onFar.nearLineMean);
  const adaptedToPlace =
    evolved &&
    swapNearWins >= config.minConsistentLines &&
    swapFarWins >= config.minConsistentLines;

  const claim = adaptedToPlace
    ? "evolved and adapted to this place"
    : evolved
      ? "evolved (swap test did not pass; not adapted to this place)"
      : "rule failed (do not claim evolved or adapted)";

  return {
    lines: perLine.length,
    minConsistentLines: config.minConsistentLines,
    primaryGene: GENE_NAMES[config.primaryGene],
    evolved,
    adaptedToPlace,
    claim,
    near,
    far,
    swap: {
      nearHomeWins: swapNearWins,
      farHomeWins: swapFarWins,
      nearPass: swapNearWins >= config.minConsistentLines,
      farPass: swapFarWins >= config.minConsistentLines,
      meanNearHomeAdvantage: mean(swapNearDiffs),
      meanFarHomeAdvantage: mean(swapFarDiffs),
    },
  };
}

// ---------------------------------------------------------------------------
// Worker pool for parallel lines
// ---------------------------------------------------------------------------

export function runLinesParallel(wasmBytes, lineSeeds, config = VALLEYS_CONFIG, jobs = 1, onDone) {
  const results = new Array(lineSeeds.length);
  let next = 0;
  const runWorker = () =>
    new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), {
        workerData: { valleysWorker: true, wasmBytes, config },
      });
      let current = -1;
      const feed = () => {
        if (next >= lineSeeds.length) {
          current = -1;
          worker.terminate().then(resolve, reject);
          return;
        }
        current = next++;
        worker.postMessage({ lineSeed: lineSeeds[current] });
      };
      worker.on("message", (msg) => {
        if (msg.error) {
          reject(new Error(msg.error));
          return;
        }
        results[current] = msg.record;
        onDone?.(msg.record, msg.seconds, current + 1, lineSeeds.length);
        feed();
      });
      worker.on("error", reject);
      worker.on("exit", (code) => {
        if (current >= 0) reject(new Error(`valleys worker exited with code ${code}`));
      });
      feed();
    });

  const n = Math.max(1, Math.min(jobs, lineSeeds.length));
  return Promise.all(Array.from({ length: n }, runWorker)).then(() => results);
}

if (!isMainThread && workerData?.valleysWorker) {
  const engine = await loadEngine(workerData.wasmBytes);
  const config = workerData.config;
  parentPort.on("message", ({ lineSeed }) => {
    const t0 = performance.now();
    try {
      const record = runLine(engine, lineSeed, config);
      parentPort.postMessage({ record, seconds: (performance.now() - t0) / 1000 });
    } catch (err) {
      parentPort.postMessage({ error: `line ${lineSeed}: ${err.message}` });
    }
  });
}

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = {
    jobs: 1,
    wasmPath: path.join(REPO_ROOT, "build", "ant.wasm"),
    out: path.join(REPO_ROOT, "scenarios", "valleys-results.json"),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--jobs") args.jobs = Number(value());
    else if (a === "--wasm") args.wasmPath = path.resolve(value());
    else if (a === "--out") args.out = path.resolve(value());
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!Number.isInteger(args.jobs) || args.jobs < 1) {
    throw new Error("--jobs needs a positive whole number");
  }
  return args;
}

/** What the results file keeps of a line. The generation-by-generation history is left out; a rerun makes it again. */
export function compactLine(r) {
  const arms = (k) => ({ selected: r[k].selected.finalMeanTraits, control: r[k].control.finalMeanTraits });
  const scores = ({ nearLineMean, farLineMean, homeWins }) => ({ nearLineMean, farLineMean, homeWins });
  const swap = { onNear: scores(r.swap.onNear), onFar: scores(r.swap.onFar) };
  return { lineSeed: r.lineSeed, near: arms("near"), far: arms("far"), swap };
}

/** The summary in full, then one row of text per line of the experiment. Numbers to 4 decimals. */
export function compactJson(report) {
  const round = (_, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(4)) : v);
  const { perLine, ...head } = report;
  const rows = perLine.map((r) => "    " + JSON.stringify(r, round)).join(",\n");
  return JSON.stringify(head, round, 2).replace(/\n}$/, `,\n  "perLine": [\n${rows}\n  ]\n}\n`);
}

async function main() {
  const t0 = performance.now();
  const { jobs, wasmPath, out } = parseArgs(process.argv.slice(2));
  const wasmBytes = readFileSync(wasmPath);
  const wasmSha256 = createHash("sha256").update(wasmBytes).digest("hex");

  console.log(
    `AI_ANT Valleys (Trial B, ${VALLEYS_CONFIG.lines} lines x ${VALLEYS_CONFIG.generations} gens, ` +
      `${jobs} job(s), module ${wasmSha256.slice(0, 12)})`,
  );

  let perLine;
  if (jobs === 1) {
    const engine = await loadEngine(wasmBytes);
    perLine = [];
    for (let i = 0; i < VALLEYS_CONFIG.lineSeeds.length; i++) {
      const seed = VALLEYS_CONFIG.lineSeeds[i];
      const lt0 = performance.now();
      const rec = runLine(engine, seed, VALLEYS_CONFIG);
      const sec = (performance.now() - lt0) / 1000;
      console.error(
        `  line ${i + 1}/${VALLEYS_CONFIG.lineSeeds.length} (seed ${seed}) done in ${sec.toFixed(1)}s: ` +
          `near dSpeed=${fmt(rec.near.deltaTraits[0], 3)}, far dSpeed=${fmt(rec.far.deltaTraits[0], 3)}, ` +
          `swap near=${rec.swap.onNear.homeWins ? "win" : "loss"} far=${rec.swap.onFar.homeWins ? "win" : "loss"}`,
      );
      perLine.push(rec);
    }
  } else {
    perLine = await runLinesParallel(
      wasmBytes,
      VALLEYS_CONFIG.lineSeeds,
      VALLEYS_CONFIG,
      jobs,
      (rec, sec, idx, total) => {
        console.error(
          `  line ${idx}/${total} (seed ${rec.lineSeed}) done in ${sec.toFixed(1)}s: ` +
            `near dSpeed=${fmt(rec.near.deltaTraits[0], 3)}, far dSpeed=${fmt(rec.far.deltaTraits[0], 3)}, ` +
            `swap near=${rec.swap.onNear.homeWins ? "win" : "loss"} far=${rec.swap.onFar.homeWins ? "win" : "loss"}`,
        );
      },
    );
  }

  const summary = aggregateValleys(perLine, VALLEYS_CONFIG);
  const elapsedSeconds = Number(((performance.now() - t0) / 1000).toFixed(2));

  const report = {
    experiment: "valleys",
    timestamp: new Date().toISOString(),
    wasmSha256,
    elapsedSeconds,
    passRule: PASS_RULE,
    config: VALLEYS_CONFIG,
    choices: CHOICES,
    summary,
    perLine: perLine.map(compactLine),
  };

  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, compactJson(report), "utf8");

  console.log(`\nNear (${summary.primaryGene}): sel=${fmt(summary.near.primary.meanSelected, 3)} ctrl=${fmt(summary.near.primary.meanControl, 3)} delta=${fmt(summary.near.primary.meanDelta, 3)} (${summary.near.primary.consistent}/${summary.lines} ${summary.near.primary.direction}) -> ${summary.near.pass ? "PASS" : "FAIL"}`);
  console.log(`Far  (${summary.primaryGene}): sel=${fmt(summary.far.primary.meanSelected, 3)} ctrl=${fmt(summary.far.primary.meanControl, 3)} delta=${fmt(summary.far.primary.meanDelta, 3)} (${summary.far.primary.consistent}/${summary.lines} ${summary.far.primary.direction}) -> ${summary.far.pass ? "PASS" : "FAIL"}`);
  console.log(`Swap test: near home wins ${summary.swap.nearHomeWins}/${summary.lines} (mean adv ${fmt(summary.swap.meanNearHomeAdvantage, 1)}), far home wins ${summary.swap.farHomeWins}/${summary.lines} (mean adv ${fmt(summary.swap.meanFarHomeAdvantage, 1)})`);
  console.log(`Verdict: ${summary.evolved ? "PASS" : "FAIL"} — ${summary.claim} (${elapsedSeconds}s)`);
}

if (isMainThread && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
