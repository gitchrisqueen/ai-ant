// The inherited reaction to foreign scent (issue 83, part 2): gene 67, -1 avoid, 0 ignore, 1 approach.
// scenarios.mjs runs the short version in CI. As a program, this file runs the pairs on the full map:
// node scenarios/foreign-scent.mjs [--worlds 1501,1502] [--pairs ignore,avoid,approach,mixed] [--brain 0|1] [--out file] [--wasm file]
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

import { ANT_STATE, ANT_STRIDE, BRAIN, DEFAULT_HEIGHT, DEFAULT_WIDTH, GENES, SETTING, STAT, loadEngine } from "./host.mjs";
import { assertEraseAllFood, assertSet, fmt, mean, readStatsOrThrow } from "./lib.mjs";

export const FOREIGN_GENE = 67;
export const REACTION = Object.freeze({ avoid: -1, ignore: 0, approach: 1 });
/** Both colonies start from the centres of the founder traits (core/brain.blood), so only gene 67 differs. */
const FOUNDER_TRAITS = [0.6, 0.55, 0.5, 0.55, 0.25, 0.65, 0.7, 0.75];
const SQUARE = 16;
const LOOK = 30;
const MAX_ANTS = 6000;

// In the short world food appears all over the field from the start, so the colonies meet early.
export const SHORT = Object.freeze({ width: 640, height: 400, ticks: 3600, from: 900, startHeaps: false });
export const FULL = Object.freeze({ width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT, ticks: 10800, from: 3600, startHeaps: true });

/** Founder genes with this reaction. The network brain keeps its own founders' weights: read them from a queen. */
function setReaction(w, colony, reaction, brain) {
  const genes = new Float32Array(GENES);
  const queen = new Float32Array(3 * GENES);
  if (brain === BRAIN.NET) {
    if (w.readQueen(colony, queen) !== 1) throw new Error("readQueen returned 0");
    genes.set(queen.subarray(0, GENES));
  }
  genes.set(FOUNDER_TRAITS);
  genes[FOREIGN_GENE] = reaction;
  if (!w.setFounder(colony, genes)) return false;
  // An engine without the trait accepts the genes and sets this one to 0.
  return w.readQueen(colony, queen) === 1 && queen[FOREIGN_GENE] === reaction;
}

/** 1 if two colonies' ants spread alike over the squares, 0 if they never use the same square, null if one was never out. */
export function sharedGround(a, b) {
  const sum = (v) => v.reduce((x, y) => x + y, 0);
  const [na, nb] = [sum(a), sum(b)];
  if (na === 0 || nb === 0) return null;
  return a.reduce((x, v, i) => x + Math.min(v / na, b[i] / nb), 0);
}

/** One world with two colonies. Null if the engine has no such trait. */
export function pairWorld(engine, seed, size, reactions, brain = BRAIN.RULES) {
  const { width, height, ticks, from } = size;
  const w = engine.create({ seed, width, height, maxAnts: MAX_ANTS, colonies: 2, brain0: brain, brain1: brain });
  if (!w) throw new Error("engine.create failed");
  try {
    if (!reactions.every((r, c) => setReaction(w, c, r, brain))) return null;
    if (!size.startHeaps) assertEraseAllFood(w, "foreign scent: clear the starting food");
    const cols = width / SQUARE;
    const used = [0, 1].map(() => new Array(cols * (height / SQUARE)).fill(0));
    const ants = new Float32Array(MAX_ANTS * ANT_STRIDE);
    for (let t = LOOK; t <= ticks; t += LOOK) {
      w.step(LOOK);
      if (t <= from) continue;
      const n = w.readAnts(ants);
      for (let o = 0; o < n * ANT_STRIDE; o += ANT_STRIDE) {
        if (ants[o + 3] === ANT_STATE.NEST) continue;
        used[ants[o + 4]][Math.floor(ants[o + 1] / SQUARE) * cols + Math.floor(ants[o] / SQUARE)]++;
      }
    }
    const stats = [0, 1].map((c) => Array.from(readStatsOrThrow(w, c)));
    return {
      world: seed,
      shared: sharedGround(...used),
      food: stats.map((s) => s[STAT.TOTAL_FOOD_DELIVERED]),
      alive: stats.map((s) => s[STAT.ANTS_ALIVE]),
    };
  } finally {
    w.free();
  }
}

/** Points of colony 0: a living colony beats a dead one, then more food wins. A draw is a half. */
export function points(run) {
  const [a, b] = run.alive.map((n) => n > 0);
  if (a !== b) return a ? 1 : 0;
  return run.food[0] === run.food[1] ? 0.5 : run.food[0] > run.food[1] ? 1 : 0;
}

/** Can the colonies feel gene 67 where they must not? 0 must stay 0, and one colony must never notice it. */
export function quietChecks(engine, seed) {
  const world = (colonies, reaction) => {
    const w = engine.create({ seed, width: 512, height: 320, maxAnts: 500, colonies });
    if (reaction !== null && !setReaction(w, 0, reaction, BRAIN.RULES)) throw new Error("the engine lost gene 67");
    return w;
  };
  const w = world(2, null);
  let zeroStays = true;
  try {
    assertSet(w, 0, SETTING.MUTATION_RATE, 1, "MUTATION_RATE");
    w.step(2100);
    const ants = new Float32Array(500 * ANT_STRIDE);
    const genes = new Float32Array(GENES);
    const n = w.readAnts(ants);
    for (let i = 0; i < n; i++) {
      if (w.readGenes(ants[i * ANT_STRIDE + 7], genes) !== 1) throw new Error("readGenes failed for a living ant");
      zeroStays &&= genes[FOREIGN_GENE] === 0;
    }
  } finally {
    w.free();
  }
  const alone = [REACTION.avoid, REACTION.ignore, REACTION.approach].map((r) => {
    const one = world(1, r);
    try {
      one.step(2100);
      const ants = new Float32Array(500 * ANT_STRIDE);
      const n = one.readAnts(ants);
      return JSON.stringify([n, Array.from(ants), Array.from(readStatsOrThrow(one, 0))]);
    } finally {
      one.free();
    }
  });
  return { zeroStays, oneColonySame: alone.every((s) => s === alone[0]) };
}

const total = (values) => values.reduce((a, b) => a + b, 0);
const foodOf = (runs) => total(runs.map((r) => r.food[0] + r.food[1]));
const strongOf = (runs) => total(runs.map((r) => r.alive.filter((n) => n >= 50).length));

/** The pass rule on arms { avoid, ignore, approach }: runs of the same worlds in the same order. */
export function judge(arms) {
  const n = arms.ignore.length;
  const need = Math.ceil(0.7 * n);
  const seen = Object.values(arms).every((runs) => runs.length === n && runs.every((r) => r.shared !== null));
  const shared = Object.fromEntries(Object.entries(arms).map(([k, runs]) => [k, mean(runs.map((r) => r.shared ?? 0))]));
  const lower = arms.avoid.filter((r, i) => r.shared < arms.ignore[i].shared).length;
  const higher = arms.approach.filter((r, i) => r.shared > arms.ignore[i].shared).length;
  const score = Object.fromEntries(Object.entries(arms).map(([k, runs]) => [k, total(runs.map(points))]));
  const strong = Object.fromEntries(Object.entries(arms).map(([k, runs]) => [k, strongOf(runs)]));
  const food = { avoid: foodOf(arms.avoid) / foodOf(arms.ignore), approach: foodOf(arms.approach) / foodOf(arms.ignore) };
  return {
    clauses: {
      avoid: seen && shared.avoid <= 0.8 * shared.ignore && lower >= need,
      approach: seen && shared.approach >= 1.2 * shared.ignore && higher >= need,
      noSideWins: Object.values(score).every((p) => p >= 0.25 * n && p <= 0.75 * n),
      survives: strong.avoid >= strong.ignore - 1 && strong.approach >= strong.ignore - 1,
      foodHolds: food.avoid >= 0.9,
    },
    summary:
      `shared ground avoid ${fmt(shared.avoid * 100, 1)}%, ignore ${fmt(shared.ignore * 100, 1)}%, approach ${fmt(shared.approach * 100, 1)}% ` +
      `(lower in ${lower}/${n}, higher in ${higher}/${n}); colony 0 scores ${score.avoid}, ${score.ignore}, ${score.approach} of ${n}; ` +
      `colonies with 50 ants ${strong.avoid}, ${strong.ignore}, ${strong.approach} of ${2 * n}; ` +
      `food against ignore: avoid ${fmt(food.avoid * 100, 1)}%, approach ${fmt(food.approach * 100, 1)}%`,
    metrics: { shared, lower, higher, score, strong, food },
  };
}

// The pairs on the full map. "mixed" is one avoiding and one ignoring colony, once on each side.
const FULL_WORLDS = Array.from({ length: 20 }, (_, i) => 1501 + i);

async function main(argv) {
  const arg = (name, other) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : other);
  const wasm = arg("--wasm", fileURLToPath(new URL("../build/ant.wasm", import.meta.url)));
  const engine = await loadEngine(readFileSync(wasm));
  const worlds = arg("--worlds", FULL_WORLDS.join()).split(",").map(Number);
  const brain = Number(arg("--brain", BRAIN.RULES));
  const { avoid, ignore, approach } = REACTION;
  const settings = {
    ignore: [[ignore, ignore]],
    avoid: [[avoid, avoid]],
    approach: [[approach, approach]],
    mixed: [[avoid, ignore], [ignore, avoid]],
  };
  const out = {};
  for (const pair of arg("--pairs", Object.keys(settings).join()).split(",")) {
    out[pair] = worlds.flatMap((seed) =>
      settings[pair].map((reactions) => {
        const run = pairWorld(engine, seed, FULL, reactions, brain);
        if (!run) throw new Error("the engine has no gene 67");
        console.log(pair, JSON.stringify({ reactions, ...run }));
        return { reactions, ...run };
      }),
    );
  }
  if (out.avoid && out.ignore && out.approach) {
    const { clauses, summary } = judge({ avoid: out.avoid, ignore: out.ignore, approach: out.approach });
    console.log(summary, JSON.stringify(clauses));
  }
  const file = arg("--out", null);
  if (file) writeFileSync(file, `${JSON.stringify(out)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
