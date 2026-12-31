#!/usr/bin/env node
// Can one ant learn a hidden rule of its world in one life? Two parts, both exploratory:
//   node docs/research/hidden-rule-model.mjs            # needs ./dev wasm for part 1; about a minute
// Part 1 counts, in the real engine, how many meals and pick-ups one ant has in its life: its possible lessons.
// Part 2 is a TOY outside the engine: no space, no spider, no brood. Two foods look different. One feeds, the other
// harms, and which is which differs between worlds. An ant is not told. Nothing here is a result about the engine.
//
// Written before the first run. 20 seeds, 240 s. "Swap" means that the foods change roles at 120 s.
//   1 useful:   learning on brings a net gain at least 10% above the best fixed plan over both kinds of world, in 16 of 20
//   2 turns:    after a swap, at least two thirds of the loads are the food that feeds, within 60 s, in 16 of 20
//   3 memory:   with every ant's memory wiped at 120 s and no swap, the share of good loads in the next 20 s is at least
//               10 points lower than without the wipe, in 16 of 20
//   4 control:  with learning off, 1, 2 and 3 all fail
// If 1 or 2 fails with learning on, one number per food is too little for a life this short.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { random } from "../../arena/scoring/trial.mjs";
import { loadEngine } from "../../scenarios/host.mjs";
import { WORLDS, withEvents } from "../../web/arena-worlds.js";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const middle = (xs) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)];
const lines = [], say = (s) => { lines.push(s); console.log(s); };

// ---- part 1: lessons in one life ----
async function lessons() {
  const engine = await loadEngine(readFileSync(here("../../build/ant.wasm")));
  for (const priced of [false, true]) {
    const meals = [], picks = [];
    for (const seed of [920001, 920002]) {
      const world = withEvents(engine, WORLDS[0].events(seed)).create({ seed, width: 640, height: 400, maxAnts: 5000, colonies: 1 });
      world.set(0, 2, 0);
      if (priced) for (const k of [23, 24, 25]) world.set(0, k, 1);
      const buf = new Float32Array(5000 * 8), seen = new Map();
      for (let t = 0; t < 7200; t++) {
        world.step(1);
        const n = world.readAnts(buf), now = new Set();
        for (let i = 0; i < n; i++) {
          const id = buf[i * 8 + 7], state = buf[i * 8 + 3], energy = buf[i * 8 + 6];
          now.add(id);
          const a = seen.get(id);
          // Only ants born after the start count, so a life is seen from its first tick
          if (!a) { seen.set(id, { born: t, state, energy, meals: 0, picks: 0 }); continue; }
          if (energy > a.energy + 0.02) a.meals++;
          if (state === 1 && a.state !== 1) a.picks++;
          a.state = state; a.energy = energy;
        }
        for (const [id, a] of seen) if (!now.has(id)) { if (a.born > 0) { meals.push(a.meals); picks.push(a.picks); } seen.delete(id); }
      }
      world.free();
    }
    say(`Engine, Meadow, ${priced ? "prices on (23, 24, 25 at 1)" : "prices off"}: ${meals.length} whole lives. Meals: middle ${middle(meals)}, mean ${mean(meals).toFixed(1)}. Loads picked up: middle ${middle(picks)}, mean ${mean(picks).toFixed(1)}`);
  }
}

// ---- part 2: the toy ----
const ANTS = 150, SECONDS = 240, TRIP = 20, REFUSE = 5, MEAL_EVERY = 24, HARM = -1; // numbers are ours
function toy(seed, { good = 0, rate = 0, take = [1, 1], swap = false, wipe = false }) {
  const rand = random(seed), store = [20, 20], out = []; // the store starts mixed
  const born = (age) => ({ like: [0, 0], left: rand() * TRIP, meal: rand() * MEAL_EVERY, dies: 90 + rand() * 60 - age });
  const ants = Array.from({ length: ANTS }, () => born(rand() * 90));
  for (let s = 0; s < SECONDS; s++) {
    if (s === 120 && swap) good = 1 - good;
    if (s === 120 && wipe) for (const a of ants) a.like = [0, 0];
    const loads = [0, 0];
    for (let i = 0; i < ants.length; i++) {
      const a = ants[i];
      if (--a.dies <= 0) { ants[i] = born(0); continue; }
      if (--a.left <= 0) {
        const kind = rand() < 0.5 ? 0 : 1;
        // An untaught ant takes nearly everything; a bad memory makes it refuse
        const p = take[kind] * Math.min(1, Math.max(0.05, 0.95 + a.like[kind]));
        if (rand() < p) { loads[kind]++; store[kind]++; a.left = TRIP; } else a.left = REFUSE;
      }
      if (--a.meal <= 0) {
        a.meal = MEAL_EVERY;
        const all = store[0] + store[1];
        if (all < 1) continue;
        const kind = rand() * all < store[0] ? 0 : 1;
        store[kind] = Math.max(0, store[kind] - 1);
        a.like[kind] += rate * ((kind === good ? 0 : HARM) - a.like[kind]);
      }
    }
    out.push({ good: loads[good], bad: loads[1 - good] });
  }
  return out;
}
const sum = (xs, k) => xs.reduce((a, x) => a + x[k], 0);
const net = (r) => sum(r, "good") + HARM * sum(r, "bad");
const share = (r) => sum(r, "good") / Math.max(1, sum(r, "good") + sum(r, "bad"));
function judge(rate) {
  const seeds = Array.from({ length: 20 }, (_, i) => 930001 + i);
  const both = (s, o) => mean([0, 1].map((good) => net(toy(s, { good, ...o })))); // both kinds of world
  const one = seeds.map((s) => [both(s, { rate }), Math.max(...[[1, 1], [1, 0], [0, 1]].map((take) => both(s, { take })))]);
  const useful = one.filter(([a, b]) => a > 0 && a >= b + 0.1 * Math.abs(b)).length;
  const speed = seeds.map((s) => {
    const r = toy(s, { rate, swap: true });
    for (let t = 140; t <= 240; t++) if (share(r.slice(t - 20, t)) >= 2 / 3) return t - 120;
    return Infinity;
  });
  const drop = seeds.map((s) => share(toy(s, { rate }).slice(120, 140)) - share(toy(s, { rate, wipe: true }).slice(120, 140)));
  const before = seeds.map((s) => share(toy(s, { rate }).slice(100, 120)));
  say(`Toy, memory step ${rate}: useful ${useful}/20 (net ${mean(one.map((x) => x[0])).toFixed(0)}, best fixed ${mean(one.map((x) => x[1])).toFixed(0)}); turns ${speed.filter((x) => x <= 60).length}/20 (middle ${middle(speed)} s); wipe felt ${drop.filter((x) => x >= 0.1).length}/20 (middle drop ${(100 * middle(drop)).toFixed(0)} points); good share before 120 s ${(100 * mean(before)).toFixed(0)}%`);
}
await lessons();
for (const rate of [0, 0.25, 0.5, 1]) judge(rate);
writeFileSync(here("hidden-rule-model.txt"), `EXPLORATORY\n${lines.join("\n")}\n`);
