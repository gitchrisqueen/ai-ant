// The pass lines for war between colonies and for the beetle. Results are in fights.txt, the plan and what it
// means in ../defence.md. Needs build/ant.wasm (./dev wasm).
// Usage: node docs/research/fights-run.mjs [PART] [--seeds 1-20] [--shard i/n] [--out FILE]
//          PART is numbers, war or beetle (all of them without it). --seeds defaults to the test seeds 1-20.
//          --shard 2/4 plays the second quarter of the runs. --out writes one JSON line a run.
//        node docs/research/fights-run.mjs --join FILE...   the counts from the files of all shards
// A run is fully decided by its part and seed, so shards can play anywhere and in any order.
// The lines were fixed before the first run. Numbers were tuned on seeds 201 to 220 only.
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadEngine } from "../../scenarios/host.mjs";
import { WORLD_HEIGHT, WORLD_WIDTH, WORLDS, withEvents } from "../../web/arena-worlds.js";
import { WORLD_H, WORLD_W } from "../../web/engine.js";
import { buildWorld, startKeys, withDigging } from "../../web/recording.js";
import { LIVING_VISITS, visitKeys } from "../../web/visits.js";

const SECOND = 30;
const WAR_KEY = 40;
const engine = await loadEngine(readFileSync(new URL("../../build/ant.wasm", import.meta.url)));
const ants = new Float32Array(20000 * 8);
const moods = new Uint8Array(20000);
const creatures = new Float32Array(16 * 8);
const stats = [new Float32Array(23), new Float32Array(23)];
const read = (world) => (world.readStats(0, stats[0]), world.readStats(1, stats[1]), stats);

// 40 ants of the left colony against 10 of the right, both outside, on a field of 128 by 128 with the nests
// 64 apart and no food, for 30 seconds. A loss is an ant that was injured or died. The 40 win if the 10 lose
// more ants than the 40 do.
function numbers(seed) {
  const world = engine.create({ width: 128, height: 128, maxAnts: 50, seed, colonies: 2, brain0: 0, brain1: 0 });
  world.input(3, 64, 64, 200);
  // Key 8 is set three times so that the two counts never pass the 50 places together.
  const set = [[0, 2, 0], [0, 8, 1], [1, 8, 10], [0, 8, 40], [0, 5, 1], [1, 5, 1], [0, WAR_KEY, 1]];
  for (const [colony, key, value] of set) {
    if (!world.set(colony, key, value)) throw new Error(`key ${key} refused`);
  }
  const first = new Map();
  const count = world.readAnts(ants);
  for (let o = 0; o < count * 8; o += 8) first.set(ants[o + 7], ants[o + 4]);
  const lost = new Set();
  for (let tick = 0; tick < 30 * SECOND; tick++) {
    world.step(1);
    const n = world.readAnts(ants);
    world.readMoods(moods);
    const alive = new Set();
    for (let i = 0; i < n; i++) {
      alive.add(ants[i * 8 + 7]);
      if (moods[i] >= 8) lost.add(ants[i * 8 + 7]);
    }
    for (const id of first.keys()) if (!alive.has(id)) lost.add(id);
  }
  const side = [0, 0];
  for (const id of lost) if (first.has(id)) side[first.get(id)]++;
  const dead = [world.readFightDeaths(0), world.readFightDeaths(1)];
  world.free();
  return { seed, lost40: side[0], lost10: side[1], dead40: dead[0], dead10: dead[1], win: side[1] > side[0] };
}

// Two colonies with the same brain on the Arena's Meadow, 5 minutes of war.
function war(seed) {
  const meadow = WORLDS.find((w) => w.id === "meadow");
  const world = withEvents(engine, meadow.events(seed)).create({
    width: WORLD_WIDTH, height: WORLD_HEIGHT, maxAnts: 5000, seed, colonies: 2, brain0: 0, brain1: 0,
  });
  if (!world.set(0, WAR_KEY, 1)) throw new Error("key 40 refused");
  world.step(300 * SECOND);
  const [a, b] = read(world);
  const dead = [world.readFightDeaths(0), world.readFightDeaths(1)];
  const out = {
    seed,
    ants: [a[1], b[1]],
    fightDeaths: dead,
    births: [a[6], b[6]],
    leftBigger: a[1] > b[1],
    bothLose: dead[0] > 0 && dead[1] > 0,
    bothAlive: a[1] > 0 && b[1] > 0,
    share: Math.max(dead[0] / a[6], dead[1] / b[6]),
  };
  world.free();
  return out;
}

// Living Colony as the page starts it. At minute 10 a beetle is released at the left edge, level with a point
// drawn from the seed. Brood lost is what the beetle ate. Key 13 = 0 is the run where no ant may fight.
function beetleRun(seed, fight, after) {
  const nest = { ...withDigging(startKeys(), true), 31: 1, 32: 1 };
  const keys = { ...nest, ...visitKeys(LIVING_VISITS) };
  const start = { seed, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys };
  const world = buildWorld(engine, start, { width: WORLD_W, height: WORLD_H, maxAnts: 20000 });
  // The page's start has no key 13, so it is set here, before the first step.
  if (!fight && !world.set(0, 13, 0)) throw new Error("key 13 refused");
  world.step(600 * SECOND);
  const adults = read(world)[0][1];
  const y = 160 + ((seed * 97) % 321);
  if (!world.input(10, 2, y, 1)) throw new Error("the beetle was refused");
  let eaten = 0;
  let holders = 0;
  let health = 1;
  let ticks = 0;
  for (; ticks < 100 * SECOND; ticks++) {
    world.step(1);
    const n = world.readCreatures(creatures);
    let found = false;
    for (let o = 0; o < n * 8; o += 8) {
      if (creatures[o] !== 2) continue;
      found = true;
      health = creatures[o + 4];
      holders = Math.max(holders, creatures[o + 6]);
      eaten = creatures[o + 7];
    }
    if (!found) break;
  }
  let left = null;
  if (after) {
    world.step(600 * SECOND - ticks);
    left = read(world)[0][1];
  }
  world.free();
  return { adults, eaten, holders, health, seconds: Math.round(ticks / SECOND), left };
}

function beetle(seed) {
  const fought = beetleRun(seed, true, true);
  const not = beetleRun(seed, false, false);
  return { seed, fought, not, defends: fought.eaten <= 5 && not.eaten >= 20, survives: fought.left > 0 };
}

const PARTS = {
  numbers: [numbers, (rows) => [["the 40 win (18 or more)", rows.filter((r) => r.win).length]]],
  war: [war, (rows) => [
    ["left ends bigger (5 to 15)", rows.filter((r) => r.leftBigger).length],
    ["both lose ants in fights (16 or more)", rows.filter((r) => r.bothLose).length],
    ["both alive (18 or more)", rows.filter((r) => r.bothAlive).length],
    ["fight deaths under 30% of births (all)", rows.filter((r) => r.share < 0.3).length],
  ]],
  beetle: [beetle, (rows) => [
    ["at most 5 brood lost fighting, at least 20 not (16 or more)", rows.filter((r) => r.defends).length],
    ["alive 10 minutes later (19 or more)", rows.filter((r) => r.survives).length],
  ]],
};

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    seeds: { type: "string", default: "1-20" },
    shard: { type: "string", default: "1/1" },
    out: { type: "string" },
    join: { type: "boolean" },
  },
});

function counts(rows) {
  for (const [name, [, sum]] of Object.entries(PARTS)) {
    const mine = rows.filter((r) => r.part === name).sort((a, b) => a.seed - b.seed);
    if (!mine.length) continue;
    for (const [line, count] of sum(mine)) console.log(`${name}: ${line}: ${count} of ${mine.length}`);
  }
}

if (values.join) {
  const rows = positionals.flatMap((file) => readFileSync(file, "utf8").split("\n").filter(Boolean).map(JSON.parse));
  for (const row of [...rows].sort((a, b) => a.part.localeCompare(b.part) || a.seed - b.seed)) {
    console.log(JSON.stringify(row));
  }
  counts(rows);
} else {
  const [only] = positionals;
  const [first, last = first] = values.seeds.split("-").map(Number);
  const [shard, shards] = values.shard.split("/").map(Number);
  if (!(shard >= 1 && shard <= shards && first <= last)) throw new Error("bad --shard or --seeds");
  if (only && !PARTS[only]) throw new Error(`no part ${only}`);
  const runs = Object.keys(PARTS)
    .filter((name) => !only || name === only)
    .flatMap((part) => Array.from({ length: last - first + 1 }, (_, k) => ({ part, seed: first + k })));
  const rows = [];
  // Every n-th run, so that each shard gets its part of the long ones.
  for (let k = shard - 1; k < runs.length; k += shards) {
    const { part, seed } = runs[k];
    rows.push({ part, ...PARTS[part][0](seed) });
    console.log(JSON.stringify(rows.at(-1)));
    if (values.out) writeFileSync(values.out, rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
  }
  if (shards === 1) counts(rows);
}
