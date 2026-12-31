#!/usr/bin/env node
// The bundle test (issue 170): with all features of the world on, is it hard to win with high numbers alone?
// The plan, with every pass line in plain words, is bundle-plan.md. It was written before the first match.
//   ./dev wasm
//   node docs/research/bundle-run.mjs --search --shard 1/16 --out build/bundle/search-1.jsonl   # tuning seeds
//   node docs/research/bundle-run.mjs --choose build/bundle/search-*.jsonl --write              # bundle-lock.json
//   node docs/research/bundle-run.mjs --shard 1/16 --out build/bundle/test-1.jsonl              # test seeds
//   node docs/research/bundle-run.mjs --report build/bundle/test-*.jsonl --write                # bundle.txt
// A shard holds every n-th match, so the parts can run at the same time, anywhere. A match is fixed by its seed,
// and a run that stopped goes on from what --out already holds. --minutes m stops in time (exit 3: run it again).
// --seeds 1,2 or 1-2 takes fewer seeds. --ticks n plays short matches, to try the script; --choose and --report
// refuse them.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { checkEntry } from "../../arena/index.js";
import { STATS_NEEDED, readEntry } from "../../arena/scoring/rules.mjs";
import { loadEngine } from "../../scenarios/host.mjs";
import { WORLDS, WORLD_HEIGHT, WORLD_KEYS, WORLD_TICKS, WORLD_WIDTH } from "../../web/arena-worlds.js";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const range = (from, n) => Array.from({ length: n }, (_, i) => from + i);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

export const TUNING = range(960001, 8);
export const TEST = range(970001, 20);
export const PLACES = WORLDS.map((w) => w.id);

// ---- the features and the arms ----
// The harmful food is key 38 at 1 or 2, by the seed. Without it the key is 3: two kinds of food, neither harms.
// The beetle is an input, in play().
const KEYS = {
  prices: { 23: 1, 24: 1, 25: 1 },
  digging: { 21: 1, 31: 1, 32: 1 },
  "harmful food": {},
  hunger: { 37: 1 },
  spiders: { 34: 100, 35: 20, 36: 20 },
  war: { 40: 1 },
  beetle: {},
};
export const FEATURES = Object.keys(KEYS);
const PAIRED = FEATURES.filter((f) => f !== "hunger");
export const ARMS = {
  all: FEATURES,
  ...Object.fromEntries(FEATURES.map((f) => [`all but ${f}`, FEATURES.filter((x) => x !== f)])),
  none: [],
  ...Object.fromEntries(FEATURES.map((f) => [`only ${f}`, [f]])),
  ...Object.fromEntries(PAIRED.map((f) => [`hunger and ${f}`, ["hunger", f]])),
};

// ---- the plans: those of world-pressure-run.mjs, "no brood", "widest sight" and the default colony ----
export const read = (body, outside, feed) => {
  const e = readEntry(JSON.stringify({ format: 2, name: "x", body, start: { outside }, nest: [] }));
  if (!e.ok) throw new Error(e.errors.join("; "));
  return { genes: e.genes, settings: { ...e.settings, ...(feed === undefined ? {} : { 7: feed }) } };
};
const found = JSON.parse(readFileSync(here("strategies-meal-1.json"), "utf8")).search;
export const base = found.fixed.winner.file;
const rules = found.rules.winner.file;
const max = checkEntry(readFileSync(here("../../arena/entries/everything-at-maximum.json"), "utf8")).entry;
export const DEFAULT = "default colony";
export const SIMPLE = {
  "everyone outside": read(base.body, 1),
  "fastest ants": read({ ...base.body, speed: 1 }, base.start.outside),
  "widest sight": read({ ...base.body, sense_distance: 1 }, base.start.outside),
  "most scent": read({ ...base.body, scent: 2 }, base.start.outside),
  "most ants": read({ speed: 0.1, sense_distance: 0, scent: 0.2 }, base.start.outside, 1),
  "no brood": read(base.body, base.start.outside, 0),
  "all at maximum": { genes: max.genes, settings: max.settings },
};
export const BALANCED = {
  [DEFAULT]: {},
  "best fixed": read(base.body, base.start.outside),
  "rules removed": read(rules.body, rules.start.outside),
  ...Object.fromEntries([0.15, 0.4, 0.7].flatMap((o) => [0.3, 0.6].map((s) =>
    [`outside ${o}, speed ${s}`, read({ ...base.body, speed: s }, o)]))),
};
const PLANS = { ...SIMPLE, ...BALANCED };

// ---- the worlds: the Arena's four, with a kind for every heap, as in two-harvests-run.mjs ----
export function events(id, seed) {
  const out = [];
  let n = 0;
  for (const e of WORLDS.find((w) => w.id === id).events(seed)) {
    if (e.kind !== "food") out.push(e);
    else if (e.amount === 8000) {
      for (const [of, dy] of [[0, -42], [1, 42]]) out.push({ ...e, y: e.y + dy, amount: 4000, of });
    } else {
      out.push({ ...e, of: id === "far-side" ? n % 2 : Math.floor(n / 2) % 2 });
      n++;
    }
  }
  return out;
}
// At half time one beetle comes in at each side edge, level with the same point, drawn from the seed.
const BEETLES_AT = WORLD_TICKS / 2;
export const beetles = (seed, times = [BEETLES_AT]) => times.flatMap((at) => [2, WORLD_WIDTH - 2].map((x) =>
  ({ at, kind: "beetle", x, y: 100 + ((seed * 97) % 201) })));

// ---- one match: the plan plays the left colony, the default colony is the rival on the right in every arm ----
// `other` is for bundle-2-search.mjs: its own features, their strengths (keys), beetle ticks and setup.
export function play(engine, { arm, plan, place, seed }, ticks = WORLD_TICKS, other = {}) {
  const on = new Set(other.features ?? ARMS[arm]), keys = { ...KEYS, ...other.keys };
  const world = engine.create({ seed, width: WORLD_WIDTH, height: WORLD_HEIGHT, maxAnts: 5000, colonies: 2,
    brain0: 0, brain1: 0 });
  if (!world) throw new Error("the engine made no world");
  const set = (key, value) => {
    if (!world.set(0, Number(key), value)) throw new Error(`the engine refused key ${key} = ${value}`);
  };
  for (const [key, value] of Object.entries(WORLD_KEYS)) set(key, value);
  // Whole-number keys go up in order, so 21 comes before 31 and 31 before 32, as the engine asks.
  for (const f of on) for (const [key, value] of Object.entries(keys[f])) set(key, value);
  set(38, on.has("harmful food") ? 1 + (seed % 2) : 3);
  const { genes, settings = {} } = other.setup ?? PLANS[plan];
  if (genes) world.setFounder(0, Float32Array.from(genes));
  for (const [key, value] of Object.entries(settings)) set(key, value);

  const list = [...events(place, seed), ...(on.has("beetle") ? beetles(seed, other.beetlesAt) : [])]
    .sort((a, b) => a.at - b.at);
  const put = (e) => {
    const inputs = { food: [7 + e.of, e.amount], wall: [2, e.radius], clear: [3, e.radius], beetle: [10, 1] };
    const [kind, value] = inputs[e.kind];
    if (world.input(kind, e.x, e.y, value) || (e.kind === "beetle" && other.beetlesAt)) return;
    throw new Error(`the engine refused a ${e.kind} at tick ${e.at}`);
  };
  for (let tick = 0, next = 0; ; ) {
    while (next < list.length && list[next].at === tick) put(list[next++]);
    if (tick === ticks) break;
    tick = Number(world.step((next < list.length ? Math.min(ticks, list[next].at) : ticks) - tick));
  }
  const st = new Float32Array(STATS_NEEDED);
  world.readStats(0, st);
  const out = { food: st[10], size: (st[21] * 16_777_216 + st[22]) / ticks, lives: st[7] ? st[20] / st[7] : 1,
    end: st[1], hash: String(world.hash()) };
  world.free();
  return out;
}

// ---- which matches ----
export const keyOf = (j) => [j.arm, j.plan, j.place, j.seed].join("|");
const everywhere = (seeds, list) => seeds.flatMap((seed) => list.flatMap((j) =>
  PLACES.map((place) => ({ ...j, place, seed }))));
export const searchJobs = (seeds = TUNING) => everywhere(seeds,
  Object.keys(ARMS).flatMap((arm) => Object.keys(PLANS).map((plan) => ({ arm, plan }))));
/**
 * The second reading (bundle-plan.md, "Found after the search"). With prices on, the engine ignores the share of food
 * for the brood, so "no brood" is the same colony as "best fixed". There the next best simple plan takes its place.
 */
export function second(lock) {
  const next = ({ simple, scores }) => Object.keys(SIMPLE).filter((p) => p !== simple)
    .reduce((a, b) => (scores[b] > scores[a] ? b : a));
  return { ...lock, arms: Object.fromEntries(Object.entries(lock.arms).map(([arm, a]) =>
    [arm, a.simple === "no brood" && ARMS[arm].includes("prices") ? { ...a, simple: next(a) } : a])) };
}
// The two chosen plans of every arm, in both readings, and the default colony with all on, for line 2
export function testJobs(lock, seeds = TEST) {
  const list = [lock, second(lock)].flatMap(({ arms }) => Object.keys(ARMS).flatMap((arm) =>
    [arms[arm].simple, arms[arm].balanced].map((plan) => ({ arm, plan }))));
  list.push({ arm: "all", plan: DEFAULT });
  return everywhere(seeds, [...new Map(list.map((j) => [`${j.arm}|${j.plan}`, j])).values()]);
}
export const shardOf = (jobs, i, n) => jobs.filter((_, at) => at % n === i - 1);

// ---- joining the parts ----
/**
 * The matches of many files' texts, by key. Refused: another engine, another match length, and one match with two
 * results. A half-written line (a run that was stopped) is left out, so its match counts as missing.
 */
export function join(texts, sha, ticks = WORLD_TICKS) {
  const done = new Map();
  for (const line of texts.flatMap((text) => text.split("\n"))) {
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    if (r.engine !== sha) throw new Error(`${r.key}: a match of engine ${r.engine}, this is ${sha}`);
    if (r.ticks !== ticks) throw new Error(`${r.key}: a match of ${r.ticks} ticks, not ${ticks}`);
    if (done.has(r.key) && done.get(r.key).hash !== r.hash) throw new Error(`${r.key}: two different results`);
    done.set(r.key, r);
  }
  return done;
}
export function complete(done, jobs) {
  const missing = jobs.map(keyOf).filter((key) => !done.has(key));
  if (missing.length) throw new Error(`${missing.length} of ${jobs.length} matches are missing, first ${missing[0]}`);
}

// ---- measures ----
/** docs/arena-scoring.md: one score a place. The score of a seed is the mean of its four places. */
export function scorer(done, reference) {
  const one = (r, ref) => 1000 * Math.min(3, r.food / ref.food) ** 0.4 * Math.min(3, r.size / ref.size) ** 0.4
    * r.lives ** 0.2;
  return (arm, plan, seed) => mean(PLACES.map((place) => {
    const r = done.get(keyOf({ arm, plan, place, seed }));
    if (!r) throw new Error(`missing match ${keyOf({ arm, plan, place, seed })}`);
    return one(r, reference[place]);
  }));
}

/** How far the simple plan is behind, as a share of the better of the two. Below 0 it is ahead. From -1 to 1. */
export const gap = (simple, balanced) => (Math.max(simple, balanced) > 0
  ? (balanced - simple) / Math.max(simple, balanced) : 0);

/** The best plan of each list in every arm, by the mean score over the tuning seeds. A tie goes to the first. */
export function choose(done, seeds = TUNING) {
  complete(done, searchJobs(seeds));
  const reference = Object.fromEntries(PLACES.map((place) => {
    const rs = seeds.map((seed) => done.get(keyOf({ arm: "none", plan: DEFAULT, place, seed })));
    return [place, { food: mean(rs.map((r) => r.food)), size: mean(rs.map((r) => r.size)) }];
  }));
  for (const [place, r] of Object.entries(reference)) {
    if (!(r.food > 0 && r.size > 0)) throw new Error(`no reference for ${place}`);
  }
  const of = scorer(done, reference);
  const arms = Object.fromEntries(Object.keys(ARMS).map((arm) => {
    const scores = Object.fromEntries(Object.keys(PLANS).map((plan) =>
      [plan, mean(seeds.map((s) => of(arm, plan, s)))]));
    const best = (list) => Object.keys(list).reduce((a, b) => (scores[b] > scores[a] ? b : a));
    return [arm, { simple: best(SIMPLE), balanced: best(BALANCED),
      scores: Object.fromEntries(Object.entries(scores).map(([plan, x]) => [plan, +x.toFixed(1)])) }];
  }));
  return { seeds, reference, arms };
}

// Shares are compared after rounding to a millionth, so that 0.3 - 0.25 counts as 5 points.
const atLeast = (x, line) => Math.round(x * 1e6) >= Math.round(line * 1e6);
/** What taking a feature out says. `without` and `all` are mean gaps. */
export function stays(all, without) {
  if (atLeast(all - without, 0.05)) return "stays";
  return atLeast(without - all, 0.05) ? "goes: it helps the simple plan" : "goes";
}
/** Does a feature cost simple plans more with hunger than without it? Four mean gaps. */
export function pair({ both, hunger, other, none }) {
  const extra = both - hunger - (other - none);
  const less = atLeast(-extra, 0.05) ? "less with hunger" : "the same";
  return { extra, word: atLeast(extra, 0.05) ? "more with hunger" : less };
}

/** Every number of the report, from the matches of the test seeds. */
export function judge(done, lock, seeds = TEST) {
  complete(done, testJobs(lock, seeds));
  const of = scorer(done, lock.reference);
  const gaps = Object.fromEntries(Object.keys(ARMS).map((arm) => {
    const { simple, balanced } = lock.arms[arm];
    return [arm, seeds.map((s) => gap(of(arm, simple, s), of(arm, balanced, s)))];
  }));
  const m = Object.fromEntries(Object.entries(gaps).map(([arm, xs]) => [arm, mean(xs)]));
  const diff = (a, b) => gaps[a].map((x, i) => x - gaps[b][i]);
  const behind = gaps.all.filter((x) => atLeast(x, 0.2)).length;
  const alive = seeds.filter((seed) =>
    PLACES.every((place) => done.get(keyOf({ arm: "all", plan: DEFAULT, place, seed })).end > 0)).length;
  const alone = FEATURES.map((f) => `only ${f}`).reduce((a, b) => (m[b] > m[a] ? b : a));
  return { gaps, means: m, seeds,
    line1: { count: behind, pass: behind >= Math.ceil(0.8 * seeds.length) },
    line2: { count: alive, pass: alive >= Math.ceil(0.95 * seeds.length) },
    line3: { alone, points: m.all - m[alone], pass: atLeast(m.all - m[alone], 0.1) },
    out: FEATURES.map((f) => ({ feature: f, diffs: diff("all", `all but ${f}`),
      word: stays(m.all, m[`all but ${f}`]) })),
    pairs: PAIRED.map((f) => {
      const b = diff(`hunger and ${f}`, "only hunger"), a = diff(`only ${f}`, "none");
      return { feature: f, diffs: b.map((x, i) => x - a[i]), with: mean(b), without: mean(a),
        ...pair({ both: m[`hunger and ${f}`], hunger: m["only hunger"], other: m[`only ${f}`], none: m.none }) };
    }) };
}

// ---- the text ----
const pc = (x) => (100 * x).toFixed(1);
// The 95% range over 20 seeds (Student's t, 19 degrees of freedom). It is shown and decides nothing.
function spread(xs) {
  const m = mean(xs);
  if (xs.length !== 20) return pc(m);
  const half = 2.093 * Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / 19 / 20);
  return `${pc(m)} (${pc(m - half)} to ${pc(m + half)})`;
}
export const report = (done, lock, sha, seeds = TEST) => [
  "# First reading: the plan as published. It decides.", "", reading(done, lock, sha, seeds),
  "# Second reading: without the simple plan that is the best fixed setup. It explains and decides nothing.", "",
  reading(done, second(lock), sha, seeds)].join("\n");
function reading(done, lock, sha, seeds) {
  const j = judge(done, lock, seeds), n = seeds.length, verdict = (l) => (l.pass ? "PASS" : "MISS");
  const cpu = [...done.values()].reduce((s, r) => s + (r.cpu ?? 0), 0) / 3600;
  return [`Engine ${sha}`,
    `Test seeds ${seeds[0]} to ${seeds.at(-1)}, plans chosen on ${lock.seeds.join(", ")}. ${done.size} matches, `
      + `${cpu.toFixed(1)} CPU hours. Plan and pass lines: bundle-plan.md.`,
    ...(n === TEST.length ? [] : ["NOT A RESULT: not all test seeds were played."]),
    "Gap: how far the best simple plan is behind the best balanced plan, in %. Below 0 it is ahead.",
    "In brackets: the 95% range over the seeds. It decides nothing.", "",
    `Line 1, with all on the best simple plan is at least 20% behind: ${j.line1.count} of ${n} worlds. `
      + verdict(j.line1),
    `Line 2, with all on the default colony is alive at the end in all four places: ${j.line2.count} of ${n}. `
      + verdict(j.line2),
    `Line 3, all together are 10 points above the strongest feature alone ("${j.line3.alone}"): `
      + `${pc(j.line3.points)} points. ${verdict(j.line3)}`, "",
    "| Line 4, taken out | The gap falls by, points | It |", "|---|---|---|",
    ...j.out.map((r) => `| ${r.feature} | ${spread(r.diffs)} | ${r.word} |`), "",
    "| Line 5, with hunger | Adds to the gap without hunger | With hunger | Difference | It costs |",
    "|---|---|---|---|---|",
    ...j.pairs.map((r) => `| ${r.feature} | ${pc(r.without)} | ${pc(r.with)} | ${spread(r.diffs)} | ${r.word} |`), "",
    "| World | Gap | Best simple plan | Best balanced plan |", "|---|---|---|---|",
    ...Object.keys(ARMS).map((a) =>
      `| ${a} | ${spread(j.gaps[a])} | ${lock.arms[a].simple} | ${lock.arms[a].balanced} |`), "",
    `| Seed | ${Object.keys(ARMS).join(" | ")} |`, `|---|${Object.keys(ARMS).map(() => "---").join("|")}|`,
    ...seeds.map((s, i) => `| ${s} | ${Object.keys(ARMS).map((a) => pc(j.gaps[a][i])).join(" | ")} |`), ""].join("\n");
}

// ---- run ----
const seedsOf = (text) => text.split(",").flatMap((part) => {
  const [from, to = from] = part.split("-").map(Number);
  return range(from, to - from + 1);
});
async function main() {
  const flag = { type: "boolean" }, text = { type: "string" };
  const { values: args, positionals: files } = parseArgs({ allowPositionals: true, options: { search: flag,
    choose: flag, report: flag, write: flag, seeds: text, shard: { ...text, default: "1/1" }, out: text, minutes: text,
    ticks: text, lock: { ...text, default: here("bundle-lock.json") } } });
  const wasm = readFileSync(process.env.AI_ANT_WASM || here("../../build/ant.wasm"));
  const sha = createHash("sha256").update(wasm).digest("hex");
  const readLock = () => {
    if (!existsSync(args.lock)) throw new Error(`${args.lock} is missing: run --search, then --choose --write`);
    const lock = JSON.parse(readFileSync(args.lock, "utf8"));
    if (lock.engine !== sha) throw new Error(`the plans were chosen on engine ${lock.engine}, this is ${sha}`);
    return lock;
  };
  const texts = (list) => list.map((file) => readFileSync(file, "utf8"));

  if (args.choose) {
    const lock = `${JSON.stringify({ engine: sha, ...choose(join(texts(files), sha)) }, null, 1)}\n`;
    if (args.write) writeFileSync(args.lock, lock);
    console.log(lock);
    return;
  }
  // Tuning and test seeds never mix, whatever is asked for.
  const allowed = args.search ? TUNING : TEST;
  const seeds = args.seeds ? seedsOf(args.seeds) : allowed;
  if (!seeds.length || !seeds.every((s) => allowed.includes(s))) {
    throw new Error(`${args.search ? "--search" : "the test"} takes seeds ${allowed[0]} to ${allowed.at(-1)}`);
  }
  if (args.report) {
    const out = report(join(texts(files), sha), readLock(), sha, seeds);
    if (args.write) writeFileSync(here("bundle.txt"), out);
    console.log(out);
    return;
  }

  if (!args.out) throw new Error("--out is needed");
  const [part, parts] = args.shard.split("/").map(Number);
  if (!/^\d+\/\d+$/.test(args.shard) || part < 1 || part > parts) {
    throw new Error("--shard is i/n with i from 1 to n");
  }
  const ticks = Number(args.ticks ?? WORLD_TICKS), minutes = Number(args.minutes ?? Infinity);
  if (!(Number.isInteger(ticks) && ticks > 0 && minutes > 0)) throw new Error("bad --ticks or --minutes");
  const jobs = shardOf(args.search ? searchJobs(seeds) : testJobs(readLock(), seeds), part, parts);
  mkdirSync(dirname(args.out), { recursive: true });
  const before = existsSync(args.out) ? readFileSync(args.out, "utf8") : "";
  const done = join([before], sha, ticks);
  // A line that was cut off gets its end, so that the next one starts on its own line.
  if (before && !before.endsWith("\n")) appendFileSync(args.out, "\n");
  const engine = await loadEngine(wasm), stop = Date.now() + minutes * 60_000;
  let left = 0;
  for (const j of jobs) {
    if (done.has(keyOf(j))) continue;
    if (Date.now() > stop) { left++; continue; }
    const from = process.cpuUsage(), r = play(engine, j, ticks), spent = process.cpuUsage(from);
    const cpu = +((spent.user + spent.system) / 1e6).toFixed(2);
    appendFileSync(args.out, `${JSON.stringify({ key: keyOf(j), engine: sha, ticks, ...r, cpu })}\n`);
  }
  console.log(`shard ${args.shard}: ${jobs.length - left} of ${jobs.length} matches done`);
  if (left) process.exitCode = 3;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
