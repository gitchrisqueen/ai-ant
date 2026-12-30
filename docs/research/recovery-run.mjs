// Do "wipe a trail" and "drop a wall" give a drop a visitor can see, and a recovery worth timing?
// The plan and the results are in recovery.md. Needs build/ant.wasm (./dev wasm).
// Usage: node docs/research/recovery-run.mjs           the 20 test seeds
//        node docs/research/recovery-run.mjs 301 304   only these test seeds, for a shorter run (no verdict)
//        node docs/research/recovery-run.mjs --train   the training seeds, to choose the wall
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { loadEngine } from "../../scenarios/host.mjs";
import { WORLD_H, WORLD_W } from "../../web/engine.js";
import { buildWorld, startKeys, withDigging } from "../../web/recording.js";
import { ENOUGH_FOOD, SECOND, SMALL_COST, WINDOW_SECONDS } from "../../web/recovery.js";

const AT = 120; // simulated second of the disturbance
const LAST = 180; // the latest recovery that counts
const HOLD = 30; // seconds a recovery has to last
const SEEDS = 20;
const FIRST_SEED = 301;
const TRAIN_SEEDS = [201, 202, 203, 204, 205, 206];
const WALL = { at: 0.35, length: 160 };
const RADIUS = 10; // of one wall circle
const SPACING = 14;
const NEAR_TRAIL = 20;

const bytes = readFileSync(new URL("../../build/ant.wasm", import.meta.url));
const engine = await loadEngine(bytes);
const ants = new Float32Array(20000 * 8);
const things = new Float32Array(578 * 5);
const stats = new Float32Array(20);
const total = (world) => [0, 1].reduce((sum, c) => (world.readStats(c, stats), sum + stats[10]), 0);

// The page's own new world: its seed aside, two colonies, rules against network, digging on
function newWorld(seed) {
  const start = { seed, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys: withDigging(startKeys(), true) };
  return buildWorld(engine, start, { width: WORLD_W, height: WORLD_H, maxAnts: 20000 });
}

// For each colony, the heap whose straight line from the nest has most loaded ants of that colony near it
function busiestTrails(world) {
  const list = [];
  for (let o = 0, n = world.readThings(things); o < n * 5; o += 5) {
    list.push({ kind: things[o], x: things[o + 1], y: things[o + 2], colony: things[o + 4] });
  }
  const count = world.readAnts(ants);
  return [0, 1].map((colony) => {
    const nest = list.find((t) => t.kind === 3 && t.colony === colony);
    const heaps = list.filter((t) => t.kind === 1);
    if (!nest || !heaps.length) return null;
    const scored = heaps.map((heap) => {
      const dx = heap.x - nest.x;
      const dy = heap.y - nest.y;
      const d2 = dx * dx + dy * dy || 1;
      let loaded = 0;
      for (let o = 0; o < count * 8; o += 8) {
        if (ants[o + 3] !== 1 || (ants[o + 4] < 0.5 ? 0 : 1) !== colony) continue;
        const u = Math.max(0, Math.min(1, ((ants[o] - nest.x) * dx + (ants[o + 1] - nest.y) * dy) / d2));
        if (Math.hypot(ants[o] - nest.x - u * dx, ants[o + 1] - nest.y - u * dy) <= NEAR_TRAIL) loaded++;
      }
      return { nest, heap, loaded, far: Math.sqrt(d2) };
    });
    // Most loaded ants; of equals, the nearest heap
    return scored.sort((a, b) => b.loaded - a.loaded || a.far - b.far)[0];
  });
}

// A straight wall across each colony's busiest trail. The engine refuses a circle that would cover a nest.
function dropWall(world, { at, length }) {
  let placed = 0;
  let asked = 0;
  for (const trail of busiestTrails(world)) {
    if (!trail) continue;
    const { nest, heap, far } = trail;
    const ux = (heap.x - nest.x) / far;
    const uy = (heap.y - nest.y) / far;
    for (let i = 0, n = Math.floor(length / SPACING); i <= n; i++) {
      const off = (i - n / 2) * SPACING;
      const x = nest.x + (heap.x - nest.x) * at - uy * off;
      const y = nest.y + (heap.y - nest.y) * at + ux * off;
      if (x < 0 || y < 0 || x > WORLD_W || y > WORLD_H) continue;
      asked++;
      if (world.input(2, x, y, RADIUS)) placed++;
    }
  }
  return `${placed}/${asked}`;
}

// The whole field: the page's brush, made as large as a recording may hold
function wipe(world) {
  if (!world.input(5, WORLD_W / 2, WORLD_H / 2, 1000)) throw new Error("the engine refused the wipe");
}

// The first ant outside, and no other: the smallest change there is, to show how much is drift
function oneAnt(world) {
  for (let o = 0, n = world.readAnts(ants); o < n * 8; o += 8) {
    if (ants[o + 3] === 2) continue;
    if (!world.input(4, ants[o], ants[o + 1], 0.5)) throw new Error("the engine refused the removal");
    return;
  }
  throw new Error("no ant outside");
}

// Food brought home by both colonies at each whole second, from the second the world is at
function food(world, seconds) {
  const at = [total(world)];
  for (let s = 1; s <= seconds; s++) {
    world.step(SECOND);
    at.push(total(world));
  }
  return at;
}

function runSeed(seed, variants) {
  const world = newWorld(seed);
  world.step((AT - WINDOW_SECONDS) * SECOND);
  const past = total(world);
  world.step(WINDOW_SECONDS * SECOND);
  const before = total(world) - past;
  const copies = variants.map(() => world.copy());
  const twin = food(world, LAST + HOLD);
  const per = (f, s) => f[s] - f[s - WINDOW_SECONDS];
  const results = variants.map(({ name, apply }, i) => {
    const note = apply?.(copies[i]);
    const mine = food(copies[i], LAST + HOLD);
    const low = (s) => per(mine, s) < SMALL_COST * per(twin, s);
    const drop = low(WINDOW_SECONDS);
    let recovery = null;
    for (let s = WINDOW_SECONDS + 1; drop && recovery === null && s <= LAST; s++) {
      let held = true;
      for (let u = s; u <= s + HOLD; u++) held &&= !low(u);
      if (held) recovery = s;
    }
    copies[i].free();
    return {
      name,
      note,
      drop,
      recovery,
      first: [per(mine, WINDOW_SECONDS), per(twin, WINDOW_SECONDS)],
      share: (mine[LAST] - mine[0]) / (twin[LAST] - twin[0]),
      earlier: per(mine, WINDOW_SECONDS) < SMALL_COST * before,
      series: mine,
    };
  });
  world.free();
  return { seed, before, twin, results };
}

const percent = (x) => `${Math.floor(x * 100)}%`;
const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

console.log(`engine SHA-256 ${createHash("sha256").update(bytes).digest("hex")}`);
console.log(`disturbance at ${AT} s (tick ${AT * SECOND})`);

if (process.argv.includes("--train")) {
  const variants = [];
  for (const at of [0.35, 0.5, 0.65]) {
    for (const length of [80, 160, 240]) variants.push({ name: `wall at ${at}, length ${length}`, apply: (w) => dropWall(w, { at, length }) });
  }
  const runs = TRAIN_SEEDS.map((seed) => runSeed(seed, variants));
  console.log(`training seeds ${TRAIN_SEEDS.join(" ")}; food in the 30 s before: ${runs.map((r) => r.before).join(" ")}`);
  variants.forEach(({ name }, i) => {
    const all = runs.map((r) => r.results[i]);
    console.log(
      `${name}: drop in ${all.filter((r) => r.drop).length} of ${all.length}, recovered ${all.filter((r) => r.recovery !== null).length}, ` +
        `first 30 s ${all.map((r) => percent(r.first[0] / r.first[1])).join(" ")}, circles ${all.map((r) => r.note).join(" ")}`,
    );
  });
} else {
  const variants = [
    { name: "nothing done", apply: null },
    { name: "one ant removed", apply: oneAnt },
    { name: "wipe all scent", apply: wipe },
    { name: "wall across each busiest trail", apply: (w) => dropWall(w, WALL) },
  ];
  console.log(`wall: at ${WALL.at} of the way from nest to heap, length ${WALL.length}, circles of radius ${RADIUS} every ${SPACING}`);
  const [first = FIRST_SEED, last = FIRST_SEED + SEEDS - 1] = process.argv.slice(2).map(Number);
  const count = last - first + 1;
  const runs = [];
  for (let seed = first; seed <= last; seed++) {
    const run = runSeed(seed, variants);
    // "Nothing done" again, in a world made new: the same seed and tick must give the same numbers
    const again = newWorld(seed);
    again.step(AT * SECOND);
    run.same = food(again, LAST + HOLD).join() === run.twin.join();
    again.free();
    runs.push(run);
  }
  console.log(`\nfood in the first 30 s after, as a share of the untouched copy's; then recovery in seconds, or - for none (. = no drop)`);
  console.log(`seed | before | ${variants.map((v) => v.name).join(" | ")}`);
  for (const run of runs) {
    const cell = (r) => `${percent(r.first[0] / r.first[1])} ${!r.drop ? "." : (r.recovery ?? "-")}`;
    console.log(`${run.seed} | ${run.before} | ${run.results.map(cell).join(" | ")}`);
  }
  console.log(`\nwall circles placed: ${runs.map((r) => r.results[3].note).join(" ")}`);
  const passes = variants.map(({ name }, i) => {
    const all = runs.map((r) => r.results[i]);
    const dropped = all.filter((r, j) => r.drop && !runs[j].results[0].drop);
    const back = dropped.filter((r) => r.recovery !== null);
    const pass = dropped.length >= 16 && back.length > dropped.length / 2;
    console.log(
      `${name}: drop in ${dropped.length} of ${count}, recovered within ${LAST} s in ${back.length} of those` +
        `${back.length ? `, median ${median(back.map((r) => r.recovery))} s` : ""}; ` +
        `food in ${LAST} s, median share ${percent(median(all.map((r) => r.share)))}, below 90% in ${all.filter((r) => r.share < SMALL_COST).length}; ` +
        `below 90% of the pace before (not part of the rule) in ${all.filter((r) => r.earlier).length}`,
    );
    return pass;
  });
  console.log(`\nsame numbers from a world made new: ${runs.filter((r) => r.same).length} of ${count}`);
  console.log(`seeds with under ${ENOUGH_FOOD} food in the 30 s before (the page would not measure): ${runs.filter((r) => r.before < ENOUGH_FOOD).length}`);
  if (first !== FIRST_SEED || count !== SEEDS) process.exit(0); // the rule is for all 20 test seeds
  const noise = passes[1];
  console.log(`noise check: removing one ant ${noise ? "meets the rule too, so nothing passes" : "does not meet the rule"}`);
  for (const i of [2, 3]) console.log(`${variants[i].name}: ${passes[i] && !noise ? "PASS" : "FAIL"}`);
}
