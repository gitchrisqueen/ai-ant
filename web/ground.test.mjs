import test from "node:test";
import assert from "node:assert/strict";
import { isSmallField, makeGroundTile } from "./ground.js";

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

test("a phone counts as a small field at any zoom and pixel density, and a desktop does not", () => {
  const pxPerUnit = (cssWidth, zoom, dpr) => (cssWidth * dpr * zoom) / 1024;
  for (const zoom of [1, 2, 8]) {
    for (const dpr of [1, 2]) {
      assert.equal(isSmallField(pxPerUnit(372, zoom, dpr), zoom, dpr), true);
      assert.equal(isSmallField(pxPerUnit(1072, zoom, dpr), zoom, dpr), false);
    }
  }
});
