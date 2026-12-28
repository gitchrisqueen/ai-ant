import test from "node:test";
import assert from "node:assert/strict";
import { makeGroundTile } from "./ground.js";

test("the ground tile repeats without a seam and is the same every time", () => {
  const size = 128;
  const tile = makeGroundTile(size);
  assert.deepEqual(tile, makeGroundTile(size));
  const step = (pairs) => pairs.reduce((sum, [a, b]) => sum + Math.abs(tile[a] - tile[b]), 0) / pairs.length;
  const rows = Array.from({ length: size }, (_, y) => y * size);
  const inside = step(rows.map((r) => [r + size / 2, r + size / 2 + 1]));
  const seam = step(rows.map((r) => [r + size - 1, r]));
  assert.ok(seam < inside * 2 + 2, `seam ${seam} vs inside ${inside}`);
});
