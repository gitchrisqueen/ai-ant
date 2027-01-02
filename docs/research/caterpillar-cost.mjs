#!/usr/bin/env node
// Caterpillars (issue 223): what 4 of 28 parts cost a tick with 1,000 ants. The limit is 15%.
//   ./dev wasm && node docs/research/caterpillar-cost.mjs
// Two worlds for each seed, alike but for the caterpillars. The fastest of 5 timings counts for each.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { loadEngine } from "../../scenarios/host.mjs";

const path = process.env.AI_ANT_WASM || fileURLToPath(new URL("../../build/ant.wasm", import.meta.url));
const engine = await loadEngine(readFileSync(path));
const HEAPS = [[150, 120], [874, 120], [150, 520], [874, 520]];
// The cap counts brood too: 1,550 gives about 1,000 adult ants.
const WARM = 7200, GROW = 900, TIMED = 1500, ANTS_CAP = 1550;
const records = new Float32Array(8 * 400), stats = new Float32Array(20);

function run(seed, caterpillars) {
  const world = engine.create({ seed, maxAnts: ANTS_CAP });
  world.step(WARM);
  for (const [x, y] of HEAPS) {
    if (!world.input(1, x, y, 20000)) throw new Error("heap refused");
    // Beside the heap, on the side of the middle of the field.
    if (caterpillars && !world.input(11, x + (x < 512 ? 100 : -100), y, 1)) throw new Error("caterpillar refused");
  }
  world.step(GROW);
  const parts = caterpillars ? world.readCaterpillars(records) : 0;
  const start = process.hrtime.bigint();
  world.step(TIMED);
  const ms = Number(process.hrtime.bigint() - start) / 1e6 / TIMED;
  world.readStats(0, stats);
  world.free();
  return { ms, parts, ants: stats[1] };
}

let sum = [0, 0];
console.log("seed\tants without\twith\tparts\tms a tick without\twith\tmore");
for (const seed of [1, 2, 3]) {
  const best = [Infinity, Infinity];
  let calm, seen;
  for (let rep = 0; rep < 5; rep++) {
    calm = run(seed, false);
    best[0] = Math.min(best[0], calm.ms);
    seen = run(seed, true);
    best[1] = Math.min(best[1], seen.ms);
  }
  sum = [sum[0] + best[0], sum[1] + best[1]];
  const more = `${((best[1] / best[0] - 1) * 100).toFixed(1)}%`;
  console.log([seed, calm.ants, seen.ants, seen.parts, best[0].toFixed(3), best[1].toFixed(3), more].join("\t"));
}
console.log(`all: ${((sum[1] / sum[0] - 1) * 100).toFixed(1)}% more`);
