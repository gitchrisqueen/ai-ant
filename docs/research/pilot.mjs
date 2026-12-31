#!/usr/bin/env node
// The pilot of the benchmark (pilot.md): 30 answers of 3 models, on 48 hidden worlds.
//   node docs/research/pilot.mjs report   # the tables of pilot.md, from the saved files in pilot/
//   node docs/research/pilot.mjs chart    # the picture of pilot.md, as SVG
//   node docs/research/pilot.mjs times    # plays the five tasks again, prints pilot/times.json; needs build/ant.wasm
// The end scores in pilot/scores.json come from arena/bench/ask.mjs score, those in pilot/compare.json from compare.mjs.
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { TASKS, worldTimes } from "../../web/arena-tasks.js";

const HOUSE = ["default-rules", "cautious-keepers"];
const HALVES = 2000;

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const json = (path) => JSON.parse(readFileSync(here(path), "utf8"));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const spread = (xs) => Math.sqrt(xs.reduce((a, x) => a + (x - mean(xs)) ** 2, 0) / (xs.length - 1));
const gap = (best, worst) => (100 * (best - worst)) / best;

/** The saved answers: one record for each, with the service's own numbers. */
function answers() {
  return readdirSync(here("pilot/answers")).sort().map((file) => {
    const record = json(`pilot/answers/${file}`);
    const reply = JSON.parse(record.rawReply);
    return { id: file.replace(".json", ""), record, reply, entry: JSON.parse(reply.choices[0].message.content) };
  });
}

/** Numbers from 0 to 1 that are the same in every run (mulberry32). */
function dice(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Best and worst picked on half of the seeds of each world, and their gap on the other half. Many times. */
function halves(rows, worlds) {
  const next = dice(1);
  const gaps = [];
  for (let n = 0; n < HALVES; n++) {
    const picked = worlds.map(() => {
      const order = Array.from({ length: 12 }, (_, i) => [next(), i]).sort((a, b) => a[0] - b[0]);
      return new Set(order.slice(0, 6).map(([, i]) => i));
    });
    const half = (row, inside) =>
      mean(worlds.flatMap((w, i) => row.scores[w].filter((_, s) => picked[i].has(s) === inside)));
    const first = rows.map((row) => half(row, true));
    const best = rows[first.indexOf(Math.max(...first))];
    const worst = rows[first.indexOf(Math.min(...first))];
    gaps.push(gap(half(best, false), half(worst, false)));
  }
  return gaps.sort((a, b) => a - b);
}

/** Setups that no model wrote, on the same worlds: their end scores, lowest first. */
function beside() {
  const { setups, place } = json("pilot/compare.json");
  const score = (name) => setups.find((s) => s.name === name).average;
  return {
    "everything at maximum": score("everything-at-maximum"),
    "random, the middle of 50": place.zero,
    "default colony": score("default"),
    "best fixed setup of a search": score("best-fixed"),
    "best rule list of a search": score("best-rules"),
  };
}

export function report() {
  const { answers: rows, seeds } = json("pilot/scores.json");
  const times = json("pilot/times.json").rows;
  const saved = answers();
  const models = [...new Set(rows.map((r) => r.name))].sort();
  const of = (name) => rows.filter((r) => r.name === name).map((r) => r.score);
  const all = rows.map((r) => r.score);
  const best = Math.max(...all);
  const worst = Math.min(...all);
  const out = ["End score", "",
    "model              answers  mean   lowest  highest  gap    spread"];
  for (const name of models) {
    const s = of(name);
    const [low, high] = [Math.min(...s), Math.max(...s)];
    out.push([name.padEnd(18), String(s.length).padEnd(8), mean(s).toFixed(1).padEnd(6), low.toFixed(1).padEnd(7),
      high.toFixed(1).padEnd(8), `${gap(high, low).toFixed(1)}%`.padEnd(6), spread(s).toFixed(1)].join(" "));
  }
  out.push("", `all ${all.length}: best ${best.toFixed(1)}, worst ${worst.toFixed(1)}, `
    + `gap ${gap(best, worst).toFixed(1)}%`);
  const gaps = halves(rows, Object.keys(seeds));
  out.push(`picked on half of the seeds, measured on the other half, ${HALVES} times: mean ${mean(gaps).toFixed(1)}%, `
    + `lowest ${gaps[0].toFixed(1)}%, highest ${gaps.at(-1).toFixed(1)}%`);

  const others = beside();
  out.push("", "Other setups on the same worlds, played after the scores", "",
    ...Object.entries(others).map(([name, score]) => `${name.padEnd(32)}${score.toFixed(1)}`));

  out.push("", "Mean seconds for each task (seeds that reached the goal)", "",
    `${" ".repeat(24)}${TASKS.map((t) => t.name.padEnd(20)).join("").trimEnd()}`);
  const groups = [...models.map((m) => [m, times.filter((t) => t.name.startsWith(m))]),
    ...HOUSE.map((h) => [`house/${h}`, times.filter((t) => t.name === `house/${h}`)])];
  for (const [name, list] of groups) {
    out.push(name.padEnd(24) + TASKS.map(({ id }) => {
      const runs = list.flatMap((t) => t[id]);
      const reached = runs.filter(([, ok]) => ok).length;
      return `${mean(runs.map(([time]) => time)).toFixed(1)} (${reached} of ${runs.length})`.padEnd(20);
    }).join("").trimEnd());
  }

  const body = ["speed", "scent", "sense_distance"];
  out.push("", "Body numbers in the answers, lowest to highest", "",
    `${" ".repeat(19)}${body.map((b) => b.padEnd(16)).join("").trimEnd()}`);
  for (const name of models) {
    const mine = saved.filter((a) => a.record.name === name).map((a) => a.entry.body);
    out.push(name.padEnd(19) + body.map((b) => {
      const list = mine.map((one) => one[b]);
      return `${Math.min(...list)} to ${Math.max(...list)}`.padEnd(16);
    }).join("").trimEnd());
  }

  out.push("", "What the service reports", "",
    "model              cost      tokens out  of them thinking  answered by");
  for (const name of models) {
    const mine = saved.filter((a) => a.record.name === name).map((a) => a.reply);
    const sum = (pick) => mine.reduce((a, r) => a + pick(r), 0);
    out.push([name.padEnd(18), `$${sum((r) => r.usage.cost).toFixed(3)}`.padEnd(9),
      String(sum((r) => r.usage.completion_tokens)).padEnd(11),
      String(sum((r) => r.usage.completion_tokens_details.reasoning_tokens)).padEnd(17),
      [...new Set(mine.map((r) => r.provider))].sort().join(", ")].join(" "));
  }
  return `${out.join("\n")}\n`;
}

/** One dot for each answer, one line for each model. */
export function chart() {
  const { answers: rows } = json("pilot/scores.json");
  const names = {
    "claude-opus-5-5": "Claude Opus 5.5", "claude-sonnet-5-6": "Claude Sonnet 5.6", "gpt-6-1-sol": "GPT-6.1 Sol",
  };
  const [left, right, top, step] = [150, 700, 58, 46];
  const [ink, soft, line, paper] = ["#1f1f1d", "#55544f", "#e4e3dd", "#fcfcfb"];
  const bottom = top + step * 3;
  const height = bottom + 52;
  const x = (score) => left + ((score - 900) / 200) * (right - left);
  const middle = (at, y, words) =>
    `<text x="${at}" y="${y}" font-size="12" text-anchor="middle" fill="${soft}">${words}</text>`;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 740 ${height}" font-family="system-ui, sans-serif"`,
    '  role="img" aria-labelledby="t">',
    '<title id="t">End score of 30 answers, ten for each model.</title>',
    `<rect width="740" height="${height}" rx="6" fill="${paper}"/>`,
    `<text x="20" y="28" font-size="15" font-weight="600" fill="${ink}">End score of each answer</text>`,
  ];
  for (const tick of [900, 950, 1000, 1050, 1100]) {
    parts.push(`<line x1="${x(tick)}" x2="${x(tick)}" y1="${top - 8}" y2="${bottom}" stroke="${line}"/>`);
    parts.push(middle(x(tick), bottom + 18, tick.toLocaleString("en-US")));
  }
  const others = beside();
  for (const [name, words] of [["default colony", "default colony"], ["best fixed setup of a search", "best fixed setup"]]) {
    const at = x(others[name]).toFixed(1);
    parts.push(`<line x1="${at}" x2="${at}" y1="${top - 8}" y2="${bottom}" stroke="#6b6a64" stroke-dasharray="4 3"/>`);
    parts.push(middle(at, top - 14, words));
  }
  parts.push(middle((left + right) / 2, bottom + 40,
    "food, colony size and long lives, on 48 hidden worlds; more is better"));
  Object.entries(names).forEach(([id, name], i) => {
    const y = top + step * (i + 0.5);
    parts.push(`<text x="20" y="${y + 4}" font-size="13" fill="${ink}">${name}</text>`);
    for (const r of rows.filter((one) => one.name === id)) {
      parts.push(`<circle cx="${x(r.score).toFixed(1)}" cy="${y}" r="6" fill="#2a78d6" fill-opacity="0.75"`
        + ` stroke="${paper}" stroke-width="2"/>`);
    }
  });
  return `${parts.join("\n")}\n</svg>\n`;
}

async function times() {
  const arena = await import("../../arena/index.js");
  const { loadArenaEngine } = await import("../../arena/loader.mjs");
  const { fingerprint, readKeyFile, seedsFromKey } = await import("../../arena/bench/worlds.mjs");
  const engine = await loadArenaEngine({ modulePath: process.env.AI_ANT_WASM || resolve("build/ant.wasm") });
  // Secret until the answers were scored. It makes the 48 seeds.
  const key = readKeyFile(here("pilot/world-key.txt"));
  const list = [...answers().map(({ id, entry }) => [id, entry]),
    ...HOUSE.map((name) => [`house/${name}`, json(`../../arena/entries/${name}.json`)])];
  const rows = list.map(([name, entry]) => {
    const row = Object.fromEntries(TASKS.map(({ id }) => [id, []]));
    for (const [world, seeds] of Object.entries(seedsFromKey(key))) {
      for (const seed of seeds) {
        const done = worldTimes(arena, engine.module, entry, { seed, world });
        for (const [id, { time, reached }] of Object.entries(done)) row[id].push([time, reached ? 1 : 0]);
      }
    }
    return { name, ...row };
  });
  return format({ engineSha256: engine.sha256, fingerprint: fingerprint(key), rows });
}

const format = ({ rows, ...head }) =>
  `${JSON.stringify(head).slice(0, -1)},"rows":[\n${rows.map((row) => JSON.stringify(row)).join(",\n")}\n]}\n`;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = { report, chart, times }[process.argv[2]];
  if (!command) {
    console.error("usage: node docs/research/pilot.mjs report|chart|times");
    process.exit(2);
  }
  process.stdout.write(await command());
}
