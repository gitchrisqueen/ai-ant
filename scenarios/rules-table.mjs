// Which rule does the default colony need for which behaviour (issue 107)?
// The plan, the limits and the recorded result are in docs/research/rules-table.md.
//   ./dev wasm && node scenarios/rules-table.mjs          the table
//   node scenarios/rules-table.mjs --tune                 the full colony only, on the tuning seeds
// A run takes about a quarter of an hour on one processor. --resume FILE saves each seed as it is done, so that a
// run that was stopped goes on where it was. The file is only used again with the same engine.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import * as arena from "../arena/index.js";
import { loadArenaEngine } from "../arena/loader.mjs";
import { createRound } from "../web/arena-rounds.js";
import { loadsBetween } from "../web/arena-route.js";
import { PER_SECOND, WORLDS } from "../web/arena-worlds.js";
import { ANT_STATE, ANT_STRIDE, GENES, SETTING } from "./host.mjs";
import { assertAddFood, assertEraseAllFood, assertSet, findNest, makeTracker, median, pickFoodSite } from "./lib.mjs";

export const TEST_SEEDS = Object.freeze(Array.from({ length: 20 }, (_, i) => 10701 + i));
export const TUNING_SEEDS = Object.freeze(Array.from({ length: 10 }, (_, i) => 10751 + i));
export const NEEDED = 17;

// Set from the full colony alone on TUNING_SEEDS: 0.9 times its lowest value, rounded down.
export const LIMITS = Object.freeze({ trailShare: 0.35, nearShare: 0.67, oldLoads: 96 });

export const ARMS = Object.freeze([
  { id: "full", name: "Nothing (full colony)" },
  { id: "noScent", name: "Laying scent (key 6 = 0)" },
  { id: "noFade", name: "Scent fading (key 1 = 0)" },
  { id: "lowWander", name: "Wandering, weakened only (gene 4 = 0)" },
]);

const WANDER_GENE = 4;
// The most a worker's gene 4 can be when the queen's is 0: half of one mutation step at the default rate.
export const LOW_WANDER_MAX = 0.0126;

/** The engine, with one rule switched off in colony 0 of every new world. */
export function withArm(engine, arm) {
  if (!ARMS.some((a) => a.id === arm)) throw new Error(`unknown arm: ${arm}`);
  return {
    ...engine,
    create(options) {
      const world = engine.create(options);
      if (!world) throw new Error(`the engine refused ${JSON.stringify(options)}`);
      // Every arm: the queen's three gene sets become their average, so that only one gene can differ.
      const queen = new Float32Array(3 * GENES);
      if (!world.readQueen(0, queen)) throw new Error("no queen");
      const genes = new Float32Array(GENES);
      for (let k = 0; k < GENES; k++) genes[k] = (queen[k] + queen[GENES + k] + queen[2 * GENES + k]) / 3;
      if (arm === "lowWander") genes[WANDER_GENE] = 0;
      if (!world.setFounder(0, genes)) throw new Error("the engine refused the founder genes");
      if (arm === "noScent") assertSet(world, 0, SETTING.SCENT_STRENGTH, 0);
      if (arm === "noFade") assertSet(world, 0, SETTING.SCENT_FADE, 0);
      return world;
    },
  };
}

const singleColony = (engine, seed) => {
  const world = engine.create({ seed, width: 1024, height: 640, maxAnts: 1000, colonies: 1 });
  assertSet(world, 0, SETTING.START_ADULTS, 200);
  assertSet(world, 0, SETTING.FOOD_SPAWN, 0);
  assertEraseAllFood(world);
  return world;
};

/** Of the searching ants away from both ends, the share that is within 30 of the straight line. */
export function onLine(ants, count, nest, food) {
  const length = Math.hypot(food.x - nest.x, food.y - nest.y);
  const ux = (food.x - nest.x) / length;
  const uy = (food.y - nest.y) / length;
  let away = 0;
  let on = 0;
  for (let i = 0; i < count; i++) {
    const at = i * ANT_STRIDE;
    const [x, y, state] = [ants[at], ants[at + 1], Math.round(ants[at + 3])];
    if (state !== ANT_STATE.SEARCHING) continue;
    if (Math.hypot(x - nest.x, y - nest.y) <= 40 || Math.hypot(x - food.x, y - food.y) <= 40) continue;
    away++;
    const along = (x - nest.x) * ux + (y - nest.y) * uy;
    const off = Math.abs((x - nest.x) * -uy + (y - nest.y) * ux);
    if (along >= 0 && along <= length && off <= 30) on++;
  }
  return { away, on };
}

function trail(engine, seed) {
  const world = singleColony(engine, seed);
  try {
    const nest = findNest(world, 0);
    const food = pickFoodSite(nest, world.width, world.height, 200, 80);
    assertAddFood(world, food.x, food.y, 20000);
    const ants = new Float32Array(1000 * ANT_STRIDE);
    let away = 0;
    let on = 0;
    world.step(1350);
    for (let tick = 1350; tick <= 2700; tick += 60) {
      const seen = onLine(ants, world.readAnts(ants), nest, food);
      away += seen.away;
      on += seen.on;
      if (tick < 2700) world.step(60);
    }
    return { share: away ? on / away : 0 };
  } finally {
    world.free();
  }
}

function nearer(engine, seed) {
  const world = singleColony(engine, seed);
  try {
    const nest = findNest(world, 0);
    const side = seed % 2 ? 1 : -1; // the near heap is right of the nest for odd seeds, left for even
    const sites = [{ x: nest.x + side * 130, y: nest.y }, { x: nest.x - side * 250, y: nest.y }];
    for (const site of sites) assertAddFood(world, site.x, site.y, 20000);
    const tracker = makeTracker(world, 1000);
    const loads = [0, 0];
    for (let tick = 0; tick < 3600; tick++) {
      tracker.tick((before, after) => {
        if (before.state === ANT_STATE.SEARCHING && after.state === ANT_STATE.CARRYING) {
          const [near, far] = sites.map((s) => Math.hypot(after.x - s.x, after.y - s.y));
          after.mark = near <= far ? 0 : 1;
        }
        if (before.state === ANT_STATE.CARRYING && after.state !== ANT_STATE.CARRYING && tick >= 1800) {
          if (before.mark !== undefined) loads[before.mark]++;
        }
      });
    }
    const total = loads[0] + loads[1];
    return { share: total ? loads[0] / total : 0, total };
  } finally {
    world.free();
  }
}

/** Loads by gap in the 20 s before closing, and the best 20 s through the far gap that ends within 120 s after. */
export function routeValues(loads, closes) {
  const window = 20 * PER_SECOND;
  const near = loadsBetween(loads, "near", closes - window, closes);
  const far = loadsBetween(loads, "far", closes - window, closes);
  let best = 0;
  for (let end = closes + window; end <= closes + 120 * PER_SECOND; end += PER_SECOND) {
    best = Math.max(best, loadsBetween(loads, "far", end - window, end));
  }
  return { near, far, best };
}

// The Arena's world "Two routes" (issue 80), the colony alone on the left.
function reroute(engine, seed) {
  const entry = { format: 1, name: "default-rules", author: "ai-ant", brain: 0 };
  const world = WORLDS.find((w) => w.id === "two-routes");
  const round = createRound(arena, engine, [entry, null], { seed, world });
  while (!round.step(600).done);
  const { closes, loads } = round.result().route;
  round.cancel();
  return routeValues(loads, closes);
}

export const BEHAVIOURS = Object.freeze([
  {
    id: "trail",
    name: "A trail forms",
    run: trail,
    yes: (v, limits) => v.share >= limits.trailShare,
    show: (v) => v.share,
    unit: "share of searching ants on the line",
  },
  {
    id: "nearer",
    name: "The nearer food is chosen",
    run: nearer,
    yes: (v, limits) => v.total > 0 && v.share >= limits.nearShare,
    show: (v) => v.share,
    unit: "share of loads from the near heap",
  },
  {
    id: "reroute",
    name: "A new route after the old one closes",
    run: reroute,
    // An old route through the near gap, and then one through the far gap with at least half of its flow.
    yes: (v, limits) =>
      v.near >= limits.oldLoads && v.near > v.far && v.best >= Math.max(limits.oldLoads / 2, (v.near + v.far) / 2),
    show: (v) => v.best,
    unit: "best 20 s of loads through the far gap",
  },
]);

/** One cell of the table, from the yes or no of each seed: with the rule, and without it. */
export function cell(full, without) {
  if (full.length !== without.length) throw new Error("the seeds are not paired");
  const count = (list) => list.filter(Boolean).length;
  const agree = count(full.map((yes, i) => yes && !without[i]));
  const verdict = agree >= NEEDED ? "needed" : count(full) < NEEDED ? "cannot tell" : "not shown";
  return { full: count(full), without: count(without), agree, verdict };
}

const two = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/** The two tables and the claim, from `results["behaviour/arm"]`, a list of values in the order of the seeds. */
export function table(results, seeds = TEST_SEEDS, limits = LIMITS) {
  const head = (names) => [`| Switched off | ${names.join(" | ")} |`, `|---|${names.map(() => "---|").join("")}`];
  const answers = (b, arm) => results[`${b.id}/${arm.id}`].map((v) => b.yes(v, limits));
  const out = ["", ...head(BEHAVIOURS.map((b) => b.name))];
  let held = true;
  for (const arm of ARMS.slice(1)) {
    const cells = BEHAVIOURS.map((b) => cell(answers(b, ARMS[0]), answers(b, arm)));
    held &&= cells.some((c) => c.verdict === "needed");
    const text = cells.map(
      (c) => `**${c.verdict}**, ${c.agree} of ${seeds.length} (yes: full ${c.full}, without ${c.without})`,
    );
    out.push(`| ${arm.name} | ${text.join(" | ")} |`);
  }
  out.push("", "Medians over the seeds:", "", ...head(BEHAVIOURS.map((b) => b.unit)));
  for (const arm of ARMS) {
    const medians = BEHAVIOURS.map((b) => two(median(results[`${b.id}/${arm.id}`].map(b.show))));
    out.push(`| ${arm.name} | ${medians.join(" | ")} |`);
  }
  out.push("", `claim (each rule is needed for at least one behaviour): ${held ? "HELD" : "FAILED"}`);
  return out;
}

/** The values already measured with this engine, or none. */
function saved(file, engine) {
  if (!file || !existsSync(file)) return {};
  const old = JSON.parse(readFileSync(file, "utf8"));
  if (old.engine !== engine) throw new Error(`${file} was made with another engine: ${old.engine}`);
  return old.values;
}

async function main(args) {
  const tune = args.length === 1 && args[0] === "--tune";
  const file = args.length === 2 && args[0] === "--resume" ? args[1] : null;
  if (args.length && !tune && !file) throw new Error("usage: node scenarios/rules-table.mjs [--tune | --resume FILE]");
  const seeds = tune ? TUNING_SEEDS : TEST_SEEDS;
  const arms = tune ? ARMS.slice(0, 1) : ARMS;
  const { module } = await loadArenaEngine();
  const engine = arena.sha256Hex(readFileSync(new URL("../build/ant.wasm", import.meta.url)));
  console.log(`engine sha256 ${engine}`);
  console.log(`seeds ${seeds[0]} to ${seeds.at(-1)}${tune ? " (tuning, full colony only)" : ""}`);
  if (!tune) console.log(`limits ${JSON.stringify(LIMITS)}; needed: ${NEEDED} of ${seeds.length} seeds agree`);

  const done = saved(file, engine);
  const results = {};
  for (const behaviour of BEHAVIOURS) {
    for (const arm of arms) {
      const name = `${behaviour.id}/${arm.id}`;
      const started = Date.now();
      results[name] = seeds.map((seed) => {
        const key = `${name}/${seed}`;
        if (!done[key]) {
          done[key] = behaviour.run(withArm(module, arm.id), seed);
          if (file) {
            writeFileSync(`${file}.tmp`, JSON.stringify({ engine, values: done }));
            renameSync(`${file}.tmp`, file);
          }
        }
        return done[key];
      });
      console.error(`${name}: ${Math.round((Date.now() - started) / 1000)} s`);
      console.log(`\n${behaviour.id} / ${arm.id}`);
      for (const [i, value] of results[name].entries()) {
        const fields = Object.entries(value).map(([k, v]) => `${k} ${two(v)}`);
        const answer = tune ? "" : `  ${behaviour.yes(value, LIMITS) ? "yes" : "no"}`;
        console.log(`  ${seeds[i]}  ${fields.join("  ")}${answer}`);
      }
    }
  }

  if (tune) {
    const low = (id, key) => Math.min(...results[`${id}/full`].map((v) => v[key]));
    const down = (n, places) => Math.floor(n * 0.9 * 10 ** places) / 10 ** places;
    const [trailLow, nearLow, oldLow] = [low("trail", "share"), low("nearer", "share"), low("reroute", "near")];
    console.log(`\nlowest ${trailLow.toFixed(4)}, ${nearLow.toFixed(4)} and ${oldLow}`);
    const limits = { trailShare: down(trailLow, 2), nearShare: down(nearLow, 2), oldLoads: down(oldLow, 0) };
    console.log(`limits ${JSON.stringify(limits)}`);
    return;
  }
  for (const line of table(results)) console.log(line);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main(process.argv.slice(2));
