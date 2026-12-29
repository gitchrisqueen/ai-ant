// Heritability and luck: can stronger selection move inherit-selection? A measurement, not a pass/fail
// scenario. No engine change. The method and the decision rule below were written before the first run
// on the measurement seeds.
//
//   node scenarios/heritability.mjs            the measurement, writes scenarios/heritability-results.json
//   node scenarios/heritability.mjs --smoke    other seeds, tiny, writes nothing (checks the code runs)
//
// PART 1, heritability. Seeds 4001..4040. The world of inherit-selection (100 adults, new food 0.4, two
// heaps of 20,000 food), except: mutation 0, so both parents of a child can be read from its genes
// exactly (the rules brain leaves 8 genes that differ), and parents picked at random (key 9 = 1), so parents span the whole colony.
// - A "child" hatches within 1,200 ticks of the first birth, so its parents are two of the first 100 ants.
//   A child whose genes fit more than one pair (mostly: all from one parent) is left out and counted.
// - The measure is food delivered per second alive, over the ant's whole life. 7,200 ticks: every
//   child and first ant has died of age or hunger by then, or is counted up to the end.
// - Estimate: slope of the child's measure on the mean of its two parents' measures, with each seed's
//   own means taken out. This is the usual parent-offspring estimate of heritability. The correlation is
//   reported too.
// - Control: the same, with two different first ants drawn by lot in place of the true parents.
// - 95% interval: 2,000 resamples of whole seeds.
// PART 1b, which score finds the ants that go on to deliver most. At ticks 3000, 3600, 4200, 4800 and
// 5400 rank the living ants by (a) food delivered in the last 60 s, today's rule, and (b) food per
// second alive, ranking only ants at least 10 s old. Take the top tenth, rounded up, ties by lot. The
// gain is the mean food per second they deliver AFTER that tick, minus the mean of all living ants.
// PART 2, genes and luck for whole colonies. 60 gene sets: the genes of the first 60 ants of world
// seed 9001. Each founds a colony (ant_set_founder, mutation 0, 100 adults) in a fresh world on each of
// seeds 5001..5010, with no new food and the same two heaps of 20,000, and no scent at the start. The
// score is food delivered in 1,800 ticks. A two-way split of the variance gives the shares of genes, of
// the seed (the same for every colony) and of the rest (luck particular to one colony in one world).
// The 95% interval resamples gene sets; the ten seeds stay fixed.
//
// DECISION RULE
// 1. Stronger selection between ants could work only if the lower bound of the Part 1 slope is above 0.
// 2. If 1 holds and the lower bound of gain(b) - gain(a) is above 0, the numbers support one change:
//    pick parents by food per second alive.
// 3. Otherwise, if the lower bound of the Part 2 share of genes is at least 0.25, they support one
//    change: score gene sets as whole colonies on several seeds, and breed from the best colonies.
// 4. Otherwise they support no change.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

import { ANT_STATE, ANT_STRIDE, GENES, loadEngine, SETTING, STAT, STATS_LEN } from "./host.mjs";
import {
  assertAddFood,
  assertEraseAllFood,
  assertNoSpawnedFood,
  assertSet,
  assertTrackedDeliveries,
  findNest,
  mean,
  pickTwoFoodSites,
  readStatsOrThrow,
} from "./lib.mjs";

const smoke = process.argv.includes("--smoke");
const range = (from, n) => Array.from({ length: n }, (_, i) => from + i);
const CONFIG = {
  part1Seeds: smoke ? range(1, 2) : range(4001, 40),
  ticks: 7200,
  sampleTicks: 15,
  childWindow: 1200,
  rankTicks: [3000, 3600, 4200, 4800, 5400],
  countWindow: 1800,
  minAgeTicks: 300,
  geneSets: smoke ? 4 : 60,
  geneSetSeed: smoke ? 3 : 9001,
  part2Seeds: smoke ? range(11, 2) : range(5001, 10),
  part2Ticks: 1800,
  resamples: 2000,
  minGeneShare: 0.25,
};

const PER_SECOND = 30;
const wasm = readFileSync(new URL("../build/ant.wasm", import.meta.url));
const engine = await loadEngine(wasm);

/** Small fixed generator (mulberry32) for the lots and the resampling. */
function makeRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function genesOf(w, id) {
  const g = new Float32Array(GENES);
  if (w.readGenes(id, g) !== 1) throw new Error(`readGenes(${id}) failed`);
  return g;
}

function setUp(seed, spawn, founder) {
  const w = engine.create({ seed, maxAnts: 2000, colonies: 1 });
  if (!w) throw new Error(`engine.create failed for seed ${seed}`);
  assertSet(w, 0, SETTING.START_ADULTS, 100, "START_ADULTS");
  assertSet(w, 0, SETTING.FOOD_SPAWN, spawn, "FOOD_SPAWN");
  assertSet(w, 0, SETTING.MUTATION_RATE, 0, "MUTATION_RATE");
  if (founder && !w.setFounder(0, founder)) throw new Error("setFounder returned false");
  const nest = findNest(w, 0);
  if (spawn === 0) assertEraseAllFood(w);
  for (const s of pickTwoFoodSites(nest, w.width, w.height)) assertAddFood(w, s.x, s.y, 20000);
  return w;
}

/** Runs one Part 1 world and records each ant's birth, last sighting, delivery ticks and genes. */
function record(seed) {
  const w = setUp(seed, 0.4, null);
  try {
    assertSet(w, 0, SETTING.RANDOM_PARENTS, 1, "RANDOM_PARENTS");
    const buf = new Float32Array(2000 * ANT_STRIDE);
    const ants = new Map();
    let carriersLost = 0;
    let carrying = new Set();
    for (let tick = 0; tick <= CONFIG.ticks; tick += CONFIG.sampleTicks) {
      if (tick > 0) w.step(CONFIG.sampleTicks);
      const n = w.readAnts(buf);
      const now = new Set();
      const seen = new Set();
      for (let i = 0; i < n; i++) {
        const id = buf[i * ANT_STRIDE + 7];
        const carries = Math.round(buf[i * ANT_STRIDE + 3]) === ANT_STATE.CARRYING;
        let a = ants.get(id);
        if (!a) {
          a = { id, born: tick, last: tick, delivered: [], genes: genesOf(w, id) };
          ants.set(id, a);
        }
        a.last = tick;
        seen.add(id);
        if (carries) now.add(id);
        else if (carrying.has(id)) a.delivered.push(tick);
      }
      for (const id of carrying) if (!seen.has(id)) carriersLost++;
      carrying = now;
    }
    const counted = readStatsOrThrow(w, 0, new Float32Array(STATS_LEN))[STAT.TOTAL_FOOD_DELIVERED];
    const tracked = [...ants.values()].reduce((s, a) => s + a.delivered.length, 0);
    assertTrackedDeliveries(tracked, counted, carriersLost, `seed ${seed}`);
    return [...ants.values()];
  } finally {
    w.free();
  }
}

/** The two first ants whose genes give the child's, gene by gene, or null if more than one pair does. */
function parentsOf(child, pool) {
  const pairs = [];
  for (let i = 0; i < pool.length; i++) {
    const miss = [];
    for (let k = 0; k < GENES; k++) if (child.genes[k] !== pool[i].genes[k]) miss.push(k);
    for (let j = i + 1; j < pool.length; j++) {
      if (miss.every((k) => child.genes[k] === pool[j].genes[k])) pairs.push([pool[i], pool[j]]);
    }
  }
  if (pairs.length === 0) throw new Error(`child ${child.id} has no parents among the first ants`);
  return pairs.length === 1 ? pairs[0] : null;
}

const rate = (a) => (a.delivered.length * PER_SECOND) / Math.max(a.last - a.born, CONFIG.sampleTicks);

/** Sums of squares and products around this seed's own means. */
function sums(xs, ys) {
  const mx = mean(xs);
  const my = mean(ys);
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
  }
  return { sxx, syy, sxy };
}

/** Mean later delivery rate of the top tenth by `score`, minus that of all the candidates. */
function gain(candidates, score, later, random) {
  const top = candidates
    .map((a) => ({ a, s: score(a), lot: random() }))
    .sort((p, q) => q.s - p.s || p.lot - q.lot)
    .slice(0, Math.ceil(candidates.length / 10));
  return mean(top.map((t) => later(t.a))) - mean(candidates.map(later));
}

function part1Seed(seed) {
  const ants = record(seed);
  const random = makeRandom(seed);
  const first = ants.filter((a) => a.born === 0);
  if (first.length !== 100) throw new Error(`seed ${seed}: ${first.length} first ants, expected 100`);
  const firstBirth = Math.min(...ants.filter((a) => a.born > 0).map((a) => a.born));
  const hatched = ants.filter((a) => a.born > 0 && a.born < firstBirth + CONFIG.childWindow);
  const known = hatched.map((c) => ({ c, parents: parentsOf(c, first) })).filter((x) => x.parents);
  const children = known.map((x) => x.c);
  const child = children.map(rate);
  const midTrue = known.map((x) => mean(x.parents.map(rate)));
  const midLot = children.map(() => {
    const i = Math.floor(random() * first.length);
    const j = (i + 1 + Math.floor(random() * (first.length - 1))) % first.length;
    return (rate(first[i]) + rate(first[j])) / 2;
  });

  const gains = { count: [], perSecond: [] };
  for (const t of CONFIG.rankTicks) {
    const alive = ants.filter((a) => a.born <= t && a.last > t);
    const later = (a) => (a.delivered.filter((d) => d > t).length * PER_SECOND) / (a.last - t);
    const count = (a) => a.delivered.filter((d) => d > t - CONFIG.countWindow && d <= t).length;
    const perSecond = (a) =>
      t - a.born < CONFIG.minAgeTicks ? -1 : a.delivered.filter((d) => d <= t).length / (t - a.born);
    gains.count.push(gain(alive, count, later, random));
    gains.perSecond.push(gain(alive, perSecond, later, random));
  }
  return {
    seed,
    children: children.length,
    leftOut: hatched.length - children.length,
    meanRate: mean(child),
    parents: sums(midTrue, child),
    lot: sums(midLot, child),
    gainCount: mean(gains.count),
    gainPerSecond: mean(gains.perSecond),
  };
}

const pooled = (rows, key) => {
  const t = rows.reduce(
    (s, r) => ({ sxx: s.sxx + r[key].sxx, syy: s.syy + r[key].syy, sxy: s.sxy + r[key].sxy }),
    { sxx: 0, syy: 0, sxy: 0 },
  );
  return { slope: t.sxy / t.sxx, correlation: t.sxy / Math.sqrt(t.sxx * t.syy) };
};

/** The estimate and its 95% percentile interval over resamples of `items`. */
function interval(items, statistic) {
  const random = makeRandom(12345);
  const draws = [];
  for (let b = 0; b < CONFIG.resamples; b++) {
    draws.push(statistic(items.map(() => items[Math.floor(random() * items.length)])));
  }
  draws.sort((a, b) => a - b);
  const at = (q) => draws[Math.min(draws.length - 1, Math.floor(q * draws.length))];
  return { estimate: statistic(items), low: at(0.025), high: at(0.975) };
}

function colonyScore(genes, seed) {
  const w = setUp(seed, 0, genes);
  try {
    w.step(CONFIG.part2Ticks);
    assertNoSpawnedFood(w, 2);
    return readStatsOrThrow(w, 0, new Float32Array(STATS_LEN))[STAT.TOTAL_FOOD_DELIVERED];
  } finally {
    w.free();
  }
}

/** Two-way random-effects split, one score per gene set and seed. */
function shares(table) {
  const g = table.length;
  const k = table[0].length;
  const all = mean(table.flat());
  const rowMeans = table.map(mean);
  const colMeans = table[0].map((_, j) => mean(table.map((r) => r[j])));
  const msGenes = (k * rowMeans.reduce((s, m) => s + (m - all) ** 2, 0)) / (g - 1);
  const msSeed = (g * colMeans.reduce((s, m) => s + (m - all) ** 2, 0)) / (k - 1);
  let rest = 0;
  for (let i = 0; i < g; i++) {
    for (let j = 0; j < k; j++) rest += (table[i][j] - rowMeans[i] - colMeans[j] + all) ** 2;
  }
  const msRest = rest / ((g - 1) * (k - 1));
  const genes = Math.max(0, (msGenes - msRest) / k);
  const seed = Math.max(0, (msSeed - msRest) / g);
  const total = genes + seed + msRest;
  return { genes: genes / total, seed: seed / total, rest: msRest / total };
}

const rows = CONFIG.part1Seeds.map((seed) => {
  const r = part1Seed(seed);
  console.error(`part 1 seed ${seed}: ${r.children} children`);
  return r;
});

const geneSets = (() => {
  const w = engine.create({ seed: CONFIG.geneSetSeed, maxAnts: 200, colonies: 1 });
  const buf = new Float32Array(200 * ANT_STRIDE);
  w.readAnts(buf);
  const sets = range(0, CONFIG.geneSets).map((i) => genesOf(w, buf[i * ANT_STRIDE + 7]));
  w.free();
  return sets;
})();
const table = geneSets.map((genes, i) => {
  const scores = CONFIG.part2Seeds.map((seed) => colonyScore(genes, seed));
  console.error(`part 2 gene set ${i}: mean ${mean(scores).toFixed(1)}`);
  return scores;
});

const heritability = interval(rows, (s) => pooled(s, "parents").slope);
const control = interval(rows, (s) => pooled(s, "lot").slope);
const gainCount = interval(rows, (s) => mean(s.map((r) => r.gainCount)));
const gainPerSecond = interval(rows, (s) => mean(s.map((r) => r.gainPerSecond)));
const gainDifference = interval(rows, (s) => mean(s.map((r) => r.gainPerSecond - r.gainCount)));
const geneShare = interval(table, (t) => shares(t).genes);
const split = shares(table);

const couldWork = heritability.low > 0;
const change =
  couldWork && gainDifference.low > 0
    ? "pick parents by food per second alive"
    : geneShare.low >= CONFIG.minGeneShare
      ? "score gene sets as whole colonies on several seeds and breed from the best colonies"
      : "none";

const results = {
  moduleSha256: createHash("sha256").update(wasm).digest("hex"),
  config: CONFIG,
  part1: {
    children: rows.reduce((s, r) => s + r.children, 0),
    childrenLeftOut: rows.reduce((s, r) => s + r.leftOut, 0),
    meanFoodPerSecond: mean(rows.map((r) => r.meanRate)),
    heritability,
    correlation: pooled(rows, "parents").correlation,
    controlSlope: control,
    controlCorrelation: pooled(rows, "lot").correlation,
    gainLast60s: gainCount,
    gainPerSecondAlive: gainPerSecond,
    gainDifference,
  },
  part2: { geneShare, seedShare: split.seed, restShare: split.rest, meanScore: mean(table.flat()) },
  decision: { strongerSelectionBetweenAntsCouldWork: couldWork, change },
};
console.log(JSON.stringify(results, null, 2));

if (!smoke) {
  const round = (_, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(5)) : v);
  const head = JSON.stringify(results, round, 2).replace(/\n}$/, "");
  const scores = table.map((r) => `    ${JSON.stringify(r)}`).join(",\n");
  writeFileSync(
    new URL("heritability-results.json", import.meta.url),
    `${head},\n  "part2Scores": [\n${scores}\n  ]\n}\n`,
  );
}
