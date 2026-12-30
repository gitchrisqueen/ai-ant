#!/usr/bin/env node
// Points 1 to 3 of the pass test of issue 66, run by hand after `./dev wasm`:
//   node arena/ai-setup-pass.mjs [--answers <dir>] [--out <file>] [--seeds <10 numbers, comma-separated>]
//     [--drop <answer files, comma-separated> --drop-rule <why>]   measured and listed, not counted in points 1 to 3
// Each setup plays alone in the calm and moved worlds of arena/scoring/trial.mjs, 5,400 ticks, on 10 seeds.
// A repeat of the test needs new seeds: pass them with --seeds.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { checkEntry } from "./index.js";
import { OPTIONS } from "./options.js";
import { convertAnswer } from "./setup.js";
import { play, random } from "./scoring/trial.mjs";
import { loadEngine } from "../scenarios/host.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const DEFAULT_SEEDS = Array.from({ length: 10 }, (_, i) => 660_001 + i); // used by nothing else in the repository
const RANDOM_SEED = 66, RANDOM_SETUPS = 24, TICKS = 5400, WORLDS = ["calm", "moved"];
const T95 = 2.262; // Student's t, 9 degrees of freedom, two-sided 95%

/** Ten different seeds from "1,2,...", or the default ones. The 95% range below is for ten. */
export function parseSeeds(csv) {
  if (csv === undefined) return DEFAULT_SEEDS;
  const seeds = csv.split(",").map((s) => (/^\s*\d+\s*$/.test(s) ? Number(s) : NaN));
  if (seeds.length !== 10 || new Set(seeds).size !== 10 || !seeds.every((s) => s <= 0xffffffff)) {
    throw new Error("--seeds needs 10 different whole numbers from 0 to 4294967295");
  }
  return seeds;
}

/** The answer files left out of the count, from "a-1.txt,b-2.txt". */
export function parseDropped(csv, files) {
  const dropped = new Set(csv === undefined ? [] : csv.split(","));
  for (const name of dropped) if (!files.includes(name)) throw new Error(`--drop: no answer file ${JSON.stringify(name)}`);
  return dropped;
}

/** The middle of `answers` answers, of which those with no food in `foods` did not play and count as 0. */
export function middleFood(foods, answers) {
  return answers ? median([...foods, ...new Array(answers - foods.length).fill(0)]) : null;
}

/** Points 1 and 2: true, false, or null where the test cannot be judged. */
export function verdict({ answers, assistants, valid, middleBeats }) {
  const complete = answers === 10 && assistants >= 3;
  // With fewer than 9 entries that play, point 1 has failed and point 2 is not judged.
  return { point1: complete ? valid >= 9 : null, point2: complete && valid >= 9 ? middleBeats >= 80 : null };
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

async function main() {
  const option = { type: "string" };
  const { values: args } = parseArgs({
    options: { answers: option, out: option, seeds: option, drop: option, "drop-rule": option },
  });
  const seeds = parseSeeds(args.seeds);
  const answersDir = args.answers ?? here("./test/ai-answers");
  const wasm = readFileSync(process.env.AI_ANT_WASM || here("../build/ant.wasm"));
  const engine = await loadEngine(wasm);

  /** Food brought home on each seed, summed over the two worlds. */
  const food = (entry, seed) =>
    WORLDS.reduce((sum, world) => sum + play(engine, [entry], world, seed, { ticks: TICKS }).res[0].food, 0);
  const row = (name, entry) => {
    const bySeed = seeds.map((seed) => food(entry, seed));
    console.error(`played ${name}`);
    return { name, food: mean(bySeed) / WORLDS.length, bySeed };
  };

  const files = existsSync(answersDir) ? readdirSync(answersDir).filter((f) => f.endsWith(".txt")).sort() : [];
  const dropped = parseDropped(args.drop, files);
  if (dropped.size && !args["drop-rule"]) throw new Error("--drop needs --drop-rule: say why those are left out");
  const answers = files.map((file) => {
    const out = convertAnswer(readFileSync(join(answersDir, file), "utf8"), checkEntry);
    const assistant = file.replace(/-[^-]*$/, "");
    return { file, assistant, dropped: dropped.has(file), ok: out.ok, errors: out.errors, entry: out.entry };
  });

  const rand = random(RANDOM_SEED);
  const randoms = Array.from({ length: RANDOM_SETUPS }, (_, i) => {
    const body = {}, start = {};
    for (const o of OPTIONS) {
      (o.group === "body" ? body : start)[o.name] = Math.round((o.min + rand() * (o.max - o.min)) * 100) / 100;
    }
    const out = convertAnswer(JSON.stringify({ name: `random-${i + 1}`, body, start }), checkEntry);
    return row(out.entry.name, out.entry);
  });

  const preset = (name) => row(name, checkEntry(readFileSync(here(`./entries/${name}.json`), "utf8")).entry);
  const maximum = preset("everything-at-maximum");
  const fallback = preset("default-rules");

  /** How much more food than everything-at-maximum, in percent, with a 95% range paired by seed. */
  function against(r) {
    const diffs = r.bySeed.map((x, i) => x - maximum.bySeed[i]);
    const d = mean(diffs);
    const half = T95 * Math.sqrt(diffs.reduce((a, x) => a + (x - d) ** 2, 0) / (diffs.length - 1) / diffs.length);
    const base = mean(maximum.bySeed);
    return { percent: (100 * d) / base, range: [(100 * (d - half)) / base, (100 * (d + half)) / base] };
  }
  const beats = (x) => (100 * randoms.filter((r) => x > r.food).length) / randoms.length;
  const table = (r) => ({ name: r.name, food: r.food, beatsRandomPercent: beats(r.food), againstMaximum: against(r) });

  const measured = answers.filter((a) => a.ok).map((a) => ({ ...row(a.file, a.entry), dropped: a.dropped }));
  const counted = answers.filter((a) => !a.dropped);
  const ai = measured.filter((r) => !r.dropped);
  const middle = middleFood(ai.map((r) => r.food), counted.length);
  const middleBeats = middle === null ? null : beats(middle);
  const assistants = new Set(counted.map((a) => a.assistant)).size;
  const judged = verdict({ answers: counted.length, assistants, valid: ai.length, middleBeats });
  // One line for each measured answer, the dropped ones too. "Plays well" may be said only where `playsWell` is true.
  const rows = measured.map((r) => {
    const line = table(r);
    const { percent, range } = line.againstMaximum;
    return { ...line, playsWell: percent >= 5 && range[0] > 0, dropped: r.dropped };
  });
  const result = {
    engineSha256: createHash("sha256").update(wasm).digest("hex"),
    seeds, worlds: WORLDS, ticks: TICKS, randomSeed: RANDOM_SEED,
    answers: answers.map(({ file, assistant, dropped, ok, errors }) => ({ file, assistant, dropped, ok, errors })),
    dropRule: args["drop-rule"] ?? null,
    // `pass` is null where the test cannot be judged. The numbers are given either way.
    point1: { pass: judged.point1, answers: counted.length, assistants, valid: ai.length },
    point2: { pass: judged.point2, middleFood: middle, beatsRandomPercent: middleBeats },
    point3: { playsWell: rows.filter((r) => !r.dropped && r.playsWell).map((r) => r.name) },
    ai: rows,
    presets: [maximum, fallback].map(table),
    randoms: randoms.map(table),
  };
  const text = JSON.stringify(result, null, 2);
  if (args.out) writeFileSync(args.out, `${text}\n`);
  const { engineSha256, point1, point2, presets } = result;
  console.log(args.out ? JSON.stringify({ engineSha256, point1, point2, presets }, null, 2) : text);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
