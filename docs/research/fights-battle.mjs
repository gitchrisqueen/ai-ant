// Tick time in one large battle: two colonies of 2,500 on a field of 128 by 128, so the nests are 64 apart,
// with war on and at peace. The 600 ticks after tick 150, seed 7, run 9 times each. The times depend on the machine.
//   ./dev wasm && node docs/research/fights-battle.mjs
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { loadEngine } from "../../scenarios/host.mjs";

const bytes = readFileSync(new URL("../../build/ant.wasm", import.meta.url));
const engine = await loadEngine(bytes);
const stats = new Float32Array(23);

function run(war) {
  const w = engine.create({ width: 128, height: 128, maxAnts: 20000, seed: 7, colonies: 2, brain0: 0, brain1: 0 });
  w.input(3, 64, 64, 200);
  if (!w.set(0, 8, 2500) || !w.set(1, 8, 2500)) throw new Error("key 8 refused");
  if (war && !w.set(0, 40, 1)) throw new Error("key 40 refused");
  w.step(150);
  const dead = () => w.readFightDeaths(0) + w.readFightDeaths(1);
  const before = dead();
  const each = [];
  for (let k = 0; k < 600; k++) {
    const t = performance.now();
    w.step(1);
    each.push(performance.now() - t);
  }
  const ants = (w.readStats(0, stats), stats[1]) + (w.readStats(1, stats), stats[1]);
  const out = { mean: each.reduce((a, b) => a + b) / 600, ants, deaths: dead() - before };
  each.sort((a, b) => a - b);
  out.p99 = each[594];
  w.free();
  return out;
}

const middle = (runs, key) => runs.map((r) => r[key]).sort((a, b) => a - b)[4];
console.log(`engine ${createHash("sha256").update(bytes).digest("hex")}`);
for (const war of [true, false]) {
  const runs = Array.from({ length: 9 }, () => run(war));
  console.log(`${war ? "war" : "peace"}: median mean tick ${middle(runs, "mean").toFixed(3)} ms, `
    + `median 99th percentile ${middle(runs, "p99").toFixed(3)} ms, ${runs[0].ants} ants at the end, `
    + `${runs[0].deaths} fight deaths`);
}
