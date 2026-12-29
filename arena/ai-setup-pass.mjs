#!/usr/bin/env node
// Points 1 to 3 of the pass test of issue 66, run by hand after `./dev wasm`:
//   node arena/ai-setup-pass.mjs [--answers <dir>] [--out <file>]
// Each setup plays alone in the calm and moved worlds of arena/scoring/trial.mjs, 5,400 ticks, on 10 seeds.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { checkEntry } from "./index.js";
import { OPTIONS } from "./options.js";
import { convertAnswer } from "./setup.js";
import { play, random } from "./scoring/trial.mjs";
import { loadEngine } from "../scenarios/host.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const SEEDS = Array.from({ length: 10 }, (_, i) => 660_001 + i); // used by nothing else in the repository
const RANDOM_SEED = 66, RANDOM_SETUPS = 24, TICKS = 5400, WORLDS = ["calm", "moved"];
const T95 = 2.262; // Student's t, 9 degrees of freedom, two-sided 95%

const { values: args } = parseArgs({ options: { answers: { type: "string" }, out: { type: "string" } } });
const answersDir = args.answers ?? here("./test/ai-answers");
const wasm = readFileSync(process.env.AI_ANT_WASM || here("../build/ant.wasm"));
const engine = await loadEngine(wasm);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
/** Food brought home on each seed, summed over the two worlds. */
const trial = (entry) => SEEDS.map((seed) => WORLDS.reduce((sum, world) => sum + play(engine, [entry], world, seed, { ticks: TICKS }).res[0].food, 0));
const row = (name, entry) => {
  const bySeed = trial(entry);
  console.error(`played ${name}`);
  return { name, food: mean(bySeed) / WORLDS.length, bySeed };
};

const answers = (existsSync(answersDir) ? readdirSync(answersDir) : []).filter((f) => f.endsWith(".txt")).sort().map((file) => {
  const out = convertAnswer(readFileSync(join(answersDir, file), "utf8"), checkEntry);
  return { file, assistant: file.replace(/-[^-]*$/, ""), ok: out.ok, errors: out.errors, entry: out.entry };
});

const rand = random(RANDOM_SEED);
const randoms = Array.from({ length: RANDOM_SETUPS }, (_, i) => {
  const body = {}, start = {};
  for (const o of OPTIONS) (o.group === "body" ? body : start)[o.name] = Math.round((o.min + rand() * (o.max - o.min)) * 100) / 100;
  const out = convertAnswer(JSON.stringify({ name: `random-${i + 1}`, body, start }), checkEntry);
  return row(out.entry.name, out.entry);
});

const preset = (name) => row(name, checkEntry(readFileSync(here(`./entries/${name}.json`), "utf8")).entry);
const maximum = preset("everything-at-maximum");
const fallback = preset("default-rules");

/** How much more food than everything-at-maximum, in percent, with a 95% range paired by seed. */
function against(r) {
  const diffs = r.bySeed.map((food, i) => food - maximum.bySeed[i]);
  const d = mean(diffs);
  const half = T95 * Math.sqrt(diffs.reduce((a, x) => a + (x - d) ** 2, 0) / (diffs.length - 1) / diffs.length);
  const base = mean(maximum.bySeed);
  return { percent: (100 * d) / base, range: [(100 * (d - half)) / base, (100 * (d + half)) / base] };
}
const beats = (food) => (100 * randoms.filter((r) => food > r.food).length) / randoms.length;
const table = (r) => ({ name: r.name, food: r.food, beatsRandomPercent: beats(r.food), againstMaximum: against(r) });

const ai = answers.filter((a) => a.ok).map((a) => row(a.file, a.entry));
const middle = ai.length ? median(ai.map((r) => r.food)) : null;
const assistants = new Set(answers.map((a) => a.assistant)).size;
const complete = answers.length === 10 && assistants >= 3;
const valid = answers.filter((a) => a.ok).length;
const result = {
  engineSha256: createHash("sha256").update(wasm).digest("hex"),
  seeds: SEEDS, worlds: WORLDS, ticks: TICKS, randomSeed: RANDOM_SEED,
  answers: answers.map(({ file, assistant, ok, errors }) => ({ file, assistant, ok, errors })),
  // `pass` stays null unless there are ten answers from three assistants. The numbers are given either way.
  point1: { pass: complete ? valid >= 9 : null, answers: answers.length, assistants, valid },
  point2: { pass: complete && middle !== null ? beats(middle) >= 80 : null, middleFood: middle, beatsRandomPercent: middle === null ? null : beats(middle) },
  // "Plays well" may be said of a setup only where this is true.
  point3: ai.map((r) => ({ ...table(r), playsWell: against(r).percent >= 5 && against(r).range[0] > 0 })),
  ai: ai.map(table),
  presets: [maximum, fallback].map(table),
  randoms: randoms.map(table),
};
const text = JSON.stringify(result, null, 2);
if (args.out) writeFileSync(args.out, `${text}\n`);
console.log(args.out ? JSON.stringify({ engineSha256: result.engineSha256, point1: result.point1, point2: result.point2, presets: result.presets }, null, 2) : text);
