// world.copy(): the same world in a second instance of the module. Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine } from "./host.mjs";

const engine = await loadEngine(readFileSync(process.env.ANT_WASM ?? new URL("../build/ant.wasm", import.meta.url)));
const spec = { seed: 1155, width: 1024, height: 640, maxAnts: 2000, colonies: 2, brain0: 0, brain1: 1 };
const worldAt = (ticks) => {
  const world = engine.create(spec);
  world.step(ticks);
  return world;
};

test("a copy and its source reach the same hash when each steps on its own", () => {
  const source = worldAt(600);
  const copy = source.copy();
  assert.equal(copy.hash(), source.hash());
  source.step(300);
  assert.notEqual(copy.hash(), source.hash(), "the copy did not move with its source");
  copy.step(300);
  assert.equal(copy.hash(), source.hash());
  source.free();
  copy.free();
});

test("a change in one does not reach the other", () => {
  const source = worldAt(600);
  const copy = source.copy();
  const untouched = copy.hash();
  assert.ok(source.input(1, 100, 100, 500));
  assert.equal(copy.hash(), untouched);
  const changed = source.hash();
  assert.ok(copy.input(2, 500, 300, 24));
  assert.equal(source.hash(), changed);
  assert.notEqual(copy.hash(), changed);
  source.free();
  copy.free();
});

test("a copy still works after its source is freed", () => {
  const source = worldAt(600);
  const copy = source.copy();
  source.free();
  // Worlds made and stepped afterwards use the memory the source gave back
  const reference = worldAt(900);
  assert.equal(copy.step(300), 900);
  assert.equal(copy.hash(), reference.hash());
  const ants = new Float32Array(spec.maxAnts * 8);
  assert.ok(copy.readAnts(ants) > 0);
  assert.equal(copy.free(), true);
  assert.equal(source.copy(), null, "a freed world has nothing to copy");
  reference.free();
});
