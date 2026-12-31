#!/usr/bin/env node
// How many answers does the main run need (main-run-plan.md)? Matches on the pilot's worlds, then a simulation.
//   node docs/research/main-run-power.mjs play [--shard 0/1]   # 10 processor minutes, needs build/ant.wasm
//   node docs/research/main-run-power.mjs simulate [--shard 0/1]   # the parts of the table, in build/main-run-power
//   node docs/research/main-run-power.mjs table                # prints main-run/power.txt, from these parts
// `play` adds what the pilot did not play: the reference setup of claim 1 on all 48 worlds, and five answers of each
// model without their rules on two seeds of each world. It writes main-run/pilot-extra.json.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { TESTS, dice, measure, passes, student } from "./main-run.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const json = (path) => JSON.parse(readFileSync(here(path), "utf8"));
const BARE_ANSWERS = 5;
const BARE_SEEDS = 2;

async function play(shard) {
  const { loadEngine } = await import("../../scenarios/host.mjs");
  const { readEntry } = await import("../../arena/scoring/rules.mjs");
  const { score } = await import("../../arena/scoring/trial.mjs");
  const { store } = await import("../../arena/strategies-pass.mjs");
  const wasm = readFileSync(process.env.AI_ANT_WASM || resolve("build/ant.wasm"));
  const engineSha256 = createHash("sha256").update(wasm).digest("hex");
  const pilot = json("pilot/scores.json");
  if (pilot.engineSha256 !== engineSha256) throw new Error("this is not the engine of the pilot");
  const entryOf = (file) => {
    const { ok, errors, genes, settings, start, nest } = readEntry(JSON.stringify(file));
    if (!ok) throw new Error(errors.join("; "));
    return { genes, settings, start, nest };
  };
  const answers = pilot.answers.filter((a) => Number(a.file.slice(-8, -5)) <= BARE_ANSWERS);
  const bare = answers.map(({ file }) => {
    const reply = JSON.parse(json(`pilot/answers/${file}`).rawReply);
    return entryOf({ ...JSON.parse(reply.choices[0].message.content), nest: [] });
  });
  const reference = entryOf(json("strategies-meal-1.json").search.fixed.winner.file);
  const worlds = Object.entries(pilot.seeds);
  const all = worlds.flatMap(([id, seeds]) => seeds.map((seed) => [id, seed]));
  const few = worlds.flatMap(([id, seeds]) => seeds.slice(0, BARE_SEEDS).map((seed) => [id, seed]));
  const jobs = (entry, places) => places.map(([id, seed]) => [[entry, null], id, seed]);
  const matches = store("build/main-run", await loadEngine(wasm), { engineSha256, meal: 1 },
    { deadline: Infinity, seconds: 1800, shard });
  const results = matches.run([...jobs({}, all), ...jobs(reference, all), ...bare.flatMap((e) => jobs(e, few))]);
  const side = (i) => results[i].sides[0];
  const base = new Map(all.map(([id, seed], i) => [`${id}:${seed}`, side(i)]));
  const scores = (from, places) => {
    const out = Object.fromEntries(worlds.map(([id]) => [id, []]));
    places.forEach(([id, seed], i) => out[id].push(score(side(from + i), base.get(`${id}:${seed}`))));
    return out;
  };
  writeFileSync(here("main-run/pilot-extra.json"), `${JSON.stringify({
    engineSha256,
    fingerprint: pilot.fingerprint,
    reference: scores(all.length, all),
    withoutRules: answers.map(({ file, name }, i) =>
      ({ file, name, scores: scores(2 * all.length + i * few.length, few) })),
  }, null, 1)}\n`);
  console.log(`${matches.size()} matches, ${(matches.cpu() / 60).toFixed(1)} processor minutes`);
}

// ---- the simulation ----

const REPEATS = 400;
const DRAWS = 200; // enough for a standard error; main-run.mjs takes more
const PARTS = "build/main-run-power";
// [answers, test seeds of each world, practice seeds of each world]
const SIZES = [[20, 12, 3], ...[10, 15].flatMap((n) => [12, 24, 36].flatMap((s) => [3, 6].map((p) => [n, s, p])))];
// What is true in each made-up run, in percent: against the search, lost without rules, gained by each try.
const TRUTHS = [[-5, 0, 0], [-3, 3, 1], [-2, 4, 2], [-1, 5, 3], [0, 6, 4]];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Splits scores (answers x seeds, worlds in blocks) into the spread of answers, the spread of seeds, and the rest. */
function parts(rows, worlds = 4) {
  const n = rows.length, k = rows[0].length, size = k / worlds;
  const block = (row) => Array.from({ length: worlds }, (_, w) => mean(row.slice(w * size, (w + 1) * size)));
  const seeds = rows[0].map((_, s) => mean(rows.map((r) => r[s])));
  const middle = block(seeds), own = rows.map(block), means = rows.map(mean);
  const w = (s) => Math.floor(s / size);
  let rest = 0;
  rows.forEach((r, i) => r.forEach((x, s) => { rest += (x - own[i][w(s)] - seeds[s] + middle[w(s)]) ** 2; }));
  rest /= (n - 1) * (k - worlds);
  const bySeed = seeds.reduce((a, x, s) => a + (x - middle[w(s)]) ** 2, 0) / (k - worlds) - rest / n;
  const byAnswer = means.reduce((a, x) => a + (x - mean(means)) ** 2, 0) / (n - 1) - rest / k;
  return { answer: Math.sqrt(Math.max(0, byAnswer)), seed: Math.sqrt(Math.max(0, bySeed)), rest: Math.sqrt(rest) };
}

/** The pilot's spread for each model: [name, score minus reference, with rules minus without]. */
function spreads() {
  const extra = json("main-run/pilot-extra.json");
  const { answers } = json("pilot/scores.json");
  const worlds = Object.keys(extra.reference);
  const row = (scores) => worlds.flatMap((w) => scores[w]);
  const minus = (a, b) => a.map((x, i) => x - b[i]);
  return [...new Set(answers.map((a) => a.name))].sort().map((name) => {
    const mine = answers.filter((a) => a.name === name);
    return [name, parts(mine.map((a) => minus(row(a.scores), row(extra.reference)))),
      parts(extra.withoutRules.filter((b) => b.name === name).map((b) => {
        const full = mine.find((a) => a.file === b.file).scores;
        return worlds.flatMap((w) => minus(full[w].slice(0, BARE_SEEDS), b.scores[w]));
      }))];
  });
}

/** How often each claim passes: one row for each truth, one record for each spread. */
function simulate([n, perWorld, practice]) {
  const next = dice(105 + n); // the same made-up answers for 3 and for 6 practice seeds
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const list = (size, make) => Array.from({ length: size }, make);
  const split = (values) => Object.fromEntries(list(4, (_, i) =>
    [`world${i}`, values.slice(i * perWorld, (i + 1) * perWorld)]));

  /** One made-up model: normal numbers with the pilot's spread. The search scores 1,000 everywhere. */
  const madeUp = (a, b, [close, loss, gain]) => {
    const level = 1000 + 10 * close;
    const [seeds, bareSeeds] = [a, b].map((x) => list(4 * perWorld, () => x.seed * normal()));
    const one = (value) => {
      const own = value + a.answer * normal();
      return { accepted: true, practice: own + (a.rest / Math.sqrt(4 * practice)) * normal(),
        scores: seeds.map((s) => own + s + a.rest * normal()) };
    };
    return list(n, () => {
      const blind = one(level);
      const own = (level * loss) / 100 + b.answer * normal();
      const bare = blind.scores.map((x, s) => x - own - bareSeeds[s] - b.rest * normal());
      const tries = list(3, () => one(level * (1 + gain / 100)));
      return { ...blind, scores: split(blind.scores), withoutRules: split(bare),
        tries: tries.map((t) => ({ ...t, scores: split(t.scores) })) };
    });
  };

  const reference = split(list(4 * perWorld, () => 1000));
  const t = [student(0.025 / TESTS, n - 1), 0];
  const models = spreads();
  return TRUTHS.map((truth) => models.map(([, a, b]) => {
    const count = { close: 0, rules: 0, tries: 0, control: 0 };
    for (let r = 0; r < REPEATS; r++) {
      const found = measure(madeUp(a, b, truth), reference, { draws: DRAWS, t });
      const ok = Object.fromEntries(Object.keys(count).map((k) => [k, passes[k](found[k])]));
      ok.control &&= ok.tries; // the control is read only after claim 3 has passed
      for (const k of Object.keys(count)) count[k] += ok[k] ? 1 : 0;
    }
    return count;
  }));
}

/** The saved part for one size, simulated first if it is not there. */
function part(size) {
  const file = `${PARTS}/${size.join("-")}.json`;
  if (!existsSync(file)) {
    mkdirSync(PARTS, { recursive: true });
    writeFileSync(file, JSON.stringify(simulate(size)));
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

function table() {
  const pad = (x, size = 10) => String(x).padEnd(size);
  const out = ["A simulation, not a result. Spread of the pilot, in points (1,000 is the default colony)", "",
    `${pad("", 20)}${pad("against the search", 28)}with rules minus without`,
    `${pad("", 20)}${pad("answers")}${pad("seeds", 8)}${pad("rest")}${pad("answers")}${pad("seeds", 8)}rest`];
  for (const [name, a, b] of spreads()) {
    out.push(`${pad(name, 20)}${[a, b].map((x) =>
      pad(x.answer.toFixed(1)) + pad(x.seed.toFixed(1), 8) + pad(x.rest.toFixed(1))).join("")}`.trimEnd());
  }
  out.push("", `How often a claim passes with the strict range, percent of ${REPEATS} made-up runs.`,
    "The lowest and the highest of the three spreads. Seeds are for each world.", "");
  const titles = [["close", "Claim 1. True difference to the search", 0],
    ["rules", "Claim 2. True loss without rules", 1],
    ["tries", "Claim 3. True gain of each try after the first", 2],
    ["control", "Claim 3 and its control. True gain of each try after the first", 2]];
  for (const [k, title, at] of titles) {
    const practised = k === "tries" || k === "control"; // practice seeds change nothing in claims 1 and 2
    out.push(title, `${pad("answers")}${pad("seeds", 7)}${practised ? pad("practice") : ""}`
      + TRUTHS.map((t) => pad(`${t[at]}%`, 12)).join("").trimEnd());
    for (const size of SIZES.filter(([, , p]) => practised || p === 3)) {
      const cells = part(size).map((byModel) => {
        const all = byModel.map((count) => Math.round((100 * count[k]) / REPEATS));
        return pad(`${Math.min(...all)} to ${Math.max(...all)}`, 12);
      });
      out.push(`${pad(size[0])}${pad(size[1], 7)}${practised ? pad(size[2]) : ""}${cells.join("").trimEnd()}`);
    }
    out.push("");
  }
  return out.join("\n");
}

const [command, option, value] = process.argv.slice(2);
const shard = (option === "--shard" ? value : "0/1").split("/").map(Number);
if (command === "play") await play(shard);
else if (command === "simulate") SIZES.filter((_, i) => i % shard[1] === shard[0]).forEach(part);
else if (command === "table") process.stdout.write(table());
else {
  console.error("usage: node docs/research/main-run-power.mjs play|simulate [--shard 0/1] | table");
  process.exitCode = 2;
}
