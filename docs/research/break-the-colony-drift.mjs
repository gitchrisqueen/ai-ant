// How much of the "break the colony" answer is drift. For seeds 1 to 10, cut at 60 and at 150 seconds:
// the food brought home in the 3 minutes after the cut, as a share of an untouched copy's, when half of the
// ants outside are removed and when one ant is. Needs build/ant.wasm (./dev wasm).
// Usage: node docs/research/break-the-colony-drift.mjs [60|150] [half|one] [first seed] [last seed]   (all of it takes many minutes)
import { readFileSync } from "node:fs";
import { loadEngine } from "../../scenarios/host.mjs";
import { COMPARE_SECONDS, planCut, SECOND, SMALL_COST } from "../../web/recovery.js";

const engine = await loadEngine(readFileSync(new URL("../../build/ant.wasm", import.meta.url)));
const ants = new Float32Array(20000 * 8);
const stats = new Float32Array(20);
const total = (world) => [0, 1].reduce((sum, c) => (world.readStats(c, stats), sum + stats[10]), 0);

// One ant: a circle too small to hold another, round the first ant outside
function oneAnt(count) {
  for (let o = 0; o < count * 8; o += 8) {
    if (ants[o + 3] !== 2) return [{ kind: 4, x: ants[o], y: ants[o + 1], value: 0.5 }];
  }
  return [];
}

function share(seed, cut, remove) {
  const world = engine.create({ seed, width: 1024, height: 640, maxAnts: 20000, colonies: 2, brain0: 0, brain1: 1 });
  world.step(cut * SECOND);
  const twin = world.copy();
  const before = total(world);
  const outside = () => {
    const count = world.readAnts(ants);
    let n = 0;
    for (let o = 0; o < count * 8; o += 8) if (ants[o + 3] !== 2) n++;
    return n;
  };
  const were = outside();
  for (const c of remove(world.readAnts(ants))) world.input(c.kind, c.x, c.y, c.value);
  const gone = Math.round((100 * (were - outside())) / were);
  world.step(COMPARE_SECONDS * SECOND);
  twin.step(COMPARE_SECONDS * SECOND);
  const result = [(total(world) - before) / (total(twin) - before), gone];
  world.free();
  twin.free();
  return result;
}

// The page's own cut. If it refuses a world as unfair, the script stops: no run is left out of the count.
function half(count) {
  const plan = planCut(ants, count);
  if (plan.refused) throw new Error(`no cut in this world: ${plan.refused}`);
  return plan.commands;
}
const removals = { half: ["about half of the ants outside", half], one: ["one ant", oneAnt] };
const cuts = process.argv[2] ? [Number(process.argv[2])] : [60, 150];
for (const [name, remove] of Object.entries(removals).filter(([key]) => !process.argv[3] || key === process.argv[3]).map(([, v]) => v)) {
  let kept = 0;
  for (const cut of cuts) {
    const [first, last] = [Number(process.argv[4] ?? 1), Number(process.argv[5] ?? 10)];
    const shares = Array.from({ length: last - first + 1 }, (_, i) => share(first + i, cut, remove));
    kept += shares.filter(([s]) => s >= SMALL_COST).length;
    console.log(`${name}, cut at ${cut} s: ${shares.map(([s]) => `${Math.floor(s * 100)}%`).join(" ")}`);
    console.log(`  share of the ants outside removed: ${shares.map(([, gone]) => `${gone}%`).join(" ")}`);
  }
  console.log(`${name}: ${kept} of ${(Number(process.argv[5] ?? 10) - Number(process.argv[4] ?? 1) + 1) * cuts.length} runs at 90% or more`);
}
