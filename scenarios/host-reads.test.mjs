// Readers of world for engine settings that are off by default, or that this engine does not have. Needs ./dev wasm.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadEngine } from "./host.mjs";

const engine = await loadEngine(readFileSync(process.env.AI_ANT_WASM || new URL("../build/ant.wasm", import.meta.url)));

test("without their settings, the readers for hunger, harvests, fights and founding say that nothing is special", () => {
  const world = engine.create({ seed: 7, width: 640, height: 400, maxAnts: 500, colonies: 1 });
  world.step(300);
  const kinds = new Uint8Array(4096);
  const harvest = new Float32Array(9);
  assert.equal(world.readShare(0), 1, "every meal is a full one");
  assert.equal(world.readShare(1), 1, "no such colony");
  const ants = world.readStats(0, new Float32Array(20)) ? world.readKinds(1, kinds) : -1;
  assert.ok(ants >= 0 && ants <= 500);
  world.readKinds(0, kinds);
  assert.ok(kinds.every((kind) => kind === 0), "no heap and no load has a kind");
  world.readHarvest(0, harvest);
  assert.deepEqual([...harvest.subarray(1, 7)], [0, 0, 0, 0, 0, 0], "no second kind of food was stored, carried or eaten");
  assert.equal(world.readHarvest(1, harvest), 0, "no such colony");
  assert.equal(world.readFightDeaths(0), 0, "nobody fights");
  const records = new Float32Array(256);
  assert.equal(world.readNests(records), 0, "no nest splits");
  assert.ok(world.readFamily(records) <= 1);
  assert.throws(() => world.readNests([]), TypeError);
  world.free();
  assert.deepEqual([world.readShare(0), world.readKinds(0, kinds), world.readHarvest(0, harvest)], [1, 0, 0], "a freed world");
  assert.deepEqual([world.readFightDeaths(0), world.readNests(records), world.readFamily(records)], [0, 0, 0]);
});
