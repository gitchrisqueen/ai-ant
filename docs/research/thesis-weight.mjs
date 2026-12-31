#!/usr/bin/env node
// How much the seven lines of thesis.md are worth, and what the test matches show beyond them. Written after the test,
// so thesis.mjs stays as it was frozen. Needs no engine. Prints thesis/weight-report.txt:
//   node docs/research/thesis-weight.mjs
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { WORLDS } from "../../web/arena-worlds.js";
import { CLOCKS, FINAL_SEEDS, GOALS, apart, difference, endScore, keyOf, load, mean, timeOf } from "./thesis.mjs";

const T10 = 2.262; // Student's t, two-sided 95%, 10 seeds
const pct = (x) => `${(100 * x).toFixed(1)}%`;
const one = (x) => x.toFixed(1);

/** Chances if all setups were equal and the tasks had nothing to do with each other. */
export function byChance(setups = 14, tasks = 5) {
  const choose = (n, k) => (k ? (choose(n, k - 1) * (n - k + 1)) / k : 1);
  const p = 1 / setups;
  let different = 1;
  for (let i = 0; i < tasks; i++) different *= (setups - i) / setups;
  // At most one setup can be first in three or more of five tasks, so the chances of the setups add up.
  let three = 0;
  for (let k = 3; k <= tasks; k++) three += setups * choose(tasks, k) * p ** k * (1 - p) ** (tasks - k);
  return { different, three, slower: 1 - (1 + tasks) / 2 ** tasks };
}

export function weight(say = console.log) {
  const done = load([fileURLToPath(new URL("thesis/final.jsonl.gz", import.meta.url))]);
  const all = [...new Set([...done.keys()].map((key) => key.split("|")[0]))];
  const names = all.filter((name) => name !== "everything-at-maximum"), goals = Object.keys(CLOCKS);
  const get = (name, place, seed) => done.get(keyOf({ name, place, seed }));
  const times = (g, name, seeds = FINAL_SEEDS) =>
    seeds.map((seed) => timeOf(g, CLOCKS[g], get(name, GOALS[g].place, seed), seed).time);

  const chance = byChance();
  say(`by chance: five different winners ${pct(chance.different)}, one setup first in 3 or more tasks `
    + `${pct(chance.three)}, one setup in the slower half in 2 or more tasks ${pct(chance.slower)}\n`);

  for (const g of goals) {
    const order = [...names].sort((a, b) => mean(times(g, a)) - mean(times(g, b)));
    const lead = order.filter((name) => !difference(times(g, name), times(g, order[0])).clear);
    const next = difference(times(g, order[1]), times(g, order[0]));
    say(`${g}: lowest mean ${order[0]} ${one(mean(times(g, order[0])))} s, next ${order[1]} +${one(next.mean)} s `
      + `(${next.range.map(one).join(" to ")}). Not told apart from the first: `
      + `${lead.slice(1).join(", ") || "nobody"}`);
  }

  // Picking a rival and testing it on the same seeds would flatter the rival. So it is picked on one half only.
  const half = (odd) => FINAL_SEEDS.filter((_, i) => i % 2 === odd);
  const beaten = (name, g, pick, test) => {
    const others = names.filter((n) => n !== name);
    const rival = others.sort((a, b) => mean(times(g, a, pick)) - mean(times(g, b, pick)))[0];
    const mine = times(g, name, test), d = times(g, rival, test).map((x, i) => mine[i] - x), m = mean(d);
    return m > T10 * Math.sqrt(d.reduce((a, x) => a + (x - m) ** 2, 0) / (d.length - 1) / d.length);
  };
  say("\ntasks in which a setup is clearly slower than a rival (picked on one half of the seeds, tested on the other)");
  let both = 0;
  for (const name of names) {
    const found = [0, 1].map((odd) => goals.filter((g) => beaten(name, g, half(odd), half(1 - odd))));
    if (found.every((list) => list.length)) both++;
    say(`${name}: ${found.map((list) => list.join(", ") || "none").join(" | ")}`);
  }
  say(`in both halves: ${both} of ${names.length} setups`);

  const score = (name, seed) => mean(WORLDS.map(({ id }) =>
    endScore(get(name, id, seed).end, get("default-rules", id, seed).end)));
  const told = (n) => pct(apart(names.map((name) => FINAL_SEEDS.slice(0, n).map((seed) => score(name, seed)))));
  say(`\nthe end score tells strong pairs apart: ${told(20)} on 20 seeds, ${told(8)} on the first 8`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) weight();
