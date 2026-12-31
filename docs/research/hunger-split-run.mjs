// Two measurements for hunger.md, on seeds 101 to 105. Needs build/ant.wasm (./dev wasm).
// 1. How much smaller a colony is from the meal price of 1, and how much from key 37, with no famine.
// 2. The share of a full meal under which the mean energy of the grown ants is under 70%.
// Usage: node docs/research/hunger-split-run.mjs [--cache DIR]
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadEngine } from "../../scenarios/host.mjs";
import { WORLD_H, WORLD_W } from "../../web/engine.js";
import { buildWorld, startKeys, withNest } from "../../web/recording.js";

const SECOND = 30; // ticks
const MINUTE = 60 * SECOND;
const SEEDS = [101, 102, 103, 104, 105];
const BIN = 0.05; // of the share
const RUNS = { today: { 25: 0.25, 37: 0 }, price: { 25: 1, 37: 0 }, both: { 25: 1, 37: 1 }, famine: { 25: 1, 37: 1 } };

const cacheAt = process.argv.indexOf("--cache");
const cache = cacheAt < 0 ? null : process.argv[cacheAt + 1];
const bytes = readFileSync(new URL("../../build/ant.wasm", import.meta.url));
const sha = createHash("sha256").update(bytes).digest("hex");
const engine = await loadEngine(bytes);
const ants = new Float32Array(20000 * 8);
const stats = new Float32Array(20);

// The page's own start. The famine run has no new food from minute 10 to 13 and ends at minute 16.
function run(seed, name) {
  const file = cache && join(cache, `${sha.slice(0, 12)}-${name}-${seed}.json`);
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  const start = { seed, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys: withNest(startKeys(), true) };
  const world = buildWorld(engine, start, { width: WORLD_W, height: WORLD_H, maxAnts: 20000 });
  for (const [key, value] of Object.entries(RUNS[name])) {
    if (!world.set(0, Number(key), value)) throw new Error(`the engine refused key ${key}`);
  }
  const bins = {}; // share bin of colony A: [seconds, sum of the mean energy of its grown ants]
  const end = (name === "famine" ? 16 : 30) * MINUTE;
  for (let tick = SECOND; tick <= end; tick += SECOND) {
    world.step(SECOND);
    if (name === "famine" && tick === 10 * MINUTE) {
      world.set(0, 2, 0);
      world.input(3, WORLD_W / 2, WORLD_H / 2, 2000);
    }
    if (name === "famine" && tick === 13 * MINUTE) world.set(0, 2, 0.4);
    if (RUNS[name][37] !== 1) continue;
    const count = world.readAnts(ants);
    let n = 0;
    let energy = 0;
    for (let o = 0; o < count * 8; o += 8) {
      if (ants[o + 4] !== 0) continue;
      n++;
      energy += ants[o + 6];
    }
    if (!n) continue;
    const bin = Math.min(Math.floor(world.readShare(0) / BIN + 1e-6), Math.round(1 / BIN));
    bins[bin] ??= [0, 0];
    bins[bin][0]++;
    bins[bin][1] += energy / n;
  }
  world.readStats(0, stats);
  const result = { ants: stats[1], bins };
  world.free();
  if (file) {
    mkdirSync(cache, { recursive: true });
    writeFileSync(file, JSON.stringify(result));
  }
  return result;
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const results = Object.fromEntries(Object.keys(RUNS).map((name) => [name, SEEDS.map((seed) => run(seed, name))]));

console.log(`build/ant.wasm sha256 ${sha}`);
console.log("colony A, ants at minute 30, no famine\nseed | today | price 1 only | price 1 and key 37");
SEEDS.forEach((seed, i) => console.log(`${seed} | ${results.today[i].ants} | ${results.price[i].ants} | ${results.both[i].ants}`));
const [today, price, both] = ["today", "price", "both"].map((name) => mean(results[name].map((r) => r.ants)));
console.log(`mean | ${today.toFixed(0)} | ${price.toFixed(0)} | ${both.toFixed(0)}`);
console.log(`smaller by ${(today - both).toFixed(0)}: meal price ${(today - price).toFixed(0)}, key 37 ${(price - both).toFixed(0)}`);

console.log("\nshare of a full meal | seconds | mean energy of the grown ants (key 37 runs, normal and famine)");
const total = {};
for (const { bins } of [...results.both, ...results.famine]) {
  for (const [bin, [n, sum]] of Object.entries(bins)) {
    total[bin] ??= [0, 0];
    total[bin][0] += n;
    total[bin][1] += sum;
  }
}
for (const [bin, [n, sum]] of Object.entries(total).sort((a, b) => a[0] - b[0])) {
  const from = bin * BIN;
  console.log(`${from >= 1 ? "1" : `${from.toFixed(2)} to ${(from + BIN).toFixed(2)}`} | ${n} | ${(sum / n).toFixed(3)}`);
}
