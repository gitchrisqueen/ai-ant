#!/usr/bin/env node
// Falling food (issue 226): its seven pass lines, measured on the colonies a visitor of the page starts with.
//   git worktree add /tmp/before 3ff8092 && (cd /tmp/before && ./dev wasm)        # the engine before key 50
//   ./dev wasm && node docs/research/books-build.mjs                              # the product, and it with its books
//   node docs/research/food-falls-run.mjs --part worlds --before /tmp/before/build/ant.wasm --shard 1/3 --out a.jsonl
//   node docs/research/food-falls-run.mjs --part long --shard 1/3 --out b.jsonl
//   node docs/research/food-falls-run.mjs --report a*.jsonl b*.jsonl --write      # food-falls.txt
// A run that stopped goes on from what --out already holds. --minutes m stops in time (exit 3: run it again).
//
// How each line is read, fixed before the first run on these seeds (tuning used seeds 201 and up):
// - Worlds are seeds 1 to 20, two colonies each (A: rules, B: network), and a line must hold for both colonies.
// - 1, 2 and 3 are checked after every tick. Line 1: loads over an open cell with room must be no more than what
//   lay in the three cells above one tick earlier, or was put down in this tick, so they fell in this tick.
// - 4: the row of the middle load, all loads pooled, looked at every 10 s from minute 5 to minute 10.
// - 5: seeds 1 to 10. Ants are those alive at 30 minutes, mean of the worlds, each colony on its own.
// - 7: both worlds step in turns of 300 ticks, and the times of all worlds are added up.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { CELLS, COLS, ROWS, SURFACE, livingColony, mean, openRaw } from "./raw-world.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    part: { type: "string" }, before: { type: "string" }, shard: { type: "string", default: "1/1" },
    out: { type: "string" }, minutes: { type: "string", default: "9" }, seeds: { type: "string" },
    report: { type: "boolean", default: false }, write: { type: "boolean", default: false },
  },
});
const WASM = here("../../build/ant.wasm"), BOOKS = here("../../build/books.wasm");
const sha = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const TEN = 18_000, LONG = 54_000;

const stats = (w, c) => w.read("ant_read_stats", "f32", 27, c)[1];
const cellsOf = (w, c) => w.read("ant_read_nest", "u8", CELLS, c)[1];
const foodOf = (w, c) => w.read("ant_read_nest_food", "u8", CELLS, c)[1];

function addRows(hist, food) {
  for (let i = SURFACE * COLS; i < CELLS; i++) if (food[i]) hist[(i / COLS) | 0] += food[i];
}
function middle(hist) {
  const half = hist.reduce((a, b) => a + b, 0) / 2;
  for (let y = 0, sum = 0; y < ROWS; y++) if ((sum += hist[y]) >= half) return y;
  return 0;
}

/** Lines 1 to 3, after every tick of one world with the books. */
function checked(engine, seed) {
  const w = livingColony(engine, seed, { 50: 1 });
  const energy = new Float32Array(1 << 20).fill(NaN), place = new Int32Array(1 << 20).fill(-1);
  const last = [0, 1].map((c) => Uint8Array.from(foodOf(w, c)));
  const delivered = [0, 0];
  const bad = { hanging: 0, unequal: 0, made: 0, ateElsewhere: 0 };
  let meals = 0, fell = 0;
  for (let tick = 1; tick <= TEN; tick++) {
    w.step(1);
    const books = w.read("ant_read_books", "f64", 18)[1];
    if (Math.abs(books[0] - books[1]) > 1e-6) bad.made++;
    for (const c of [0, 1]) {
      const more = books[10 + c] - books[2 + c];
      if (!(more > -1e-6 && more < 1 + 1e-6)) bad.unequal++;
    }
    // Line 3 looks at the food as the last tick left it: the ants eat before they move.
    const [n, ants] = w.read("ant_read_ants", "f32", 8 * 20_000);
    for (let i = 0; i < n * 8; i += 8) {
      const id = ants[i + 7];
      if (ants[i + 6] > energy[id] && place[id] >= 0) {
        meals++;
        const old = last[ants[i + 4]], at = place[id];
        let near = false;
        for (const d of [0, 1, -1, COLS, COLS + 1, COLS - 1, -COLS, 1 - COLS, -1 - COLS]) near ||= old[at + d] > 0;
        if (!near) bad.ateElsewhere++;
      }
      energy[id] = ants[i + 6];
      place[id] = -1;
    }
    for (const c of [0, 1]) {
      const [m, inside] = w.read("ant_read_nest_ants", "f32", 5 * 2000, c);
      // On the heap there is no cell of the nest: the row reads above the soil.
      for (let i = 0; i < m * 5; i += 5) place[inside[i]] = inside[i + 2] * COLS + inside[i + 1];
      const now = stats(w, c)[10], put = now - delivered[c];
      delivered[c] = now;
      const food = Uint8Array.from(foodOf(w, c)), cells = cellsOf(w, c), old = last[c];
      for (let i = SURFACE * COLS; i < CELLS - COLS; i++) {
        if (!food[i]) continue;
        const under = [i + COLS - 1, i + COLS, i + COLS + 1];
        if (!under.some((j) => cells[j] === 1 && food[j] < 8)) continue;
        fell++;
        if (food[i] > old[i - COLS - 1] + old[i - COLS] + old[i - COLS + 1] + put) bad.hanging++;
      }
      last[c] = food;
    }
  }
  const out = { ...bad, meals, fell, hash: String(w.hash()) };
  w.free();
  return out;
}

/** Lines 4, 6 and 7: the world with and without the rule in turns, and the engine before it. */
function paired(product, before, seed) {
  const on = livingColony(product, seed, { 50: 1 }), off = livingColony(product, seed);
  const old = livingColony(before, seed);
  const time = { on: 0, off: 0 }, antTicks = { on: 0, off: 0 };
  const rows = { on: [0, 1].map(() => Array(ROWS).fill(0)), off: [0, 1].map(() => Array(ROWS).fill(0)) };
  let sameAsBefore = true;
  for (let tick = 300; tick <= TEN; tick += 300) {
    // Who goes first changes, so that neither side always has the warmer processor.
    const pair = [["on", on], ["off", off]];
    if (tick % 600) pair.reverse();
    for (const [name, w] of pair) {
      const start = performance.now();
      w.step(300);
      time[name] += performance.now() - start;
      if (tick > TEN / 2) for (const c of [0, 1]) addRows(rows[name][c], foodOf(w, c));
    }
    old.step(300);
    if (tick % 3000 === 0) sameAsBefore &&= old.hash() === off.hash();
  }
  const sum = (w) => [0, 1].map((c) => { const s = stats(w, c); return s[21] * 16_777_216 + s[22]; });
  for (const [name, w] of [["on", on], ["off", off]]) antTicks[name] = sum(w)[0] + sum(w)[1];
  const out = { sameAsBefore, time, antTicks, middle: { on: rows.on.map(middle), off: rows.off.map(middle) },
    hash: String(on.hash()) };
  for (const w of [on, off, old]) w.free();
  return out;
}

/** Line 5: 30 minutes. */
function long(product, seed, falls) {
  const w = livingColony(product, seed, falls ? { 50: 1 } : {});
  const ants = [[], []];
  for (let tick = 9000; tick <= LONG; tick += 9000) {
    w.step(9000);
    for (const c of [0, 1]) ants[c].push(stats(w, c)[1]);
  }
  const food = [0, 1].map((c) => stats(w, c)[10]);
  w.free();
  return { ants, food };
}

const load = (files) => files.filter(existsSync).flatMap((f) =>
  readFileSync(f, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)));

function run() {
  const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
  const picked = args.seeds?.split(",").map(Number);
  const jobs = args.part === "long"
    ? (picked ?? range(10)).flatMap((seed) => [true, false].map((falls) => ({ part: "long", seed, falls })))
    : (picked ?? range(20)).flatMap((seed) => ["checked", "paired"].map((part) => ({ part, seed })));
  const [k, of] = args.shard.split("/").map(Number);
  const keyOf = (j) => `${j.part} ${j.seed} ${j.falls ?? ""}`;
  const done = new Set(load([args.out]).map(keyOf));
  const end = performance.now() + Number(args.minutes) * 60_000;
  const product = openRaw(WASM);
  const built = { product: sha(WASM), before: args.before && sha(args.before) };
  let slowest = 0;
  for (const job of jobs.filter((_, i) => i % of === k - 1)) {
    if (done.has(keyOf(job))) continue;
    if (performance.now() + slowest > end) process.exit(3);
    const start = performance.now();
    const result = job.part === "long" ? long(product, job.seed, job.falls)
      : job.part === "checked" ? checked(openRaw(BOOKS), job.seed)
        : paired(product, openRaw(args.before), job.seed);
    appendFileSync(args.out, `${JSON.stringify({ ...job, ...result, built })}\n`);
    slowest = Math.max(slowest, performance.now() - start);
  }
}

function report() {
  const rows = load(positionals);
  const of = (part) => rows.filter((r) => r.part === part).sort((a, b) => a.seed - b.seed);
  const [check, pair, far] = ["checked", "paired", "long"].map(of);
  const count = (list, test) => `${list.filter(test).length} of ${list.length}`;
  const lines = [], say = (...text) => lines.push(...text);
  const sum = (list, get) => list.reduce((a, r) => a + get(r), 0);
  const on = far.filter((r) => r.falls), off = far.filter((r) => !r.falls);
  const ratio = (c) => mean(on.map((r) => r.ants[c].at(-1))) / mean(off.map((r) => r.ants[c].at(-1)));
  const verdict = (ok) => (ok ? "pass" : "FAIL");
  const everywhere = (name) => check.length === 20 && check.every((r) => r[name] === 0);
  const deeper = (r) => [0, 1].every((c) => r.middle.on[c] > r.middle.off[c]);
  const alive = (r) => r.ants.every((list) => list.at(-1) > 0);
  const repeat = (r) => r.hash === check.find((q) => q.seed === r.seed)?.hash;
  const time = sum(pair, (r) => r.time.on) / sum(pair, (r) => r.time.off);
  const each = time / (sum(pair, (r) => r.antTicks.on) / sum(pair, (r) => r.antTicks.off));
  say("Falling food (issue 226), key 50. Made by docs/research/food-falls-run.mjs, which says how each line is read.",
    `Engine ${[...new Set(rows.map((r) => r.built.product))].join(", ")}`,
    `Engine before ${[...new Set(rows.map((r) => r.built.before).filter(Boolean))].join(", ")}`, "",
    `1 no load hangs: ${count(check, (r) => r.hanging === 0)} worlds: ${verdict(everywhere("hanging"))}`,
    `2 loads and store agree, food neither made nor lost: ${count(check, (r) => r.unequal + r.made === 0)} worlds: ` +
      verdict(everywhere("unequal") && everywhere("made")),
    `3 no ant inside eats away from food: ${count(check, (r) => r.ateElsewhere === 0)} worlds: ` +
      verdict(everywhere("ateElsewhere")),
    `4 the middle load lies lower in both nests: ${count(pair, deeper)} worlds: ` +
      verdict(pair.filter(deeper).length >= 19),
    `5 both colonies alive after 30 minutes: ${count(on, alive)} worlds; ants against without, colony A ` +
      `${(100 * ratio(0)).toFixed(1)}%, colony B ${(100 * ratio(1)).toFixed(1)}%: ` +
      verdict(on.length === 10 && on.every(alive) && ratio(0) >= 0.8 && ratio(1) >= 0.8),
    `6 off, the same as before: ${count(pair, (r) => r.sameAsBefore)} worlds; on, the same twice: ` +
      `${count(pair, repeat)}: ${verdict(pair.length === 20 && pair.every((r) => r.sameAsBefore && repeat(r)))}`,
    `7 time per tick against without: ${(100 * time).toFixed(1)}% (for each ant and tick ` +
      `${(100 * each).toFixed(1)}%): ${verdict(pair.length === 20 && time <= 1.15)}`, "",
    "Lines 1 to 3, every tick of 10 minutes. Counts of bad ticks or cells; meals seen; cells with falling loads seen.",
    "seed hanging unequal made ate-elsewhere meals falling");
  for (const r of check) say([r.seed, r.hanging, r.unequal, r.made, r.ateElsewhere, r.meals, r.fell].join(" "));
  say("", "Lines 4, 6 and 7, 10 minutes. Row of the middle load (44 is the surface) in nests A and B, on / off; " +
    "ms a tick on / off; mean ants on / off; same as before; same twice.");
  for (const r of pair) {
    say(`${r.seed}: ${r.middle.on} / ${r.middle.off}; ${(r.time.on / TEN).toFixed(3)} / ` +
      `${(r.time.off / TEN).toFixed(3)}; ${(r.antTicks.on / TEN).toFixed(0)} / ${(r.antTicks.off / TEN).toFixed(0)}; ` +
      `${r.sameAsBefore}; ${repeat(r)}`);
  }
  say("", "Line 5. Ants of colony A, then B, every 5 minutes up to 30; food brought home by each.");
  for (const r of far) {
    say(`${r.seed} ${r.falls ? "on " : "off"}: ${r.ants.map((list) => list.join(" ")).join(" | ")}; ${r.food}`);
  }
  const text = `${lines.join("\n")}\n`;
  if (args.write) writeFileSync(here("food-falls.txt"), text);
  process.stdout.write(text);
}

if (args.report) report();
else run();
