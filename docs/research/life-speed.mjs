#!/usr/bin/env node
// Life span (key 47) by walking speed (key 48), each times today's. The pass lines are those of issue 183.
//   ./dev wasm
//   node docs/research/life-speed.mjs --seeds 1-20 --shard 0/8       # one of 8 processes; run it again after a stop
//   node docs/research/life-speed.mjs --seeds 1-20 --join            # the tables
// --module, --set, --minutes, --dir and --partial are as in match-length.mjs. --ticks <n> is the length of the
// variety games (default 7200, the league's). --alone plays and joins only the first kind of run.
// --pairs 1:1,3:0.75 takes only these pairs of life span and speed. 1:1 is today and must be among them.
//
// Two kinds of run. "alone": the default colony by itself for 10 minutes, once under the rules of the page (1) and once
// under those of the league (2). Every ant is followed, so that loads are counted for whole lives. "variety": each
// entry against default-rules in the league's worlds, on both sides.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { roundValue } from "../../web/arena-rounds.js";
import {
  NO_BROOD, entries, folder, keyList, oneEngine, openEngine, playGame, readLines, runShard, seedList, sideAt, withKeys, worldsFor,
} from "./match-length.mjs";

export const LIVES = [0.5, 1, 2, 3], SPEEDS = [0.75, 1, 1.25, 1.5];
const PAIRS = LIVES.flatMap((life) => SPEEDS.map((speed) => [life, speed]));
const TEN_MINUTES = 18000, MINUTE = 1800;
const LONGEST_LIFE = 4500; // ticks, at life span 1
const HOME = "default-rules";

/** The default colony alone. Loads are counted from each ant's state: a load that is carried and then is not. */
export function playAlone(engine, { rules, seed, keys }) {
  const from = process.cpuUsage(), maxAnts = 5000;
  const world = withKeys(engine, { ...keys, ...(rules === 2 ? { 23: 1, 24: 1, 25: 1 } : {}) })
    .create({ seed, width: 640, height: 400, maxAnts, colonies: 1, brain0: 0 });
  const ants = new Float32Array(maxAnts * 8), stats = new Float32Array(23);
  let live = new Map(), counted = 0;
  const lives = [], adults = [];
  for (let tick = 1; tick <= TEN_MINUTES; tick++) {
    world.step(1);
    const now = new Map(), n = world.readAnts(ants);
    for (let i = 0; i < n; i++) {
      const id = ants[i * 8 + 7], carries = ants[i * 8 + 3] === 1;
      const ant = live.get(id) ?? { born: tick, loads: 0, carries: false };
      if (ant.carries && !carries) { ant.loads++; counted++; }
      ant.carries = carries;
      now.set(id, ant);
    }
    // The first ants start with a part of their life behind them, so they are left out.
    for (const [id, ant] of live) if (!now.has(id) && ant.born > 1) lives.push([ant.born, tick, ant.loads]);
    live = now;
    if (tick % MINUTE === 0) adults.push(n);
  }
  world.readStats(0, stats);
  const hash = String(world.hash());
  world.free();
  // Only ants whose longest possible life fits in the run, or the long lives would be missing.
  const limit = TEN_MINUTES - LONGEST_LIFE * (keys[47] ?? 1);
  const whole = lives.filter(([born]) => born <= limit);
  const early = lives.filter(([born]) => born <= TEN_MINUTES - LONGEST_LIFE * Math.max(...LIVES));
  const sum = (list) => list.reduce((total, [, , loads]) => total + loads, 0);
  const used = process.cpuUsage(from);
  return { adults, alive: stats[1] + stats[2] + stats[3] + stats[4] > 0 ? 1 : 0, food: stats[10], counted, deaths: stats[7], old: stats[20],
    ants: whole.length, loads: sum(whole), earlyAnts: early.length, earlyLoads: sum(early),
    cpu: Math.round((used.user + used.system) / 1e4) / 100, hash };
}

/** Without names, only the runs of one colony. */
export function schedule(names, worlds, seeds, pairs = PAIRS) {
  const jobs = [];
  for (const seed of seeds) for (const [life, speed] of pairs) {
    for (const rules of [1, 2]) jobs.push({ key: ["alone", life, speed, rules, seed].join("|"), kind: "alone", life, speed, rules, seed });
    for (const name of names) for (const world of worlds) for (const [left, right] of [[name, HOME], [HOME, name]]) {
      jobs.push({ key: ["variety", life, speed, world, left, right, seed].join("|"), kind: "variety", life, speed, world, left, right, seed });
    }
  }
  return jobs;
}

const sum = (list) => list.reduce((total, x) => total + x, 0), mean = (list) => sum(list) / list.length;

/** One row for each life span and speed. `lines` must hold every run of `seeds`. */
export function analyse(lines, seeds, pairs = PAIRS) {
  oneEngine(lines);
  if (new Set(lines.filter((l) => l.kind === "variety").map((l) => l.ticks)).size > 1) throw new Error("variety games of different lengths");
  const variety = lines.filter((l) => l.kind === "variety");
  const names = [...new Set(variety.flatMap((l) => [l.left, l.right]))].filter((n) => n !== HOME).sort();
  const worlds = [...new Set(variety.map((l) => l.world))].sort();
  const byKey = new Map(lines.map((l) => [l.key, l]));
  for (const { key } of schedule(names, worlds, seeds, pairs)) if (!byKey.has(key)) throw new Error(`missing: ${key}`);
  /** The entry with the largest average lead over default-rules in one world. A lead counts to 20 times at most. */
  const best = (life, speed, world, some) => {
    const lead = (name) => mean(some.flatMap((seed) => [[name, HOME], [HOME, name]].map((sides, side) => {
      const line = byKey.get(["variety", life, speed, world, ...sides, seed].join("|"));
      const [mine, other] = [line.sides[side], line.sides[1 - side]].map((s) => roundValue(sideAt(s, s.food.length - 1)));
      const ratio = Math.log(mine / other);
      return Number.isNaN(ratio) ? 0 : Math.max(-Math.log(20), Math.min(Math.log(20), ratio));
    })));
    const value = new Map([[HOME, 0], ...names.map((name) => [name, lead(name)])]);
    return [...value.keys()].sort((a, b) => value.get(b) - value.get(a) || (a < b ? -1 : 1))[0];
  };
  const rows = pairs.map(([life, speed]) => {
    const alone = [1, 2].map((rules) => {
      const runs = seeds.map((seed) => byKey.get(["alone", life, speed, rules, seed].join("|")));
      const per = (loads, ants) => (sum(runs.map((r) => r[ants])) ? sum(runs.map((r) => r[loads])) / sum(runs.map((r) => r[ants])) : 0);
      const deaths = sum(runs.map((r) => r.deaths));
      return { rules, loads: per("loads", "ants"), early: per("earlyLoads", "earlyAnts"), alive: mean(runs.map((r) => r.alive)),
        old: deaths ? sum(runs.map((r) => r.old)) / deaths : null, adults: runs[0].adults.map((_, i) => mean(runs.map((r) => r.adults[i]))) };
    });
    const picks = worlds.map((world) => best(life, speed, world, seeds));
    const halves = seeds.length < 2 ? [] : [0, 1].map((h) => worlds.map((world) => best(life, speed, world, seeds.filter((_, i) => i % 2 === h))));
    const sides = variety.filter((l) => l.life === life && l.speed === speed).flatMap((l) => l.sides);
    const [deaths, old] = sides.length ? ["deaths", "old"].map((what) => mean(sides.map((s) => s[what].at(-1)))) : [null, null];
    return { life, speed, alone, picks, halves, variety: new Set(picks).size, deaths, old };
  });
  const today = rows.find((r) => r.life === 1 && r.speed === 1);
  for (const row of rows) {
    row.fails = [
      row.alone.some((a) => a.loads < 8) ? "loads" : "",
      row.alone.some((a) => a.alive < 16 / 20) ? "alive" : "",
      row.variety < today.variety ? "variety" : "",
    ].filter(Boolean);
  }
  return { worlds, rows };
}

export function report({ worlds, rows }, about) {
  const played = worlds.length > 0; // the variety games
  const pct = (x) => (x === null ? "-" : `${(100 * x).toFixed(0)}%`);
  const both = (row, f) => row.alone.map(f).join(" / ");
  return [about, "Where two numbers stand together, the first is under the page's rules and the second under the league's. Both must pass.", "",
    "| Life | Speed | Loads a life | ... ants born early | Alive after 10 min | Die of old age | Entries that are best somewhere | Fails |", "|---|---|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${[r.life, r.speed, both(r, (a) => a.loads.toFixed(1)), both(r, (a) => a.early.toFixed(1)), both(r, (a) => pct(a.alive)),
      both(r, (a) => pct(a.old)), played ? r.variety : "not played", r.fails.join(", ") || "passes"].join(" | ")} |`), "",
    ...(played ? [`| Life | Speed | Best in ${worlds.join(" | Best in ")} | The same with each half of the seeds | Deaths a side in a game | ... of old age |`,
      `|---|---|${worlds.map(() => "---|").join("")}---|---|---|`,
    ...rows.map((r) => `| ${[r.life, r.speed, ...r.picks, r.halves.map((h) => h.join(", ")).join(" / ") || "-", r.deaths.toFixed(0), r.old.toFixed(0)].join(" | ")} |`), ""] : []),
    `| Life | Speed | Rules | ${rows[0].alone[0].adults.map((_, i) => `Adults, minute ${i + 1}`).join(" | ")} |`, `|---|---|---|${rows[0].alone[0].adults.map(() => "---|").join("")}`,
    ...rows.flatMap((r) => r.alone.map((a) => `| ${[r.life, r.speed, a.rules, ...a.adults.map(Math.round)].join(" | ")} |`)), ""].join("\n");
}

async function main() {
  const { values: args } = parseArgs({ options: { seeds: { type: "string" }, shard: { type: "string" }, join: { type: "boolean" }, ticks: { type: "string" },
    partial: { type: "boolean" }, alone: { type: "boolean" }, pairs: { type: "string" }, minutes: { type: "string" }, set: { type: "string" }, module: { type: "string" }, dir: { type: "string" } } });
  let seeds = seedList(args.seeds);
  const pairs = args.pairs?.split(",").map((pair) => pair.split(":").map(Number)) ?? PAIRS;
  if (pairs.some(([life, speed]) => !LIVES.includes(life) || !SPEEDS.includes(speed)) || !pairs.some((pair) => pair.join() === "1,1")) {
    throw new Error("--pairs looks like 1:1,3:0.75, with 1:1 among them");
  }
  const ticks = Number(args.ticks ?? 7200);
  if (!Number.isInteger(ticks) || ticks < 900) throw new Error("--ticks is a whole number from 900");
  const keys = keyList(args.set), { engine, sha } = await openEngine(args.module);
  if (47 in keys || 48 in keys) throw new Error("this tool sets keys 47 and 48 itself");
  const dir = args.dir ?? `${folder("life-speed", sha, keys)}_${ticks}`;
  const all = entries(), worlds = await worldsFor(ticks);
  // The plan without brood is a trick to catch, not a plan to count.
  const names = args.alone ? [] : Object.keys(all).filter((n) => n !== NO_BROOD && n !== HOME).sort();
  const jobs = schedule(names, worlds.WORLDS.map((w) => w.id).sort(), seeds, pairs);
  if (!args.join) {
    const left = runShard({ dir, shard: args.shard, jobs, minutes: args.minutes, play: (job) => {
      const own = { ...keys, 47: job.life, 48: job.speed };
      return { ...job, engine: sha, keys, ...(job.kind === "alone" ? playAlone(engine, { ...job, keys: own })
        : { ticks, ...playGame(engine, worlds, [all[job.left], all[job.right]], { ...job, ticks, every: ticks, keys: own }) }) };
    } });
    if (left) process.exitCode = 3;
    return;
  }
  const lines = readLines(dir);
  const missing = jobs.filter((job) => !lines.has(job.key));
  if (missing.length && !args.partial) throw new Error(`${missing.length} of ${jobs.length} runs are missing`);
  const gaps = new Set(missing.map((job) => job.seed));
  seeds = seeds.filter((seed) => !gaps.has(seed));
  if (!seeds.length) throw new Error("no seed is complete");
  const wanted = new Set(jobs.map((job) => job.key));
  const used = [...lines.values()].filter((l) => seeds.includes(l.seed) && wanted.has(l.key));
  const about = args.alone ? `${used.length} runs of one colony.` : `Variety games of ${ticks} ticks.`;
  console.log(report(analyse(used, seeds, pairs), `Engine ${oneEngine(used)}. Seeds ${seeds.join(", ")}. ${about}`));
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) await main();
