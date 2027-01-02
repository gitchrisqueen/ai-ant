// The stand-in has the same limit for each kind as the engine (issue 75, docs/contract.md).
import test from "node:test";
import assert from "node:assert/strict";
import * as loader from "../scenarios/host.mjs";
import { MAX_HEAPS, MAX_THINGS, MAX_WALLS } from "./engine.js";
import { loadEngine } from "./standin.js";

const options = { seed: 7, width: 1024, height: 640, maxAnts: 100, colonies: 2, brain0: 0, brain1: 0 };

async function fill(kind) {
  const world = (await loadEngine()).create(options);
  const things = new Float32Array(1000 * 5);
  const count = () => {
    const n = world.readThings(things);
    let found = 0;
    for (let o = 0; o < n * 5; o += 5) if (things[o] === kind) found++;
    return found;
  };
  for (let i = 0; i < 600; i++) {
    // 20 apart: the stand-in adds food closer than 18 to the heap that is there.
    world.input(kind, 8 + (i % 50) * 20, 20 + Math.floor(i / 50) * 20, kind === 1 ? 2 : 8);
  }
  return { world, count: count() };
}

test("256 walls leave room for food", async () => {
  const { world, count } = await fill(2);
  assert.equal(count, MAX_WALLS);
  assert.equal(world.input(1, 512, 500, 100), true);
});

test("256 heaps leave room for a wall", async () => {
  const { world, count } = await fill(1);
  assert.equal(count, MAX_HEAPS);
  assert.equal(world.input(2, 512, 600, 8), true);
});

test("the page's limits are the loader's, and its list of things is no longer than the loader's", () => {
  assert.deepEqual([MAX_WALLS, MAX_HEAPS], [loader.MAX_WALLS, loader.MAX_HEAPS]);
  assert.ok(MAX_THINGS <= loader.MAX_THINGS, `${MAX_THINGS} things in the page, ${loader.MAX_THINGS} in the loader`);
});
