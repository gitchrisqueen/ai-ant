#!/usr/bin/env node
// What should the Arena measure: the end score, or the time to reach goals? The lines are in thesis/criteria.md,
// written before the first match. The result is thesis.md. Needs build/ant.wasm (./dev wasm).
//   node docs/research/thesis.mjs --out build/thesis/a.jsonl [--shard 1/2] [--minutes 9]   # play; goes on after a stop
//   node docs/research/thesis.mjs --report build/thesis/*.jsonl                             # the tables
//   node docs/research/thesis.mjs --report docs/research/thesis/matches.jsonl.gz            # the same, from saved data
// --final: the same two commands for the test on the reserved seeds. Do not run it before the owner has read the lines.
// Exit 3: time is up, run the same command again.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";

import { DECIDE_TICKS, STATS_NEEDED, nestRules, readEntry } from "../../arena/scoring/rules.mjs";
import { random } from "../../arena/scoring/trial.mjs";
import { newTrial, strategy } from "../../arena/strategies-pass.mjs";
import { loadEngine } from "../../scenarios/host.mjs";
import { LOOK, createRouteCount } from "../../web/arena-route.js";
import {
  NESTS, WORLDS, WORLD_HEIGHT, WORLD_KEYS, WORLD_TICKS, WORLD_WIDTH, routes, withEvents,
} from "../../web/arena-worlds.js";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const json = (path) => JSON.parse(readFileSync(here(path), "utf8"));
const range = (from, n) => Array.from({ length: n }, (_, i) => from + i);
export const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
export const middle = (xs) => {
  const s = [...xs].sort((a, b) => a - b), h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};

export const TARGET_SEEDS = range(985001, 4);
export const JUDGE_SEEDS = range(985005, 8);
export const FINAL_SEEDS = range(991001, 20);
export const SECONDS = WORLD_TICKS / 30;
const SECOND = 30;

// ---- the setups ----

/** A checked entry of either format, as the engine gets it. */
export function compile(entry) {
  if (entry.format !== 2) return { brain: entry.brain, genes: entry.genes, settings: entry.settings ?? {}, nest: [] };
  const read = readEntry(JSON.stringify(entry));
  if (!read.ok) throw new Error(read.errors.join("; "));
  return read;
}

function setups() {
  const found = json("strategies-meal-1.json").search;
  const folder = (path) => readdirSync(here(path)).filter((f) => f.endsWith(".json")).sort()
    .map((f) => [f.slice(0, -5), json(`${path}/${f}`)]);
  const fixed = found.fixed.winner.file, { body, start } = fixed;
  const one = (name, change, outside = start.outside) =>
    [name, { ...fixed, name, body: { ...body, ...change }, start: { outside } }];
  const rand = random(985000);
  const list = {
    strong: [...folder("strategy-answers"), ["best-fixed", fixed], ["best-rules", found.rules.winner.file]],
    shipped: folder("../../arena/entries"),
    example: folder("../../arena/scoring/examples"),
    random: range(1, 30).map((i) =>
      [`random-${i}`, strategy(newTrial(rand, i % 2 ? "rules" : "fixed"), `random-${i}`)]),
    "one number": [one("everyone-outside", {}, 1), one("nobody-outside", {}, 0), one("fastest", { speed: 1 }),
      one("widest-sight", { sense_distance: 1 }), one("no-sight", { sense_distance: 0 }),
      one("most-scent", { scent: 2 }),
      one("most-ants", { speed: 0.1, sense_distance: 0, scent: 0.2 })],
  };
  const strong = new Set(["cautious-keepers", "default-rules"]);
  return Object.entries(list).flatMap(([group, entries]) => entries.map(([name, entry]) =>
    ({ name, group: strong.has(name) ? "strong" : group, entry })));
}

// ---- one match ----

/** One colony alone on the left under rules 2. What it brought home and its adults are kept for each second. */
export function play(engine, setup, place, seed, ticks = WORLD_TICKS) {
  const own = compile(setup);
  const world = withEvents(engine, WORLDS.find((w) => w.id === place).events(seed)).create({ seed, width: WORLD_WIDTH,
    height: WORLD_HEIGHT, maxAnts: 5000, colonies: 2, brain0: own.brain, brain1: 0 });
  if (!world) throw new Error("the engine made no world");
  const set = (key, value) => {
    if (!world.set(0, Number(key), value)) throw new Error(`the engine refused key ${key} = ${value}`);
  };
  for (const [key, value] of Object.entries({ ...WORLD_KEYS, 23: 1, 24: 1, 25: 1 })) set(key, value);
  if (own.genes) world.setFounder(0, Float32Array.from(own.genes));
  for (const [key, value] of Object.entries(own.settings)) set(key, value);
  world.input(4, NESTS[1].x, NESTS[1].y, 60); // the right side is empty
  const decide = own.nest.length ? nestRules(own) : null;
  const route = place === "two-routes" ? createRouteCount(routes(seed)) : null;
  const st = new Float32Array(STATS_NEEDED), food = [], adults = [];
  let brought = 0;
  for (let tick = 0; tick < ticks; ) {
    if (decide && tick % DECIDE_TICKS === 0) {
      world.readStats(0, st);
      for (const [key, value] of decide(st, world.readWaiting(0))) set(key, value);
    }
    const to = tick - (tick % SECOND) + SECOND;
    while (tick < to) {
      tick = Number(world.step(route ? Math.min(LOOK, to - tick) : to - tick));
      route?.look(world, tick);
    }
    world.readStats(0, st);
    food.push(st[10] - brought);
    adults.push(st[1]);
    brought = st[10];
  }
  const out = { food, adults, end: { food: st[10], size: (st[21] * 16_777_216 + st[22]) / ticks,
    lives: st[7] ? st[20] / st[7] : 1 }, hash: String(world.hash()) };
  if (route) {
    for (const gap of ["near", "far"]) {
      out[gap] = new Array(ticks / SECOND).fill(0);
      for (const load of route.loads) if (load.gap === gap) out[gap][Math.ceil(load.tick / SECOND) - 1]++;
    }
  }
  world.free();
  return out;
}

// ---- times ----

/** Seconds from `from` until the counts add up to `target`, or all the time there is; and if it was reached. */
export function until(counts, target, from = 0) {
  let sum = 0;
  for (let i = from; i < counts.length; i++) {
    if ((sum += counts[i]) >= target) return { time: i + 1 - from, reached: true };
  }
  return { time: counts.length - from, reached: false };
}
/** The same for a level, such as adults alive. */
export function level(values, target) {
  const at = values.findIndex((v) => v >= target);
  return at < 0 ? { time: values.length, reached: false } : { time: at + 1, reached: true };
}
export const closes = (seed) => Math.ceil(routes(seed).closes / SECOND);
/** The second at which the second feast of a seed begins. */
export function secondFeast(seed) {
  const list = WORLDS.find((w) => w.id === "feast").events(seed);
  return Math.floor(list.find((e) => e.kind === "food" && e.amount === 60 && e.at > 0).at / SECOND);
}
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

/** The goals. `count` gives how much a match had after 60% of the goal's time, which sets the target. */
export const GOALS = {
  find: { place: "far-side", counts: (r) => r.food, target: 1 },
  haul: { place: "far-side", counts: (r) => r.food },
  gather: { place: "meadow", counts: (r) => r.food },
  grow: { place: "meadow", levels: (r) => r.adults },
  "new way": { place: "two-routes", counts: (r) => r.far, from: closes },
  "lean times": { place: "feast", counts: (r) => r.food },
  "second feast": { place: "feast", counts: (r) => r.food, from: secondFeast },
};
export const B = ["find", "haul", "gather", "grow", "new way", "lean times"];
const twoDigits = (x) => Number(x.toPrecision(2));

/** `get(name, place, seed)` gives a match. The default colony sets each target; see criteria.md. */
export function targets(get, seeds = TARGET_SEEDS, share = 0.6) {
  return Object.fromEntries(Object.entries(GOALS).map(([goal, g]) => {
    if (g.target) return [goal, g.target];
    return [goal, twoDigits(middle(seeds.map((seed) => {
      const r = get("default-rules", g.place, seed), from = g.from?.(seed) ?? 0;
      const at = from + Math.round(share * (SECONDS - from));
      return g.levels ? g.levels(r)[at - 1] : sum(g.counts(r).slice(from, at));
    })))];
  }));
}
// Chosen after the first report: the five clocks of the thesis. "Haul" is lower than in criteria.md, because a far heap
// never gave 920 loads, and so is "new way". "Find" is over in 4 seconds, so it is left out.
export const CLOCKS = { haul: 300, gather: 1100, grow: 210, "new way": 100, "lean times": 690 };
// The five strong setups that grew fastest and slowest on the seeds 985005 to 985012. The final test keeps these names.
export const FAST_GROWERS = ["best-rules", "sonnet-3", "best-fixed", "sonnet-4", "sonnet-2"];
export const SLOW_GROWERS = ["opus-2", "opus-1", "opus-3", "haiku-2", "default-rules"];
export function timeOf(goal, target, r, seed) {
  const g = GOALS[goal];
  return g.levels ? level(g.levels(r), target) : until(g.counts(r), target, g.from?.(seed) ?? 0);
}
/** Seconds from the closing until 30 seconds bring at least half of the 30 seconds before it. */
export function backAtRate(r, seed) {
  const at = closes(seed), before = sum(r.food.slice(at - 30, at));
  for (let end = at + 30; end <= r.food.length; end++) {
    if (sum(r.food.slice(end - 30, end)) >= before / 2) return end - at;
  }
  return r.food.length - at;
}
export const endScore = (r, base) =>
  1000 * Math.min(3, r.food / base.food) ** 0.4 * Math.min(3, r.size / base.size) ** 0.4 * r.lives ** 0.2;

// ---- comparing ----

const T95 = { 4: 3.182, 8: 2.365, 12: 2.201, 20: 2.093 }; // Student's t, two-sided 95%, by the number of seeds
/** The mean difference a - b, paired by seed, with its 95% range. */
export function difference(a, b) {
  const d = a.map((x, i) => x - b[i]), m = mean(d);
  const half = T95[d.length] * Math.sqrt(sum(d.map((x) => (x - m) ** 2)) / (d.length - 1) / d.length);
  return { mean: m, range: [m - half, m + half], clear: Math.abs(m) > half };
}
export function ranks(xs) {
  return xs.map((x) => 1 + xs.filter((y) => y < x).length + (xs.filter((y) => y === x).length - 1) / 2);
}
export function rankCorrelation(a, b) {
  const [x, y] = [ranks(a), ranks(b)], [mx, my] = [mean(x), mean(y)];
  const dot = (p, q, mp, mq) => sum(p.map((v, i) => (v - mp) * (q[i] - mq)));
  return dot(x, y, mx, my) / Math.sqrt(dot(x, x, mx, mx) * dot(y, y, my, my));
}
/** The share of pairs told apart. `rows` holds one list per setup, one value per seed. */
export function apart(rows) {
  let clear = 0, all = 0;
  rows.forEach((a, i) => rows.slice(0, i).forEach((b) => {
    all++;
    if (difference(a, b).clear) clear++;
  }));
  return clear / all;
}
/** Pairs that both measures tell apart, in opposite order. Higher is better in both. */
export function opposite(names, a, b) {
  const out = [];
  names.forEach((x, i) => names.slice(0, i).forEach((y, j) => {
    const [p, q] = [difference(a[i], a[j]), difference(b[i], b[j])];
    if (p.clear && q.clear && p.mean * q.mean < 0) out.push(q.mean > 0 ? [x, y] : [y, x]);
  }));
  return out;
}

// ---- playing and the report ----

export const keyOf = ({ name, place, seed }) => `${name}|${place}|${seed}`;
const inFinal = ({ name, group }) => group === "strong" || name === "everything-at-maximum";
/** The seeds that set the targets need the default colony only. */
export function jobs(list = setups(), final = false) {
  const all = (seeds, names) => seeds.flatMap((seed) => names.flatMap((name) =>
    WORLDS.map(({ id }) => ({ name, place: id, seed }))));
  if (final) return all(FINAL_SEEDS, list.filter(inFinal).map((s) => s.name));
  return [...all(TARGET_SEEDS, ["default-rules"]), ...all(JUDGE_SEEDS, list.map((s) => s.name))];
}
export function load(files) {
  const done = new Map();
  for (const file of files.filter((f) => existsSync(f))) {
    const bytes = readFileSync(file);
    for (const line of (file.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8").split("\n")) {
      let r;
      try { r = JSON.parse(line); } catch { continue; } // an empty or half-written last line
      const old = done.get(r.key);
      if (old && (old.hash !== r.hash || old.engine !== r.engine)) throw new Error(`${r.key}: two different results`);
      done.set(r.key, r);
    }
  }
  if (new Set([...done.values()].map((r) => r.engine)).size > 1) throw new Error("matches of more than one engine");
  return done;
}

const pad = (text, n) => String(text).padEnd(n);
const pct = (x) => `${(100 * x).toFixed(1)}%`;

export function report(done, list = setups(), say = console.log) {
  const get = (name, place, seed) => {
    const r = done.get(keyOf({ name, place, seed }));
    if (!r) throw new Error(`missing match ${keyOf({ name, place, seed })}`);
    return r;
  };
  const goal = targets(get), names = list.map((s) => s.name);
  const strong = list.flatMap((s, i) => (s.group === "strong" ? [i] : []));
  const chance = list.flatMap((s, i) => (s.group === "random" ? [i] : []));
  const values = (f) => names.map((name) => JUDGE_SEEDS.map((seed) => f(name, seed)));
  const time = (g) => (name, seed) => timeOf(g, goal[g], get(name, GOALS[g].place, seed), seed);
  const total = (goals) => values((name, seed) => -sum(goals.map((g) => time(g)(name, seed).time)));
  const share = (name, seed) => {
    const r = get(name, "two-routes", seed), at = closes(seed);
    const [near, far] = [r.near, r.far].map((x) => sum(x.slice(0, at)));
    return near + far ? near / (near + far) : 0;
  };
  const measures = {
    "A end score": values((name, seed) => mean(WORLDS.map(({ id }) =>
      endScore(get(name, id, seed).end, get("default-rules", id, seed).end)))),
    "A food only": values((name, seed) => mean(WORLDS.map(({ id }) =>
      get(name, id, seed).end.food / get("default-rules", id, seed).end.food))),
    "B time to goals": total(B),
    "C change only": total(["new way", "second feast"]),
    "D right choice": values(share),
    "back at the earlier rate": values((name, seed) => -backAtRate(get(name, "two-routes", seed), seed)),
    ...Object.fromEntries(Object.keys(GOALS).map((g) => [`goal: ${g}`, total([g])])),
  };
  const byMean = (rows) => rows.map(mean), pick = (rows, at) => at.map((i) => rows[i]);
  const a = measures["A end score"];
  const max = names.indexOf("everything-at-maximum"), base = names.indexOf("default-rules");
  const hours = sum([...done.values()].map((r) => r.cpu)) / 3600;
  say(`engine ${[...done.values()][0].engine}, ${done.size} matches, ${hours.toFixed(2)} CPU hours`);
  say(`targets: ${Object.entries(goal).map(([g, t]) => `${g} ${t}`).join(", ")}\n`);
  say(`${pad("measure", 27)}strong apart  random apart  rank corr. with A  maximum behind default  first of all`);
  for (const [name, rows] of Object.entries(measures)) {
    const order = byMean(rows);
    say(pad(name, 27) + pad(pct(apart(pick(rows, strong))), 14) + pad(pct(apart(pick(rows, chance))), 14)
      + pad(rankCorrelation(pick(byMean(a), strong), pick(order, strong)).toFixed(2), 19)
      + pad(`${rows[max].filter((x, i) => x < rows[base][i]).length} of ${JUDGE_SEEDS.length}`, 24)
      + names[order.indexOf(Math.max(...order))]);
  }
  say("\ngoal          reached, strong group  reached, all  middle time of the strong group");
  for (const g of Object.keys(GOALS)) {
    const all = names.map((name) => JUDGE_SEEDS.map((seed) => time(g)(name, seed)));
    const hit = (rows) => pct(mean(rows.flat().map((t) => Number(t.reached))));
    const half = middle(pick(all, strong).flat().map((t) => t.time));
    say(`${pad(g, 14)}${pad(hit(pick(all, strong)), 23)}${pad(hit(all), 14)}${half} s`);
  }
  say("\nrank correlation between goals, all setups");
  const alike = (g, h) => rankCorrelation(byMean(measures[`goal: ${g}`]), byMean(measures[`goal: ${h}`])).toFixed(2);
  B.forEach((g, i) => B.slice(0, i).forEach((h) => say(pad(`${h} / ${g}`, 27) + alike(g, h))));
  const strongNames = strong.map((i) => names[i]);
  for (const m of ["B time to goals", "C change only", "D right choice"]) {
    say(`\n${m}: strong pairs that A clearly puts the other way round (better here, better in A)`);
    for (const [x, y] of opposite(strongNames, pick(a, strong), pick(measures[m], strong))) say(`  ${x}, ${y}`);
  }
  say(`\n${pad("setup", 24)}${pad("group", 12)}${pad("A", 7)}${pad("B", 7)}${B.map((g) => pad(g, 12)).join("")}`);
  const b = byMean(measures["B time to goals"]);
  for (const i of names.map((_, i) => i).sort((x, y) => b[y] - b[x])) {
    say(pad(names[i], 24) + pad(list[i].group, 12) + pad(mean(a[i]).toFixed(0), 7) + pad((-b[i]).toFixed(0), 7)
      + B.map((g) => pad((-mean(measures[`goal: ${g}`][i])).toFixed(0), 12)).join(""));
  }
  return { goal, measures, names };
}

/** How much more time (in percent) the fast growers need than the slow ones, one value per seed. */
export function growersCost(time, seeds) {
  const of = (names, seed) => mean(names.map((name) => time(name, seed)));
  return seeds.map((seed) => 100 * (of(FAST_GROWERS, seed) / of(SLOW_GROWERS, seed) - 1));
}

/** Does a clock put the setups in the same order on every other seed as on the rest? 1 is the same order. */
export function steady(names, seeds, time) {
  const half = (odd) => names.map((name) =>
    mean(seeds.filter((_, i) => i % 2 === odd).map((seed) => time(name, seed))));
  return rankCorrelation(half(0), half(1));
}

/** The seven lines of thesis.md, "The test". Used on the tuning seeds first, then once on the reserved ones. */
export function lines(done, seeds, list = setups(), say = console.log) {
  const get = (name, place, seed) => {
    const r = done.get(keyOf({ name, place, seed }));
    if (!r) throw new Error(`missing match ${keyOf({ name, place, seed })}`);
    return r;
  };
  const strong = list.filter((s) => s.group === "strong").map((s) => s.name), goals = Object.keys(CLOCKS);
  const clock = (g) => (name, seed) => timeOf(g, CLOCKS[g], get(name, GOALS[g].place, seed), seed);
  const time = (g) => (name, seed) => clock(g)(name, seed).time;
  const average = (g, name) => mean(seeds.map((seed) => time(g)(name, seed)));
  const score = (name, seed) => mean(WORLDS.map(({ id }) =>
    endScore(get(name, id, seed).end, get("default-rules", id, seed).end)));
  const max = "everything-at-maximum", base = "default-rules";
  const places = Object.fromEntries(goals.map((g) => [g, ranks(strong.map((name) => average(g, name)))]));
  const scores = strong.map((name) => mean(seeds.map((seed) => score(name, seed))));
  const winner = scores.indexOf(Math.max(...scores));
  say(`five clocks, seeds ${seeds[0]} to ${seeds.at(-1)}. Place among the strong setups, and seconds`);
  for (const i of strong.map((_, i) => i).sort((x, y) => scores[y] - scores[x])) {
    say(pad(strong[i], 18) + pad(scores[i].toFixed(0), 6)
      + goals.map((g) => pad(`${g} ${places[g][i]} (${average(g, strong[i]).toFixed(0)})`, 22)).join(""));
  }
  say(pad(max, 24) + goals.map((g) => pad(`${g} (${average(g, max).toFixed(0)})`, 22)).join(""));
  const cost = Object.fromEntries(["haul", "lean times"].map((g) => {
    const by = growersCost(time(g), seeds);
    return [g, difference(by, by.map(() => 0))];
  }));
  const said = (d) => `${d.mean.toFixed(1)}% (${d.range.map((x) => x.toFixed(1)).join(" to ")})`;
  const firsts = Math.max(...strong.map((_, i) => goals.filter((g) => places[g][i] === 1).length));
  const slower = goals.filter((g) => places[g][winner] > strong.length / 2);
  const behind = goals.filter((g) => average(g, max) > average(g, base));
  const lost = seeds.filter((seed) => score(max, seed) < score(base, seed)).length;
  const told = apart(strong.map((name) => seeds.map((seed) => score(name, seed))));
  const reached = goals.map((g) =>
    mean(strong.flatMap((name) => seeds.map((seed) => Number(clock(g)(name, seed).reached)))));
  const order = goals.map((g) => steady(strong, seeds, time(g)));
  const out = [
    [Object.values(cost).every((d) => d.mean >= 5 && d.range[0] > 0),
      `fast growers need more time: haul ${said(cost.haul)}, lean times ${said(cost["lean times"])}`],
    [firsts <= 2, `most first places of one setup: ${firsts} of 5`],
    [slower.length >= 2, `${strong[winner]} has the best end score and is in the slower half in: ${slower.join(", ")}`],
    [behind.length >= 4 && lost >= 0.9 * seeds.length,
      `everything at maximum is slower than the default in ${behind.join(", ")}; lower score in ${lost} of `
        + `${seeds.length}`],
    [told >= 0.6, `the end score tells ${pct(told)} of the strong pairs apart`],
    [Math.min(...reached) >= 0.85, `goals reached: ${goals.map((g, i) => `${g} ${pct(reached[i])}`).join(", ")}`],
    [Math.min(...order) >= 0.7,
      `same order on both halves of the seeds: ${goals.map((g, i) => `${g} ${order[i].toFixed(2)}`).join(", ")}`],
  ];
  out.forEach(([pass, text], i) => say(`line ${i + 1} ${pass ? "pass" : "FAIL"}: ${text}`));
  return out.map(([pass]) => pass);
}

/** Each clock beside the count at the end of the same world: the share of strong pairs told apart. */
export function clockOrCount(done, list = setups(), say = console.log) {
  const strong = list.filter((s) => s.group === "strong").map((s) => s.name);
  const get = (name, place, seed) => done.get(keyOf({ name, place, seed }));
  const told = (f) => pct(apart(strong.map((name) => JUDGE_SEEDS.map((seed) => f(name, seed)))));
  say("\nclock       told apart by time  told apart by the count at the end");
  for (const [g, target] of Object.entries(CLOCKS)) {
    const r = (name, seed) => get(name, GOALS[g].place, seed);
    const count = (name, seed) => g === "grow" ? r(name, seed).end.size : sum(GOALS[g].counts(r(name, seed)));
    say(pad(g, 12) + pad(told((name, seed) => timeOf(g, target, r(name, seed), seed).time), 20) + told(count));
  }
  const times = (g) => strong.map((name) => mean(JUDGE_SEEDS.map((seed) =>
    timeOf(g, CLOCKS[g], get(name, GOALS[g].place, seed), seed).time)));
  say(`rank correlation of the grow clock with: ${Object.keys(CLOCKS).filter((g) => g !== "grow")
    .map((g) => `${g} ${rankCorrelation(times("grow"), times(g)).toFixed(2)}`).join(", ")}`);
  const size = (name, seed) => mean(WORLDS.map(({ id }) => get(name, id, seed).end.size
    / get("default-rules", id, seed).end.size));
  const ratios = (name, seed) => sum(Object.entries(CLOCKS).map(([g, t]) => {
    const one = (who) => timeOf(g, t, get(who, GOALS[g].place, seed), seed).time;
    return Math.log(one("default-rules") / one(name));
  }));
  say(`colony size alone tells ${told(size)} apart, the five clocks as one number (ratios) ${told(ratios)}\n`);
  // Is the end score helped by the choice of the strong group? The same question for setups nobody chose by score.
  const answers = strong.filter((name) => /-\d$/.test(name)), chance = list.filter((s) => s.group === "random");
  const groups = [strong, answers, chance.map((s) => s.name)];
  const score = (name, seed) => mean(WORLDS.map(({ id }) =>
    endScore(get(name, id, seed).end, get("default-rules", id, seed).end)));
  const time = (g) => (name, seed) => timeOf(g, CLOCKS[g], get(name, GOALS[g].place, seed), seed).time;
  const measures = [["end score", score], ...Object.keys(CLOCKS).map((g) => [g, time(g)]),
    ["five times added", (name, seed) => sum(Object.keys(CLOCKS).map((g) => time(g)(name, seed)))]];
  say("told apart in    14 strong  10 AI answers  30 random  same order on both halves of the seeds (strong)");
  for (const [name, f] of measures) {
    say(pad(name, 17) + groups.map((names, i) => pad(pct(apart(names.map((n) => JUDGE_SEEDS.map((seed) =>
      f(n, seed))))), [11, 15, 11][i])).join("") + steady(strong, JUDGE_SEEDS, f).toFixed(2));
  }
  say("");
}

async function main() {
  const text = { type: "string" };
  const { values: args, positionals } = parseArgs({ allowPositionals: true,
    options: { out: text, shard: text, minutes: text, report: { type: "boolean" }, final: { type: "boolean" } } });
  if (args.report) {
    const done = load(positionals);
    if (args.final) return void lines(done, FINAL_SEEDS);
    report(done);
    console.log("\n---- After the lines of criteria.md were judged: why, and the five clocks ----");
    clockOrCount(done);
    return void lines(done, JUDGE_SEEDS);
  }
  if (!args.out) throw new Error("--out <file> or --report <files>");
  const wasm = readFileSync(process.env.AI_ANT_WASM || here("../../build/ant.wasm"));
  const engine = createHash("sha256").update(wasm).digest("hex"), module = await loadEngine(wasm);
  const [i, n] = (args.shard ?? "1/1").split("/").map(Number);
  const list = setups(), entries = new Map(list.map((s) => [s.name, s.entry])), done = load([args.out]);
  mkdirSync(dirname(args.out), { recursive: true });
  const stop = args.minutes ? Date.now() + Number(args.minutes) * 60_000 : Infinity;
  const mine = jobs(list, args.final).filter((_, at) => at % n === i - 1);
  for (const job of mine) {
    if (done.has(keyOf(job))) continue;
    if (Date.now() > stop) {
      console.log(`time is up: ${done.size} of ${mine.length}`);
      process.exitCode = 3;
      return;
    }
    const before = process.cpuUsage();
    const result = play(module, entries.get(job.name), job.place, job.seed);
    const { user, system } = process.cpuUsage(before);
    const record = { key: keyOf(job), engine, cpu: Math.round((user + system) / 1e4) / 100, ...result };
    done.set(record.key, record);
    appendFileSync(args.out, `${JSON.stringify(record)}\n`);
  }
  console.log(`done: ${done.size} of ${mine.length}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
