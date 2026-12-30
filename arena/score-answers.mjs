#!/usr/bin/env node
// Scores the answers of AI assistants to web/strategy-rules.txt, for pass test 4 of issue 72. Run after ./dev wasm:
//   node arena/score-answers.mjs <folder> [--seeds 12] [--random 50]
// Every *.json in the folder is one answer, read as the page reads it. Each answer, and the same number of random
// strategies for every answer, plays alone in the four worlds on the same seeds, which no search and no proof used.
// A score is that of docs/arena-scoring.md against the default colony alone in the same world and seed; a
// strategy's value is the mean over worlds and seeds. Exit 1: an answer was refused, and is not counted.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { WORLDS } from "../web/arena-worlds.js";
import { createRound, tally } from "../web/arena-rounds.js";
import * as arena from "./index.js";
import { loadArenaEngine } from "./loader.mjs";
import { random } from "./scoring/trial.mjs";
import { convertAnswer } from "./setup.js";
import { newTrial, strategy } from "./strategies-pass.mjs";

export const FIRST_SEED = 751001;
const DEFAULT_COLONY = Object.freeze({ format: 1, name: "default-rules", author: "ai-ant", brain: 0 });
const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;

/**
 * `answers` is [{ file, value }], `randoms` the values of the random strategies. Gives each answer the share of the
 * random ones it beats, the same for the middle value, and the gap between the best and the worst answer.
 */
export function summarize(answers, randoms) {
  const beats = (value) => (100 * randoms.filter((other) => value > other).length) / randoms.length;
  const sorted = answers.map((answer) => answer.value).sort((a, b) => a - b);
  const half = sorted.length >> 1;
  const middle = sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
  const [worst, best] = [sorted[0], sorted.at(-1)];
  return {
    answers: answers.map((answer) => ({ ...answer, beats: beats(answer.value) })),
    middle: { value: middle, beats: beats(middle) },
    // In percent of the best, the smaller of the two ways to say it
    gap: { best, worst, percent: best ? (100 * (best - worst)) / best : 0 },
  };
}

/** The mean score of an entry over the seeds and the four worlds. `references` keeps the default colony's rounds. */
function valueOf(module, entry, seeds, references) {
  const play = (colony, world, seed) => {
    const round = createRound(arena, module, [colony, null], { seed, world, rules: 2 });
    while (!round.step(7200).done);
    return round.result();
  };
  return mean(seeds.flatMap((seed) => WORLDS.map((world) => {
    const key = `${world.id} ${seed}`;
    if (!references.has(key)) references.set(key, play(DEFAULT_COLONY, world, seed));
    const result = play(entry, world, seed);
    const score = tally([result, result, result, result], references.get(key)).alone.a;
    if (score === null) throw new Error(`the default colony brought nothing home in ${key}`);
    return score;
  })));
}

async function main() {
  const option = { type: "string" };
  const { values: args, positionals } = parseArgs({ options: { seeds: option, random: option }, allowPositionals: true });
  const [folder] = positionals;
  const count = Number(args.seeds ?? 12), randoms = Number(args.random ?? 50);
  if (!folder || !(count >= 1) || !(randoms >= 1)) {
    throw new Error("use: node arena/score-answers.mjs <folder> [--seeds 12] [--random 50]");
  }
  const entries = [];
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".json")).sort()) {
    const read = convertAnswer(readFileSync(join(folder, file), "utf8"), arena.checkEntry);
    if (read.ok && read.entry.format === 2) entries.push({ file, entry: read.entry });
    else {
      console.log(`${file}: refused. ${read.ok ? "It is not a strategy with rules." : read.errors[0]}`);
      process.exitCode = 1;
    }
  }
  if (!entries.length) throw new Error("no answer to score");

  const { module, sha256 } = await loadArenaEngine();
  const seeds = Array.from({ length: count }, (_, i) => FIRST_SEED + i);
  console.log(`engine ${sha256}, seeds ${seeds[0]} to ${seeds.at(-1)}, ${randoms} random strategies`);
  const references = new Map();
  const draw = random(FIRST_SEED);
  const others = [];
  for (let i = 0; i < randoms; i++) {
    const entry = arena.checkEntry(strategy(newTrial(draw, "rules"), `random-${i + 1}`)).entry;
    others.push(valueOf(module, entry, seeds, references));
    console.error(`random ${i + 1} of ${randoms}: ${others.at(-1).toFixed(0)}`);
  }
  const scored = entries.map(({ file, entry }) => ({ file, value: valueOf(module, entry, seeds, references) }));
  const out = summarize(scored, others);
  for (const { file, value, beats } of out.answers) {
    console.log(`${file}: ${value.toFixed(0)} points, beats ${beats.toFixed(0)}% of the random strategies`);
  }
  const { value, beats } = out.middle;
  console.log(`middle answer: ${value.toFixed(0)} points, beats ${beats.toFixed(0)}% (test 4 wants 80%)`);
  console.log(`best ${out.gap.best.toFixed(0)}, worst ${out.gap.worst.toFixed(0)}: ` +
    `they differ by ${out.gap.percent.toFixed(1)}% of the best (test 4 wants 10%)`);
  if (entries.length !== 10) console.log(`test 4 wants ten answers; ${entries.length} were scored`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
