import test from "node:test";
import assert from "node:assert/strict";
import { cellHash, keptStones, stoneSeed, stoneShape, wallSegments,
  CELL_EDGE, CELLS_X, NOTCH, SEGMENT_STRIDE, STONE } from "./walls.js";

const records = (buf) => Array.from({ length: buf.length / SEGMENT_STRIDE }, (_, i) =>
  Array.from(buf.subarray(i * SEGMENT_STRIDE, (i + 1) * SEGMENT_STRIDE)));

test("a bridge fills the notch between two walls and stays within NOTCH of the circles", () => {
  for (const [r, apart] of [[24, 24], [9, 14], [24, 46], [16, 5]]) {
    const segments = records(wallSegments(Float32Array.of(0, 0, r, apart, 0, r), 2));
    assert.equal(segments.length, 3);
    const radius = segments[2][4];
    for (let x = 0; x <= apart; x += 0.5) {
      const union = Math.sqrt(Math.max(0, r * r - Math.min(x, apart - x) ** 2));
      assert.ok(radius <= union + NOTCH + 1e-4, `radius ${r}, apart ${apart}: ${radius} leaves ${union} at ${x}`);
    }
  }
});

test("walls that do not cross get no bridge", () => {
  assert.equal(wallSegments(Float32Array.of(0, 0, 8, 100, 0, 8), 2).length, 2 * SEGMENT_STRIDE);
  assert.equal(wallSegments(Float32Array.of(0, 0, 30, 5, 0, 8), 2).length, 2 * SEGMENT_STRIDE);
});

test("a stone depends on its cell alone, and holds its own middle", () => {
  for (const [i, j] of [[0, 0], [7, 3], [-2, -5]]) {
    assert.ok(cellHash(i, j, 0) >= 0 && cellHash(i, j, 0) < 1);
    const [x, y] = stoneSeed(i, j), corners = stoneShape(i, j);
    assert.ok(corners.length >= 3);
    assert.deepEqual(stoneShape(i, j), corners);
    // The corners go one way round, so the middle is on the same side of every side
    corners.forEach(([ax, ay], k) => {
      const [bx, by] = corners[(k + 1) % corners.length];
      assert.ok((bx - ax) * (y - ay) - (by - ay) * (x - ax) > -1e-6);
    });
  }
});

test("only stones with their middle inside a wall exist, and a small wall still has one", () => {
  const seeds = (kept) => [...kept.keys()].filter((at) => kept[at])
    .map((at) => stoneSeed((at % CELLS_X) - CELL_EDGE, Math.floor(at / CELLS_X) - CELL_EDGE));
  const big = seeds(keptStones(Float32Array.of(300, 300, 80), 1));
  assert.ok(big.length > 30);
  for (const [x, y] of big) assert.ok(Math.hypot(x - 300, y - 300) <= 79 + 1e-4);
  for (const [x, y] of [[300, 300], [0, 0], [1024, 640], [517, 233]]) {
    const small = seeds(keptStones(Float32Array.of(x, y, 8), 1));
    assert.ok(small.length >= 1 && small.every(([sx, sy]) => Math.hypot(sx - x, sy - y) < 2 * STONE));
  }
});
