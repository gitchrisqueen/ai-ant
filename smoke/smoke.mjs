// Smoke test of the real engine module through the shared loader. Usage: node smoke/smoke.mjs build/ant.wasm
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine } from "../scenarios/host.mjs";

const path = process.argv[2];
assert.ok(path, "usage: node smoke/smoke.mjs <file.wasm>");

const TICKS = 600;
const bytes = readFileSync(path);
// loadEngine refuses a module with imports or a missing export.
const engine = await loadEngine(bytes);

function run() {
  const world = engine.create({ seed: 1155, width: 1024, height: 640, maxAnts: 1000, colonies: 2, brain0: 0, brain1: 1 });
  assert.ok(world, "the engine refused to create a world");
  assert.equal(world.step(TICKS), TICKS);
  const stats = new Float32Array(20);
  for (const colony of [0, 1]) {
    assert.equal(world.readStats(colony, stats), 1);
    assert.ok(stats[1] > 0, `colony ${colony} has no ants`);
  }
  const hash = world.hash();
  world.free();
  return hash;
}

const hash = run();
assert.equal(run(), hash, "two runs differ");
console.log(`smoke ok: core engine, ${bytes.length} bytes, ${TICKS} ticks, both brains, two runs gave the same hash`);
