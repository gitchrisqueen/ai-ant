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

test("a carrier that dies leaves 1 food where it was", async () => {
  const engine = await loadEngine();
  const world = engine.create(base);
  const ants = new Float32Array(base.maxAnts * 8);
  const things = new Float32Array(256 * 5);
  let carrier = null;
  for (let tick = 0; tick < 3000 && !carrier; tick += 10) {
    world.step(10);
    const n = world.readAnts(ants);
    for (let i = 0; i < n && !carrier; i++) {
      const [x, y, , state] = ants.subarray(i * 8, i * 8 + 4);
      // Away from the nests, so no other heap or nest muddies the spot.
      if (state === 1 && Math.abs(x - 256) > 60 && Math.abs(x - 768) > 60) carrier = [x, y];
    }
  }
  assert.ok(carrier, "no ant carried food in 3000 ticks");
  const near = () => {
    const n = world.readThings(things);
    let food = 0;
    for (let t = 0; t < n; t++) {
      const [kind, x, y, size, colony] = things.subarray(t * 5, t * 5 + 5);
      if (kind === 1 && Math.hypot(x - carrier[0], y - carrier[1]) <= 4) {
        food += size;
        assert.equal(colony, -2);
      }
    }
    return food;
  };
  const before = near();
  assert.equal(world.input(4, carrier[0], carrier[1], 0.5), true);
  assert.equal(near(), before + 1);
});
