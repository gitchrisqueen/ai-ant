// The logic of rules-table.mjs. No test seed is run here. The engine part needs build/ant.wasm: ./dev wasm.
import assert from "node:assert/strict";
import { test } from "node:test";

import { loadArenaEngine } from "../arena/loader.mjs";
import { ANT_STRIDE, GENES } from "./host.mjs";
import {
  ARMS, BEHAVIOURS, LIMITS, LOW_WANDER_MAX, TEST_SEEDS, TUNING_SEEDS, cell, onLine, routeValues, table, withArm,
} from "./rules-table.mjs";
import { assertScentFieldPresent, assertScentFieldZero } from "./lib.mjs";

const seeds = (yes) => Array.from({ length: 20 }, (_, i) => i < yes);

test("a cell is needed at 17 paired seeds, and not at 16", () => {
  const no = seeds(0);
  assert.equal(cell(seeds(17), no).verdict, "needed");
  assert.equal(cell(seeds(16), no).verdict, "cannot tell");
  assert.equal(cell(seeds(20), seeds(4)).verdict, "not shown");
  // 17 with and 17 without agree in no seed
  assert.deepEqual(cell(seeds(17), seeds(17)), { full: 17, without: 17, agree: 0, verdict: "not shown" });
  assert.throws(() => cell(seeds(20), [true]));
});

test("only searching ants between the two ends are counted on the line", () => {
  const ant = (x, y, state) => [x, y, 0, state, 0, 0, 1, 1];
  const ants = Float32Array.from(
    [ant(100, 10, 0), ant(100, 90, 0), ant(100, 0, 1), ant(10, 0, 0), ant(190, 0, 0), ant(300, 0, 0)].flat(),
  );
  assert.equal(ants.length, 6 * ANT_STRIDE);
  assert.deepEqual(onLine(ants, 6, { x: 0, y: 0 }, { x: 200, y: 0 }), { away: 3, on: 1 });
});

test("the loads of the two gaps are counted before and after the closing", () => {
  const load = (tick, gap) => ({ tick, gap });
  const loads = [load(10, "near"), load(500, "near"), load(999, "near"), load(990, "far"), load(1100, "far")];
  loads.push(load(1200, "far"), load(9000, "far"));
  assert.deepEqual(routeValues(loads, 1000), { near: 2, far: 1, best: 2 });
});

test("each behaviour says yes at its limit and no under it", () => {
  const [trail, nearer, reroute] = BEHAVIOURS;
  assert.ok(trail.yes({ share: LIMITS.trailShare }, LIMITS));
  assert.ok(!trail.yes({ share: LIMITS.trailShare - 0.01 }, LIMITS));
  assert.ok(nearer.yes({ share: LIMITS.nearShare, total: 5 }, LIMITS));
  assert.ok(!nearer.yes({ share: 1, total: 0 }, LIMITS));
  assert.ok(reroute.yes({ near: 96, far: 0, best: 48 }, LIMITS));
  assert.ok(!reroute.yes({ near: 95, far: 0, best: 200 }, LIMITS), "no old route");
  assert.ok(!reroute.yes({ near: 100, far: 100, best: 200 }, LIMITS), "the old route is not the near one");
  assert.ok(!reroute.yes({ near: 200, far: 0, best: 99 }, LIMITS), "less than half the old flow");
});

test("the claim holds only when every switched-off rule has a needed cell", () => {
  const good = { share: 1, total: 9, near: 100, far: 0, best: 100 };
  const bad = { share: 0, total: 9, near: 0, far: 0, best: 0 };
  const results = {};
  for (const b of BEHAVIOURS) {
    for (const arm of ARMS) results[`${b.id}/${arm.id}`] = TEST_SEEDS.map(() => (arm.id === "full" ? good : bad));
  }
  assert.match(table(results).at(-1), /HELD$/);
  for (const b of BEHAVIOURS) results[`${b.id}/noFade`] = TEST_SEEDS.map(() => good);
  assert.match(table(results).at(-1), /FAILED$/);
});

test("the tuning seeds are not test seeds", () => {
  assert.equal(TEST_SEEDS.length, 20);
  assert.equal(TUNING_SEEDS.filter((seed) => TEST_SEEDS.includes(seed)).length, 0);
});

test("each arm switches off its own rule in the engine", async () => {
  const { module } = await loadArenaEngine();
  const run = (arm) => {
    const world = withArm(module, arm).create({ seed: 1, width: 256, height: 160, maxAnts: 200, colonies: 1 });
    const queen = new Float32Array(3 * GENES);
    world.readQueen(0, queen);
    world.step(90);
    const ants = new Float32Array(200 * ANT_STRIDE);
    const genes = new Float32Array(GENES);
    let wander = 0;
    for (let i = 0; i < world.readAnts(ants); i++) {
      world.readGenes(ants[i * ANT_STRIDE + 7], genes);
      wander = Math.max(wander, genes[4]);
    }
    return { world, queen, wander, hash: world.hash() };
  };
  const [full, noScent, noFade, low] = ARMS.map((a) => run(a.id));
  assertScentFieldPresent(full.world);
  assertScentFieldZero(noScent.world);
  assert.notEqual(noFade.hash, full.hash);
  assert.ok(full.wander > 0.1 && low.wander <= LOW_WANDER_MAX, `${full.wander} ${low.wander}`);
  // Only gene 4 differs in the queen
  const differ = [...low.queen.keys()].filter((k) => low.queen[k] !== full.queen[k]);
  assert.deepEqual(differ, [4, GENES + 4, 2 * GENES + 4]);
  for (const r of [full, noScent, noFade, low]) r.world.free();
});
