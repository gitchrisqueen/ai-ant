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
  // beatsRandom is not listed: with 2 seeds it passed here by chance
  // (0.008 against 0.004), so only the 0.05 shift rejects "no selection".
  ["noSelection", "inherit-selection", ["shift"]],
  ["noBroodAfterRemoval", "shock", ["newBrood", "catchesUp"]],
  ["fullNest", "shock", ["controlUncapped"]],
  ["wildMutation", "inherit-genes", ["mutationBounded"]],
  ["stuckMutation", "inherit-genes", ["fromParents"]],
  ["alwaysRandomParents", "inherit-selection", /left the mean genes identical/],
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

// Result records that once passed without the behaviour their rule names.
// They go straight through finish(), so no engine is involved.
const genes = (first) => [first, 0, 0, 0, 0, 0, 0, 0];
const pair = (seed, gen, shift, selAlive = true, ctrlAlive = true) => ({
  seed, gen, dSel: genes(shift), dCtrl: genes(0), diff: genes(shift), selAlive, ctrlAlive,
});
const RECORDS = [
  // No ants before the food cut, so nothing could drop.
  ["emptyFoodCut", "survive", ["followsFood"], [
    { seed: 1, endAlive: 100, leftAdults: 0, leftBrood: 0, at8: 0, low: 0, end: 1, crumbs: 0 },
  ]],
  // The only real gene shift is in the seed that never reached generation 3.
  ["shiftFromYoungSeed", "inherit-selection", ["shift"], [
    pair(1, 2, 0.5), pair(2, 4, 0.001), pair(3, 4, 0.001), pair(4, 4, 0.001), pair(5, 4, 0.001),
  ]],
  // Each arm survives in 4 of 5 seeds, but both arms only in 3.
  ["unpairedSurvival", "inherit-selection", ["survive", "enoughSeeds"], [
    pair(1, 4, 0.06, false, true), pair(2, 4, 0.06, true, false),
    pair(3, 4, 0.06), pair(4, 4, 0.06), pair(5, 4, 0.06),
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
