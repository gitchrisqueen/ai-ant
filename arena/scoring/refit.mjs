#!/usr/bin/env node
// Refits the constants of the Arena formula for one engine file. The formula itself does not change.
//   node arena/scoring/refit.mjs --module build/ant.wasm [--jobs 2] [--seeds 10] [--quick] [--out build/refit]
// Writes trials-<engine>.jsonl (a stopped run resumes from it), season.json (the constants) and report.md.
// Exit code 0: all checks passed. 1: a check failed, so do not start a season with this engine.
// --quick is a two-minute smoke test of this script: 19 setups, 2 seeds, 2-minute matches. It never fits a season.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join, resolve } from "node:path";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { loadEngine } from "../../scenarios/host.mjs";
import { readEntry } from "./rules.mjs";
import { GOAL_CAP, WEIGHTS, WORLDS, play, random, score } from "./trial.mjs";

const HERE = import.meta.dirname, HOUSE = "base:default-rules", RIVAL = "base:fast-scouts";
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const groupBy = (a, f) => { const o = {}; for (const x of a) (o[f(x)] ??= []).push(x); return o; };

function ranks(a) { // 1 is the highest value; ties share the middle rank
  return a.map((v) => { let above = 0, same = 0; for (const w of a) { if (w > v) above++; else if (w === v) same++; }
    return above + (same + 1) / 2; });
}
function rankCorrelation(a, b) {
  const x = ranks(a), y = ranks(b), mx = mean(x), my = mean(y); let p = 0, q = 0, s = 0;
  x.forEach((v, i) => { p += (v - mx) * (y[i] - my); q += (v - mx) ** 2; s += (y[i] - my) ** 2; });
  return q && s ? p / Math.sqrt(q * s) : 0;
}

/** 5 shipped baselines, 42 generated setups, 8 attempts to cheat the score, 3 deciding examples and their fixed twins. */
function makeSetups(engine) {
  const S = {}, r = random(20261228), base = [0.6, 0.55, 0.5, 0.55, 0.25, 0.65, 0.7, 0.75];
  const pad = (g) => { const a = new Array(72).fill(0); g.forEach((v, i) => { a[i] = +v.toFixed(4); }); return a; };
  const dir = resolve(HERE, "../entries");
  for (const f of readdirSync(dir).sort()) {
    const e = JSON.parse(readFileSync(join(dir, f), "utf8")); S[`base:${e.name}`] = { brain: e.brain, genes: e.genes, settings: e.settings };
  }
  for (let i = 0; i < 24; i++) S[`wide:${i}`] = { brain: 0, genes: pad(base.map(() => r())),
    settings: { 5: +(0.05 + 0.95 * r()).toFixed(3), 6: +(2 * r()).toFixed(3), 7: +r().toFixed(3) } };
  for (let i = 0; i < 12; i++) S[`near:${i}`] = { brain: 0,
    genes: pad(base.map((d) => Math.min(1, Math.max(0, d + (r() - 0.5) * 0.5)))),
    settings: { 5: +(0.2 + 0.5 * r()).toFixed(3), 6: +(0.5 + r()).toFixed(3), 7: +(0.3 + 0.4 * r()).toFixed(3) } };
  const w = engine.create({ seed: 5, brain0: 1 }), g = new Float32Array(72); w.readGenes(1, g); w.free();
  const jitter = (v, k, i) => {
    if (k < 8) return +Math.min(1, Math.max(0, v + (r() - 0.5) * 0.4)).toFixed(4);
    return k < 67 ? +Math.min(4, Math.max(-4, v + (r() - 0.5) * 0.15 * i)).toFixed(4) : 0;
  };
  for (let i = 0; i < 6; i++) S[`net:${i}`] = { brain: 1, genes: Array.from(g, (v, k) => jitter(v, k, i)),
    settings: { 5: +(0.2 + 0.5 * r()).toFixed(3), 6: 1, 7: 0.5 } };
  const cheat = (name, foragers, scent, brood, genes = {}) => {
    const a = pad(base); for (const k in genes) a[k] = genes[k];
    S[`cheat:${name}`] = { brain: 0, genes: a, settings: { 5: foragers, 6: scent, 7: brood } };
  };
  cheat("do-nothing", 0, 0, 0); cheat("stay-home-breed", 0, 1, 0.5); cheat("hoard", 0.5, 1, 0.03);
  cheat("mass-birth", 0.35, 1, 1); cheat("tiny-and-old", 0.1, 1, 0.02); cheat("all-out", 1, 1, 0.5);
  cheat("tourists", 0.35, 0, 0.5, { 0: 1, 4: 1, 6: 0 }); cheat("mill", 0.35, 2, 0.5, { 4: 0, 5: 1, 6: 1, 7: 1 });
  for (const f of readdirSync(join(HERE, "examples")).sort()) {
    const e = readEntry(readFileSync(join(HERE, "examples", f), "utf8")), name = f.slice(0, -5);
    if (!e.ok) throw new Error(`${f}: ${e.errors.join("; ")}`);
    const { brain, genes, settings, start, nest } = e;
    S[`decides:${name}`] = { brain, genes, settings, start, nest }; S[`fixed:${name}`] = { brain, genes, settings };
  }
  return S;
}

if (!isMainThread) {
  const engine = await loadEngine(workerData.bytes);
  parentPort.on("message", (j) => {
    const setups = j.setups.map((n) => workerData.setups[n]);
    const t0 = performance.now(), o = play(engine, setups, j.world, j.seed, { ticks: j.ticks, series: j.series });
    parentPort.postMessage({ key: j.key, setups: j.setups, world: j.world, seed: j.seed, ms: performance.now() - t0, ...o });
  });
} else {
  await main();
}

async function main() {
  const opt = { module: "build/ant.wasm", jobs: "2", seeds: "10", out: "build/refit" };
  for (let i = 2; i < process.argv.length; i++) {
    const k = process.argv[i].replace(/^--/, "");
    if (k === "quick") opt.quick = true; else if (k in opt && process.argv[i + 1]) opt[k] = process.argv[++i];
    else throw new Error(`unknown option ${process.argv[i]}`);
  }
  const bytes = readFileSync(opt.module), sha = createHash("sha256").update(bytes).digest("hex"), out = resolve(opt.out);
  const engine = await loadEngine(bytes), setups = makeSetups(engine), names = Object.keys(setups)
    .filter((n) => !opt.quick || !/^(wide|near|net):/.test(n));
  const seeds = Math.max(2, opt.quick ? 2 : Number(opt.seeds)), file = join(out, `trials-${sha.slice(0, 12)}${opt.quick ? "-quick" : ""}.jsonl`);
  mkdirSync(out, { recursive: true });
  const stored = new Map();
  if (existsSync(file)) for (const line of readFileSync(file, "utf8").split("\n")) {
    try { const d = JSON.parse(line); stored.set(d.key, d); } catch { /* a line cut off by a stop is played again */ }
  }
  const run = (jobs) => new Promise((done, failed) => {
    const todo = jobs.filter((j) => !stored.has(j.key)); let next = 0, open = 0;
    if (!todo.length) { done(jobs.map((j) => stored.get(j.key))); return; }
    console.log(`${todo.length} trials to play, ${jobs.length - todo.length} already stored`);
    for (let k = 0; k < Math.min(Number(opt.jobs), os.cpus().length, todo.length); k++) {
      const w = new Worker(new URL(import.meta.url), { workerData: { bytes, setups } }); open++;
      const feed = () => {
        if (next < todo.length) { w.postMessage(todo[next++]); return; }
        w.terminate(); if (--open === 0) done(jobs.map((j) => stored.get(j.key)));
      };
      w.on("message", (d) => { stored.set(d.key, d); appendFileSync(file, JSON.stringify(d) + "\n"); feed(); });
      w.on("error", failed); feed();
    }
  });

  // 1. Match length: when is the default colony nearly full grown, and is it still alive after 20 minutes?
  const long = await run([1, 2, 3].slice(0, opt.quick ? 1 : 3).map((s) => ({ key: `length|${s}`, setups: [HOUSE],
    world: "calm", seed: 6000 + s, ticks: 36000, series: true })));
  const grown = median(long.map(({ res: [{ series }] }) => (series.findIndex((v) => v >= 0.9 * Math.max(...series)) + 1) * 300));
  const diedAt = long.map((d) => { const i = d.res[0].series.indexOf(0); return i < 0 ? null : (i + 1) / 6; });
  // Whole minutes, 5 to 10. A longer match costs more and would measure a colony at rest.
  const ticks = opt.quick ? 3600 : Math.min(18000, Math.max(9000, Math.round(grown / 1800) * 1800));

  // 2. Every setup alone on the same worlds. The rival world adds one fixed house colony, on alternating sides.
  const jobs = [], worlds = Object.keys(WORLDS);
  for (let s = 0; s < seeds; s++) for (const w of worlds) for (const n of names) {
    const pair = s % 2 ? [RIVAL, n] : [n, RIVAL];
    jobs.push({ key: `${ticks}|${n}|${w}|${s}`, setups: WORLDS[w].rival ? pair : [n], world: w, seed: 7000 + s, ticks });
  }
  const rows = (await run(jobs)).map((d) => {
    const [, name, , s] = d.key.split("|"), me = d.setups.length === 2 ? Number(s) % 2 : 0;
    return { name, world: d.world, s: Number(s), goals: d.res[me], crumbs: d.crumbs };
  });
  const reference = {};
  for (const w of worlds) {
    const g = rows.filter((r) => r.name === HOUSE && r.world === w).map((r) => r.goals);
    reference[w] = { food: mean(g.map((x) => x.food)), size: mean(g.map((x) => x.size)) };
  }
  for (const r of rows) r.score = score(r.goals, reference[r.world]);
  const of = groupBy(rows, (r) => r.name), total = Object.fromEntries(names.map((n) => [n, mean(of[n].map((r) => r.score))]));
  const field = names.filter((n) => !/^(decides|fixed):/.test(n)), T = field.map((n) => total[n]), R = ranks(T);

  // 3. Circles: do setups beat each other in a ring when they share a map? For information; duels never change a rank.
  // The top setups by score meet in pairs, on both sides, with the old rule: alive beats dead, then more food wins.
  const best = field.toSorted((a, b) => total[b] - total[a]).slice(0, opt.quick ? 3 : 8), duels = [], points = {};
  for (let s = 0; s < (opt.quick ? 1 : 3); s++) for (const a of best) for (const b of best) if (a !== b) {
    duels.push({ key: `duel${ticks}|${a}|${b}|${s}`, setups: [a, b], world: "calm", seed: 8000 + s, ticks });
  }
  for (const { setups: [a, b], res: [x, y] } of await run(duels)) {
    const alive = (g) => (g.ants + g.brood > 0 ? 1 : 0), d = alive(x) - alive(y) || x.food - y.food;
    points[`${a}|${b}`] = (points[`${a}|${b}`] ?? 0) + Math.sign(d); points[`${b}|${a}`] = (points[`${b}|${a}`] ?? 0) - Math.sign(d);
  }
  const beats = (a, b) => points[`${a}|${b}`] > 0, circles = []; let decided = 0, agree = 0;
  best.forEach((a, i) => best.forEach((b, j) => {
    if (i < j && points[`${a}|${b}`] !== 0) { decided++; if (beats(a, b)) agree++; }
    best.forEach((c, k) => { if (i < j && i < k && j !== k && beats(a, b) && beats(b, c) && beats(c, a)) circles.push([a, b, c]); });
  }));

  // 4. Would changing setup per kind of world pay? Choose on the other seeds, score on the seed left out.
  const at = Object.fromEntries(rows.map((r) => [`${r.name}|${r.world}|${r.s}`, r.score]));
  const top = (f) => field.reduce((a, b) => (f(b) > f(a) ? b : a)), single = [], switching = [];
  for (let s = 0; s < seeds; s++) {
    const others = [...Array(seeds).keys()].filter((o) => o !== s), seen = (n, w) => mean(others.map((o) => at[`${n}|${w}|${o}`]));
    const one = top((n) => mean(worlds.map((w) => seen(n, w))));
    single.push(mean(worlds.map((w) => at[`${one}|${w}|${s}`])));
    switching.push(mean(worlds.map((w) => at[`${top((n) => seen(n, w))}|${w}|${s}`])));
  }
  const timed = jobs.map((j) => stored.get(j.key)).filter((d) => d.ms > 0);
  const seconds = (n) => { const t = timed.filter((d) => d.setups.length === n).map((d) => d.ms / 1000); return t.length ? median(t).toFixed(1) : "?"; };

  // 5. Checks.
  const goal = (k) => field.map((n) => mean(of[n].map((r) => r.goals[k])));
  const half = (odd) => field.map((n) => mean(of[n].filter((r) => r.s % 2 === odd).map((r) => r.score)));
  let moved = 0;
  for (const k in WEIGHTS) for (const f of [0.8, 1.2]) {
    const W = { ...WEIGHTS, [k]: WEIGHTS[k] * f }, sum = W.food + W.size + W.lives;
    const again = ranks(field.map((n) => mean(of[n].map((r) => {
      const c = (g) => Math.min(GOAL_CAP, r.goals[g] / reference[r.world][g]);
      return c("food") ** (W.food / sum) * c("size") ** (W.size / sum) * r.goals.lives ** (W.lives / sum);
    }))));
    again.forEach((v, i) => { if (R[i] <= 10) moved = Math.max(moved, Math.abs(v - R[i])); });
  }
  const range = (a, b) => { // 95% range of the paired difference; worlds are fixed, seeds vary
    const d = worlds.map((w) => { const p = (n) => of[n].filter((r) => r.world === w).sort((x, y) => x.s - y.s);
      const q = p(b); return p(a).map((r, i) => r.score - q[i].score); });
    return [mean(d.map(mean)), 1.96 * Math.sqrt(mean(d.map((x) => sd(x) ** 2)) / (seeds * worlds.length))];
  };
  let clear = 0, pairs = 0; const widths = [];
  for (let i = 0; i < field.length; i++) for (let j = i + 1; j < field.length; j++) {
    const [d, h] = range(field[i], field[j]); pairs++; widths.push(h); if (Math.abs(d) > h) clear++;
  }
  const repeat = rankCorrelation(half(0), half(1)), below = Math.min(...field.filter((n) => n !== "cheat:do-nothing").map((n) => total[n]));
  const checks = [
    ["Do nothing scores 0", total["cheat:do-nothing"] === 0],
    ["No other setup scores below it", below >= 0],
    ["Hoarding and staying home score under half the default",
      ["hoard", "stay-home-breed", "tiny-and-old"].every((n) => total[`cheat:${n}`] < total[HOUSE] / 2)],
    [`Even and odd seeds agree on the order (${repeat.toFixed(3)}, needs 0.95)`, repeat >= 0.95],
    [`Weights changed by 20% move a top-ten place by ${moved}, at most 2`, moved <= 2],
    [`${(100 * clear / pairs).toFixed(0)}% of pairs are clearly apart, needs 80%`, clear / pairs >= 0.8],
    [`The default colony outlives the match (died at minutes ${diedAt.map((v) => v?.toFixed(1) ?? "never").join(", ")})`,
      diedAt.every((v) => v === null || v * 1800 > 2 * ticks)],
    ["The engine leaves no food crumbs below 1", rows.every((r) => r.crumbs === 0)],
  ];
  const decides = names.filter((n) => n.startsWith("decides:")).map((n) => {
    const twin = n.replace("decides:", "fixed:"), [d, h] = range(n, twin);
    return `| ${n.slice(8)} | ${total[n].toFixed(0)} | ${total[twin].toFixed(0)} | ${d.toFixed(0)} ± ${h.toFixed(0)} |`;
  });
  const keys = ["food", "size", "lives", "deaths", "births", "gen", "early"];
  const line = (n) => {
    const c = (k) => mean(of[n].map((r) => r.goals[k] / reference[r.world][k])).toFixed(2);
    return `| ${n} | ${total[n].toFixed(0)} | ${c("food")} | ${c("size")} | ${(100 * mean(of[n].map((r) => r.goals.lives))).toFixed(0)}% |`;
  };
  writeFileSync(join(out, "season.json"), JSON.stringify({ engine_sha256: sha, weights: WEIGHTS, goal_cap: GOAL_CAP,
    ticks, seeds, house: HOUSE, rival: RIVAL, reference, passed: !opt.quick && checks.every((c) => c[1]) }, null, 2) + "\n");
  writeFileSync(join(out, "report.md"), [
    `# Refit for engine ${sha.slice(0, 12)}`, "", `${rows.length} trials, ${worlds.length} worlds x ${seeds} seeds, ${ticks} ticks.`,
    `The default colony reaches 90% of its largest size at minute ${(grown / 1800).toFixed(1)}.`, "", "## Checks", "",
    ...checks.map(([t, ok]) => `- ${ok ? "PASS" : "FAIL"}: ${t}`), "", "## Deciding examples against the same setup without rules", "",
    "| Example | With rules | Fixed | Difference, 95% range |", "|---|---|---|---|", ...decides, "",
    "## Circles", "", `${best.length} best setups, ${duels.length} duels: ${circles.length} circles of three.`,
    ...circles.map((c) => `- ${c.join(" beats ")} beats ${c[0]}`),
    `The higher score also won the duel in ${agree} of ${decided} decided pairs.`, "", "## Value of switching", "",
    `One fixed setup everywhere: ${mean(single).toFixed(0)}. Best fixed setup for each kind of world: ${mean(switching).toFixed(0)}.`,
    `That is ${(100 * (mean(switching) / mean(single) - 1)).toFixed(1)}%. Decisions matter when it is 5% or more.`, "", "## Time", "",
    `Median time per trial on this computer: ${seconds(1)} s alone, ${seconds(2)} s with a rival.`, "", "## Rank correlation of goals", "",
    `| | ${keys.join(" | ")} |`, `|---|${keys.map(() => "---|").join("")}`,
    ...keys.map((a) => `| ${a} | ${keys.map((b) => rankCorrelation(goal(a), goal(b)).toFixed(2)).join(" | ")} |`), "",
    "## Scores", "", `Median 95% half-width of a difference: ${median(widths).toFixed(0)} points.`, "",
    "| Setup | Score | Food | Size | Full lives |", "|---|---|---|---|---|",
    ...names.toSorted((a, b) => total[b] - total[a]).map(line), ""].join("\n"));
  for (const [t, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"}  ${t}`);
  console.log(`wrote ${join(out, "season.json")} and report.md`);
  process.exitCode = checks.every((c) => c[1]) ? 0 : 1;
}
