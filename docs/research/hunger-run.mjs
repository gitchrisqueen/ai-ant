// Do hungry ants slow down in a famine, and does the colony come back? The rule and the pass lines are in
// hunger.md. Needs build/ant.wasm (./dev wasm).
// Usage: node docs/research/hunger-run.mjs              the 20 test seeds, 1 to 20
//        node docs/research/hunger-run.mjs 101 120      other seeds, to tune (no verdict)
//        node docs/research/hunger-run.mjs 1 20 --cache DIR
//            keep each run in DIR and reuse it, so that a long measurement can be run in parts
//        --only new or --only today runs one of the two sets of rules
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadEngine } from "../../scenarios/host.mjs";
import { WORLD_H, WORLD_W } from "../../web/engine.js";
import { buildWorld, startKeys, withNest } from "../../web/recording.js";

const SECOND = 30; // ticks
const MINUTE = 60 * SECOND;
const FAMINE_FROM = 10 * MINUTE;
const FAMINE_TO = 13 * MINUTE;
const END = 30 * MINUTE;
const FOOD_RATE = 0.4;
// Pass lines, fixed before the first run on the test seeds
const SLOWER = 0.85; // of the mean work speed at minute 10
const REGROWN = 1.5; // times the fewest ants after the famine
const FAMINE_NEEDS = 16;
const NORMAL_NEEDS = 19;
// The engine's work speed (core/hunger.blood), to read it from the ants' energy
const work = (energy) => (energy >= 0.7 ? 1 : 0.1 + 0.9 * (Math.max(0, energy) / 0.7));

const RULES = { new: { 25: 1, 37: 1 }, today: { 25: 0.25, 37: 0 } };

const argv = process.argv.slice(2);
const cacheAt = argv.indexOf("--cache");
const cache = cacheAt < 0 ? null : argv.splice(cacheAt, 2)[1];
const onlyAt = argv.indexOf("--only");
const only = onlyAt < 0 ? Object.keys(RULES) : [argv.splice(onlyAt, 2)[1]];
const [from = 1, to = 20] = argv.map(Number);
const bytes = readFileSync(new URL("../../build/ant.wasm", import.meta.url));
const sha = createHash("sha256").update(bytes).digest("hex");
const engine = await loadEngine(bytes);
const ants = new Float32Array(20000 * 8);
const stats = new Float32Array(20);

// Colony A: its ants, deaths so far, food brought home, food eaten by no one else and mean work speed
function look(world) {
  world.readStats(0, stats);
  const count = world.readAnts(ants);
  let n = 0;
  let speed = 0;
  for (let o = 0; o < count * 8; o += 8) {
    if (ants[o + 4] !== 0) continue;
    n++;
    speed += work(ants[o + 6]);
  }
  return { ants: n, deaths: stats[7], home: stats[10], speed: n ? speed / n : 0 };
}

// The page's Living Colony start, with the rule's two keys on top
function newWorld(seed, rule) {
  const start = { seed, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys: withNest(startKeys(), true) };
  const world = buildWorld(engine, start, { width: WORLD_W, height: WORLD_H, maxAnts: 20000 });
  if (!world) throw new Error("the engine refused the start settings");
  for (const [key, value] of Object.entries(RULES[rule])) {
    if (!world.set(0, Number(key), value)) throw new Error(`the engine refused key ${key}`);
  }
  return world;
}

/**
 * The part of colony A's eaten food that grown ants ate, as an estimate. Eaten is the 200 at the start plus
 * what came home, less the store. Larvae eat 1 food each (key 23 is off): 1 for each adult born and each
 * pupa, and half for each larva now. Food of larvae that starved counts as eaten by grown ants.
 */
function grownShare(world) {
  world.readStats(0, stats);
  const eaten = 200 + stats[10] - stats[5];
  const brood = stats[6] + stats[4] + stats[3] / 2;
  return eaten > 0 ? Math.max(0, 1 - brood / eaten) : 0;
}

function run(seed, rule, famine) {
  const file = cache && join(cache, `${sha.slice(0, 12)}-${rule}-${famine ? "famine" : "normal"}-${seed}.json`);
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  const world = newWorld(seed, rule);
  let before = null; // at minute 10
  let slowedAt = null; // seconds after minute 10
  let halfDeadAt = null;
  let fewest = Infinity; // from minute 13
  let slowest = 1;
  for (let tick = SECOND; tick <= END; tick += SECOND) {
    world.step(SECOND);
    if (famine && tick === FAMINE_FROM) {
      before = look(world);
      world.set(0, 2, 0);
      world.input(3, WORLD_W / 2, WORLD_H / 2, 2000);
    }
    if (famine && tick === FAMINE_TO) world.set(0, 2, FOOD_RATE);
    if (!before || tick <= FAMINE_FROM) continue;
    const now = look(world);
    const seconds = (tick - FAMINE_FROM) / SECOND;
    if (halfDeadAt === null && now.deaths - before.deaths >= before.ants / 2) halfDeadAt = seconds;
    if (slowedAt === null && now.ants && now.speed <= SLOWER * before.speed) slowedAt = seconds;
    if (now.ants) slowest = Math.min(slowest, now.speed / before.speed);
    if (tick >= FAMINE_TO) fewest = Math.min(fewest, now.ants);
  }
  const end = look(world);
  const result = { ants: end.ants, home: end.home, grown: grownShare(world) };
  if (famine) Object.assign(result, { before: before.ants, slowedAt, halfDeadAt, fewest, slowest });
  world.free();
  if (file) {
    mkdirSync(cache, { recursive: true });
    writeFileSync(file, JSON.stringify(result));
  }
  return result;
}

const slowedFirst = (r) => r.slowedAt !== null && (r.halfDeadAt === null || r.slowedAt < r.halfDeadAt);
const regrew = (r) => r.ants > 0 && r.ants >= REGROWN * r.fewest;
const dash = (v) => (v === null ? "-" : String(v));
const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};

console.log(`build/ant.wasm sha256 ${sha}`);
console.log(`seeds ${from} to ${to}, colony A, 30 simulated minutes; famine from minute 10 to 13`);
for (const rule of only) {
  const title = rule === "new" ? "New rule (key 37 on, meal price 1)" : "Today's rules (key 37 off, meal price 0.25)";
  console.log(`\n${title}`);
  console.log("seed | ants at 10 | slowed s | half dead s | slowest | fewest | ants at 30 | slowed first "
    + "| regrew | normal: ants | home | grown share");
  const rows = [];
  for (let seed = from; seed <= to; seed++) {
    const f = run(seed, rule, true);
    const n = run(seed, rule, false);
    rows.push({ f, n });
    console.log([seed, f.before, dash(f.slowedAt), dash(f.halfDeadAt), f.slowest.toFixed(2), f.fewest, f.ants,
      slowedFirst(f) ? "yes" : "no", regrew(f) ? "yes" : "no", n.ants, n.home, n.grown.toFixed(2)].join(" | "));
  }
  const both = rows.filter(({ f }) => slowedFirst(f) && regrew(f)).length;
  const alive = rows.filter(({ n }) => n.ants > 0).length;
  console.log(`famine: slowed first ${rows.filter(({ f }) => slowedFirst(f)).length}, regrew `
    + `${rows.filter(({ f }) => regrew(f)).length}, both ${both} of ${rows.length}`);
  console.log(`normal: alive at minute 30 ${alive} of ${rows.length}`);
  console.log(`normal medians: ants ${median(rows.map(({ n }) => n.ants))}, home `
    + `${median(rows.map(({ n }) => n.home))}, grown share ${median(rows.map(({ n }) => n.grown)).toFixed(2)}`);
  if (rule === "new" && from === 1 && to === 20) {
    console.log(`pass lines: famine ${both >= FAMINE_NEEDS ? "PASS" : "FAIL"} (${both}/20, needs ${FAMINE_NEEDS}), `
      + `normal ${alive >= NORMAL_NEEDS ? "PASS" : "FAIL"} (${alive}/20, needs ${NORMAL_NEEDS})`);
  }
}
