#!/usr/bin/env node
// The measurements of gene-logic.md: how today's numbers make a score, and whether one idea changes that.
//   ./dev wasm                                               # at commit b7f249f this builds the engine e73359358ee9 of both studies
//   node docs/research/gene-logic-run.mjs --stage screen --shard 0/3 --out build/gene-logic/a0.jsonl
//   node docs/research/gene-logic-run.mjs --report            # reads every .jsonl in the folder, writes gene-logic.txt
// Stages, in order, each needs all shards of the one before: screen and luck; then for each --arm: single, first, second,
// finalists, proof. Exit 3: time is up (--minutes), run the same command again. The plan is in gene-logic-plan.md.
// Another engine is named with AI_ANT_WASM. The arm "home" needs one with gene 71: see "Not merged" in gene-logic.md.
// The second study, Far side as two worlds, is `--arm edges` with the stages first, second, finalists and proof, and
// `--arm edges --report`. It has its own folder, build/gene-logic-edges, and its own output, gene-logic-edges.txt.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { random } from "../../arena/scoring/trial.mjs";
import { loadEngine } from "../../scenarios/host.mjs";
import { NESTS, WORLDS, WORLD_HEIGHT, WORLD_KEYS, WORLD_TICKS, WORLD_WIDTH, withEvents } from "../../web/arena-worlds.js";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
// Every number is held as a share of its legal range, 0 to 1. `centre` is the best fixed setup of strategies.md.
const NUMBERS = [
  { name: "speed", gene: 0, start: 0.6, centre: 0.47 },
  { name: "sense distance", gene: 1, start: 0.55, centre: 0.31 },
  { name: "sense angle", gene: 2, start: 0.5, centre: 0.5 },
  { name: "turn", gene: 3, start: 0.55, centre: 0.55 },
  { name: "wander", gene: 4, start: 0.25, centre: 0.25 },
  { name: "scent pull", gene: 6, start: 0.7, centre: 0.7 },
  { name: "scent", key: 6, max: 2, start: 0.5, centre: 0.215 }, // scent laid and trail multiply it: one number
  { name: "outside", key: 5, max: 1, start: 0.35, centre: 0.39 },
];
// An arm is an engine with one idea switched on. `keys` are set for the world, `extra` are more numbers.
const ARMS = {
  today: { keys: [], extra: [] },
  home: { keys: [], extra: [{ name: "stay-home gene", gene: 71, start: 0, box: [0, 1] }] }, // needs the engine with gene 71
};
const numbersOf = (arm) => [...NUMBERS, ...ARMS[arm].extra];
const IDS = WORLDS.map((w) => w.id);
const SEEDS = { screen: 930001, repeat: 930002, single: [930003, 930004], search: 930005, dice: "930005/930009", finalists: [930006, 930007],
  proof: [930011, 930012, 930013, 930014, 930015, 930016, 930017, 930018] };
const HALF = 0.2; // the near box: this far around the centre
// Far side split by the edge that the seed picks. The rule for the seeds: count up from 930101. A seed whose food lies in
// the left half, near the colony, goes to "near", any other to "far". Each edge takes its first 13 seeds: 2 to search on,
// 3 for the finalists, 8 for the proof. The rule reads the map only, never a match.
const EDGE_ENGINE = "e73359358ee9"; // today's engine, the one of the first study
const edgeOf = (seed) => (WORLDS.find((w) => w.id === "far-side").events(seed).find((e) => e.kind === "food").x < WORLD_WIDTH / 2 ? "near" : "far");
const EDGES = { near: [], far: [] };
for (let seed = 930101; EDGES.near.length < 13 || EDGES.far.length < 13; seed++) if (EDGES[edgeOf(seed)].length < 13) EDGES[edgeOf(seed)].push(seed);
for (const [edge, s] of Object.entries(EDGES)) EDGES[edge] = { search: s.slice(0, 2), finalists: s.slice(2, 5), proof: s.slice(5) };
const round = (x) => Math.round(x * 1000) / 1000;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const variance = (xs) => { const m = mean(xs); return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1); };

// ---- one match: the setup alone on the left, rules version 2 ----
function play(engine, arm, x, worldId, seed) {
  // "930005/930009": the map of the first seed, the dice of the second
  const [map, dice] = String(seed).split("/").map(Number);
  const world = withEvents(engine, WORLDS.find((w) => w.id === worldId).events(map)).create({ seed: dice ?? map, width: WORLD_WIDTH,
    height: WORLD_HEIGHT, maxAnts: 5000, colonies: 2, brain0: 0, brain1: 0 });
  const set = (key, value) => { if (!world.set(0, key, value)) throw new Error(`the engine refused key ${key} = ${value}`); };
  for (const [key, value] of Object.entries(WORLD_KEYS)) set(Number(key), value);
  for (const key of [23, 24, 25]) set(key, 1);
  for (const [key, value] of ARMS[arm].keys) set(key, value);
  const genes = new Float32Array(72);
  [0.6, 0.55, 0.5, 0.55, 0.25, 0.65, 0.7, 0.75].forEach((v, i) => { genes[i] = v; });
  numbersOf(arm).forEach((n, i) => { if (n.gene !== undefined) genes[n.gene] = (n.min ?? 0) + x[i] * ((n.max ?? 1) - (n.min ?? 0)); });
  if (!world.setFounder(0, genes)) throw new Error("the engine refused the genes");
  numbersOf(arm).forEach((n, i) => { if (n.key) set(n.key, x[i] * n.max); });
  world.input(4, NESTS[1].x, NESTS[1].y, 60);
  world.step(WORLD_TICKS);
  const st = new Float32Array(25);
  world.readStats(1, st);
  if (st[1] !== 0 || st[10] !== 0) throw new Error("the empty side is not empty");
  world.readStats(0, st);
  const out = { food: st[10], size: (st[21] * 16_777_216 + st[22]) / WORLD_TICKS, lives: st[7] ? st[20] / st[7] : 1, hash: String(world.hash()) };
  world.free();
  return out;
}

// ---- setups ----
/** Latin hypercube: every number is spread evenly over its box. */
function spread(rand, count, boxes) {
  const columns = boxes.map(([lo, hi]) => {
    const order = Array.from({ length: count }, (_, i) => i);
    for (let i = count - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    return order.map((k) => round(lo + ((k + rand()) / count) * (hi - lo)));
  });
  return Array.from({ length: count }, (_, i) => columns.map((c) => c[i]));
}
const wide = (arm) => numbersOf(arm).map(() => [0, 1]);
const near = (arm) => numbersOf(arm).map((n) => n.box ?? [Math.max(0, n.centre - HALF), Math.min(1, n.centre + HALF)]);
const START = (arm) => numbersOf(arm).map((n) => n.start);
const WIDE = spread(random(930100), 192, wide("today"));
const FIRST = Object.fromEntries(Object.keys(ARMS).map((arm) => [arm, spread(random(930101), 96, near(arm))]));
const STEPS = [0.1, 0.35, 0.6, 0.85];
const single = (arm) => [START(arm), ...START(arm).flatMap((_, i) => STEPS.map((v) => START(arm).with(i, v)))];

// ---- what has been played ----
class Played {
  constructor() { this.map = new Map(); }
  key(arm, x, world, seed) { return [arm, x.join(","), world, seed].join("|"); }
  add(r) { this.map.set(r.key, r); }
  raw(arm, x, world, seed) {
    const r = this.map.get(this.key(arm, x, world, seed));
    if (!r) throw new Error(`not played yet: ${this.key(arm, x, world, seed)}`);
    return r.food ** 0.4 * r.size ** 0.4 * r.lives ** 0.2;
  }
  /** The Arena's score: the default colony of the same arm, world and seed is 1000. Without the cap of 3. */
  score(arm, x, world, seed) { return 1000 * this.raw(arm, x, world, seed) / this.raw(arm, START(arm), world, seed); }
  value(arm, x, seeds, worlds = IDS) { return mean(seeds.flatMap((s) => worlds.map((w) => this.score(arm, x, w, s)))); }
}
const best = (list, value, count = 1) => list.map((x) => [value(x), x]).sort((a, b) => b[0] - a[0]).slice(0, count).map(([, x]) => x);

/** 64 changed copies: two for each of the best 16, half of the parents good on average, half good in one world. */
function second(arm, played) {
  const rand = random(930102), list = FIRST[arm];
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const parents = [...best(list, (x) => played.value(arm, x, [SEEDS.search]), 16),
    ...IDS.flatMap((w) => best(list, (x) => played.value(arm, x, [SEEDS.search], [w]), 4))];
  return parents.flatMap((p) => [0, 1].map(() => p.map((v) => (rand() < 0.5 ? v : round(Math.min(1, Math.max(0, v + 0.12 * normal())))))));
}
const searched = (arm, played) => [START(arm), ...FIRST[arm], ...second(arm, played)];
const unique = (list) => [...new Map(list.map((x) => [x.join(","), x])).values()];
function finalists(arm, played) {
  const list = unique(searched(arm, played)), s = [SEEDS.search];
  return unique([...best(list, (x) => played.value(arm, x, s), 8), ...IDS.flatMap((w) => best(list, (x) => played.value(arm, x, s, [w]), 4))]);
}
/** What the search ends with: the best overall, the best of each world, and every number at its best single value. */
function winners(arm, played) {
  const list = finalists(arm, played), s = [SEEDS.search, ...SEEDS.finalists];
  const alone = START(arm).map((v, i) => best([v, ...STEPS], (t) => played.value(arm, START(arm).with(i, t), SEEDS.single))[0]);
  return { all: best(list, (x) => played.value(arm, x, s))[0], alone,
    ...Object.fromEntries(IDS.map((w) => [w, best(list, (x) => played.value(arm, x, s, [w]))[0]])) };
}
function jobs(stage, arm, played) {
  const of = (list, seeds) => unique([START(arm), ...list]).flatMap((x) => seeds.flatMap((seed) => IDS.map((world) => ({ arm, x, world, seed }))));
  if (stage === "screen") return [...of(WIDE, [SEEDS.screen]), ...of(WIDE.slice(0, 48), [SEEDS.repeat]), ...of(FIRST.today, [SEEDS.search]), ...of(FIRST.today.slice(0, 32), [SEEDS.repeat])];
  if (stage === "luck") return of(FIRST.today.slice(0, 32), [SEEDS.dice]);
  if (stage === "single") return of(single(arm), SEEDS.single);
  if (stage === "first") return of(FIRST[arm], [SEEDS.search]);
  if (stage === "second") return of(second(arm, played), [SEEDS.search]);
  if (stage === "finalists") return of(finalists(arm, played), SEEDS.finalists);
  if (stage === "proof") return of(Object.values(winners(arm, played)), SEEDS.proof);
  throw new Error(`unknown stage ${stage}`);
}

// ---- Far side as two worlds ----
const EDGE_BOXES = near("today").map((box, i) => (NUMBERS[i].name === "outside" ? [0.05, 0.85] : box)); // wide, or the box would decide
const EDGE_FIRST = spread(random(930103), 96, EDGE_BOXES); // the same 96 for both edges
const FAR = ["far-side"];
/** 4 changed copies of each of the best 16 at this edge. */
function edgeSecond(edge, played) {
  const rand = random(edge === "near" ? 930104 : 930105), normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  return best(EDGE_FIRST, (x) => played.value("today", x, EDGES[edge].search, FAR), 16)
    .flatMap((p) => [0, 1, 2, 3].map(() => p.map((v) => (rand() < 0.5 ? v : round(Math.min(1, Math.max(0, v + 0.12 * normal())))))));
}
const edgeFinalists = (edge, played) => best(unique([START("today"), ...EDGE_FIRST, ...edgeSecond(edge, played)]), (x) => played.value("today", x, EDGES[edge].search, FAR), 16);
const edgeWinner = (edge, played) => best(edgeFinalists(edge, played), (x) => played.value("today", x, [...EDGES[edge].search, ...EDGES[edge].finalists], FAR))[0];
function edgeJobs(stage, played) {
  const of = (list, seeds) => unique([START("today"), ...list]).flatMap((x) => seeds.map((seed) => ({ arm: "today", x, world: "far-side", seed })));
  const each = (f) => Object.keys(EDGES).flatMap(f);
  if (stage === "first") return each((e) => of(EDGE_FIRST, EDGES[e].search));
  if (stage === "second") return each((e) => of(edgeSecond(e, played), EDGES[e].search));
  if (stage === "finalists") return each((e) => of(edgeFinalists(e, played), EDGES[e].finalists));
  if (stage === "proof") { const w = each((e) => [edgeWinner(e, played)]); return each((e) => of(w, EDGES[e].proof)); }
  throw new Error(`unknown stage ${stage}`);
}
/** Not in the plan of the edges: made after the proof was read, from the saved matches. It decides nothing. */
function edgeAfterText(played) {
  const w = { near: edgeWinner("near", played), far: edgeWinner("far", played) }, raw = (x, s) => played.raw("today", x, "far-side", s), start = START("today");
  const lost = (x, edge, part) => EDGES[edge][part].map((s) => 1 - raw(x, s) / raw(w[edge], s));
  const both = unique([start, ...EDGE_FIRST]).map((x) => ({ x, near: mean(lost(x, "near", "search")), far: mean(lost(x, "far", "search")) }));
  const even = both.reduce((a, b) => (Math.max(b.near, b.far) < Math.max(a.near, a.far) ? b : a));
  return ["## Checked afterwards, not in the plan", "",
    `- The default colony against each edge's best setup, on the proof maps: loses ${text(range(lost(start, "near", "proof")))} at the near edge and ${text(range(lost(start, "far", "proof")))} at the far edge.`,
    `- One setup for both edges, from the search only: ${both.length} setups played the 2 search maps of both edges. The one whose larger loss is smallest loses ${pc(even.near)}% at the near edge and ${pc(even.far)}% at the far edge, against each edge's best setup. It is picked and scored on the same maps, so luck makes this too small. It is ${show("today", even.x)}.`, "",
    ...searchText(Object.keys(EDGES).map((e) => [`${e} edge`, [unique([start, ...EDGE_FIRST]), edgeSecond(e, played), edgeFinalists(e, played)]]))];
}
/** How many different setups each search played, from the same lists that made the matches. */
function searchText(rows) {
  return ["## How many setups were searched", "", "| Search | First stage, with the default colony | New in the second stage | Together | Finalists, taken from these |", "|---|---|---|---|---|",
    ...rows.map(([name, [first, then, last]]) => { const all = unique([...first, ...then]).length; return `| ${name} | ${first.length} | ${all - first.length} | ${all} | ${last.length} |`; }), ""];
}
function edgeText(played) {
  const w = { near: edgeWinner("near", played), far: edgeWinner("far", played) }, raw = (x, s) => played.raw("today", x, "far-side", s);
  const loss = (from, to) => EDGES[to].proof.map((s) => 1 - raw(w[from], s) / raw(w[to], s)), pass = (q) => q.mean >= 0.1 && q.low > 0;
  const [there, back] = [loss("near", "far"), loss("far", "near")], [a, b] = [range(there), range(back)], each = (xs) => xs.map(pc).join(", ");
  return ["## Far side as two worlds", "", `The near edge's best setup loses ${text(a)} at the far edge: ${pass(a) ? "PASS" : "MISS"} (line 10%). By seed: ${each(there)}.`,
    `The far edge's best setup loses ${text(b)} at the near edge: ${pass(b) ? "PASS" : "MISS"} (line 10%). By seed: ${each(back)}.`,
    `Both ways: ${pass(a) && pass(b) ? "PASS" : "MISS"}.`, "",
    ...Object.entries(w).map(([e, x]) => `- Best of the ${e} edge: ${show("today", x)}. Score ${Object.keys(EDGES).map((t) => `${Math.round(played.value("today", x, EDGES[t].proof, FAR))} at the ${t} edge`).join(", ")}`),
    ...Object.entries(EDGES).map(([e, q]) => `- Seeds of the ${e} edge: search ${q.search.join(", ")}; finalists ${q.finalists.join(", ")}; proof ${q.proof.join(", ")}`), ""];
}

// ---- where the variance comes from ----
function solve(a, columns) { // Gauss-Jordan: returns the inverse of a
  const n = columns, m = a.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    [m[i], m[p]] = [m[p], m[i]];
    const d = m[i][i];
    for (let c = 0; c < 2 * n; c++) m[i][c] /= d;
    for (let r = 0; r < n; r++) if (r !== i && m[r][i]) { const f = m[r][i]; for (let c = 0; c < 2 * n; c++) m[r][c] -= f * m[i][c]; }
  }
  return m.map((row) => row.slice(n));
}
const LEGENDRE = [(t) => Math.sqrt(3) * t, (t) => Math.sqrt(5) * (3 * t * t - 1) / 2, (t) => Math.sqrt(7) * (5 * t ** 3 - 3 * t) / 2];
/** Curves of each number alone and products of two, on independent even inputs, so squared weights add up to variance. */
function basis(xs, boxes, degree) {
  const terms = [{ who: [], f: () => 1 }], k = boxes.length;
  for (let i = 0; i < k; i++) for (let d = 0; d < degree; d++) terms.push({ who: [i], f: (t) => LEGENDRE[d](t[i]) });
  for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) terms.push({ who: [i, j], f: (t) => 3 * t[i] * t[j] });
  const rows = xs.map((x) => { const t = x.map((v, i) => (2 * (v - boxes[i][0])) / (boxes[i][1] - boxes[i][0]) - 1); return terms.map((q) => q.f(t)); });
  const n = terms.length, xtx = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => rows.reduce((s, r) => s + r[a] * r[b], 0)));
  return { terms, rows, inverse: solve(xtx, n) };
}
function fit({ terms, rows, inverse }, y) {
  const n = terms.length, xty = Array.from({ length: n }, (_, a) => rows.reduce((s, r, i) => s + r[a] * y[i], 0));
  const w = inverse.map((row) => row.reduce((s, v, i) => s + v * xty[i], 0));
  const rest = y.map((v, i) => v - rows[i].reduce((s, r, a) => s + r * w[a], 0)), s2 = rest.reduce((s, v) => s + v * v, 0) / (y.length - n);
  const lever = rows.map((r) => r.reduce((s, v, a) => s + v * inverse[a].reduce((q, u, b) => q + u * r[b], 0), 0));
  const blind = 1 - mean(rest.map((v, i) => (v / (1 - lever[i])) ** 2)) / variance(y); // each setup predicted from the others
  // The luck in each squared weight is taken off
  return { part: terms.map((q, a) => ({ who: q.who, v: w[a] ** 2 - s2 * inverse[a][a] })).slice(1), blind };
}
/** Half the mean squared change of a score when `other` replaces `seed`. The move of a whole world is taken off. */
function change(xs, seed, other, value) {
  return mean(IDS.map((w) => { const d = xs.map((x) => value(x, w, other) - value(x, w, seed)); return variance(d) / 2; }));
}
function shares(played, xs, boxes, seed, again, dice, degree, value) {
  const y = xs.map((x) => IDS.map((w) => value(x, w, seed))), model = basis(xs, boxes, degree);
  const k = boxes.length, W = IDS.length, middle = y.map(mean), world = IDS.map((_, w) => mean(y.map((r) => r[w])));
  const second = change(xs.slice(0, again), seed, SEEDS.repeat, value); // another map and other dice
  const noise = dice ? change(xs.slice(0, again), seed, dice, value) : second;
  const out = { alone: Array(k).fill(0), pairs: new Map(), withWorld: Array(k).fill(0) };
  const setups = fit(model, middle);
  for (const { who, v } of setups.part) if (who.length === 1) out.alone[who[0]] += v; else out.pairs.set(who.join(), v);
  const blind = [setups.blind];
  let worldPairs = 0;
  IDS.forEach((_, j) => {
    const f = fit(model, y.map((r, i) => r[j] - middle[i]));
    blind.push(f.blind);
    for (const { who, v } of f.part) if (who.length === 1) out.withWorld[who[0]] += v / W; else worldPairs += v / W;
  });
  const between = Math.max(0, variance(middle) - noise / W);
  const cross = Math.max(0, mean(IDS.map((_, j) => mean(y.map((r, i) => (r[j] - middle[i] - world[j] + mean(middle)) ** 2)))) - noise * (W - 1) / W);
  const worldAlone = variance(world) * (W - 1) / W, total = between + cross + worldAlone + noise;
  const pairSum = [...out.pairs.values()].reduce((a, b) => a + b, 0), aloneSum = out.alone.reduce((a, b) => a + b, 0);
  return { ...out, pairSum, aloneSum, between, cross, worldPairs, worldAlone, noise, total, blind, map: second - noise };
}

// ---- report ----
const T95 = 2.365; // Student's t, 8 seeds
function range(xs) { const m = mean(xs), half = T95 * Math.sqrt(variance(xs) / xs.length); return { mean: m, low: m - half, high: m + half }; }
const pc = (x) => (100 * x).toFixed(1), text = (r) => `${pc(r.mean)}% (${pc(r.low)} to ${pc(r.high)})`;
function varianceText(played, title, xs, boxes, seed, again, dice, degree, value) {
  const s = shares(played, xs, boxes, seed, again, dice, degree, value), p = (v) => pc(v / s.total);
  const inPairs = (i) => [...s.pairs].filter(([k]) => k.split(",").includes(String(i))).reduce((a, [, v]) => a + v, 0);
  const moved = s.between + s.cross, joint = s.pairSum + s.cross;
  const top = s.alone.map((v, i) => [v + inPairs(i) + s.withWorld[i], NUMBERS[i].name]).sort((a, b) => b[0] - a[0])[0];
  const names = [...s.pairs].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k.split(",").map((i) => NUMBERS[i].name).join(" x ")} ${p(v)}`);
  return [`## ${title}`, "", "| Number | Alone, % | In pairs, % | With the world, % |", "|---|---|---|---|",
    ...NUMBERS.map((n, i) => `| ${n.name} | ${p(s.alone[i])} | ${p(inPairs(i))} | ${p(s.withWorld[i])} |`),
    `| All numbers | ${p(s.aloneSum)} | ${p(s.pairSum)} | ${p(s.cross)} |`, `| The world alone | ${p(s.worldAlone)} | | |`, `| ${dice ? "Luck: other dice on the same map" : "Another seed: new map and new dice"} | ${p(s.noise)} | | |`,
    `| Not explained: three or more numbers, sharper curves | ${p(s.between - s.aloneSum - s.pairSum)} | | |`, "",
    `A pair counts in both of its numbers, but once in "All numbers". Largest pairs: ${names.join("; ")}.`,
    `Of what the setup decides (${p(moved)}%), pairs and the world make ${pc(joint / moved)}%. The largest number, ${top[1]}, has a hand in ${pc(top[0] / moved)}%.`,
    ...(dice ? [`Beside this table: a new map of the same world changes the setups' scores by ${pc(s.map / s.total)}% of the total.`] : []),
    `Fit on setups it did not see: ${s.blind.map((b) => b.toFixed(2)).join(", ")} (mean, then what is special to ${IDS.join(", ")}).`, ""];
}
const show = (arm, x) => numbersOf(arm).map((n, i) => `${n.name} ${round((n.min ?? 0) + x[i] * ((n.max ?? 1) - (n.min ?? 0)))}`).join(", ");
function proofText(played, arm) {
  const w = winners(arm, played), S = SEEDS.proof, v = (x, seed, worlds) => played.value(arm, x, [seed], worlds);
  const gain = range(S.map((s) => v(w.all, s) / v(w.alone, s) - 1));
  const loss = (from, to) => S.map((s) => 1 - v(w[from], s, [to]) / v(w[to], s, [to]));
  const pairs = IDS.flatMap((from) => IDS.filter((to) => to !== from).map((to) => ({ from, to, xs: loss(from, to) })));
  const move = range(S.map((_, i) => mean(pairs.map((p) => p.xs[i])))), own = range(S.map((s) => mean(IDS.map((id) => v(w[id], s, [id]) / v(w.all, s, [id]) - 1))));
  return [`## Proof, ${arm}`, "", `1. The best setup beats every number at its best single value by ${text(gain)}: ${gain.mean >= 0.1 && gain.low > 0 ? "PASS" : "MISS"} (line 10%).`,
    `2. The best setup of one world, in another world, loses ${text(move)}, average of 12: ${move.mean >= 0.1 && move.low > 0 ? "PASS" : "MISS"} (line 10%).`,
    `Not a line: a setup of its own in each world gains ${text(own)} over the best single setup.`, "",
    "| Best setup of | " + IDS.map((id) => `loses in ${id}`).join(" | ") + " |", "|---|---|---|---|---|",
    ...IDS.map((from) => `| ${from} | ${IDS.map((to) => (from === to ? "" : text(range(loss(from, to))))).join(" | ")} |`), "",
    ...Object.entries(w).map(([n, x]) => `- ${n}: ${show(arm, x)}. Score ${Math.round(mean(S.map((s) => v(x, s))))}`), ""];
}
/** The two lines for the gene itself: worth 5% on the proof seeds, and no change to the world while it is 0. */
function geneText(played) {
  const [now, home] = ["today", "home"].map((arm) => winners(arm, played).all), S = SEEDS.proof;
  const gain = range(S.map((s) => played.value("home", home, [s]) / played.value("today", now, [s]) - 1));
  let same = 0, other = 0;
  for (const [key, r] of played.map) {
    const [arm, x, world, seed] = key.split("|"), off = arm === "today" && played.map.get(["home", `${x},0`, world, seed].join("|"));
    if (off) { if (off.hash === r.hash) same++; else other++; }
  }
  return ["## The gene itself", "", `3. The best setup with the gene scores ${text(gain)} more than the best setup of today's engine: ${gain.mean >= 0.05 && gain.low > 0 ? "PASS" : "MISS"} (line 5%).`,
    `4. With the gene at 0 the hash is that of today's engine in ${same} of ${same + other} matches played on both: ${same > 0 && other === 0 ? "PASS" : "MISS"}.`, ""];
}
/** Not in the plan: made after the proof was read, from the saved matches. It decides nothing. */
function afterText(played) {
  const xs = FIRST.today.slice(0, 32), S = SEEDS.proof, raw = (x, w, s) => played.raw("today", x, w, s);
  const special = (seed, worlds) => { // what is left of a score without the setup's mean and the world's mean
    const y = xs.map((x) => worlds.map((w) => played.score("today", x, w, seed))), c = worlds.map((_, j) => mean(y.map((q) => q[j])));
    return y.flatMap((q) => q.map((v, j) => v - mean(q) - c[j] + mean(c)));
  };
  const alike = (a, b) => { const [p, q] = [mean(a), mean(b)]; return a.reduce((t, v, i) => t + (v - p) * (b[i] - q), 0) / (a.length - 1) / Math.sqrt(variance(a) * variance(b)); };
  const maps = [SEEDS.search, SEEDS.repeat], pair = (worlds) => alike(...maps.map((m) => special(m, worlds))).toFixed(2);
  const far = (seed) => Math.round(Math.min(...WORLDS.find((w) => w.id === "far-side").events(seed).filter((e) => e.kind === "food").map((e) => Math.hypot(e.x - NESTS[0].x, e.y - NESTS[0].y))));
  const top = maps.map((m) => xs.reduce((a, x) => (raw(x, "far-side", m) > raw(a, "far-side", m) ? x : a)));
  const lost = (i) => pc(1 - raw(top[i], "far-side", maps[1 - i]) / raw(top[1 - i], "far-side", maps[1 - i]));
  const w = Object.fromEntries(Object.keys(ARMS).map((arm) => [arm, winners(arm, played)]));
  const gain = (arm, s) => played.value(arm, w[arm].all, [s]) / played.value(arm, w[arm].alone, [s]) - 1;
  const moves = (arm, s) => IDS.flatMap((from) => IDS.filter((to) => to !== from && !(from === "meadow" && to === "two-routes")).map((to) => 1 - played.score(arm, w[arm][from], to, s) / played.score(arm, w[arm][to], to, s)));
  return ["## Checked afterwards, not in the plan", "",
    `- 32 near setups on two maps. Does what is special to a world repeat? r = ${pair(IDS)} in all four worlds, ${pair(IDS.filter((id) => id !== "far-side"))} without Far side.`,
    `- Far side, nearest heap in units, by seed: ${[SEEDS.screen, SEEDS.repeat, ...SEEDS.single, SEEDS.search, ...SEEDS.finalists, ...S].map((s) => `${s % 1000}: ${far(s)}`).join(", ")}.`,
    `- Far side, the best of the 32 on map ${maps[0]} (outside ${top[0].at(-1)}) loses ${lost(0)}% on map ${maps[1]}. The best there (outside ${top[1].at(-1)}) loses ${lost(1)}% on the first. Best and loss come from the same matches, so luck makes these too large.`,
    ...Object.keys(ARMS).map((arm) => `- Line 2, ${arm}, without the move from Meadow to Two routes: ${text(range(S.map((s) => mean(moves(arm, s)))))}.`),
    `- Line 1, with the gene less without it, in points: ${text(range(S.map((s) => gain("home", s) - gain("today", s))))}.`,
    `- Line 3 by world: ${IDS.map((id) => `${id} ${text(range(S.map((s) => played.score("home", w.home.all, id, s) / played.score("today", w.today.all, id, s) - 1)))}`).join("; ")}.`, ""];
}
function singleText(played, arm) {
  return [`## One number at a time, ${arm}`, "", `Score of the default colony with one number changed, mean of 2 seeds. Shares of the range: ${STEPS.join(", ")}.`, "",
    `| Number | ${IDS.join(" | ")} | all |`, `|---|${IDS.map(() => "---").join("|")}|---|`,
    ...numbersOf(arm).map((n, i) => `| ${n.name} | ${[...IDS.map((w) => [w]), IDS].map((ws) => STEPS.map((v) => Math.round(played.value(arm, START(arm).with(i, v), SEEDS.single, ws))).join(" / ")).join(" | ")} |`), ""];
}

// ---- run ----
const stopWith = (text) => { console.error(`gene-logic-run: ${text}`); process.exit(2); };
const { values: args } = parseArgs({ options: { stage: { type: "string" }, arm: { type: "string", default: "today" }, shard: { type: "string", default: "0/1" },
  out: { type: "string" }, dir: { type: "string" }, minutes: { type: "string", default: "9" }, report: { type: "boolean" } } });
if (!args.report && !args.stage) stopWith("say what to do: --stage <name> --out <file>.jsonl plays matches, --report writes the tables");
if (!args.report && !args.out) stopWith("--out is missing: name the file for the results of this shard, for example --out build/gene-logic/a0.jsonl");
const edges = args.arm === "edges", dir = args.dir ?? (edges ? "build/gene-logic-edges" : "build/gene-logic");
const wasm = readFileSync(process.env.AI_ANT_WASM || here("../../build/ant.wasm")), sha = createHash("sha256").update(wasm).digest("hex");
if (edges && !sha.startsWith(EDGE_ENGINE)) throw new Error(`--arm edges needs the engine ${EDGE_ENGINE}, not ${sha.slice(0, 12)}: set AI_ANT_WASM`);
const played = new Played();
if (existsSync(dir)) for (const file of readdirSync(dir).filter((f) => f.endsWith(".jsonl"))) {
  for (const line of readFileSync(join(dir, file), "utf8").split("\n")) { try { played.add(JSON.parse(line)); } catch { /* an empty or half-written line */ } }
}
const spent = () => `${played.map.size} matches, ${([...played.map.values()].reduce((s, r) => s + r.cpu, 0) / 3600).toFixed(2)} CPU hours`;
if (args.report && edges) {
  const out = [`Engine ${[...new Set([...played.map.values()].map((r) => r.engine))].join(", ")}. ${spent()}.`, "", ...edgeText(played), ...edgeAfterText(played)].join("\n");
  writeFileSync(here("gene-logic-edges.txt"), out);
  console.log(out);
} else if (args.report) {
  const arms = Object.keys(ARMS), out = [`Engines ${[...new Set([...played.map.values()].map((r) => r.engine))].join(", ")}. ${spent()}.`, ""];
  const part = (f) => { try { out.push(...f()); } catch (e) { out.push(`(${e.message})`, ""); } };
  part(() => varianceText(played, "Whole legal range, raw result", WIDE, wide("today"), SEEDS.screen, 48, null, 3, (x, w, s) => played.raw("today", x, w, s)));
  part(() => varianceText(played, "Whole legal range, score", WIDE, wide("today"), SEEDS.screen, 48, null, 3, (x, w, s) => played.score("today", x, w, s)));
  part(() => varianceText(played, "Near the best known setup, score", FIRST.today, near("today"), SEEDS.search, 32, SEEDS.dice, 2, (x, w, s) => played.score("today", x, w, s)));
  for (const arm of arms) { part(() => singleText(played, arm)); part(() => proofText(played, arm)); }
  part(() => geneText(played));
  part(() => afterText(played));
  part(() => searchText(arms.map((arm) => [`arm ${arm}`, [unique([START(arm), ...FIRST[arm]]), second(arm, played), finalists(arm, played)]])));
  writeFileSync(here("gene-logic.txt"), out.join("\n"));
  console.log(out.join("\n"));
} else {
  const [shard, shards] = args.shard.split("/").map(Number), stop = Date.now() + Number(args.minutes) * 60_000;
  const all = (edges ? edgeJobs(args.stage, played) : jobs(args.stage, args.arm, played)).map((j) => ({ ...j, key: played.key(j.arm, j.x, j.world, j.seed) }));
  const mine = [...new Map(all.map((j) => [j.key, j])).values()].filter((_, i) => i % shards === shard).filter((j) => !played.map.has(j.key));
  const engine = await loadEngine(wasm);
  mkdirSync(dirname(args.out), { recursive: true });
  let left = mine.length;
  for (const j of mine) {
    if (Date.now() > stop) break;
    const before = process.cpuUsage(), r = play(engine, j.arm, j.x, j.world, j.seed), used = process.cpuUsage(before);
    const line = { key: j.key, ...r, engine: sha.slice(0, 12), cpu: (used.user + used.system) / 1e6 };
    appendFileSync(args.out, `${JSON.stringify(line)}\n`);
    left--;
  }
  console.log(`${args.stage} ${args.arm} ${args.shard}: ${left} of ${mine.length} left`);
  if (left) process.exitCode = 3;
}
