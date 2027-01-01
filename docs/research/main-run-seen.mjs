#!/usr/bin/env node
// The numbers of the main run that decide nothing (main-run-plan.md, "Also seen"). The verdicts are in main-run.mjs.
//   node docs/research/main-run-seen.mjs report             # the tables, from the saved files in main-run/
//   node docs/research/main-run-seen.mjs chart              # the picture of main-run.md, as SVG
//   node docs/research/main-run-seen.mjs times [model]      # plays the five tasks again, prints main-run/times.jsonl
//   node docs/research/main-run-seen.mjs unfence <out dir>  # the refused blind replies without their code fence
//   node docs/research/main-run-seen.mjs replies            # the SHA-256 of each reply's text, as in replies.sha256
// The files in main-run/ come from arena/bench/ask.mjs, tries.mjs and compare.mjs, with the commands of main-run.md.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { BODY } from "../../arena/scoring/rules.mjs";
import { TASKS, worldTimes } from "../../web/arena-tasks.js";
import { measure } from "./main-run.mjs";

const TASK_SEEDS = 12; // the first ones of each world
// Ranges of the numbers in a condition, for the copy rule: the usual values in arena/strategies-pass.mjs
const USUAL = { hungry_larvae: 0.9, store_per_ant: 6, income_per_ant: 5, losses: 10 };

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const json = (path) => JSON.parse(readFileSync(here(path), "utf8"));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const spread = (xs) => Math.sqrt(xs.reduce((a, x) => a + (x - mean(xs)) ** 2, 0) / (xs.length - 1));
const gap = (best, worst) => (best ? (100 * (best - worst)) / best : 0);
const total = (scores) => mean(Object.values(scores).flat());

const contentOf = (record) => JSON.parse(record.rawReply).choices[0].message.content;
/** The text between the code fences, or the text itself. */
export const unfenced = (text) => /^\s*```(?:json)?\s*\n([\s\S]*?)\n\s*```\s*$/.exec(text)?.[1] ?? text;
const setupOf = (record) => JSON.parse(unfenced(contentOf(record)));

/** Every saved record, as { "kimi-k3-1-pro-001": record }. */
function records() {
  const files = readdirSync(here("main-run/answers")).sort();
  return Object.fromEntries(files.map((f) => [f.replace(".json", ""), json(`main-run/answers/${f}`)]));
}
const isBlind = (id) => /-\d{3}$/.test(id);

// ---- copies ----

/** A setup as [what must be equal, [[number, its range], ...]]. */
function shape({ body = {}, start, nest = [] }) {
  const numbers = Object.entries(BODY).map(([k, { max, value }]) => [body[k] ?? value, max]);
  numbers.push([start.outside, 1]);
  const words = nest.map((rule) => {
    numbers.push([rule.do.outside, 1], [rule.for ?? 10, 60]);
    return rule.if.map((condition) => {
      const [sense, sign, value] = condition.split(" ");
      numbers.push([Number(value), USUAL[sense]]);
      return `${sense} ${sign}`;
    });
  });
  return [JSON.stringify(words), numbers];
}

/** The copy rule of docs/arena-scoring.md: the same rules in the same order, every number within 2% of its range. */
export function isCopy(a, b) {
  const [[wordsA, numbersA], [wordsB, numbersB]] = [shape(a), shape(b)];
  return wordsA === wordsB && numbersA.every(([x, range], i) => Math.abs(x - numbersB[i][0]) <= 0.02 * range + 1e-9);
}

/** The setups that were in this repository before the run and have the format of the answers. */
function published() {
  const out = [{ body: {}, start: { outside: 0.35 } }];
  for (const meal of ["0.25", "1"]) {
    const { search } = json(`strategies-meal-${meal}.json`);
    for (const kind of Object.values(search)) out.push(kind.winner.file, ...kind.perWorld.map((w) => w.file));
  }
  for (const f of readdirSync(here("strategy-answers"))) out.push(json(`strategy-answers/${f}`));
  for (const f of readdirSync(here("pilot/answers"))) out.push(JSON.parse(contentOf(json(`pilot/answers/${f}`))));
  return out.filter((setup) => setup.start);
}

// ---- report ----

const table = (head, rows) => {
  const all = [head, ...rows].map((row) => row.map(String));
  const widths = head.map((_, i) => Math.max(...all.map((row) => row[i].length)));
  return all.map((row) => row.map((cell, i) => cell.padEnd(widths[i])).join("  ").trimEnd());
};
const range = (xs, digits = 1) => `${Math.min(...xs).toFixed(digits)} to ${Math.max(...xs).toFixed(digits)}`;
const signed = (x) => `${x < 0 ? "" : "+"}${x.toFixed(1)}%`;

export function report() {
  const { answers, reference } = json("main-run/scores.json");
  const compare = json("main-run/compare.json");
  const searched = json("strategies-meal-1.json").search;
  const saved = records();
  const models = [...new Set(answers.map((a) => a.name))].sort();
  const of = (name) => answers.filter((a) => a.name === name);
  const blind = (name) => Object.entries(saved).filter(([id, r]) => r.name === name && isBlind(id));
  const out = ["These numbers decide nothing. This is no ranking of models.", ""];
  const add = (title, head, rows) => out.push(title, "", ...table(head, rows), "");

  add("End score of the blind answers on 144 hidden worlds. A refused reply counts 0",
    ["model", "answers", "refused", "mean", "lowest", "highest", "gap", "spread"],
    models.map((name) => {
      const s = of(name).map((a) => (a.accepted ? total(a.scores) : 0));
      return [name, s.length, of(name).filter((a) => !a.accepted).length, mean(s).toFixed(1),
        Math.min(...s).toFixed(1), Math.max(...s).toFixed(1), `${gap(Math.max(...s), Math.min(...s)).toFixed(1)}%`,
        spread(s).toFixed(1)];
    }));

  const pilot = json("pilot/scores.json").answers.filter((a) => a.accepted);
  const spreads = [...new Set(pilot.map((a) => a.name))].map((name) =>
    spread(pilot.filter((a) => a.name === name).map((a) => total(a.scores))));
  out.push(`The spread in the pilot, which the plan's simulation used: ${range(spreads)} (pilot/scores.json)`, "");

  const setup = (name) => compare.setups.find((s) => s.name === name).average.toFixed(1);
  add("Other setups on the same worlds", ["setup", "score here", "score on the 3 seeds of its search"], [
    ["everything at maximum", setup("everything-at-maximum"), ""],
    ["random, the middle of 50", compare.place.zero.toFixed(1), ""],
    ["default colony", setup("default"), ""],
    ["best fixed setup of a search", total(reference).toFixed(1), searched.fixed.winner.value.toFixed(1)],
    ["best rule list of a search", setup("best-rules"), searched.rules.winner.value.toFixed(1)],
  ]);

  const { zero, one } = compare.place;
  add("Place of the accepted blind answers: 0 is the middle random setup, 1 the better searched one",
    ["model", "lowest to highest", "mean"],
    models.map((name) => {
      const at = of(name).filter((a) => a.accepted).map((a) => (total(a.scores) - zero) / (one - zero));
      return [name, at.length ? range(at, 2) : "none accepted", at.length ? mean(at).toFixed(2) : ""];
    }));

  add("Mean score on the 24 practice worlds. A refused reply counts 0",
    ["model", "answer 1", "answer 2", "answer 3", "answer 4", "refused, 1 to 4", "how often each counts"],
    models.map((name) => {
      const four = of(name).map((a) => [a, ...a.tries]);
      const at = [0, 1, 2, 3];
      const first = four.map((list) => list.reduce((b, x, i) => (x.practice > list[b].practice ? i : b), 0));
      return [name, ...at.map((i) => mean(four.map((list) => list[i].practice)).toFixed(1)),
        at.map((i) => four.filter((list) => !list[i].accepted).length).join(", "),
        at.map((i) => `${i + 1}: ${first.filter((x) => x === i).length}`).join(", ")];
    }));

  const known = published();
  out.push("The next three tables count a refused reply in a code fence by the setup inside the fence.", "");
  add("Blind answers without rules, and copies of a published setup", ["model", "without rules", "copies"],
    models.map((name) => {
      const setups = blind(name).map(([, r]) => setupOf(r));
      return [name, setups.filter((s) => !s.nest.length).length,
        setups.filter((s) => known.some((k) => isCopy(s, k))).length];
    }));

  add("Body numbers and starting share in the blind answers, lowest to highest",
    ["model", ...Object.keys(BODY), "outside"],
    models.map((name) => {
      const setups = blind(name).map(([, r]) => setupOf(r));
      return [name, ...Object.entries(BODY).map(([k, { value }]) => range(setups.map((s) => s.body[k] ?? value), 2)),
        range(setups.map((s) => s.start.outside), 2)];
    }));

  const times = readFileSync(here("main-run/times.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
  out.push("In the next table, a round that missed its goal counts the time that was left in the match.", "");
  add(`Mean seconds for each task, on the first ${TASK_SEEDS} seeds of its world (how many rounds reached the goal)`,
    ["model", ...TASKS.map((t) => t.name)],
    [...models, "default colony", "best fixed setup"].map((name) => [name, ...TASKS.map(({ id }) => {
      const runs = times.filter((t) => t.model === name).flatMap((t) => t[id]);
      return `${mean(runs.map(([time]) => time)).toFixed(1)} (${runs.filter(([, ok]) => ok).length} of ${runs.length})`;
    })]));

  const half = json("main-run/scores-meal-0.5.json");
  add("Claim 1 once more, with the meal price at 0.5: blind answers against the best fixed setup of a new search",
    ["model", "mean", "best fixed", "difference", "95% range", "strict range"],
    models.map((name) => {
      const mine = half.answers.filter((a) => a.name === name);
      const { close } = measure(mine, half.reference);
      return [name, mean(mine.map((a) => (a.accepted ? total(a.scores) : 0))).toFixed(1),
        total(half.reference).toFixed(1), signed(close.value), close.range95.map(signed).join(" to "),
        close.range.map(signed).join(" to ")];
    }));

  const cut = [json("main-run/unfenced.json"), json("main-run/unfenced-without-rules.json")];
  const names = Object.keys(cut[0].models);
  add("If the code fence was cut from the refused blind replies. The plan forbids that, so it changes no verdict",
    ["model", "mean", "lowest to highest", "claim 1, strict range", "claim 2, strict range"],
    names.map((name) => {
      const rows = cut[0].answers.filter((a) => a.name === name);
      const found = measure(rows.map((a, i) => ({ scores: a.scores ?? null,
        withoutRules: cut[1].answers.filter((b) => b.name === name)[i].scores ?? null })), cut[0].reference);
      const show = ({ value, range: [low, high] }) => `${signed(value)} (${signed(low)} to ${signed(high)})`;
      return [name, mean(rows.map((a) => a.score)).toFixed(1), range(rows.map((a) => a.score)),
        show(found.close), show(found.rules)];
    }));

  const usd = (x) => `$${x.toFixed(3)}`;
  const counted = (list) => list.reduce((a, r) => a + r.costUsd, 0);
  const all = Object.values(saved).map((r) => ({ ...r, reply: JSON.parse(r.rawReply) }));
  add("What the service reports, for all 60 calls of a model",
    ["model", "billed", "our count", "tokens out", "of them thinking", "most in one call", "answered by"],
    models.map((name) => {
      const mine = all.filter((r) => r.name === name);
      const sum = (pick) => mine.reduce((a, r) => a + pick(r.reply), 0);
      return [name, usd(sum((r) => r.usage.cost)), usd(counted(mine)), sum((r) => r.usage.completion_tokens),
        sum((r) => r.usage.completion_tokens_details?.reasoning_tokens ?? 0),
        Math.max(...mine.map((r) => r.tokensOut)), [...new Set(mine.map((r) => r.reply.provider))].sort().join(", ")];
    }));
  // Some calls of the first start were tests of the setting "low". Their files are the raw reply alone.
  const first = readdirSync(here("main-run/not-counted")).map((f) => json(`main-run/not-counted/${f}`))
    .map((r) => (r.rawReply ? JSON.parse(r.rawReply) : r));
  const billed = (replies) => usd(replies.reduce((a, r) => a + r.usage.cost, 0));
  out.push(`All ${all.length} calls: ${billed(all.map((r) => r.reply))} billed, ${usd(counted(all))} by our count.`,
    `The ${first.length} calls of the first start: ${billed(first)} billed.`,
    "Billed is usage.cost in the raw replies. Our count is costUsd in the same files: tokens times the price",
    "in asked.json, or the bill if that is higher. The spending limit used our count.");
  return `${out.join("\n").trimEnd()}\n`;
}

/** Two rows of dots for each model: its blind answers, and the answer that counts of each chain. */
export function chart() {
  const { answers, reference } = json("main-run/scores.json");
  const names = { "glm-5-4": "GLM 5.4", "gpt-6-1-terra": "GPT-6.1 Terra", "kimi-k3-1-pro": "Kimi K3.1 Pro",
    "qwen3-8-2-4t": "Qwen3.8 2.4T" };
  const defaultScore = json("main-run/compare.json").setups.find((s) => s.name === "default").average;
  const [left, right, top, step, width] = [230, 710, 66, 58, 740];
  const [ink, soft, line, paper, blue] = ["#1f1f1d", "#55544f", "#e4e3dd", "#fcfcfb", "#2a78d6"];
  const bottom = top + step * Object.keys(names).length;
  const x = (score) => (left + ((score - 850) / 300) * (right - left)).toFixed(1);
  const words = (at, y, text, more = 'text-anchor="middle"') =>
    `<text x="${at}" y="${y}" font-size="12" ${more} fill="${soft}">${text}</text>`;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${bottom + 52}" font-family="system-ui, sans-serif"`,
    '  role="img" aria-labelledby="t">',
    '<title id="t">End scores of four models: 15 first answers each, and the answers that count after tries.</title>',
    `<rect width="${width}" height="${bottom + 52}" rx="6" fill="${paper}"/>`,
    `<text x="20" y="28" font-size="15" font-weight="600" fill="${ink}">End score of each answer</text>`,
  ];
  for (const tick of [850, 900, 950, 1000, 1050, 1100, 1150]) {
    parts.push(`<line x1="${x(tick)}" x2="${x(tick)}" y1="${top - 8}" y2="${bottom}" stroke="${line}"/>`);
    parts.push(words(x(tick), bottom + 18, tick.toLocaleString("en-US")));
  }
  for (const [score, text] of [[defaultScore, "default colony"], [total(reference), "best fixed setup"]]) {
    parts.push(`<line x1="${x(score)}" x2="${x(score)}" y1="${top - 8}" y2="${bottom}" stroke="#6b6a64"`
      + ' stroke-dasharray="4 3"/>', words(x(score), top - 14, text));
  }
  parts.push(words((left + right) / 2, bottom + 40,
    "food, colony size and long lives, on 144 hidden worlds; more is better"));
  Object.entries(names).forEach(([id, name], i) => {
    const mine = answers.filter((a) => a.name === id);
    const y = top + step * i + 18;
    parts.push(`<text x="20" y="${y + 4}" font-size="13" fill="${ink}">${name}</text>`);
    parts.push(words(left - 12, y + 4, "first answer", 'text-anchor="end"'));
    parts.push(words(left - 12, y + 26, "after the tries", 'text-anchor="end"'));
    for (const a of mine.filter((one) => one.accepted)) {
      parts.push(`<circle cx="${x(total(a.scores))}" cy="${y}" r="5" fill="none" stroke="${blue}" stroke-width="2"/>`);
    }
    const refused = mine.filter((one) => !one.accepted).length;
    if (refused) parts.push(words(left + 4, y + 4, `${refused} of ${mine.length} replies refused: score 0`, ""));
    for (const a of mine) {
      const last = [a, ...a.tries].reduce((best, one) => (one.practice > best.practice ? one : best));
      parts.push(`<circle cx="${x(total(last.scores))}" cy="${y + 22}" r="5.5" fill="${blue}" fill-opacity="0.75"`
        + ` stroke="${paper}" stroke-width="1.5"/>`);
    }
  });
  return `${parts.join("\n")}\n</svg>\n`;
}

// ---- the other commands ----

async function times(model) {
  const arena = await import("../../arena/index.js");
  const { loadArenaEngine } = await import("../../arena/loader.mjs");
  const { readKeyFile, seedsFromKey } = await import("../../arena/bench/worlds.mjs");
  const engine = await loadArenaEngine({ modulePath: process.env.AI_ANT_WASM || resolve("build/ant.wasm") });
  const seeds = seedsFromKey(readKeyFile(here("main-run/test-key.txt")), undefined, 36);
  const list = [
    ...Object.entries(records()).filter(([id]) => isBlind(id)).map(([id, r]) => [r.name, id, setupOf(r)]),
    ["default colony", "default", json("../../arena/entries/default-rules.json")],
    ["best fixed setup", "best-fixed", json("strategies-meal-1.json").search.fixed.winner.file],
  ];
  for (const [name, id, entry] of list.filter(([one]) => !model || one === model)) {
    const row = Object.fromEntries(TASKS.map((t) => [t.id, []]));
    for (const [world, all] of Object.entries(seeds)) {
      for (const seed of all.slice(0, TASK_SEEDS)) {
        const done = worldTimes(arena, engine.module, entry, { seed, world });
        for (const [task, { time, reached }] of Object.entries(done)) row[task].push([time, reached ? 1 : 0]);
      }
    }
    console.log(JSON.stringify({ model: name, id, engineSha256: engine.sha256, ...row }));
  }
}

/** One line for each reply, as sha256sum writes it. The SHA-256 of this list was public before the scoring. */
const replies = () => Object.entries(records()).map(([id, record]) =>
  `${createHash("sha256").update(contentOf(record).trim()).digest("hex")}  ${id}.json\n`).join("");

/** Copies of the refused blind replies that began with a code fence, without it. ask.mjs can score them. */
function unfence(dir) {
  mkdirSync(dir, { recursive: true });
  for (const [id, record] of Object.entries(records())) {
    if (!isBlind(id) || record.accepted || !record.fenced) continue;
    const reply = JSON.parse(record.rawReply);
    reply.choices[0].message.content = unfenced(reply.choices[0].message.content);
    const copy = { ...record, rawReply: JSON.stringify(reply) };
    writeFileSync(join(dir, `${id}.json`), `${JSON.stringify(copy, null, 1)}\n`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, arg] = process.argv.slice(2);
  if (command === "report") process.stdout.write(report());
  else if (command === "chart") process.stdout.write(chart());
  else if (command === "replies") process.stdout.write(replies());
  else if (command === "times") await times(arg);
  else if (command === "unfence" && arg) unfence(arg);
  else {
    console.error("usage: main-run-seen.mjs report | chart | replies | times [model] | unfence <out dir>");
    process.exitCode = 2;
  }
}
