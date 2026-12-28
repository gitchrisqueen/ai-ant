import test from "node:test";
import assert from "node:assert/strict";
import { layHeaps, heapRadius, GRAIN_FLOATS, MAX_GRAINS } from "./food.js";

const things = (...records) => Float32Array.from(records.flat());
const rows = (data) =>
  Array.from({ length: data.length / GRAIN_FLOATS }, (_, i) =>
    Array.from(data.subarray(i * GRAIN_FLOATS, (i + 1) * GRAIN_FLOATS)),
  );
const grains = (data) => rows(data).filter((r) => r[2] > 0);

test("one grain per unit of food, inside the engine's radius, up to the cap", () => {
  for (const amount of [1, 3, 40, 200, 400, 9000]) {
    const laid = grains(layHeaps(things([1, 100, 100, amount, -1]), 1));
    assert.equal(laid.length, Math.min(amount, MAX_GRAINS), `amount ${amount}`);
    for (const [x, y] of laid) assert.ok(Math.hypot(x - 100, y - 100) <= heapRadius(amount) + 1e-4, `amount ${amount}`);
  }
});

test("a load takes the outermost grain and moves no other", () => {
  const before = grains(layHeaps(things([1, 100, 100, 40, -1]), 1));
  const after = grains(layHeaps(things([1, 100, 100, 39, -1]), 1));
  const places = (list) => list.map(([x, y, , angle]) => `${x},${y},${angle}`);
  assert.deepEqual(places(after), places(before.slice(1)));
});

test("each heap has a shadow and a gap disc first; walls, nests and empty heaps have nothing", () => {
  const data = rows(layHeaps(things([2, 1, 1, 16, -1], [1, 100, 100, 4, -1], [3, 5, 5, 24, 0], [1, 9, 9, 0.5, -1]), 4));
  assert.equal(data.length, 2 + 4);
  assert.deepEqual(data.slice(0, 2).map((r) => r[3]), [1, 0]);
  assert.equal(data[1][2], -(4 + 1.5));
});
