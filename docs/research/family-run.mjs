// Issue 5's pass test: what the family tree of the page would draw, against the engine's own record.
// Seeds 101 to 110, default settings, 30 minutes of the world each. The pass line: 10 of 10 match exactly.
//
// Usage (after ./dev wasm): node docs/research/family-run.mjs [--seeds 101,102] [--minutes 30]

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { loadEngine } from "../../scenarios/host.mjs";
import { createFamily, familyLayout } from "../../web/family.js";
import { readColonies } from "../../web/founding.js";

const MINUTE = 1800;

/** One seed, sampled every `step` ticks as the page does at each read. Returns what does not match, and counts. */
export function runFamily(engine, seed, ticks, { step = 16, startAnts = 0, limit } = {}) {
  const world = engine.create({ seed, maxAnts: 5000 });
  if (!world.set(0, 45, 2)) throw new Error("this module has no key 45");
  if (startAnts && !world.set(0, 8, startAnts)) throw new Error("the start count was refused");
  const family = createFamily(limit);
  const record = new Float32Array(256 * 8);
  // Watched apart from the page's model: the reads between which each queen count went up
  const rings = new Map();
  let queens = new Map();
  let before = 0;
  for (let tick = 0; tick <= ticks; tick += step) {
    if (tick) world.step(step);
    const count = world.readFamily(record);
    family.sample(tick, record, count, readColonies(world));
    for (let i = 0; i < count; i++) {
      const [number, , , , , , n] = record.subarray(i * 8, i * 8 + 8);
      if (n > (queens.get(number) ?? 1)) rings.set(number, [...(rings.get(number) ?? []), [before, tick]]);
      queens.set(number, n);
    }
    before = tick;
  }

  const model = family.model();
  const count = world.readFamily(record);
  const layout = familyLayout(model, 1000);
  const wrong = [];
  const check = (ok, what) => ok || wrong.push(what);
  check(model.colonies.length === count, `bars ${model.colonies.length}, record ${count}`);
  for (let i = 0; i < count; i++) {
    const [number, mother, , born, ended, , n, most] = record.subarray(i * 8, i * 8 + 8);
    const colony = model.colonies[i];
    const bar = layout.bars[i];
    if (!colony) continue;
    const name = `nest ${number}:`;
    check(colony.number === number && bar.number === number, `${name} number`);
    check(colony.mother === mother && Boolean(bar.branch) === mother > 0, `${name} branch`);
    check(colony.born === born && colony.points[0][0] === born, `${name} start`);
    check(colony.most === most, `${name} most ants`);
    check(colony.ended === (ended < 0 ? null : ended), `${name} end`);
    check((bar.cross !== null) === ended >= 0, `${name} cross`);
    check(colony.points.at(-1)[0] === (ended < 0 ? model.now : ended), `${name} bar end`);
    check(bar.rings.length === n - 1 && colony.rings.length === n - 1, `${name} rings ${bar.rings.length}, record ${n - 1}`);
    const seen = rings.get(number) ?? [];
    check(seen.length === colony.rings.length && seen.every(([a, b], k) => colony.rings[k] > a && colony.rings[k] <= b),
      `${name} ring time`);
  }
  const totals = {
    nests: count,
    ended: model.colonies.filter((c) => c.ended !== null).length,
    newQueens: model.colonies.reduce((sum, c) => sum + c.rings.length, 0),
    points: Math.max(...model.colonies.map((c) => c.points.length)),
  };
  world.free();
  return { seed, wrong, ...totals };
}

async function main(argv) {
  const args = { seeds: [101, 102, 103, 104, 105, 106, 107, 108, 109, 110], minutes: 30 };
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === "--seeds") args.seeds = argv[i + 1].split(",").map(Number);
    else if (argv[i] === "--minutes") args.minutes = Number(argv[i + 1]);
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  const engine = await loadEngine(readFileSync(new URL("../../build/ant.wasm", import.meta.url)));
  let good = 0;
  for (const seed of args.seeds) {
    const result = runFamily(engine, seed, args.minutes * MINUTE);
    good += result.wrong.length === 0;
    console.log(JSON.stringify(result));
  }
  console.log(`family tree matches the record: ${good} of ${args.seeds.length}`);
  process.exitCode = good === args.seeds.length ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main(process.argv.slice(2));
