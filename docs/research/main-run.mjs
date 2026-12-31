#!/usr/bin/env node
// The verdicts of the benchmark's main run (main-run-plan.md), from saved scores. It plays nothing.
//   node docs/research/main-run.mjs verdict <scores.json>   # the verdict of each claim for each model
//   node docs/research/main-run.mjs example                 # the same on the pilot's answers. NOT A RESULT
//
// The scores file. "scores" is { worldId: [one number for each seed] }, as arena/bench/ask.mjs score writes it.
//   { "engineSha256", "fingerprint", "practiceFingerprint",
//     "reference": scores of the best fixed setup (strategies-meal-1.json, search.fixed.winner),
//     "answers": [{ "name": model, "answer": 1, "accepted": true,
//       "scores":       scores of the blind answer on the test worlds, or null if the reply was refused,
//       "withoutRules": the same with "nest": [], or null if the reply was refused,
//       "practice":     its mean score on the practice worlds, 0 if it was refused,
//       "tries": [{ "accepted", "practice", "scores" }, and two more] }] }
// "withoutRules", or "practice" and "tries", may be missing for a whole model. Then that claim is "not measured".
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const TESTS = 12; // 3 claims x 4 models share one 5% risk
export const DRAWS = 10_000;
const PICKED_FROM = 4; // a blind answer and three more tries, or four blind answers
const LINES = { close: -5, rules: 3 }; // percent, from benchmark-plan.md

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const spread = (xs) => Math.sqrt(xs.reduce((a, x) => a + (x - mean(xs)) ** 2, 0) / (xs.length - 1));
/** Percent, without the last digits of the computer's arithmetic: they must not decide at a line. */
const percent = (a, b) => (b ? Math.round(1e11 * (a / b - 1)) / 1e9 : 0);

/** Numbers from 0 to 1 that are the same in every run (mulberry32, as in pilot.mjs). */
export function dice(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Student's t: the value passed with chance `tail`. For t = sqrt(df) tan(a), the density of a is cos(a)^(df-1). */
export function student(tail, df) {
  const steps = 100_000;
  const angle = (i) => ((i + 0.5) / steps) * (Math.PI / 2);
  let all = 0;
  for (let i = 0; i < steps; i++) all += Math.cos(angle(i)) ** (df - 1);
  let beyond = 0;
  let i = steps;
  while (beyond < 2 * tail * all) beyond += Math.cos(angle(--i)) ** (df - 1);
  return Math.sqrt(df) * Math.tan(angle(i));
}

/** How often each place of `n`, worst first, is the best of four different ones. */
function bestOfFour(n) {
  const choose = (k, r) => {
    let ways = 1;
    for (let i = 0; i < r; i++) ways *= (k - i) / (i + 1); // 0 when k is below r
    return ways;
  };
  return Array.from({ length: n }, (_, place) => choose(place, PICKED_FROM - 1) / choose(n, PICKED_FROM));
}

/** The four differences in percent, for one drawing of answers and seeds. `rows` hold one score for each seed. */
function differences(data, answers, seeds, weights) {
  const { reference, blind, bare, last, practice } = data;
  const at = (row) => {
    let sum = 0;
    for (const s of seeds) sum += row[s];
    return sum / seeds.length;
  };
  const values = blind.map(at);
  const over = (list) => mean(answers.map((i) => list[i]));
  const all = over(values);
  const out = { close: percent(all, at(reference)) };
  if (bare) out.rules = all ? -percent(over(bare.map(at)), all) : 0;
  if (last) {
    const ends = over(last.map(at));
    const sorted = [...answers].sort((a, b) => practice[a] - practice[b] || b - a);
    out.tries = percent(ends, all);
    out.control = percent(ends, sorted.reduce((sum, i, place) => sum + weights[place] * values[i], 0));
  }
  return out;
}

/** What one model's answers say: { claim: { value, range95, range } } in percent. `range` is the strict one. */
export function measure(answers, reference, { draws = DRAWS, tests = TESTS, t } = {}) {
  const worlds = Object.keys(reference);
  const sizes = worlds.map((w) => reference[w].length);
  const flat = (scores) => {
    const row = worlds.flatMap((w) => (scores ? scores[w] : reference[w].map(() => 0)));
    if (row.length !== mean(sizes) * sizes.length || !row.every((x) => x >= 0)) throw new Error("a score is missing");
    return Float64Array.from(row);
  };
  const n = answers.length;
  if (n < PICKED_FROM) throw new Error(`a model needs at least ${PICKED_FROM} answers`);
  const data = { reference: flat(reference), blind: answers.map((a) => flat(a.scores)) };
  if (answers.some((a) => a.withoutRules !== undefined)) data.bare = answers.map((a) => flat(a.withoutRules));
  if (answers.some((a) => a.tries)) {
    data.practice = answers.map((a) => a.practice);
    data.last = answers.map((a) => {
      const four = [a, ...a.tries];
      if (four.length !== PICKED_FROM || !four.every((x) => x.practice >= 0)) throw new Error("a try is missing");
      // The best on the practice worlds counts. Among equals it is the earliest.
      return flat(four.reduce((best, x) => (x.practice > best.practice ? x : best)).scores);
    });
  }
  const weights = bestOfFour(n);
  const everyone = answers.map((_, i) => i);
  const point = differences(data, everyone, [...data.reference.keys()], weights);

  const next = dice(1);
  const drawn = Object.fromEntries(Object.keys(point).map((k) => [k, []]));
  for (let d = 0; d < draws; d++) {
    const who = everyone.map(() => Math.floor(next() * n));
    let first = 0;
    const seeds = sizes.flatMap((size) => {
      const list = Array.from({ length: size }, () => first + Math.floor(next() * size));
      first += size;
      return list;
    });
    for (const [k, v] of Object.entries(differences(data, who, seeds, weights))) drawn[k].push(v);
  }
  const [wide, usual] = t ?? [student(0.025 / tests, n - 1), student(0.025, n - 1)];
  return Object.fromEntries(Object.entries(point).map(([k, value]) => {
    const error = spread(drawn[k]);
    return [k, { value, range95: [value - usual * error, value + usual * error],
      range: [value - wide * error, value + wide * error] }];
  }));
}

/** The lines of benchmark-plan.md. The range is the strict one. */
export const passes = {
  close: ({ range }) => range[0] >= LINES.close,
  rules: ({ value, range }) => value >= LINES.rules && range[0] > 0,
  tries: ({ range }) => range[0] > 0,
  control: ({ range }) => range[0] > 0,
};

const CLAIMS = [["close", "1. Close to a search"], ["rules", "2. The rules matter"], ["tries", "3. Trying helps"]];

export function verdict({ reference, answers }, options) {
  const models = [...new Set(answers.map((a) => a.name))].sort();
  const seen = models.map((name) => [name, measure(answers.filter((a) => a.name === name), reference, options)]);
  const show = (x) => `${x < 0 ? "" : "+"}${x.toFixed(1)}`;
  const line = (name, found, word) => [name.padEnd(22), `${show(found.value)}%`.padEnd(8),
    found.range95.map(show).join(" to ").padEnd(16), found.range.map(show).join(" to ").padEnd(16), word].join(" ");
  const head = `${"".padEnd(22)} ${"value".padEnd(8)} ${"95% range".padEnd(16)} ${"strict range".padEnd(16)} verdict`;
  const out = [];
  for (const [claim, title] of CLAIMS) {
    out.push(title, head);
    for (const [name, found] of seen) {
      out.push(found[claim] ? line(name, found[claim], passes[claim](found[claim]) ? "PASS" : "FAIL")
        : `${name.padEnd(22)} not measured`);
    }
    const measured = seen.filter(([, f]) => f[claim]);
    const good = measured.filter(([, f]) => passes[claim](f[claim])).length;
    out.push(measured.length ? `passes for ${good} of ${measured.length} models` : "no verdict", "");
  }
  out.push("Control of claim 3: the tries against the best of four blind answers", head);
  for (const [name, found] of seen) {
    if (!found.control) out.push(`${name.padEnd(22)} not measured`);
    else {
      const word = passes.control(found.control) ? "seeing the score helps" : "not more than four draws";
      out.push(line(name, found.control, passes.tries(found.tries) ? word : "not read: claim 3 fails"));
    }
  }
  const refused = models.map((m) => `${m} ${answers.filter((a) => a.name === m && !a.accepted).length}`);
  out.push("", `Refused blind replies, counted as 0: ${refused.join(", ")}`, "This is no ranking of models.");
  return `${out.join("\n")}\n`;
}

/** The pilot's answers in the format above. Without rules: five answers of each model, on two seeds of each world. */
export function pilotExample() {
  const extra = json(here("main-run/pilot-extra.json"));
  const { answers } = json(here("pilot/scores.json"));
  const part = (scores) => Object.fromEntries(Object.entries(scores).map(([w, list]) => [w, list.slice(0, 2)]));
  const bare = extra.withoutRules.map((b) => {
    const a = answers.find((one) => one.file === b.file);
    return { ...a, scores: part(a.scores), withoutRules: b.scores };
  });
  return { all: { reference: extra.reference, answers }, bare: { reference: part(extra.reference), answers: bare } };
}

function example() {
  const { all, bare } = pilotExample();
  return ["NOT A RESULT. The pilot's answers, to show that the script runs. The pilot asked another question.", "",
    "== All 30 answers, 48 seeds ==", "", verdict(all),
    "== Five answers of each model with and without rules, 8 seeds: only claim 2 is new here ==", "", verdict(bare),
    "NOT A RESULT.", ""].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, file] = process.argv.slice(2);
  if (command === "example") process.stdout.write(example());
  else if (command === "verdict" && file) process.stdout.write(verdict(json(file)));
  else {
    console.error("usage: node docs/research/main-run.mjs verdict <scores.json> | example");
    process.exitCode = 2;
  }
}
