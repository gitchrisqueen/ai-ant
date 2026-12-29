// How much of the "break the colony" answer is drift. For seeds 1 to 10, cut at 60 and at 150 seconds:
// the food brought home in the 3 minutes after the cut, as a share of an untouched copy's, when half of the
// ants outside are removed and when one ant is. Needs build/ant.wasm (./dev wasm).
// Usage: node docs/research/break-the-colony-drift.mjs [60|150]   (both cuts take over 10 minutes on a busy machine)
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
  for (const c of remove(world.readAnts(ants))) world.input(c.kind, c.x, c.y, c.value);
  world.step(COMPARE_SECONDS * SECOND);
  twin.step(COMPARE_SECONDS * SECOND);
  const result = (total(world) - before) / (total(twin) - before);
  world.free();
  twin.free();
  return result;
}

const removals = { "half of the ants outside": (count) => planCut(ants, count).commands, "one ant": oneAnt };
const cuts = process.argv[2] ? [Number(process.argv[2])] : [60, 150];
for (const [name, remove] of Object.entries(removals)) {
  let kept = 0;
  for (const cut of cuts) {
    const shares = Array.from({ length: 10 }, (_, i) => share(i + 1, cut, remove));
    kept += shares.filter((s) => s >= SMALL_COST).length;
    console.log(`${name}, cut at ${cut} s: ${shares.map((s) => `${Math.floor(s * 100)}%`).join(" ")}`);
  }
  console.log(`${name}: ${kept} of ${10 * cuts.length} runs at 90% or more`);
}
