// The stand-in must refuse what the engine refuses (docs/contract.md).
import test from "node:test";
import assert from "node:assert/strict";
import { loadEngine } from "./standin.js";

const base = { seed: 7, width: 1024, height: 640, maxAnts: 500, colonies: 2, brain0: 0, brain1: 1 };

test("unknown brain kinds give no world", async () => {
  const engine = await loadEngine();
  assert.ok(engine.create(base));
  for (const bad of [{ brain0: 2 }, { brain1: 7 }, { brain0: -1 }]) {
    assert.equal(engine.create({ ...base, ...bad }), null, JSON.stringify(bad));
  }
});

test("key 8 refuses more starting ants than max_ants allows", async () => {
  const engine = await loadEngine();
  const world = engine.create(base);
  const stats = new Float32Array(20);
  const alive = (c) => (world.readStats(c, stats), stats[1]);
  assert.equal(world.set(0, 8, 401), false); // 401 + the other colony's 100 > 500
  assert.equal(world.set(0, 8, 0), false);
  assert.equal(world.set(0, 8, 10001), false);
  assert.equal(alive(0), 100);
  assert.equal(world.set(0, 8, 400), true);
  assert.equal(alive(0), 400);
  assert.equal(alive(1), 100);
  assert.equal(world.set(1, 8, 101), false);
});
