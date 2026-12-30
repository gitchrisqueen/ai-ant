// world.readWaiting is stat 24 on its own. Needs ./dev wasm.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadEngine } from "./host.mjs";

const engine = await loadEngine(readFileSync(process.env.AI_ANT_WASM || new URL("../build/ant.wasm", import.meta.url)));

test("readWaiting reads stat 24, the larvae that wait", () => {
  const world = engine.create({ seed: 7, width: 640, height: 400, maxAnts: 1500, colonies: 1 });
  assert.equal(world.set(0, 24, 1), true);
  world.set(0, 5, 1);
  assert.equal(world.readWaiting(0), 0);
  let most = 0;
  for (let tick = 0; tick < 3600; tick += 30) {
    world.step(30);
    most = Math.max(most, world.readWaiting(0));
  }
  assert.equal(world.readWaiting(1), 0, "no such colony");
  world.free();
  assert.equal(world.readWaiting(0), 0, "a freed world");
  assert.ok(most > 0, "with every ant outside, some larva waits");
});
