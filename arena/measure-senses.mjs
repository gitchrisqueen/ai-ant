#!/usr/bin/env node
// The usual values of the four senses of a strategy, for web/strategy-rules.txt. Run after ./dev wasm:
//   node arena/measure-senses.mjs
// The three example strategies and the default colony play the four worlds, each alone and against the next one,
// on seeds that no search and no proof used. Each colony is read every 5 s, as its rules are, after the start.
// It prints the 5% and 95% values of each sense, computed as arena/scoring/rules.mjs computes it.
import { readFileSync } from "node:fs";

import { WORLDS } from "../web/arena-worlds.js";
import { createRound } from "../web/arena-rounds.js";
import * as arena from "./index.js";
import { loadArenaEngine } from "./loader.mjs";
import { DECIDE_TICKS, SENSES, STATS_NEEDED } from "./scoring/rules.mjs";

const SEEDS = [741001, 741002, 741003];
const example = (name) => readFileSync(new URL(`./scoring/examples/${name}.json`, import.meta.url), "utf8");
const colonies = [
  ...["nurses-first", "hide-from-danger", "trail-layers"].map((name) => arena.checkEntry(example(name)).entry),
  { format: 1, name: "default-rules", author: "ai-ant", brain: 0 },
];
const { module, sha256 } = await loadArenaEngine();
const values = Object.fromEntries(SENSES.map((name) => [name, []]));

function play(pair, world, seed) {
  // The round says which engine, entries and options a match of it needs, for an empty side too.
  const round = createRound(arena, module, pair, { seed, world, rules: 2 });
  round.cancel();
  const match = arena.createMatch(round.engine, ...round.entries, { ...round.spec, keepWorld: true });
  const seen = pair.map((entry) => (entry ? { delivered: 0, income: null, early: [] } : null));
  const stats = new Float32Array(STATS_NEEDED);
  for (let tick = 0, done = false; !done; tick += DECIDE_TICKS) {
    seen.forEach((own, colony) => {
      if (!own) return;
      match.world.readStats(colony, stats);
      const alive = stats[1];
      const now = alive > 0 ? ((stats[10] - own.delivered) / alive) * (60 / (DECIDE_TICKS / 30)) : 0;
      own.income = own.income === null ? now : 0.5 * own.income + 0.5 * now;
      own.delivered = stats[10];
      own.early = [...own.early, stats[7] - stats[20]].slice(-3);
      if (tick === 0 || alive === 0) return;
      values.hungry_larvae.push(stats[3] > 0 ? match.world.readWaiting(colony) / stats[3] : 0);
      values.store_per_ant.push(stats[5] / alive);
      values.income_per_ant.push(own.income);
      values.losses.push(((own.early.at(-1) - own.early[0]) / alive) * 100);
    });
    done = match.step(DECIDE_TICKS).done;
  }
  match.cancel();
}

for (const seed of SEEDS) {
  for (const world of WORLDS) {
    colonies.forEach((entry, i) => {
      play([entry, null], world, seed);
      play([entry, colonies[(i + 1) % colonies.length]], world, seed);
    });
  }
}
console.log(`engine ${sha256}, seeds ${SEEDS.join(" ")}, ${values.losses.length} readings`);
for (const [name, list] of Object.entries(values)) {
  list.sort((a, b) => a - b);
  const at = (share) => list[Math.round(share * (list.length - 1))].toFixed(2);
  console.log(`${name.padEnd(15)} 5% ${at(0.05)}  middle ${at(0.5)}  95% ${at(0.95)}  most ${at(1)}`);
}
