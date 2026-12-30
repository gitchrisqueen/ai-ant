// The end of a colony with the real engine: one that starves, and one with brood and no adults.
// Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { loadArenaEngine } from "../arena/loader.mjs";
import { STATS_LEN, DEFAULT_HEIGHT as WORLD_H, DEFAULT_WIDTH as WORLD_W } from "../scenarios/host.mjs";
import { createColonyEnd } from "./colony-end.js";

const MAX_TICKS = 200_000;

async function make() {
  const { module } = await loadArenaEngine();
  const size = { width: WORLD_W, height: WORLD_H, maxAnts: 5000 };
  return module.create({ ...size, seed: 1155, colonies: 1, brain0: 0, brain1: 0 });
}

function tracker() {
  const said = [];
  const element = () => ({ textContent: "", hidden: true, addEventListener() {} });
  const status = { set textContent(v) { if (v) said.push(v); } };
  const end = createColonyEnd({
    box: element(), text: element(), button: element(), field: element(), events: element(), status,
    loop() {}, formatTime: String, statsLength: STATS_LEN, onStop() {}, onResume() {}, onRestart() {}, request() {},
  });
  return { end, said };
}

const stats = (world) => {
  const out = new Float32Array(STATS_LEN);
  world.readStats(0, out);
  return { alive: out[1], brood: out[2] + out[3] + out[4] };
};

test("a colony that starves is said once, and stays dead", async (t) => {
  const world = await make();
  t.after(() => world.free());
  const { end, said } = tracker();
  // "Erase" (input 3) over the whole field takes away every food heap.
  assert.equal(world.input(3, WORLD_W / 2, WORLD_H / 2, WORLD_W + WORLD_H), true);
  // No new heaps (setting 2), and no ant sent out for food (setting 5): the store is all there is.
  assert.equal(world.set(0, 2, 0), true);
  assert.equal(world.set(0, 5, 0), true);
  let tick = 0;
  while (!end.check(world, 1)) {
    assert.ok(tick < MAX_TICKS, "the colony never died");
    tick = Number(world.step(30));
  }
  t.diagnostic(`dead at tick ${tick}`);
  assert.equal(said.length, 1);
  assert.match(said[0], /Its food store was empty\./);
  // Nothing is lost by stopping here: running on would not have brought it back.
  world.step(3000);
  assert.deepEqual(stats(world), { alive: 0, brood: 0 });
});

test("brood with no adults is not stopped, and hatches", async (t) => {
  const world = await make();
  t.after(() => world.free());
  const { end, said } = tracker();
  while (stats(world).brood === 0) world.step(1);
  // "Remove ants" (input 4) over the whole field takes every adult and leaves the brood.
  assert.equal(world.input(4, WORLD_W / 2, WORLD_H / 2, WORLD_W + WORLD_H), true);
  assert.equal(stats(world).alive, 0);
  let tick = 0;
  while (stats(world).alive === 0) {
    assert.equal(end.check(world, 1), false);
    assert.ok(tick < MAX_TICKS, "nothing hatched");
    tick = Number(world.step(30));
  }
  t.diagnostic(`an ant hatched by tick ${tick}`);
  assert.equal(end.check(world, 1), false);
  assert.deepEqual(said, []);
});
