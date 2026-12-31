#!/usr/bin/env node
// Scores the setups that every model answer is compared with, on the worlds of a key. Run after ./dev wasm:
//   node arena/bench/compare.mjs [--key <hex> | --key-file <file>] [--dir build/bench] [--shard 0/1] [--hours 4.5]
//     [--out result.json]
// Without a key it uses the public practice key. Matches, score, --dir, --shard, --hours and the exit codes 3 and 4
// are those of arena/strategies-pass.mjs. Smaller runs, for tests only: --random N, --per-world N, --worlds a,b.
//
// The setups: 50 random fixed setups (random seed RANDOM_SEED), the default colony, everything at maximum, and the
// best fixed setup and best rule list of docs/research/strategies-meal-1.json. There is no new search.
// PLACE: 0 is the middle random setup, 1 is the better of the two searched setups, linear between and beyond.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { loadEngine } from "../../scenarios/host.mjs";
import { WORLDS, WORLD_HEIGHT, WORLD_TICKS, WORLD_WIDTH } from "../../web/arena-worlds.js";
import { checkEntry } from "../index.js";
import { readEntry } from "../scoring/rules.mjs";
import { random, score } from "../scoring/trial.mjs";
import { newTrial, store, strategy } from "../strategies-pass.mjs";
import {
  MAX_SEEDS_PER_WORLD, PUBLIC_PRACTICE_KEY, SEEDS_PER_WORLD, USED_SEEDS, fingerprint, readKeyFile, seedsFromKey,
} from "./worlds.mjs";

export const RANDOM_SEED = 10201;
export const RANDOM_SETUPS = 50;
const MEAL = 1; // key 25; keys 23 and 24 are 1 in every match of strategies-pass.mjs
const SEARCHED = "strategies-meal-1.json";

export const place = (value, middle, best) => (best > middle ? (value - middle) / (best - middle) : null);

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b), half = s.length >> 1;
  return s.length % 2 ? s[half] : (s[half - 1] + s[half]) / 2;
};
const round4 = (x) => (x === null ? null : Math.round(x * 10_000) / 10_000);
/** JSON with the names of every object in order. */
const stable = (value) =>
  `${JSON.stringify(value, (_, v) => (v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v), 1)}\n`;

function entryOf(file) {
  const out = readEntry(JSON.stringify(file));
  if (!out.ok) throw new Error(out.errors.join("; "));
  return { genes: out.genes, settings: out.settings, start: out.start, nest: out.nest };
}

/** The setups, each as { name, kind, file (what a reader can look at), entry (what plays) }. */
function setups(searched, count) {
  const rand = random(RANDOM_SEED);
  const out = Array.from({ length: count }, (_, i) => {
    const name = `random-${String(i + 1).padStart(2, "0")}`;
    const file = strategy(newTrial(rand, "fixed"), name);
    return { name, kind: "random", file, entry: entryOf(file) };
  });
  out.push({ name: "default", kind: "default", file: null, entry: {} });
  const max = JSON.parse(readFileSync(new URL("../entries/everything-at-maximum.json", import.meta.url), "utf8"));
  const checked = checkEntry(JSON.stringify(max)).entry;
  out.push({ name: "everything-at-maximum", kind: "maximum", file: max,
    entry: { genes: checked.genes, settings: checked.settings } });
  for (const [kind, name] of [["fixed", "best-fixed"], ["rules", "best-rules"]]) {
    const { file } = searched.search[kind].winner;
    out.push({ name, kind: name, file, entry: entryOf(file) });
  }
  return out;
}

const whole = (text, name, lo, hi) => {
  const n = Number(text);
  if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${name} is a whole number from ${lo} to ${hi}`);
  return n;
};

async function main() {
  const option = { type: "string" };
  const { values: args } = parseArgs({
    options: { key: option, "key-file": option, dir: option, shard: option, hours: option, out: option,
      random: option, "per-world": option, worlds: option },
  });
  if (args.key !== undefined && args["key-file"] !== undefined) throw new Error("give --key or --key-file, not both");
  const key = args.key ?? (args["key-file"] === undefined ? PUBLIC_PRACTICE_KEY : readKeyFile(args["key-file"]));
  const count = whole(args.random ?? RANDOM_SETUPS, "--random", 1, RANDOM_SETUPS);
  const perWorld = whole(args["per-world"] ?? SEEDS_PER_WORLD, "--per-world", 1, MAX_SEEDS_PER_WORLD);
  const ids = args.worlds?.split(",") ?? WORLDS.map((w) => w.id);
  if (ids.some((id) => !WORLDS.some((w) => w.id === id))) throw new Error("--worlds: unknown world");
  const shard = (args.shard ?? "0/1").split("/").map(Number);
  const hours = Number(args.hours ?? 4.5);
  if (!(hours > 0)) throw new Error("--hours is a number above 0");

  const wasm = readFileSync(process.env.AI_ANT_WASM || fileURLToPath(new URL("../../build/ant.wasm", import.meta.url)));
  const sha = createHash("sha256").update(wasm).digest("hex");
  const searched = JSON.parse(readFileSync(new URL(`../../docs/research/${SEARCHED}`, import.meta.url), "utf8"));
  if (searched.engineSha256 !== sha || searched.meal !== MEAL) {
    const theirs = searched.engineSha256.slice(0, 8), ours = sha.slice(0, 8);
    console.error(`The best setups in ${SEARCHED} are for engine ${theirs}, not ${ours}. Nothing was played.`);
    process.exitCode = 1;
    return;
  }

  const dir = args.dir ?? "build/bench";
  const matches = store(dir, await loadEngine(wasm), { engineSha256: sha, meal: MEAL },
    { deadline: Infinity, seconds: hours * 3600, shard });
  const all = seedsFromKey(key, USED_SEEDS, perWorld);
  const seeds = Object.fromEntries(ids.map((id) => [id, all[id]]));
  const list = setups(searched, count);
  const places = ids.flatMap((id) => seeds[id].map((seed) => [id, seed]));
  // The default colony comes first: every score is measured against it, in the same world and seed.
  const jobs = [{}, ...list.map((s) => s.entry)].flatMap((e) => places.map(([id, seed]) => [[e, null], id, seed]));
  let results;
  try {
    results = matches.run(jobs);
  } catch (err) {
    if (err.code !== 3 && err.code !== 4) throw err;
    console.log(`${err.message}. ${matches.size()} matches, ${(matches.cpu() / 3600).toFixed(2)} CPU hours so far`);
    // The limit counts the matches saved in --dir too, so the same command would stop at once.
    if (err.code === 4) console.log(`Run it again with --hours above ${hours} to go on.`);
    process.exitCode = err.code;
    return;
  }

  const base = results.slice(0, places.length).map((r) => r.sides[0]);
  if (base.some((b) => !b.food || !b.size)) throw new Error("the default colony brought nothing home");
  const played = list.map((s, i) => {
    const values = places.map((_, p) => score(results[(i + 1) * places.length + p].sides[0], base[p]));
    return { ...s, values, average: mean(values) };
  });
  const middle = median(played.filter((s) => s.kind === "random").map((s) => s.average));
  const bests = played.filter((s) => s.kind.startsWith("best-"));
  const searchedBest = bests.reduce((a, b) => (b.average > a.average ? b : a));

  const result = {
    engineSha256: sha,
    fingerprint: fingerprint(key),
    seeds,
    settings: {
      keys: { 23: 1, 24: 1, 25: MEAL }, ticks: WORLD_TICKS, width: WORLD_WIDTH, height: WORLD_HEIGHT, worlds: ids,
      seedsPerWorld: perWorld, randomSetups: count, randomSeed: RANDOM_SEED, searchedSetups: SEARCHED,
    },
    place: { zero: round4(middle), one: round4(searchedBest.average), oneIs: searchedBest.name },
    setups: played.map((s) => ({
      name: s.name,
      kind: s.kind,
      file: s.file,
      average: round4(s.average),
      place: round4(place(s.average, middle, searchedBest.average)),
      scores: Object.fromEntries(ids.map((id, w) => [id, s.values.slice(w * perWorld, (w + 1) * perWorld)
        .map(round4)])),
    })),
  };
  const out = args.out ?? join(dir, "result.json");
  writeFileSync(out, stable(result));

  const row = (name, average) => {
    const at = place(average, middle, searchedBest.average);
    const shown = at === null ? "none" : at.toFixed(3);
    console.log(`${name.padEnd(24)}${average.toFixed(1).padStart(8)}${shown.padStart(9)}`);
  };
  console.log(`${"setup".padEnd(24)}${"score".padStart(8)}${"place".padStart(9)}`);
  row("random, middle", middle);
  for (const s of played.filter((x) => x.kind !== "random")) row(s.name, s.average);
  console.log(`${matches.size()} matches, ${(matches.cpu() / 3600).toFixed(2)} CPU hours`);
  console.log(`wrote ${out}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (err) {
    console.error(err.message);
    process.exitCode = 2;
  }
}
