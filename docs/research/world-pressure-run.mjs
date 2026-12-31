#!/usr/bin/env node
// The pilot of world-pressure.md: do the world's pressures change which plan does well, together more than alone?
//   ./dev wasm
//   node docs/research/world-pressure-run.mjs --smoke              # practice seed 900001, times each cell, no scores
//   node docs/research/world-pressure-run.mjs --minutes 8          # plays what is missing; exit 3: run it again
//   node docs/research/world-pressure-run.mjs --report             # reads the saved matches and writes the tables
// Exploratory. The measures and the lines were written before the first match: see "Plan" in world-pressure.md.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { checkEntry } from "../../arena/index.js";
import { DECIDE_TICKS, STATS_NEEDED, nestRules, readEntry } from "../../arena/scoring/rules.mjs";
import { random } from "../../arena/scoring/trial.mjs";
import { loadEngine } from "../../scenarios/host.mjs";
import { NESTS, WORLDS, WORLD_HEIGHT, WORLD_KEYS, WORLD_TICKS, WORLD_WIDTH, withEvents } from "../../web/arena-worlds.js";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const SEEDS = [910001, 910002, 910003, 910004], PLACES = ["meadow", "two-routes"];
const FEATURES = ["prices", "digging", "hunters", "rival", "cold"];
// none, each alone, all five, and all but one
const CELLS = { none: [], ...Object.fromEntries(FEATURES.map((f) => [`only ${f}`, [f]])), all: FEATURES,
  ...Object.fromEntries(FEATURES.map((f) => [`all but ${f}`, FEATURES.filter((x) => x !== f)])) };

// ---- setups ----
const read = (body, outside, nest = [], feed) => {
  const e = readEntry(JSON.stringify({ format: 2, name: "x", body, start: { outside }, nest }));
  if (!e.ok) throw new Error(e.errors.join("; "));
  return { genes: e.genes, settings: { ...e.settings, ...(feed === undefined ? {} : { 7: feed }) }, start: e.start, nest: e.nest };
};
const file = (path) => {
  const e = readEntry(readFileSync(here(path), "utf8"));
  if (!e.ok) throw new Error(e.errors.join("; "));
  return e;
};
const found = JSON.parse(readFileSync(here("strategies-meal-1.json"), "utf8")).search;
const base = found.fixed.winner.file, rules = found.rules.winner.file;
const max = checkEntry(readFileSync(here("../../arena/entries/everything-at-maximum.json"), "utf8")).entry;
const mixed = Object.fromEntries([0.15, 0.4, 0.7].flatMap((o) => [0.3, 0.6].map((s) =>
  [`outside ${o}, speed ${s}`, read({ ...base.body, speed: s }, o)])));
const EXTREME = {
  "everyone outside": read(base.body, 1),
  "fastest ants": read({ ...base.body, speed: 1 }, base.start.outside),
  "most scent": read({ ...base.body, scent: 2 }, base.start.outside),
  "most ants": read({ speed: 0.1, sense_distance: 0, scent: 0.2 }, base.start.outside, [], 1), // the cheapest body, all food to brood
  "all at maximum": { genes: max.genes, settings: max.settings },
};
const BALANCED = { "best fixed": read(base.body, base.start.outside), "rules removed": read(rules.body, rules.start.outside), ...mixed };
const CONDITIONAL = { "best rules": read(rules.body, rules.start.outside, rules.nest),
  ...Object.fromEntries(["hide-from-danger", "nurses-first", "trail-layers"].map((n) => [n, file(`../../arena/scoring/examples/${n}.json`)])) };
const SETUPS = { ...BALANCED, ...EXTREME, ...CONDITIONAL };

// ---- one match ----
function play(engine, setup, place, features, seed) {
  const on = (f) => features.includes(f);
  const world = withEvents(engine, WORLDS.find((w) => w.id === place).events(seed)).create({ seed, width: WORLD_WIDTH,
    height: WORLD_HEIGHT, maxAnts: 5000, colonies: 2, brain0: 0, brain1: 0 });
  if (!world) throw new Error("the engine made no world");
  const set = (colony, key, value) => {
    if (!world.set(colony, key, value)) throw new Error(`the engine refused key ${key} = ${value}`);
  };
  for (const [key, value] of Object.entries(WORLD_KEYS)) set(0, Number(key), value);
  if (on("prices")) for (const key of [23, 24, 25]) set(0, key, 1);
  if (on("digging")) for (const key of [21, 31, 32]) set(0, key, 1);
  const sides = [setup, on("rival") ? BALANCED["best fixed"] : null];
  sides.forEach((s, colony) => {
    if (!s) return;
    world.setFounder(colony, Float32Array.from(s.genes));
    for (const [key, value] of Object.entries(s.settings)) set(colony, Number(key), value);
  });
  if (!sides[1]) world.input(4, NESTS[1].x, NESTS[1].y, 60);
  const decide = sides.map((s) => (s?.nest?.length ? nestRules(s) : null));
  const dice = random(seed ^ 0x5b1de4), st = new Float32Array(STATS_NEEDED);
  let spiders = 0;
  for (let tick = 0; tick < WORLD_TICKS; tick += DECIDE_TICKS) {
    // Two cold spells of 40 s, at 60 s and at 160 s. The engine's own temperature is 0.65.
    if (on("cold") && (tick === 1800 || tick === 4800)) set(0, 4, 0.15);
    if (on("cold") && (tick === 3000 || tick === 6000)) set(0, 4, 0.65);
    // One spider near each nest at 20 s and every 40 s after it, in mirrored places drawn from the seed.
    if (on("hunters") && tick >= 600 && (tick - 600) % 1200 === 0) {
      for (let tries = 0; tries < 20; tries++) {
        const angle = dice() * 2 * Math.PI, far = 60 + dice() * 70;
        const x = NESTS[0].x + far * Math.cos(angle), y = NESTS[0].y + far * Math.sin(angle);
        if (!world.input(6, x, y, 1)) continue;
        spiders++;
        if (sides[1] && world.input(6, WORLD_WIDTH - x, y, 1)) spiders++;
        break;
      }
    }
    decide.forEach((d, colony) => {
      if (!d) return;
      world.readStats(colony, st);
      for (const [key, value] of d(st, world.readWaiting(colony))) set(colony, key, value);
    });
    world.step(DECIDE_TICKS);
  }
  world.readStats(0, st);
  const out = { food: st[10], size: (st[21] * 16_777_216 + st[22]) / WORLD_TICKS, lives: st[7] ? st[20] / st[7] : 1, end: st[1], spiders };
  world.readStats(1, st);
  if (!sides[1] && (st[1] !== 0 || st[10] !== 0)) throw new Error("the empty side is not empty");
  out.hash = String(world.hash());
  world.free();
  return out;
}

// ---- measures ----
const T95 = { 2: 4.303, 3: 3.182, 5: 2.571, 7: 2.365 };
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
function range(xs) {
  const m = mean(xs), half = T95[xs.length - 1] * Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) / xs.length);
  return { mean: m, low: m - half, high: m + half };
}
const points = (r) => `${(100 * r.mean).toFixed(1)} (${(100 * r.low).toFixed(1)} to ${(100 * r.high).toFixed(1)})`;

function report(done, seeds, sha) {
  const raw = (cell, name, place, seed) => {
    const r = done.get([cell, name, place, seed].join("|"));
    return r.food ** 0.4 * r.size ** 0.4 * r.lives ** 0.2;
  };
  const names = { balanced: Object.keys(BALANCED), extreme: Object.keys(EXTREME), rules: Object.keys(CONDITIONAL) };
  names.plain = [...names.balanced, ...names.extreme];
  const at = seeds.flatMap((seed) => PLACES.map((place) => ({ seed, place })));
  // Every score is a share of what "best fixed" gets in the same cell, place and seed.
  const share = (cell, name, p) => raw(cell, name, p.place, p.seed) / raw(cell, "best fixed", p.place, p.seed);
  // The best of a list, chosen on the other seeds, in both places together
  const pick = (cells, list, seed) => {
    const value = (n) => mean(cells.flatMap((c) => at.filter((p) => p.seed !== seed).map((p) => share(c, n, p))));
    return list.reduce((a, b) => (value(b) > value(a) ? b : a));
  };
  const bySeed = (f) => seeds.map((seed) => mean(PLACES.map((place) => f({ seed, place }))));
  const against = (cell, list, other, p) => 1 - share(cell, pick([cell], list, p.seed), p) / share(cell, pick([cell], other, p.seed), p);
  const cells = Object.keys(CELLS), rows = {};
  for (const cell of cells) {
    rows[cell] = {
      numbersLoss: range(bySeed((p) => against(cell, names.extreme, names.balanced, p))),
      rulesGain: range(bySeed((p) => -against(cell, names.rules, names.plain, p))),
      ruleItself: range(bySeed((p) => 1 - share(cell, "rules removed", p) / share(cell, "best rules", p))),
      ownPlanGain: range(bySeed((p) => 1 - share(cell, pick(cells, names.plain, p.seed), p) / share(cell, pick([cell], names.plain, p.seed), p))),
      picks: seeds.map((s) => pick([cell], names.plain, s)),
      shares: Object.fromEntries(Object.keys(SETUPS).map((n) => [n, mean(at.map((p) => share(cell, n, p)))])),
    };
  }
  const extra = (n, p) => share("all", n, p)
    - share("none", n, p) * FEATURES.reduce((x, f) => x * (share(`only ${f}`, n, p) / share("none", n, p)), 1);
  const interaction = Object.fromEntries(names.extreme.map((n) => [n, range(bySeed((p) => extra(n, p)))]));
  interaction.average = range(bySeed((p) => mean(names.extreme.map((n) => extra(n, p)))));
  const transfer = Object.fromEntries(cells.filter((c) => c !== "all").map((c) => [c, range(bySeed((p) =>
    1 - share("all", pick([c], names.plain, p.seed), p) / share("all", pick(["all"], names.plain, p.seed), p)))]));
  const ownPlan = range(bySeed((p) => mean(cells.map((c) =>
    1 - share(c, pick(cells, names.plain, p.seed), p) / share(c, pick([c], names.plain, p.seed), p)))));
  const alone = FEATURES.map((f) => rows[`only ${f}`].numbersLoss.mean);
  const lines = {
    A: rows.all.numbersLoss.mean >= 0.2 && rows.all.numbersLoss.mean >= Math.max(...alone) + 0.1,
    B: interaction.average.mean <= -0.1 && interaction.average.high < 0,
    C: transfer.none.mean >= 0.05 && transfer.none.low > 0 && transfer["only prices"].mean >= 0.05 && transfer["only prices"].low > 0,
    D: rows.all.rulesGain.mean >= 0.03 && rows.all.rulesGain.mean >= rows["only prices"].rulesGain.mean + 0.03,
  };
  const out = [`Engine ${sha}`, `Seeds ${seeds.join(", ")}. Places ${PLACES.join(", ")}. ${seeds.length * PLACES.length * cells.length * Object.keys(SETUPS).length} matches, ${([...done.values()].reduce((s, r) => s + r.cpu, 0) / 3600).toFixed(2)} CPU hours.`,
    "EXPLORATORY. Percent, 95% range over seeds in brackets.", "",
    "| World | 1. Numbers alone lose | 3. Rules gain | The rule itself | Own plan gains | 2. Plan from this world, played in 'all', loses |", "|---|---|---|---|---|---|",
    ...cells.map((c) => `| ${c} | ${points(rows[c].numbersLoss)} | ${points(rows[c].rulesGain)} | ${points(rows[c].ruleItself)} | ${points(rows[c].ownPlanGain)} | ${c === "all" ? "" : points(transfer[c])} |`), "",
    "| 4. Beyond the parts, in 'all' | points of 'best fixed' |", "|---|---|", ...Object.entries(interaction).map(([n, r]) => `| ${n} | ${points(r)} |`), "",
    `One plain plan for all worlds against one for each: ${points(ownPlan)}`, `Lines: ${JSON.stringify(lines)}`, "",
    `| Share of 'best fixed', % | ${cells.join(" | ")} |`, `|---|${cells.map(() => "---").join("|")}|`,
    ...Object.keys(SETUPS).map((n) => `| ${n} | ${cells.map((c) => (100 * rows[c].shares[n]).toFixed(0)).join(" | ")} |`), "",
    ...cells.map((c) => `Best plain plan in "${c}", chosen without seed ${seeds.join(" / ")}: ${rows[c].picks.join(" / ")}`), ""];
  return out.join("\n");
}

// ---- run ----
const { values: args } = parseArgs({ options: { smoke: { type: "boolean" }, report: { type: "boolean" }, minutes: { type: "string" },
  seeds: { type: "string" }, dir: { type: "string" } } });
const seeds = SEEDS.slice(0, Number(args.seeds ?? 3));
const wasm = readFileSync(process.env.AI_ANT_WASM || here("../../build/ant.wasm"));
const sha = createHash("sha256").update(wasm).digest("hex");
const dir = args.dir ?? "build/world-pressure", saved = `${dir}/${sha.slice(0, 12)}.jsonl`;
const cpuOf = (f) => {
  const before = process.cpuUsage(), out = f(), spent = process.cpuUsage(before);
  return { ...out, cpu: (spent.user + spent.system) / 1e6 };
};
if (args.smoke) {
  const engine = await loadEngine(wasm);
  for (const cell of ["none", "all"]) for (const place of PLACES) {
    const [a, b] = [0, 1].map(() => cpuOf(() => play(engine, SETUPS["best rules"], place, CELLS[cell], 900001)));
    console.log(cell, place, `${a.cpu.toFixed(1)} s`, `spiders ${a.spiders}`, a.hash === b.hash ? "repeats" : "DIFFERS");
  }
} else {
  mkdirSync(dir, { recursive: true });
  const done = new Map();
  if (existsSync(saved)) for (const line of readFileSync(saved, "utf8").split("\n")) {
    try { const r = JSON.parse(line); done.set(r.key, r); } catch { /* an empty or half-written last line */ }
  }
  const jobs = seeds.flatMap((seed) => Object.keys(CELLS).flatMap((cell) => PLACES.flatMap((place) =>
    Object.keys(SETUPS).map((name) => ({ key: [cell, name, place, seed].join("|"), cell, name, place, seed })))));
  const missing = jobs.filter((j) => !done.has(j.key));
  if (args.report) {
    if (missing.length) throw new Error(`${missing.length} matches are missing`);
    const text = report(done, seeds, sha);
    writeFileSync(here("world-pressure.txt"), text);
    writeFileSync(here("world-pressure.csv"), ["world,setup,place,seed,food,size,lives,ants_at_end,spiders,ant_hash", ...jobs.map((j) => {
      const r = done.get(j.key);
      return [j.cell, `"${j.name}"`, j.place, j.seed, r.food, r.size.toFixed(2), r.lives.toFixed(4), r.end, r.spiders, r.hash].join(",");
    }), ""].join("\n"));
    console.log(text);
  } else {
    const engine = await loadEngine(wasm), stop = Date.now() + Number(args.minutes ?? 8) * 60_000;
    let left = missing.length;
    for (const j of missing) {
      if (Date.now() > stop) break;
      const r = cpuOf(() => play(engine, SETUPS[j.name], j.place, CELLS[j.cell], j.seed));
      appendFileSync(saved, `${JSON.stringify({ key: j.key, ...r })}\n`);
      done.set(j.key, r);
      left--;
    }
    console.log(`${left} of ${jobs.length} matches left, ${([...done.values()].reduce((s, r) => s + r.cpu, 0) / 3600).toFixed(2)} CPU hours so far`);
    if (left) process.exitCode = 3;
  }
}
