#!/usr/bin/env node
// The pass test of issue 72, tests 1, 2, 3, 5 and 6 and "best per world". Run after ./dev wasm:
//   node arena/strategies-pass.mjs [--meal 0.25] [--dir build/strategies-pass] [--minutes 0] [--hours 4.5]
//     [--only fixed|rules] [--shard 0/1] [--out result.json]
// Every match is saved in --dir, so a stopped run goes on where it was. Exit 3: run the same command again.
// Exit 4: the CPU limit (--hours) is used up, and what was not reached is "not decided". Run it with a higher one.
// Each engine and each meal price needs its own --dir.
// Two processes can share one --dir: first --only fixed beside --only rules, then --shard 0/2 beside --shard 1/2.
// --meal is key 25. At 0.25 the key is not set at all, so an engine without it can run the test.
// With --only it searches and writes --out without the proof; then --meal may be 0.5 too (arena/bench).
//
// Plan and pass rules, written before the first run.
//
// Every match: keys 23 and 24 at 1, the four worlds of web/arena-worlds.js, 640 x 400, 7,200 ticks.
// Alone: the other side is emptied before the first step. A score is the formula of docs/arena-scoring.md, with the
// default colony alone on the left of the same world and seed as the reference, as the page does it.
// A setup's value on a seed is the mean of its scores in the four worlds.
//
// Search, the same for a fixed setup and for a strategy with rules:
//   300 random trials, then 4 times 50 changed copies of the best 20 so far, all on search seed 1.
//   The best 25 of the 500 also play search seeds 2 and 3. The best mean of three seeds is the winner.
//   A fixed trial sets speed, scent, sense_distance and outside. A strategy trial also has 1 to 4 rules.
//
// Proof, on 12 seeds that the search never saw, paired by seed, 95% range with Student's t:
//   1  the best strategy beats the best fixed setup by at least 3%, and the lower end of the range is above 0.
//   2  "everything at maximum" scores less than half of the default colony.
//   3  without its rules the strategy loses at least 3%. For speed, scent and sense_distance: change that one value
//      of the best strategy in steps of 20% of its range, on the three search seeds. The part counts if the best
//      step differs between two worlds.
//   5  the same seed and strategy give the same ant_hash twice. (Old hashes: tools/gate/defaults-check.mjs.)
//   6  in the two shared rounds of each world and seed, the strategy wins the pair in at least 60% of the 48 pairs.
//      The winner of a pair is the page's rule (web/arena-rounds.js); a draw is not a win.
//   Best per world: for each world, the finalist strategy with the best mean in that world in the search, against
//   the best single strategy in the same world.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { loadEngine } from "../scenarios/host.mjs";
import { tally } from "../web/arena-rounds.js";
import { NESTS, WORLDS, WORLD_HEIGHT, WORLD_KEYS, WORLD_TICKS, WORLD_WIDTH, withEvents } from "../web/arena-worlds.js";
import { checkEntry } from "./index.js";
import { BODY, DECIDE_TICKS, SENSES, STATS_NEEDED, nestRules, readEntry } from "./scoring/rules.mjs";
import { random } from "./scoring/trial.mjs";

export const SEARCH_SEEDS = [72001, 72002, 72003];
const proof = (first) => Array.from({ length: 12 }, (_, i) => first + i);
export const PROOF_SEEDS = { 0.25: proof(720101), 1: proof(720201) };
export const TRIALS = { random: 300, batches: 4, batch: 50, parents: 20, finalists: 25 };
const T95 = 2.201; // Student's t, 11 degrees of freedom, two-sided 95%
const SEARCH_RANDOM = { fixed: 7201, rules: 7202 };
// Thresholds of new rules: the usual values of each sense, from the rules text in issue 72.
const USUAL = { hungry_larvae: [0, 0.9], store_per_ant: [0.2, 6], income_per_ant: [0, 5], losses: [0, 10] };
const HOLDS = [0, 5, 10, 20, 30, 45, 60];
const IDS = WORLDS.map((w) => w.id);

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const round2 = (x) => Math.round(x * 100) / 100;

/** How much more `a` scores than `b`, in percent of `of` (b if not given), paired by seed. */
export function paired(a, b, of = b) {
  const d = a.map((x, i) => x - b[i]), m = mean(d), base = mean(of);
  const half = T95 * Math.sqrt(d.reduce((s, x) => s + (x - m) ** 2, 0) / (d.length - 1) / d.length);
  const bySeed = d.map((x, i) => (100 * x) / of[i]);
  return {
    percent: (100 * m) / base,
    range: [(100 * (m - half)) / base, (100 * (m + half)) / base],
    seeds: [Math.min(...bySeed), Math.max(...bySeed)],
  };
}

// ---- trials ----

const pick = (rand, list) => list[Math.floor(rand() * list.length)];
const between = (rand, lo, hi) => round2(lo + rand() * (hi - lo));
/** A normal draw, for changed copies. */
const normal = (rand) => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const nudge = (rand, x, lo, hi) => (rand() < 0.5 ? x : round2(Math.min(hi, Math.max(lo, x + 0.15 * (hi - lo) * normal(rand)))));

function newCondition(rand) {
  const sense = pick(rand, SENSES);
  return { sense, op: pick(rand, ["<", ">"]), limit: between(rand, ...USUAL[sense]) };
}
const newRule = (rand) => ({
  when: rand() < 0.75 ? [newCondition(rand)] : [newCondition(rand), newCondition(rand)],
  outside: between(rand, 0, 1),
  hold: pick(rand, HOLDS),
});

/** A trial: plain numbers and, for "rules", 1 to 4 rules. */
export function newTrial(rand, kind) {
  const t = { speed: between(rand, 0, 1), scent: between(rand, 0, 2), sense_distance: between(rand, 0, 1),
    outside: between(rand, 0, 1), rules: [] };
  if (kind === "rules") t.rules = Array.from({ length: 1 + Math.floor(rand() * 4) }, () => newRule(rand));
  return t;
}

export function changedTrial(rand, kind, from) {
  const t = structuredClone(from);
  for (const k of ["speed", "scent", "sense_distance"]) t[k] = nudge(rand, t[k], 0, BODY[k].max);
  t.outside = nudge(rand, t.outside, 0, 1);
  if (kind !== "rules") return t;
  for (const rule of t.rules) {
    rule.outside = nudge(rand, rule.outside, 0, 1);
    for (const c of rule.when) c.limit = nudge(rand, c.limit, ...USUAL[c.sense]);
    if (rand() < 0.15) rule.hold = pick(rand, HOLDS);
  }
  if (rand() < 0.15) t.rules[Math.floor(rand() * t.rules.length)] = newRule(rand);
  if (rand() < 0.1 && t.rules.length < 4) t.rules.splice(Math.floor(rand() * (t.rules.length + 1)), 0, newRule(rand));
  if (rand() < 0.1 && t.rules.length > 1) t.rules.splice(Math.floor(rand() * t.rules.length), 1);
  return t;
}

/** The trial as a strategy file. */
export const strategy = (t, name) => ({
  format: 2,
  name,
  body: { speed: t.speed, scent: t.scent, sense_distance: t.sense_distance },
  start: { outside: t.outside },
  nest: t.rules.map((r) => ({ if: r.when.map((c) => `${c.sense} ${c.op} ${c.limit}`), do: { outside: r.outside }, for: r.hold })),
});

function read(t, name = "trial") {
  const out = readEntry(JSON.stringify(strategy(t, name)));
  if (!out.ok) throw new Error(out.errors.join("; "));
  return { genes: out.genes, settings: out.settings, start: out.start, nest: out.nest };
}

// ---- matches ----

const DEFAULT = {}; // no genes and no settings: the engine's own colony

function play(engine, meal, [left, right], worldId, seed) {
  const world = withEvents(engine, WORLDS.find((w) => w.id === worldId).events(seed)).create({ seed, width: WORLD_WIDTH,
    height: WORLD_HEIGHT, maxAnts: 5000, colonies: 2, brain0: 0, brain1: 0 });
  if (!world) throw new Error("the engine made no world");
  const set = (colony, key, value) => {
    if (!world.set(colony, key, value)) throw new Error(`the engine refused key ${key} = ${value}`);
  };
  for (const [key, value] of Object.entries(WORLD_KEYS)) set(0, Number(key), value);
  set(0, 23, 1);
  set(0, 24, 1);
  if (meal !== 0.25) set(0, 25, meal);
  const sides = [left, right];
  sides.forEach((entry, colony) => {
    if (!entry) return;
    if (entry.genes) world.setFounder(colony, Float32Array.from(entry.genes));
    for (const [key, value] of Object.entries(entry.settings ?? {})) set(colony, Number(key), value);
  });
  // Key 8 is refused under key 23, so an empty side loses its ants instead, after the founders.
  sides.forEach((entry, colony) => entry || world.input(4, NESTS[colony].x, NESTS[colony].y, 60));
  const rules = sides.map((entry) => (entry?.nest?.length ? nestRules(entry) : null));
  const st = new Float32Array(STATS_NEEDED);
  for (let tick = 0; tick < WORLD_TICKS; tick += DECIDE_TICKS) {
    rules.forEach((decide, colony) => {
      if (!decide) return;
      world.readStats(colony, st);
      for (const [key, value] of decide(st, world.readWaiting(colony))) set(colony, key, value);
    });
    world.step(DECIDE_TICKS);
  }
  const out = sides.map((entry, colony) => {
    world.readStats(colony, st);
    if (!entry) {
      if (st[1] !== 0 || st[10] !== 0) throw new Error("the empty side is not empty");
      return null;
    }
    return { food: st[10], size: (st[21] * 16_777_216 + st[22]) / WORLD_TICKS, lives: st[7] ? st[20] / st[7] : 1 };
  });
  const hash = String(world.hash());
  world.free();
  return { sides: out, hash };
}

class Stop extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function store(dir, engine, meta, { deadline, seconds, shard }) {
  mkdirSync(dir, { recursive: true });
  const metaFile = join(dir, "meta.json"), want = JSON.stringify(meta);
  if (!existsSync(metaFile)) writeFileSync(metaFile, want);
  else if (readFileSync(metaFile, "utf8") !== want) throw new Error(`${dir} holds another engine or meal price: use another --dir or delete it`);
  const file = join(dir, `matches-${process.pid}-${Date.now()}.jsonl`), done = new Map();
  const load = () => {
    for (const name of readdirSync(dir).filter((f) => f.endsWith(".jsonl"))) {
      for (const line of readFileSync(join(dir, name), "utf8").split("\n")) {
        try {
          const r = JSON.parse(line);
          done.set(r.key, r);
        } catch { /* an empty or half-written last line */ }
      }
    }
  };
  const key = (job) => createHash("sha256").update(JSON.stringify(job)).digest("hex").slice(0, 24);
  const cpu = () => [...done.values()].reduce((s, r) => s + r.cpu, 0);
  load();
  return {
    cpu,
    size: () => done.size,
    /** Plays what is missing of `jobs` = [sides, world, seed, again?] and returns their results in order. */
    run(jobs) {
      load();
      const keys = jobs.map(key);
      let used = cpu();
      const mine = new Map();
      keys.forEach((k, i) => {
        if (!done.has(k) && parseInt(k.slice(0, 8), 16) % shard[1] === shard[0]) mine.set(k, jobs[i]);
      });
      for (const [k, [sides, worldId, seed]] of mine) {
        if (Date.now() > deadline) throw new Stop(3, "time is up for this part");
        if (used > seconds) throw new Stop(4, "the CPU limit is used up");
        const before = process.cpuUsage();
        const result = play(engine, meta.meal, sides, worldId, seed);
        const spent = process.cpuUsage(before);
        const record = { key: k, cpu: (spent.user + spent.system) / 1e6, world: worldId, seed, ...result };
        used += record.cpu;
        done.set(k, record);
        appendFileSync(file, `${JSON.stringify(record)}\n`);
      }
      load();
      if (keys.some((k) => !done.has(k))) throw new Stop(3, "the other process is not done with this step");
      return keys.map((k) => done.get(k));
    },
  };
}

// ---- search and proof ----

const score = (side, base) =>
  1000 * Math.min(3, side.food / base.food) ** 0.4 * Math.min(3, side.size / base.size) ** 0.4 * side.lives ** 0.2;

/** scores[entry][seed][world] of entries alone, against the default colony of the same world and seed. */
function alone(matches, entries, seeds, worlds = IDS) {
  const places = seeds.flatMap((seed) => worlds.map((w) => [seed, w]));
  const base = matches.run(places.map(([seed, w]) => [[DEFAULT, null], w, seed]));
  if (base.some((r) => !r.sides[0].food || !r.sides[0].size)) throw new Error("the default colony brought nothing home");
  const out = matches.run(entries.flatMap((e) => places.map(([seed, w]) => [[e, null], w, seed])));
  return entries.map((_, i) =>
    seeds.map((_, s) =>
      worlds.map((_, w) => {
        const at = s * worlds.length + w;
        return score(out[i * places.length + at].sides[0], base[at].sides[0]);
      })));
}
const bySeed = (scores) => scores.map(mean);

function search(matches, kind) {
  const rand = random(SEARCH_RANDOM[kind]), [first, ...more] = SEARCH_SEEDS;
  const trials = [], value = [];
  const add = (list) => {
    const scores = alone(matches, list.map((t) => read(t)), [first]);
    trials.push(...list);
    value.push(...scores.map((s) => mean(s[0])));
  };
  const best = (n) => value.map((_, i) => i).sort((a, b) => value[b] - value[a] || a - b).slice(0, n);
  add(Array.from({ length: TRIALS.random }, () => newTrial(rand, kind)));
  for (let b = 0; b < TRIALS.batches; b++) {
    const parents = best(TRIALS.parents).map((i) => trials[i]);
    add(Array.from({ length: TRIALS.batch }, () => changedTrial(rand, kind, pick(rand, parents))));
  }
  const top = best(TRIALS.finalists);
  const entries = top.map((i) => read(trials[i]));
  const later = alone(matches, entries, more);
  const one = alone(matches, entries, [first]);
  const finalists = top.map((i, n) => {
    const scores = [...one[n], ...later[n]];
    return { trial: i, t: trials[i], value: mean(bySeed(scores)), worlds: IDS.map((_, w) => mean(scores.map((s) => s[w]))) };
  });
  const winner = finalists.reduce((a, b) => (b.value > a.value ? b : a));
  const perWorld = IDS.map((_, w) => finalists.reduce((a, b) => (b.worlds[w] > a.worlds[w] ? b : a)));
  return { trials: trials.length, winner, perWorld, finalists };
}

function prove(matches, seeds, found, maximum, report) {
  const t = found.rules.winner.t;
  const best = read(t), fixed = read(found.fixed.winner.t);
  const tests = report.tests;

  const [s, f] = alone(matches, [best, fixed], seeds);
  const one = paired(bySeed(s), bySeed(f));
  tests[1] = {
    pass: one.percent >= 3 && one.range[0] > 0, gain: one, strategy: bySeed(s), fixed: bySeed(f),
    worlds: IDS.map((id, w) => ({ id, ...paired(s.map((x) => x[w]), f.map((x) => x[w])) })),
  };
  report.save();

  const [d, m] = alone(matches, [DEFAULT, maximum], seeds).map(bySeed);
  tests[2] = { pass: mean(m) < 0.5 * mean(d), maximum: mean(m), default: mean(d), bySeed: { maximum: m, default: d } };
  report.save();

  const [bare] = alone(matches, [read({ ...t, rules: [] })], seeds).map(bySeed);
  const loss = paired(bySeed(s), bare, bySeed(s));
  tests[3] = { rules: { pass: loss.percent >= 3, loss, without: bare } };
  report.save();

  const perWorld = IDS.map((id, w) => {
    const [own] = alone(matches, [read(found.rules.perWorld[w].t)], seeds, [id]);
    const values = own.map((x) => x[0]);
    return { id, trial: found.rules.perWorld[w].trial, values, single: s.map((x) => x[w]),
      gain: paired(values, s.map((x) => x[w])) };
  });
  const all = paired(seeds.map((_, i) => mean(perWorld.map((p) => p.values[i]))), bySeed(s));
  report.perWorld = { worlds: perWorld, average: all };
  report.save();

  const pairs = [];
  for (const seed of seeds) {
    for (const id of IDS) {
      const [a, b] = matches.run([[[best, fixed], id, seed], [[fixed, best], id, seed]]);
      const { lead } = tally([a, b, a, a], a);
      pairs.push({ seed, world: id, side: lead.side, by: lead.by });
    }
  }
  const count = (side) => pairs.filter((p) => p.side === side).length;
  tests[6] = { pass: count("a") >= 0.6 * pairs.length, strategy: count("a"), fixed: count("b"), draws: count(null), pairs };
  report.save();

  const parts = {};
  for (const name of ["speed", "scent", "sense_distance"]) {
    const values = [0, 0.2, 0.4, 0.6, 0.8, 1].map((x) => round2(x * BODY[name].max));
    const scores = alone(matches, values.map((v) => read({ ...t, [name]: v })), SEARCH_SEEDS);
    const table = IDS.map((_, w) => scores.map((entry) => mean(entry.map((x) => x[w]))));
    const bestStep = table.map((row) => values[row.indexOf(Math.max(...row))]);
    parts[name] = { pass: new Set(bestStep).size > 1, values, best: bestStep, scores: table };
  }
  tests[3].parts = parts;
  tests[3].pass = tests[3].rules.pass && Object.values(parts).every((p) => p.pass);
  report.save();

  const jobs = [best, fixed].flatMap((e) => IDS.map((id) => [[e, null], id, seeds[0]]));
  const first = matches.run(jobs), second = matches.run(jobs.map((job) => [...job, "again"]));
  tests[5] = { pass: first.every((r, i) => r.hash === second[i].hash), hashes: first.map((r, i) => [r.hash, second[i].hash]) };
  report.save();
}

async function main() {
  const option = { type: "string" };
  const { values: args } = parseArgs({
    options: { meal: option, dir: option, minutes: option, hours: option, out: option, only: option, shard: option },
  });
  const meal = Number(args.meal ?? 0.25);
  const seeds = PROOF_SEEDS[meal];
  if (!seeds && !(meal === 0.5 && args.only)) throw new Error("--meal is 0.25 or 1, or 0.5 with --only");
  const dir = args.dir ?? "build/strategies-pass";
  const shard = (args.shard ?? "0/1").split("/").map(Number);
  const wasm = readFileSync(process.env.AI_ANT_WASM || fileURLToPath(new URL("../build/ant.wasm", import.meta.url)));
  const sha = createHash("sha256").update(wasm).digest("hex");
  const minutes = Number(args.minutes ?? 0);
  const matches = store(dir, await loadEngine(wasm), { engineSha256: sha, meal }, {
    deadline: minutes ? Date.now() + minutes * 60_000 : Infinity, seconds: Number(args.hours ?? 4.5) * 3600, shard,
  });
  const out = args.out ?? join(dir, "result.json");
  const result = { engineSha256: sha, meal, searchSeeds: SEARCH_SEEDS, proofSeeds: seeds, ticks: WORLD_TICKS, worlds: IDS,
    trials: TRIALS, search: {}, tests: {} };
  const save = () => {
    result.matches = matches.size();
    result.cpuHours = matches.cpu() / 3600;
    writeFileSync(out, `${JSON.stringify(result, null, 1)}\n`);
  };
  Object.defineProperty(result, "save", { value: save });
  const entry = checkEntry(readFileSync(new URL("./entries/everything-at-maximum.json", import.meta.url), "utf8")).entry;
  try {
    for (const kind of args.only ? [args.only] : ["fixed", "rules"]) {
      const found = search(matches, kind);
      const file = (t) => strategy(t, `best-${kind}`);
      result.search[kind] = {
        trials: found.trials,
        winner: { ...found.winner, file: file(found.winner.t) },
        perWorld: found.perWorld.map((x) => ({ ...x, file: file(x.t) })),
        finalists: found.finalists,
      };
      console.log(`${kind}: winner is trial ${found.winner.trial}, ${found.winner.value.toFixed(0)} points`);
    }
    if (args.only) return save();
    prove(matches, seeds, result.search, { genes: entry.genes, settings: entry.settings }, result);
    save();
    console.log(`done: ${out}`);
  } catch (err) {
    if (!(err instanceof Stop)) throw err;
    if (!args.only) save();
    console.log(`${err.message}. ${matches.size()} matches, ${(matches.cpu() / 3600).toFixed(2)} CPU hours so far`);
    process.exitCode = err.code;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
