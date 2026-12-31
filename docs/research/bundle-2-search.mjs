#!/usr/bin/env node
// Is a second bundle worth a test (issue 170)? Tuning matches only. The result is in bundle.md, "The second bundle".
//   node docs/research/bundle-2-search.mjs --shard 1/3 --out build/bundle2/a-1.jsonl [saved files to skip]
//   node docs/research/bundle-2-search.mjs --full "prices + war" --shard 1/3 --out build/bundle2/b-1.jsonl [files]
//   node docs/research/bundle-2-search.mjs --report docs/research/bundle/second-search.jsonl.gz
// These rules were fixed before the first match:
// - A candidate is prices and at most two other features. The first look plays 7 plans on seeds 980001 and 980002.
// - The two candidates with the largest gap then play all plans on seeds 980001 to 980008, and so does prices alone.
// - If neither has a mean gap of 20% or more on the eight seeds, no second test is played.
// - "No brood" is no simple plan here: with prices on the engine ignores that number.
// - "No scent" and "no sight" have a number at its low end. They are reported apart and decide nothing.
// --minutes m stops in time (exit 3: run it again); it goes on from what --out holds.
// Seeds 970001 to 970020 and 990001 to 990020 are never played here.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";

import { loadEngine } from "../../scenarios/host.mjs";
import { BALANCED, PLACES, SIMPLE, base, gap, play, read, scorer } from "./bundle-run.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
export const SEEDS = Array.from({ length: 8 }, (_, i) => 980001 + i), FIRST = SEEDS.slice(0, 2);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ---- the candidates ----
// The strong spiders sense ants four times as far as by default and come every 10 s. The many beetles come in
// pairs every 30 s from 30 s on; one is left out while eight animals are on the field.
const PARTS = {
  digging: ["digging"], "harmful food": ["harmful food"], hunger: ["hunger"], war: ["war"], spiders: ["spiders"],
  "strong spiders": ["spiders", { keys: { spiders: { 34: 280, 35: 10, 36: 10 } } }],
  "many beetles": ["beetle", { beetlesAt: [900, 1800, 2700, 3600, 4500, 5400, 6300] }],
};
const world = (names) => names.reduce((w, n) => ({ ...w, ...PARTS[n][1], features: [...w.features, PARTS[n][0]] }),
  { features: ["prices"] });
const names = Object.keys(PARTS);
const pairs = names.flatMap((a, i) => names.slice(i + 1).map((b) => [a, b]))
  .filter(([a, b]) => PARTS[a][0] !== PARTS[b][0]);
export const WORLDS = Object.fromEntries([[], ...names.map((n) => [n]), ...pairs]
  .map((list) => [["prices", ...list].join(" + "), world(list)]));

// ---- the plans ----
export const simple = Object.keys(SIMPLE).filter((p) => p !== "no brood");
export const balanced = Object.keys(BALANCED);
const LOW = {
  "no scent": read({ ...base.body, scent: 0 }, base.start.outside),
  "no sight": read({ ...base.body, sense_distance: 0 }, base.start.outside),
};
const SETUPS = { ...SIMPLE, ...BALANCED, ...LOW };
const LOOK = ["fastest ants", "widest sight", "most scent", "most ants", "best fixed", "rules removed",
  "outside 0.4, speed 0.3"];
const keyOf = (j) => [j.arm, j.plan, j.place, j.seed].join("|");
const jobsOf = (arms, plans, seeds) => arms.flatMap((arm) => seeds.flatMap((seed) => plans.flatMap((plan) =>
  PLACES.map((place) => ({ arm, plan, place, seed })))));

// ---- the numbers ----
const T95 = { 2: 12.706, 8: 2.365 };
function spread(xs) {
  const m = mean(xs), sd = Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
  const half = T95[xs.length] * sd / Math.sqrt(xs.length), pc = (x) => (100 * x).toFixed(1);
  return `${pc(m)} (${pc(m - half)} to ${pc(m + half)})`;
}
/** The gap of the best plan of `list` behind the best balanced plan, seed by seed. Best: by mean over the seeds. */
export function compare(of, arm, seeds, list, others) {
  const value = Object.fromEntries([...list, ...others].map((p) => [p, mean(seeds.map((s) => of(arm, p, s)))]));
  const best = (ps) => ps.reduce((a, b) => (value[b] > value[a] ? b : a));
  const a = best(list), b = best(others);
  return { value, simple: a, balanced: b, gaps: seeds.map((s) => gap(of(arm, a, s), of(arm, b, s))) };
}
function report(done) {
  const of = scorer(done, JSON.parse(readFileSync(here("bundle-lock.json"), "utf8")).reference);
  const has = (arm, plans, seeds) => jobsOf([arm], plans, seeds).every((j) => done.has(keyOf(j)));
  const cpu = [...done.values()].reduce((s, r) => s + r.cpu, 0) / 3600;
  console.log(`${done.size} matches, ${cpu.toFixed(2)} CPU hours. Gap in %, 95% range over the seeds in brackets.\n`);
  for (const [title, plans, seeds] of [["First look, 2 seeds", LOOK, FIRST],
    ["All plans, 8 seeds", [...simple, ...balanced, ...Object.keys(LOW)], SEEDS]]) {
    const s = plans.filter((p) => simple.includes(p)), b = plans.filter((p) => balanced.includes(p));
    const rows = Object.keys(WORLDS).filter((arm) => has(arm, plans, seeds))
      .map((arm) => ({ arm, ...compare(of, arm, seeds, s, b) })).sort((x, y) => mean(y.gaps) - mean(x.gaps));
    if (!rows.length) continue;
    console.log(`${title}\n\n| Candidate | Gap | Best simple plan | Best balanced plan | ${plans.join(" | ")} |`);
    console.log(`|---|---|---|---|${plans.map(() => "---").join("|")}|`);
    for (const r of rows) {
      const score = (p) => (r.value[p] ?? mean(seeds.map((x) => of(r.arm, p, x)))).toFixed(0);
      console.log(`| ${r.arm} | ${spread(r.gaps)} | ${r.simple} | ${r.balanced} | ${plans.map(score).join(" | ")} |`);
    }
    if (seeds === SEEDS) for (const r of rows) {
      const low = compare(of, r.arm, seeds, [...s, ...Object.keys(LOW)], b);
      const alive = seeds.filter((seed) => PLACES.every((place) =>
        done.get(keyOf({ arm: r.arm, plan: "default colony", place, seed })).end > 0)).length;
      console.log(`\n${r.arm}: ${r.gaps.filter((x) => x >= 0.2).length} of 8 seeds at 20% or more. The default `
        + `colony lives in all four places in ${alive} of 8. With the two low ends as simple plans too: `
        + `${spread(low.gaps)}, best "${low.simple}".`);
    }
    console.log("");
  }
}

// ---- run ----
async function main() {
  const text = { type: "string" };
  const { values: args, positionals: files } = parseArgs({ allowPositionals: true, options: { full: text, out: text,
    minutes: text, shard: { ...text, default: "1/1" }, report: { type: "boolean" } } });
  const wasm = readFileSync(process.env.AI_ANT_WASM || here("../../build/ant.wasm"));
  const sha = createHash("sha256").update(wasm).digest("hex"), done = new Map();
  for (const file of [...files, ...(args.out && existsSync(args.out) ? [args.out] : [])]) {
    const raw = readFileSync(file), body = file.endsWith(".gz") ? gunzipSync(raw) : raw;
    for (const line of body.toString().split("\n").filter(Boolean)) {
      const r = JSON.parse(line);
      if (r.engine !== sha) throw new Error(`${file}: a match of engine ${r.engine}, this is ${sha}`);
      done.set(r.key, r);
    }
  }
  if (args.report) return report(done);
  const arms = args.full ? args.full.split(";") : Object.keys(WORLDS);
  for (const arm of arms) if (!WORLDS[arm]) throw new Error(`no candidate "${arm}"`);
  const jobs = args.full ? jobsOf(arms, [...simple, ...balanced, ...Object.keys(LOW)], SEEDS)
    : jobsOf(arms, LOOK, FIRST);
  const [part, parts] = args.shard.split("/").map(Number);
  mkdirSync(dirname(args.out), { recursive: true });
  const engine = await loadEngine(wasm), stop = Date.now() + Number(args.minutes ?? Infinity) * 60_000;
  for (const j of jobs.filter((x, i) => i % parts === part - 1 && !done.has(keyOf(x)))) {
    if (Date.now() > stop) { process.exitCode = 3; break; }
    const from = process.cpuUsage(), r = play(engine, j, undefined, { ...WORLDS[j.arm], setup: SETUPS[j.plan] });
    const spent = process.cpuUsage(from), cpu = +((spent.user + spent.system) / 1e6).toFixed(2);
    appendFileSync(args.out, `${JSON.stringify({ key: keyOf(j), engine: sha, ...r, cpu })}\n`);
  }
  console.log(`shard ${args.shard} ${process.exitCode ? "stopped in time: run it again" : "done"}`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
