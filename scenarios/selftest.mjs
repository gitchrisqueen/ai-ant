// Shows that each pass rule fails when its behaviour is absent.
// Usage: node scenarios/selftest.mjs path/to/ant.wasm [--jobs N] [--seeds 101,102]
//        [--only mutant,mutant] [--no-walls-wasm path]
// --no-walls-wasm is an engine without wall following (a653531), for reroute.

import { readFileSync } from "node:fs";

import { collect, runTasks } from "./pool.mjs";
import { ALL_SCENARIOS } from "./scenarios.mjs";

// [mutant, scenario, clauses that must be false]
const CASES = [
  ["frozenPopulation", "survive", ["diesWithoutFood", "followsFood"]],
  ["onlyDropsReturn", "survive", /no food appeared/],
  ["splitStepHash", "determinism", ["identical"]],
  ["noScent", "trail", ["concentration"]],
  ["noScent", "switch", ["scentShare", "scentTrips"]],
  ["noFoodAtB", "switch", ["tripsMove"]],
  ["ghostWalls", "reroute", ["noPassThrough", "wentRound", "drop"]],
  ["noBrood", "growth", ["fedGrows", "fedBirths"]],
  ["foodFromNowhere", "growth", ["accounting", "storeEmpties"]],
  ["noHunger", "growth", ["hungerKills"]],
  ["birthsNeverStop", "growth", ["birthsStop"]],
  ["nobodyDies", "growth", ["collapses"]],
  ["noBroodAfterRemoval", "shock", ["newBrood", "catchesUp"]],
  ["fullNest", "shock", ["controlUncapped"]],
  ["wildMutation", "inherit-genes", ["mutationBounded"]],
  ["stuckMutation", "inherit-genes", ["fromParents"]],
  ["stuckMutation", "queen", ["workersFromQueen"]],
  ["queenChanges", "queen", ["queenUnchanged"]],
  ["genesDrift", "queen", ["genesStill"]],
  ["noBrood", "queen", ["workersFromQueen", "lives"]],
  ["noCrossover", "queen", ["workersFromQueen"]],
  ["workersBreed", "queen", ["workersNeverBreed"]],
  ["badGene", "queen", /not a number/],
  ["badGene", "inherit-genes", /not a number/],
];

const argv = process.argv.slice(2);
const option = (name, fallback) => {
  const i = argv.indexOf(name);
  return i < 0 ? fallback : argv.splice(i, 2)[1];
};
const jobs = Number(option("--jobs", "1"));
const seeds = option("--seeds", "101,102").split(",").map(Number);
const only = option("--only", null)?.split(",");
const noWalls = option("--no-walls-wasm", null);
if (!argv[0]) {
  console.error("usage: node scenarios/selftest.mjs path/to/ant.wasm [options]");
  process.exit(2);
}

async function check(bytes, label, mutant, name, expected) {
  const scenario = ALL_SCENARIOS.find((s) => s.name === name);
  const tasks = seeds.map((seed) => ({ scenario: name, seed, quick: false, mutant }));
  const res = collect(scenario, await runTasks(bytes, tasks, jobs));
  let ok;
  let shown;
  if (expected instanceof RegExp) {
    ok = !res.pass && expected.test(res.error ?? "");
    shown = res.error ?? "no error";
  } else {
    ok = !res.error && expected.every((c) => res.clauses[c] === false);
    shown = res.error ?? expected.map((c) => `${c}=${res.clauses[c]}`).join(" ");
  }
  console.log(`${ok ? "OK " : "BAD"}  ${label.padEnd(20)} ${name.padEnd(17)} ${shown}`);
  console.log(`     ${res.summary}`);
  return ok;
}

const ONE_YOUNG = {
  sampled: 1000, born: 1, mixed: 1, stray: 0, generation: 0, queenChanged: 0, alive: 100, move: new Array(72).fill(0),
};

// Result records that once passed without the behaviour their rule names.
// They go straight through finish(), so no engine is involved.
const RECORDS = [
  // No ants before the food cut, so nothing could drop.
  ["emptyFoodCut", "survive", ["followsFood"], [
    { seed: 1, endAlive: 100, leftAdults: 0, leftBrood: 0, at8: 0, low: 0, end: 1, crumbs: 0 },
  ]],
  // One young ant in the whole run, and nothing else wrong.
  ["oneYoung", "queen", ["workersFromQueen"], [{ seed: 1, brains: { rules: ONE_YOUNG, network: ONE_YOUNG } }]],
  // The slider puts ants back out, ages do not differ and less food comes home.
  ["sliderOnly", "resting-ants", ["recoversOnlyWithKey", "outsideOlder", "noHarm"], [
    {
      seed: 1, refused: false,
      off: { born: 0, backAt: 1, best: 0.8 }, on: { born: 0, backAt: 1, best: 0.8 },
      offLaying: { backAt: 1 }, onLaying: { backAt: 1 },
      longOff: { delivered: 100, ageGap: 0 }, longOn: { delivered: 50, ageGap: 0 },
    },
  ]],
];

let bad = 0;
for (const [label, name, expected, records] of RECORDS) {
  if (only && !only.includes(label)) continue;
  const res = ALL_SCENARIOS.find((s) => s.name === name).finish(records);
  const ok = !res.pass && expected.every((c) => res.clauses[c] === false);
  if (!ok) bad++;
  console.log(`${ok ? "OK " : "BAD"}  ${label.padEnd(20)} ${name.padEnd(17)} ${expected.map((c) => `${c}=${res.clauses[c]}`).join(" ")}`);
}
const bytes = readFileSync(argv[0]);
for (const [mutant, name, expected] of CASES) {
  if (only && !only.includes(mutant)) continue;
  if (!(await check(bytes, mutant, mutant, name, expected))) bad++;
}
if (noWalls && (!only || only.includes("noWallFollowing"))) {
  const old = readFileSync(noWalls);
  if (!(await check(old, "noWallFollowing", undefined, "reroute", ["wentRound", "floorVsControl", "rebound"]))) bad++;
}
console.log(`\n${bad === 0 ? "every rule failed as expected" : `${bad} case(s) did not fail as expected`} (seeds ${seeds.join(",")})`);
process.exit(bad === 0 ? 0 : 1);
