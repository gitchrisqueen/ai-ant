#!/usr/bin/env node
// Two harvests (issue 169): does a food that harms cost a fixed plan, and does learning from meals pay?
//   ./dev wasm
//   node docs/research/two-harvests-run.mjs --search --seeds 201-202 --out search.jsonl      # every plan
//   node docs/research/two-harvests-run.mjs --choose search.jsonl                            # prints LOCK, below
//   node docs/research/two-harvests-run.mjs --seeds 1-20 --shard 1/4 --out part1.jsonl       # one part of four
//   node docs/research/two-harvests-run.mjs --report part*.jsonl --seeds 1-20 --write        # two-harvests.txt
// Tuning used seeds 201 to 220. The test seeds are 1 to 20, and 21 to 40 for one second run after a miss.
// A shard holds every n-th match, so the parts can run at the same time on other machines. A match is fixed
// by its seed, so a run can be repeated, and a run that stopped goes on from what --out already holds.
// --minutes m stops in time (exit 3: run it again). --steps 1 plays step 1 alone.
// The pass lines below were written before the first match and were not moved.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { checkEntry } from "../../arena/index.js";
import { STATS_NEEDED, readEntry } from "../../arena/scoring/rules.mjs";
import { loadEngine } from "../../scenarios/host.mjs";
import { NESTS, WORLDS, WORLD_HEIGHT, WORLD_KEYS, WORLD_TICKS, WORLD_WIDTH } from "../../web/arena-worlds.js";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const HALF = WORLD_TICKS / 2, SECOND = 30;
const range = (from, n) => Array.from({ length: n }, (_, i) => from + i);

// ---- the plans: the shipped setups, and the one-number and balanced plans of world-pressure-run.mjs ----
const read = (body, outside, feed) => {
  const e = readEntry(JSON.stringify({ format: 2, name: "x", body, start: { outside }, nest: [] }));
  if (!e.ok) throw new Error(e.errors.join("; "));
  return { genes: e.genes, settings: { ...e.settings, ...(feed === undefined ? {} : { 7: feed }) } };
};
const shipped = (name) => checkEntry(readFileSync(here(`../../arena/entries/${name}.json`), "utf8")).entry;
const found = JSON.parse(readFileSync(here("strategies-meal-1.json"), "utf8")).search;
const base = found.fixed.winner.file, rules = found.rules.winner.file;
const max = shipped("everything-at-maximum");
const PLANS = {
  "default colony": {},
  ...Object.fromEntries(["cautious-keepers", "default-network", "everything-at-maximum", "fast-scouts",
    "trail-harvesters"]
    .map((n) => [n, shipped(n)])),
  "everyone outside": read(base.body, 1),
  "fastest ants": read({ ...base.body, speed: 1 }, base.start.outside),
  "most scent": read({ ...base.body, scent: 2 }, base.start.outside),
  "most ants": read({ speed: 0.1, sense_distance: 0, scent: 0.2 }, base.start.outside, 1),
  "all at maximum": { genes: max.genes, settings: max.settings },
  "best fixed": read(base.body, base.start.outside),
  "rules removed": read(rules.body, rules.start.outside),
  ...Object.fromEntries([0.15, 0.4, 0.7].flatMap((o) => [0.3, 0.6].map((s) =>
    [`outside ${o}, speed ${s}`, read({ ...base.body, speed: s }, o)]))),
};

// ---- the worlds, with a kind for every heap ----
// Pairs of heaps (one near each nest) take turns, so each nest has as many of each kind. The heaps of Far side
// take turns from top to bottom. The one big heap of Two routes is two halves, one above the other, so that
// both kinds are as near to both nests.
function events(id, seed) {
  const out = [];
  let n = 0;
  for (const e of WORLDS.find((w) => w.id === id).events(seed)) {
    if (e.kind !== "food") out.push(e);
    else if (e.amount === 8000) {
      for (const [kind, dy] of [[0, -42], [1, 42]]) out.push({ ...e, y: e.y + dy, amount: 4000, of: kind });
    } else {
      out.push({ ...e, of: id === "far-side" ? n % 2 : Math.floor(n / 2) % 2 });
      n++;
    }
  }
  return out;
}

// ---- one match ----
// harm: false is key 38 at 3. With harm, the kind that harms goes by the seed, so both take their turn.
function play(engine, job) {
  const { world: id, seed, plan, harm, learn = 0, swap = false, wipe = false } = job;
  const world = engine.create({ seed, width: WORLD_WIDTH, height: WORLD_HEIGHT, maxAnts: 5000, colonies: 2,
    brain0: PLANS[plan].brain ?? 0,
    brain1: 0 });
  if (!world) throw new Error("the engine made no world");
  const set = (colony, key, value) => {
    if (!world.set(colony, key, value)) throw new Error(`the engine refused key ${key} = ${value}`);
  };
  const mode = harm ? 1 + (seed % 2) : 3;
  for (const [key, value] of Object.entries(WORLD_KEYS)) set(0, Number(key), value);
  for (const key of [23, 24, 25]) set(0, key, 1);
  set(0, 38, mode);
  if (learn) set(0, 39, 1);
  const { genes, settings = {} } = PLANS[plan];
  if (genes) world.setFounder(0, Float32Array.from(genes));
  for (const [key, value] of Object.entries(settings)) set(0, Number(key), value);
  world.input(4, NESTS[1].x, NESTS[1].y, 60);

  const list = events(id, seed);
  const st = new Float32Array(STATS_NEEDED), hv = new Float32Array(9);
  // Loads picked up so far, good and harming, at every second of the second half
  const loads = [];
  let next = 0;
  for (let tick = 0; ; ) {
    if (tick === HALF) {
      if (swap) set(0, 38, 3 - mode);
      if (wipe && !world.input(9, 0, 0, 1)) throw new Error("the engine refused the wipe");
    }
    while (next < list.length && list[next].at === tick) {
      const e = list[next++];
      if (e.kind === "food") world.input(7 + e.of, e.x, e.y, e.amount);
      else world.input(e.kind === "wall" ? 2 : 3, e.x, e.y, e.radius);
    }
    if (tick >= HALF && (tick - HALF) % SECOND === 0) {
      world.readHarvest(0, hv);
      loads.push(hv[2], hv[3]);
    }
    if (tick === WORLD_TICKS) break;
    let to = next < list.length ? Math.min(WORLD_TICKS, list[next].at) : WORLD_TICKS;
    to = Math.min(to, tick < HALF ? HALF : tick + SECOND - ((tick - HALF) % SECOND));
    tick = Number(world.step(to - tick));
  }
  world.readStats(0, st);
  world.readHarvest(0, hv);
  const size = (st[21] * 16_777_216 + st[22]) / WORLD_TICKS;
  const out = { food: st[10], size, lives: st[7] ? st[20] / st[7] : 1, end: st[1],
    good: hv[2], bad: hv[3], meals: [hv[4], hv[5]], loads, hash: String(world.hash()) };
  world.free();
  return out;
}

// ---- which matches ----
const PLACES = WORLDS.map((w) => w.id);
const keyOf = (j) => [j.plan, j.world, j.seed, j.harm ? 1 : 0, j.learn ?? 0, j.swap ? 1 : 0, j.wipe ? 1 : 0].join("|");
const jobsFor = (seeds, list) => seeds.flatMap((seed) => PLACES.flatMap((world) =>
  list.map((j) => ({ ...j, world, seed }))));
const D = "default colony";
const searchJobs = (seeds) =>
  jobsFor(seeds, Object.keys(PLANS).flatMap((plan) => [{ plan, harm: true }, { plan, harm: false }]));
const STEP2 = [
  { plan: D, harm: true, learn: 1 }, { plan: D, harm: true, learn: 1, swap: true },
  { plan: D, harm: true, learn: 0, swap: true }, { plan: D, harm: true, learn: 1, wipe: true },
  { plan: D, harm: false, learn: 1 },
];
// The best fixed plan of the search with one harmful food and with neither, and what the default colony brought
// home and how large it was with neither: the reference of the score. Set from the search, before the test seeds.
const LOCK = {
  harm: "outside 0.4, speed 0.3",
  neutral: "best fixed",
  reference: {
    meadow: { food: 1974, size: 207.8 }, "far-side": { food: 1981, size: 161.7 },
    "two-routes": { food: 1131, size: 189.3 }, feast: { food: 1172.5, size: 181.9 },
  },
  seeds: [201, 202],
};

function fixedJobs(seeds, steps) {
  if (!LOCK) throw new Error("LOCK is not set: run --search and --choose first");
  const plans = [{ plan: LOCK.harm, harm: true }, { plan: LOCK.neutral, harm: false }, { plan: LOCK.harm, harm: false },
    { plan: D, harm: true }, { plan: D, harm: false }];
  const list = steps === 1 ? plans : [...plans, ...STEP2];
  return jobsFor(seeds, [...new Map(list.map((j) => [keyOf({ ...j, world: "", seed: 0 }), j])).values()]);
}

// ---- measures ----
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const share = (good, bad) => good / Math.max(1, good + bad);
/** The good share of the loads picked up between two seconds after half time. */
const between = (rs, from, to) =>
  share(...[0, 1].map((k) => rs.reduce((a, r) => a + r.loads[2 * to + k] - r.loads[2 * from + k], 0)));

function reader(done) {
  return (j) => {
    const r = done.get(keyOf(j));
    if (!r) throw new Error(`missing match ${keyOf(j)}`);
    return r;
  };
}

// docs/arena-scoring.md: one score a world, and the mean of the four worlds for a seed
function scorer(done, reference) {
  const get = reader(done);
  const score = (r, world) => 1000 * Math.min(3, r.food / reference[world].food) ** 0.4
    * Math.min(3, r.size / reference[world].size) ** 0.4 * r.lives ** 0.2;
  return (seed, j) => mean(PLACES.map((world) => score(get({ ...j, world, seed }), world)));
}

function choose(done, seeds) {
  const get = reader(done);
  const reference = Object.fromEntries(PLACES.map((world) => {
    const rs = seeds.map((seed) => get({ plan: D, world, seed, harm: false }));
    return [world, { food: +mean(rs.map((r) => r.food)).toFixed(1), size: +mean(rs.map((r) => r.size)).toFixed(1) }];
  }));
  const of = scorer(done, reference);
  const table = Object.keys(PLANS).map((plan) => ({ plan,
    harm: mean(seeds.map((s) => of(s, { plan, harm: true }))),
    neutral: mean(seeds.map((s) => of(s, { plan, harm: false }))) }));
  const best = (k) => table.reduce((a, b) => (b[k] > a[k] ? b : a)).plan;
  for (const r of table) console.log(`${r.plan}: one harms ${r.harm.toFixed(0)}, neither ${r.neutral.toFixed(0)}`);
  console.log(`const LOCK = ${JSON.stringify({ harm: best("harm"), neutral: best("neutral"), reference, seeds })};`);
}

function report(done, seeds, steps, sha) {
  const get = reader(done), of = scorer(done, LOCK.reference);
  const bh = LOCK.harm, bn = LOCK.neutral;
  const out = [`Engine ${sha}`,
    `Seeds ${seeds[0]} to ${seeds.at(-1)}. Worlds: ${PLACES.join(", ")}. Keys 23, 24, 25 at 1.`,
    `Best fixed plan, found on seeds ${LOCK.seeds.join(", ")}: with one harmful food "${bh}", `
      + `with neither "${bn}".`, ""];
  const table = (head, rows) => out.push(`| seed | ${head.join(" | ")} |`, `|---|${head.map(() => "---").join("|")}|`,
    ...seeds.map((s, i) => `| ${s} | ${rows(s, i).join(" | ")} |`), "");

  // Step 1
  const harm = seeds.map((s) => of(s, { plan: bh, harm: true }));
  const none = seeds.map((s) => of(s, { plan: bn, harm: false }));
  const same = seeds.map((s) => of(s, { plan: bh, harm: false }));
  const alive = seeds.map((s) => PLACES.filter((world) => get({ plan: D, world, seed: s, harm: true }).end > 0).length);
  const loss = 1 - mean(harm) / mean(none);
  const living = alive.filter((n) => n === PLACES.length).length;
  out.push("## Step 1", "",
    `Line 1, the best fixed plan loses at least 20%: ${(100 * loss).toFixed(1)}% `
      + `(${mean(harm).toFixed(0)} against ${mean(none).toFixed(0)}). `
      + `${loss >= 0.2 ? "PASS" : "MISS"}`,
    `The same plan ("${bh}") in both worlds: ${(100 * (1 - mean(harm) / mean(same))).toFixed(1)}% lower with harm.`,
    `Line 2, the default colony is alive at the end in at least 19 of 20 seeds (all four worlds): ${living}/${seeds.length}. `
      + `${living >= Math.ceil(0.95 * seeds.length) ? "PASS" : "MISS"}`, "");
  table(["best plan, one harms", "best plan, neither", "default alive, of 4 worlds"],
    (s, i) => [harm[i].toFixed(0), none[i].toFixed(0), alive[i]]);
  if (steps === 1) return out.join("\n");

  // Step 2
  const on = { plan: D, harm: true, learn: 1 }, off = { plan: D, harm: true };
  const world4 = (s, j) => PLACES.map((world) => get({ ...j, world, seed: s }));
  const rows = seeds.map((s) => {
    const a = of(s, on), b = of(s, off), c = of(s, { plan: bh, harm: true });
    // A window of 20 s that lies after the swap and ends within 60 s of it
    const back = (learn) => range(20, 41).find((t) =>
      between(world4(s, { plan: D, harm: true, learn, swap: true }), t - 20, t) >= 2 / 3);
    const kept = between(world4(s, on), 0, 20), wiped = between(world4(s, { ...on, wipe: true }), 0, 20);
    const pays = a >= 1.1 * b && a >= 1.1 * c, felt = kept - wiped >= 0.1;
    return { a, b, c, pays, turns: back(1), stays: back(0), kept, wiped, felt };
  });
  const n = (f) => rows.filter(f).length;
  const neutralOn = mean(seeds.map((s) => of(s, { plan: D, harm: false, learn: 1 })));
  const neutralOff = mean(seeds.map((s) => of(s, { plan: D, harm: false })));
  const neutral = neutralOn / neutralOff - 1;
  const line = (text, count) =>
    `${text}: ${count}/${seeds.length}. ${count >= Math.ceil(0.8 * seeds.length) ? "PASS" : "MISS"}`;
  out.push("## Step 2", "",
    line(`Line 1, learning scores at least 10% above learning off and above "${bh}" by as much`,
      n((r) => r.pays)),
    `Means: learning ${mean(rows.map((r) => r.a)).toFixed(0)}, off ${mean(rows.map((r) => r.b)).toFixed(0)}, `
      + `best fixed ${mean(rows.map((r) => r.c)).toFixed(0)}. Above off by 10%: ${n((r) => r.a >= 1.1 * r.b)}/${seeds.length}. `
      + `Above the best fixed plan at all: ${n((r) => r.a > r.c)}/${seeds.length}.`,
    line("Line 2, after the swap two thirds of the loads are good again within 60 s", n((r) => r.turns !== undefined)),
    `The colony without learning does so in ${n((r) => r.stays !== undefined)}/${seeds.length} (it must not do the same).`,
    line("Line 3, after the wipe the good share is 10 points or more lower in the next 20 s", n((r) => r.felt)),
    `Line 4, neither food harms: learning on against off ${(100 * neutral).toFixed(2)}%. `
      + `${Math.abs(neutral) <= 0.03 ? "PASS" : "MISS"}`, "");
  const head = ["learning", "off", "best fixed", "pays", "good again at s", "without learning", "good share kept",
    "wiped", "felt"];
  table(head, (s, i) => {
    const r = rows[i], pct = (x) => `${(100 * x).toFixed(0)}%`;
    return [r.a.toFixed(0), r.b.toFixed(0), r.c.toFixed(0), r.pays ? "yes" : "no", r.turns ?? "no", r.stays ?? "no",
      pct(r.kept), pct(r.wiped), r.felt ? "yes" : "no"];
  });
  return out.join("\n");
}

// ---- run ----
const { values: args, positionals: files } = parseArgs({ allowPositionals: true, options: { seeds: { type: "string" },
  shard: { type: "string", default: "1/1" }, out: { type: "string" }, steps: { type: "string", default: "2" },
  minutes: { type: "string" }, search: { type: "boolean" }, choose: { type: "boolean" }, report: { type: "boolean" },
  write: { type: "boolean" } } });
const seedsOf = (text) => text.split(",").flatMap((part) => {
  const [from, to = from] = part.split("-").map(Number);
  return range(from, to - from + 1);
});
const wasm = readFileSync(process.env.AI_ANT_WASM || here("../../build/ant.wasm"));
const sha = createHash("sha256").update(wasm).digest("hex");
const done = new Map();
// Matches of another engine are refused: parts built apart must be of one module.
const load = (path) => {
  for (const line of readFileSync(path, "utf8").split("\n")) {
    let r;
    try { r = JSON.parse(line); } catch { continue; } // an empty or half-written last line
    if (r.engine !== sha) throw new Error(`${path}: a match of engine ${r.engine}, this is ${sha}`);
    done.set(r.key, r);
  }
};

if (args.choose || args.report) {
  files.forEach(load);
  if (args.choose) {
    choose(done, args.seeds ? seedsOf(args.seeds) : [...new Set([...done.keys()].map((k) => Number(k.split("|")[2])))]);
  } else {
    const text = report(done, seedsOf(args.seeds ?? "1-20"), Number(args.steps), sha);
    if (args.write) writeFileSync(here("two-harvests.txt"), `${text}\n`);
    console.log(text);
  }
} else {
  if (!args.seeds || !args.out) throw new Error("--seeds and --out are needed");
  const [part, parts] = args.shard.split("/").map(Number);
  if (!(part >= 1 && part <= parts)) throw new Error("--shard is i/n with i from 1 to n");
  const seeds = seedsOf(args.seeds);
  const all = args.search ? searchJobs(seeds) : fixedJobs(seeds, Number(args.steps));
  const jobs = all.filter((_, i) => i % parts === part - 1);
  if (existsSync(args.out)) load(args.out);
  mkdirSync(dirname(args.out), { recursive: true });
  const engine = await loadEngine(wasm), stop = Date.now() + Number(args.minutes ?? Infinity) * 60_000;
  let left = 0;
  for (const j of jobs) {
    if (done.has(keyOf(j))) continue;
    if (Date.now() > stop) { left++; continue; }
    const r = { key: keyOf(j), engine: sha, ...play(engine, j) };
    appendFileSync(args.out, `${JSON.stringify(r)}\n`);
    done.set(r.key, r);
  }
  console.log(`shard ${args.shard}: ${jobs.length - left} of ${jobs.length} matches done`);
  if (left) process.exitCode = 3;
}
