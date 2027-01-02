#!/usr/bin/env node
// Rain (issue 227): its eleven pass lines and one open question, on the colonies a visitor of the page starts with.
//   ./dev wasm && node docs/research/books-build.mjs       # the product, and it with the extra reads of books.blood
//   node docs/research/rain-run.mjs --part wet --shard 1/3 --out a.jsonl        # lines 1, 2, 5 and the question
//   node docs/research/rain-run.mjs --part showers --shard 1/3 --out b.jsonl    # lines 3, 4, 8, 9, 10, 11
//   node docs/research/rain-run.mjs --part long --shard 1/3 --out c.jsonl       # line 6
//   node docs/research/rain-run.mjs --part dry --before before.wasm --falls falls.wasm --shard 1/3 --out d.jsonl # 7
//   node docs/research/rain-run.mjs --report *.jsonl --write                    # rain.txt
// --before is the engine without rain and key 50 (commit 3ff8092), --falls the one with key 50 and without rain.
// A run that stopped goes on from what --out already holds. --minutes m stops in time (exit 3: run it again).
//
// How each line is read, fixed before the first run on these seeds (tuning used seeds 201 and up):
// - Worlds are seeds 1 to 20 (line 6: 1 to 10), two colonies each (A: rules, B: network).
// - 1, 2 and 5: 10 minutes with key 51 at 120, a shower on entrance A at minute 3 and one on B at minute 5,
//   checked after every tick, with key 50 off and on. Line 5 takes the water as the last tick left it.
// - The other showers fall at minute 10 on nest A in odd worlds and on nest B in even ones, each on a copy.
// - 3: the patch beside the nest, 100 units from the entrance, with the most ants on the field, of 16 directions.
//   Counted are the ants on the field in the patch when the shower starts, and those of them that a drop kills.
// - 4: a shower on the entrance. Flooded: at some tick at least a tenth of the open cells are full. A world passes if
//   it floods, loses food and brood, and holds no water, also none that waits, 9,000 ticks after the shower ends.
// - 8: the world of line 4 against a copy without the shower, in turns of 10 ticks until the nest is dry.
// - 9: the shower of line 3. Path: cells with their middle at most 90 units from the middle of the shower in any of
//   its ticks. Summed at its end, all colonies, both scents, against the same cells of a copy without the shower.
//   The line is about the scent that lay there when the shower began. So in two more copies, one with the shower and
//   one without, the ants lay no new scent (key 6 at 0), and these two are compared. Old scent fades and spreads by
//   itself, whatever the ants do. The report also gives the stricter number, with the scent laid while it rained.
// - 10: the showers of lines 3 and 4.
// - 11: three showers with the same drops: on the entrance; beside it, where the patch passes the opening at a
//   distance of 1 unit on its whole path; and 10 units clear of the reach of the nest.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { CELLS, COLS, livingColony, mean, median, openRaw } from "./raw-world.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    part: { type: "string" }, before: { type: "string" }, falls: { type: "string" },
    shard: { type: "string", default: "1/1" }, out: { type: "string" }, minutes: { type: "string", default: "9" },
    seeds: { type: "string" }, report: { type: "boolean", default: false }, write: { type: "boolean", default: false },
  },
});
const WASM = here("../../build/ant.wasm"), BOOKS = here("../../build/books.wasm");
const sha = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const TEN = 18_000, LONG = 54_000, WIDTH = 1024, HEIGHT = 640, PATCH = 90, SHOWER = 300, OPENING = 10.08, GRID = 4;

const stats = (w, c) => w.read("ant_read_stats", "f32", 27, c)[1];
const cellsOf = (w, c) => w.read("ant_read_nest", "u8", CELLS, c)[1];
const waterOf = (w, c) => w.read("ant_read_nest_water", "u8", CELLS, c)[1];
const waterBooks = (w) => w.read("ant_read_water_books", "u32", 32)[1];
/** Of each colony: ants killed by drops, ants drowned, loads spoiled, brood lost. */
const countsOf = (w) => Array.from(w.read("ant_read_rain_counts", "u32", 32)[1].slice(0, 8));
const centreOf = (w) => Array.from(w.read("ant_read_rain", "f32", 256)[1].slice(0, 2));
const rain = (w, [x, y]) => {
  if (!w.input(12, x, y, 1)) throw new Error(`no shower at ${x}, ${y}`);
};
const broodOf = (w, c) => { const s = stats(w, c); return s[2] + s[3] + s[4]; };
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const onField = ([x, y]) => x >= 0 && y >= 0 && x <= WIDTH && y <= HEIGHT;
const around = ([x, y], d) => Array.from({ length: 16 }, (_, k) =>
  [x + d * Math.cos(k * Math.PI / 8), y + d * Math.sin(k * Math.PI / 8)]);

function nestsOf(w) {
  const [n, things] = w.read("ant_read_things", "f32", 5 * 256), nests = [];
  for (let i = 0; i < n * 5; i += 5) if (things[i] === 3) nests[things[i + 4]] = [things[i + 1], things[i + 2]];
  return nests;
}

/** Cell in the nest of every ant by id: -1 on the field or the heap. */
function placesInto(w, place) {
  place.fill(-1);
  for (const c of [0, 1]) {
    const [m, inside] = w.read("ant_read_nest_ants", "f32", 5 * 2000, c);
    for (let i = 0; i < m * 5; i += 5) {
      if (!(inside[i + 4] & 2)) place[inside[i]] = inside[i + 2] * COLS + inside[i + 1];
    }
  }
}

/** Lines 1, 2 and 5 after every tick, and the spoiled food. */
function wet(engine, seed, falls) {
  const w = livingColony(engine, seed, falls ? { 50: 1, 51: 120 } : { 51: 120 });
  const nests = nestsOf(w), plan = new Map([[5400, 0], [9000, 1]]);
  const bad = { water: 0, made: 0, unequal: 0, steppedIn: 0 };
  let place = new Int32Array(1 << 16), old = new Int32Array(1 << 16);
  // The water of a nest as the last tick left it. Null if it was dry: then nothing is to be checked there.
  let last = [null, null], ran = [0, 0];
  let steps = 0, wetTicks = 0, stored = 0;
  for (let tick = 1; tick <= TEN; tick++) {
    if (plan.has(tick)) w.input(12, ...nests[plan.get(tick)], 1);
    w.step(1);
    const water = Uint32Array.from(waterBooks(w));
    for (const c of [0, 1]) {
      const [poured, waits, full, soaked] = water.subarray(c * 4, c * 4 + 4);
      // The read counts the full cells too. Cell by cell they are counted whenever there are any, and once a second.
      const cells = full || tick % 30 === 0 ? waterOf(w, c) : [];
      let seen = 0;
      for (let i = 0; i < cells.length; i++) seen += cells[i];
      if (poured !== waits + full + soaked || seen !== full) bad.water++;
      if (waits + full) wetTicks++;
    }
    const books = w.read("ant_read_books", "f64", 18)[1];
    if (Math.abs(books[0] - books[1]) > 1e-6) bad.made++;
    for (const c of [0, 1]) {
      const more = books[10 + c] - books[2 + c];
      stored += books[2 + c];
      if (!(more > -1e-6 && more < 1 + 1e-6)) bad.unequal++;
    }
    const wetNow = [0, 1].map((c) => water[c * 4 + 2] > 0);
    if (last[0] || last[1] || wetNow[0] || wetNow[1]) placesInto(w, place);
    if (last[0] || last[1]) {
      const [n, list] = w.read("ant_read_ants", "f32", 8 * 20_000);
      for (let i = 0; i < n * 8; i += 8) {
        const c = list[i + 4], id = list[i + 7], from = old[id], to = place[id];
        if (!last[c] || to < 0 || from === to) continue;
        steps++;
        if (!last[c][to] || (from >= 0 && last[c][from])) continue;
        // Water may have seeped into the ant's own cell at the start of this tick. Then it stepped out of a full one.
        let top = from % COLS;
        while (from >= 0 && top < from && cellsOf(w, c)[top] !== 1) top += COLS;
        if (!(from >= 0 && top === from && water[c * 4] > ran[c])) bad.steppedIn++;
      }
    }
    [place, old] = [old, place];
    last = [0, 1].map((c) => (wetNow[c] ? Uint8Array.from(waterOf(w, c)) : null));
    ran = [water[0], water[4]];
  }
  const out = { ...bad, steps, wetTicks, stored: stored / TEN, counts: countsOf(w), ran,
    brought: [0, 1].map((c) => stats(w, c)[10]), ants: [0, 1].map((c) => stats(w, c)[1]), hash: String(w.hash()) };
  w.free();
  // The same seed and inputs once more, in larger steps and without a look.
  const again = livingColony(engine, seed, falls ? { 50: 1, 51: 120 } : { 51: 120 });
  let at = 0;
  for (const [tick, c] of plan) {
    again.step(tick - 1 - at);
    again.input(12, ...nests[c], 1);
    at = tick - 1;
  }
  again.step(TEN - at);
  out.sameTwice = String(again.hash()) === out.hash;
  again.free();
  return out;
}

/** Lines 3, 9 and 10: a shower over busy ground beside the nest. */
function beside(world, nest) {
  const place = new Int32Array(1 << 16);
  placesInto(world, place);
  const antsOf = (w) => {
    const [n, list] = w.read("ant_read_ants", "f32", 8 * 20_000), ants = new Map();
    for (let i = 0; i < n * 8; i += 8) ants.set(list[i + 7], [list[i], list[i + 1]]);
    return ants;
  };
  const start = antsOf(world);
  const patch = (at) => [...start].filter(([id, xy]) => place[id] < 0 && far(xy, at) <= PATCH).map(([id]) => id);
  const spots = around(nest, 100).filter(([x, y]) => onField([x - 60, y - 60]) && onField([x + 60, y + 60]));
  const at = spots.sort((a, b) => patch(b).length - patch(a).length)[0];
  const cohort = new Set(patch(at)), size = cohort.size;
  const w = world.copy(), twin = world.copy(), path = [at];
  const [oldRain, oldDry] = [world.copy(), world.copy()];
  for (const v of [oldRain, oldDry]) for (const c of [0, 1]) if (!v.set(c, 6, 0)) throw new Error("scent stays on");
  for (const v of [w, oldRain]) rain(v, at);
  let before = start, hit = 0, fastest = 0;
  for (let tick = 0; tick < SHOWER; tick++) {
    w.step(1);
    const [n, drops] = w.read("ant_read_rain", "f32", 256);
    const splashes = [];
    // The drop of this tick has the most of its life left.
    for (let i = 4; i < n * 4; i += 4) if (drops[i + 3] === 1) splashes.push([drops[i], drops[i + 1]]);
    path.push([drops[0], drops[1]]);
    fastest = Math.max(fastest, far(path.at(-1), path.at(-2)));
    const now = antsOf(w);
    for (const id of [...cohort]) {
      if (now.has(id)) continue;
      cohort.delete(id);
      // The drops fall before the ants walk, so an ant that one hit was last seen right there.
      if (splashes.some((s) => far(s, before.get(id)) <= 5.001)) hit++;
    }
    before = now;
  }
  for (const v of [twin, oldRain, oldDry]) v.step(SHOWER);
  const cols = WIDTH / GRID, rows = HEIGHT / GRID;
  const scent = (v) => {
    const field = v.read("ant_read_scent", "f32", cols * rows * 4)[1];
    let sum = 0;
    for (let i = 0; i < cols * rows; i++) {
      const cell = [(i % cols) * GRID + GRID / 2, Math.floor(i / cols) * GRID + GRID / 2];
      if (!path.slice(1).some((p) => far(p, cell) <= PATCH)) continue;
      for (let k = 0; k < 4; k++) sum += field[k * cols * rows + i];
    }
    return sum;
  };
  const out = { cohort: size, hit, scent: [scent(w), scent(twin)], old: [scent(oldRain), scent(oldDry)],
    moved: far(path[0], path.at(-1)), fastest };
  for (const v of [w, twin, oldRain, oldDry]) v.free();
  return out;
}

/** Lines 4, 8 and 10: a shower on the entrance, until the nest is dry, beside a copy without it. */
function flood(world, nest, c) {
  const w = world.copy(), twin = world.copy(), path = [nest], counts = countsOf(w), books = waterBooks(w)[c * 4];
  const before = { ants: stats(w, c)[1], brood: broodOf(w, c), store: stats(w, c)[5] };
  rain(w, nest);
  const time = { wet: 0, dry: 0 }, ants = { wet: 0, dry: 0 };
  let share = 0, full = 0, dryAt = null, fastest = 0;
  const open = cellsOf(w, c).reduce((n, cell) => n + (cell === 1), 0);
  for (let tick = 10; tick <= SHOWER + 9000; tick += 10) {
    const pair = [["wet", w], ["dry", twin]];
    if (tick % 20) pair.reverse();
    for (const [name, v] of pair) {
      const start = performance.now();
      v.step(10);
      time[name] += performance.now() - start;
      ants[name] += stats(v, 0)[1] + stats(v, 1)[1];
    }
    const now = waterBooks(w);
    full = Math.max(full, now[c * 4 + 2]);
    share = Math.max(share, now[c * 4 + 2] / cellsOf(w, c).reduce((n, cell) => n + (cell === 1), 0));
    if (tick <= SHOWER) {
      path.push(centreOf(w));
      fastest = Math.max(fastest, far(path.at(-1), path.at(-2)) / 10);
    } else if (!(now[c * 4 + 1] + now[c * 4 + 2]) && !(now[4 - c * 4 + 1] + now[4 - c * 4 + 2])) {
      dryAt = tick - SHOWER;
      break;
    }
  }
  const lost = countsOf(w).map((n, i) => n - counts[i]).slice(c * 4, c * 4 + 4);
  const out = { before, open, full, share, dryAt, lost, ran: waterBooks(w)[c * 4] - books, time, ants,
    moved: far(path[0], path.at(-1)), fastest };
  w.free();
  twin.free();
  return out;
}

/** Line 11: water from the same drops on the entrance, beside it and clear of the reach. */
function seep(world, nest, c) {
  const pour = (at) => {
    const w = world.copy(), before = waterBooks(w)[c * 4], path = [at];
    rain(w, at);
    for (let tick = 0; tick < SHOWER; tick += 5) {
      w.step(5);
      path.push(centreOf(w));
    }
    const out = { water: waterBooks(w)[c * 4] - before, reach: w.reach(c), path };
    w.free();
    return out;
  };
  const over = pour(nest), steps = over.path.map(([x, y]) => [x - nest[0], y - nest[1]]);
  // Places from which the whole path stays on the field and at least `d` units from the entrance, as near as can be.
  const place = (d) => {
    const spots = around([0, 0], 1).flatMap(([ux, uy]) => {
      for (let out = d; out < d + 200; out++) {
        const path = steps.map(([x, y]) => [nest[0] + ux * out + x, nest[1] + uy * out + y]);
        if (!path.every(([x, y]) => x > 0 && y > 0 && x < WIDTH && y < HEIGHT)) return [];
        if (path.every((p) => far(p, nest) >= d)) return [{ at: path[0], near: mean(path.map((p) => far(p, nest))) }];
      }
      return [];
    });
    return spots.sort((a, b) => a.near - b.near)[0]?.at;
  };
  const next = pour(place(PATCH + OPENING + 1)), clear = pour(place(PATCH + over.reach + 10));
  return { over: over.water, beside: next.water, clear: clear.water, reach: over.reach };
}

function showers(seed) {
  const engine = openRaw(BOOKS), world = livingColony(engine, seed), c = seed % 2 ? 0 : 1;
  world.step(TEN);
  const nest = nestsOf(world)[c];
  const out = { beside: beside(world, nest), flood: flood(world, nest, c), seep: seep(world, nest, c) };
  world.free();
  return out;
}

/** Line 6: 30 minutes with a shower every 4 minutes. */
function long(product, seed) {
  const w = livingColony(product, seed, { 51: 240 }), ants = [[], []];
  for (let tick = 9000; tick <= LONG; tick += 9000) {
    w.step(9000);
    for (const c of [0, 1]) ants[c].push(stats(w, c)[1]);
  }
  const out = { ants, counts: countsOf(w) };
  w.free();
  return out;
}

/** Line 7: no rain, against the engines before. */
function dry(product, seed) {
  const same = [[args.before, {}], [args.falls, { 50: 1 }]].map(([path, keys]) => {
    const now = livingColony(product, seed, keys), old = livingColony(openRaw(path), seed, keys);
    let equal = true;
    for (let tick = 3000; tick <= TEN; tick += 3000) {
      now.step(3000);
      old.step(3000);
      equal &&= now.hash() === old.hash();
    }
    now.free();
    old.free();
    return equal;
  });
  return { same };
}

const load = (files) => files.filter(existsSync).flatMap((f) =>
  readFileSync(f, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)));

function run() {
  const seeds = args.seeds?.split(",").map(Number)
    ?? Array.from({ length: args.part === "long" ? 10 : 20 }, (_, i) => i + 1);
  const jobs = seeds.flatMap((seed) => (args.part === "wet" ? [false, true] : [null])
    .map((falls) => ({ part: args.part, seed, falls })));
  const [k, of] = args.shard.split("/").map(Number);
  const keyOf = (j) => `${j.part} ${j.seed} ${j.falls}`;
  const done = new Set(load([args.out]).map(keyOf));
  const end = performance.now() + Number(args.minutes) * 60_000;
  const product = openRaw(WASM);
  const built = { product: sha(WASM), before: args.before && sha(args.before), falls: args.falls && sha(args.falls) };
  let slowest = 0;
  for (const job of jobs.filter((_, i) => i % of === k - 1)) {
    if (done.has(keyOf(job))) continue;
    if (performance.now() + slowest > end) process.exit(3);
    const start = performance.now();
    const result = job.part === "wet" ? wet(openRaw(BOOKS), job.seed, job.falls)
      : job.part === "showers" ? showers(job.seed)
        : job.part === "long" ? long(product, job.seed) : dry(product, job.seed);
    appendFileSync(args.out, `${JSON.stringify({ ...job, ...result, built })}\n`);
    slowest = Math.max(slowest, performance.now() - start);
  }
}

function report() {
  const rows = load(positionals);
  const of = (part) => rows.filter((r) => r.part === part).sort((a, b) => a.seed - b.seed || a.falls - b.falls);
  const [soak, fall, far30, none] = ["wet", "showers", "long", "dry"].map(of);
  const seeds = [...new Set(soak.map((r) => r.seed))];
  const lines = [], say = (...text) => lines.push(...text);
  const line = (name, list, test, need, more = "") => {
    const n = list.filter(test).length;
    say(`${name}: ${n} of ${list.length} worlds${more}: ${list.length >= 10 && n >= need ? "pass" : "FAIL"}`);
  };
  const both = (test) => (seed) => soak.filter((r) => r.seed === seed).length === 2
    && soak.filter((r) => r.seed === seed).every(test);
  const killed = (r) => r.beside.hit / r.beside.cohort, left = (r) => r.beside.old[0] / r.beside.old[1];
  const withNew = (r) => r.beside.scent[0] / r.beside.scent[1];
  const pc = (x) => `${(100 * x).toFixed(1)}%`;
  const span = (list) => `${pc(Math.min(...list))} to ${pc(Math.max(...list))}, middle ${pc(median(list))}`;
  const flooded = (r) => r.flood.share >= 0.1 && r.flood.lost[2] > 0 && r.flood.lost[3] > 0;
  const drift = (r) => [r.beside, r.flood].every((s) => s.moved >= 40 && s.moved <= 80 && s.fastest <= 0.5);
  const sum = (list, get) => list.reduce((a, r) => a + get(r), 0);
  const time = sum(fall, (r) => r.flood.time.wet) / sum(fall, (r) => r.flood.time.dry);
  const each = time / (sum(fall, (r) => r.flood.ants.wet) / sum(fall, (r) => r.flood.ants.dry));
  say("Rain (issue 227). Made by docs/research/rain-run.mjs, which says how each line is read.",
    `Engine ${[...new Set(rows.map((r) => r.built.product))].join(", ")}`,
    `Engine before ${[...new Set(none.map((r) => r.built.before))]}`,
    `Engine with key 50, without rain ${[...new Set(none.map((r) => r.built.falls))]}`, "");
  line("1 the water adds up in every tick", seeds, both((r) => r.water === 0), 20);
  line("2 food neither made nor lost", seeds, both((r) => r.made + r.unequal === 0), 20);
  line("3 a shower on busy ground kills 5% to 60%", fall, (r) => killed(r) >= 0.05 && killed(r) <= 0.6, 18,
    ` (${span(fall.map(killed))})`);
  line("4 a shower on the entrance floods, food and brood are lost, dry within 5 minutes", fall,
    (r) => flooded(r) && r.flood.dryAt !== null, 18,
    ` (flooded with losses ${fall.filter(flooded).length}, dry ${fall.filter((r) => r.flood.dryAt !== null).length})`);
  line("5 no step from a dry cell into a full one", seeds, both((r) => r.steppedIn === 0), 20);
  line("6 both colonies alive after 30 minutes", far30, (r) => r.ants.every((list) => list.at(-1) > 0), 9);
  line("7 without rain as before, with key 50 off and on, and the same twice with rain", none,
    (r) => r.same.every(Boolean) && both((q) => q.sameTwice)(r.seed), 20);
  say(`8 time per tick while it rains or water stands: ${pc(time)} of a copy without the shower ` +
    `(for each ant ${pc(each)}): ${fall.length === 20 && time <= 1.15 ? "pass" : "FAIL"}`);
  line("9 at least 90% of the scent under the path is gone", fall, (r) => left(r) <= 0.1, 19,
    ` (left ${span(fall.map(left))})`);
  say(`  Stricter, with the scent that ants laid while it rained: ${fall.filter((r) => withNew(r) <= 0.1).length} of ` +
    `${fall.length} worlds (left ${span(fall.map(withNew))})`);
  line("10 the middle moves 40 to 80 units, at most 0.5 a tick", fall, drift, 20);
  line("11 more water over the opening than beside it, some beside it, none clear of the reach", fall,
    (r) => r.seep.over > r.seep.beside && r.seep.beside > 0 && r.seep.clear === 0, 19);
  const spoiled = (falls) => soak.filter((r) => r.falls === falls).map((r) => r.counts[2] + r.counts[6]);
  const stored = (falls) => mean(soak.filter((r) => r.falls === falls).map((r) => r.stored));
  const [near, deep] = [spoiled(false), spoiled(true)];
  say("", "The open question: does food at the end of a way (key 50) suffer less from rain than near the entrance?",
    `Loads spoiled in the worlds of lines 1, 2 and 5: ${sum(near, (n) => n)} without key 50, ${sum(deep, (n) => n)} ` +
      `with it; fewer with it in ${near.filter((n, i) => deep[i] < n).length} of ${near.length} worlds.`,
    `Mean loads in store, both nests: ${stored(false).toFixed(1)} without key 50, ${stored(true).toFixed(1)} with it.`,
    "", "Lines 1, 2, 5 and 7, every tick of 10 minutes. Counts of bad ticks or steps; steps seen; ticks with water, " +
    "both nests; ants hit, ants drowned, loads spoiled, brood lost in nest A, then B; water that ran in; same twice.",
    "seed key50 water made unequal stepped-in steps wet-ticks | A | B | ran in | same");
  for (const r of soak) {
    say(`${r.seed} ${r.falls ? 1 : 0} ${r.water} ${r.made} ${r.unequal} ${r.steppedIn} ${r.steps} ${r.wetTicks} | ` +
      `${r.counts.slice(0, 4).join(" ")} | ${r.counts.slice(4).join(" ")} | ${r.ran.join(" ")} | ${r.sameTwice}`);
  }
  say("", "Lines 3, 9 and 10. Ants in the patch, killed by drops; old scent left, and in the copy; the same " +
    "with new scent; way of the shower.");
  for (const { seed, beside: b } of fall) {
    const scent = [...b.old, ...b.scent].map((x) => x.toFixed(2)).join(" ");
    say(`${seed}: ${b.cohort} ${b.hit}; ${scent}; ${b.moved.toFixed(1)}`);
  }
  say("", "Lines 4, 8 and 10. Ants, brood and store before; open cells, most full cells, largest full share; water " +
    "that ran in; ants hit, ants drowned, loads spoiled, brood lost; ticks to dry after the shower; ms wet, dry; way.");
  for (const { seed, flood: f } of fall) {
    say(`${seed}: ${f.before.ants} ${f.before.brood} ${f.before.store.toFixed(0)}; ${f.open} ${f.full} ` +
      `${pc(f.share)}; ${f.ran}; ${f.lost.join(" ")}; ${f.dryAt}; ${f.time.wet.toFixed(0)} ` +
      `${f.time.dry.toFixed(0)}; ${f.moved.toFixed(1)}`);
  }
  say("", "Line 11. Cells of water from the same drops: over the opening, beside it, clear of the reach; the reach.");
  for (const { seed, seep: s } of fall) say(`${seed}: ${s.over} ${s.beside} ${s.clear}; ${s.reach}`);
  say("", "Line 6. Ants of A, then B, every 5 minutes up to 30; counts as above, A then B.");
  for (const r of far30) say(`${r.seed}: ${r.ants.map((list) => list.join(" ")).join(" | ")}; ${r.counts.join(" ")}`);
  say("", "Line 7. Same as before with key 50 off, and with it on.");
  for (const r of none) say(`${r.seed}: ${r.same.join(" ")}`);
  const text = `${lines.join("\n")}\n`;
  if (args.write) writeFileSync(here("rain.txt"), text);
  process.stdout.write(text);
}

if (args.report) report();
else run();
