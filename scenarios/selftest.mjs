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

let bad = 0;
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
