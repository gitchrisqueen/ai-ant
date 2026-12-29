import test from "node:test";
import assert from "node:assert/strict";
import { packWalls, wallDetail, wallOutlineWidth, WALL_OUTLINE, WALL_STRIDE } from "./renderer.js";

const things = (...records) => Float32Array.from(records.flat());

test("packWalls keeps only walls with a positive radius", () => {
  const buf = things(
    [1, 100, 100, 80, -1],
    [2, 200, 150, 24, -1],
    [3, 256, 320, 24, 0],
    [2, 0, 320, 16, -1],
    [2, 500, 500, 0, -1],
  );
  const out = new Float32Array(5 * WALL_STRIDE);
  const count = packWalls(buf, 5, out);
  assert.equal(count, 2);
  assert.deepEqual(Array.from(out.subarray(0, count * WALL_STRIDE)), [200, 150, 24, 0, 320, 16]);
});

test("wallOutlineWidth stays inside the wall's real radius across desktop, tablet and phone widths", () => {
  // Whole-field CSS canvas widths at 1440, 768 and 390 px screens
  for (const cssWidth of [1072, 736, 366]) {
    for (const dpr of [1, 2]) {
      const pxPerUnit = (cssWidth * dpr) / 1024;
      for (const radius of [8, 16, 24, 80]) {
        const outline = wallOutlineWidth(radius, pxPerUnit, dpr);
        assert.ok(outline > 0 && outline <= radius * 0.35 + 1e-9, `width ${cssWidth}, dpr ${dpr}, r ${radius}`);
        assert.ok(radius - outline >= radius * 0.65 - 1e-9);
      }
    }
  }
  assert.equal(wallOutlineWidth(24, 6, 1), WALL_OUTLINE);
  assert.equal(wallOutlineWidth(0, 1, 1), 0);
});

test("wallDetail matches the three zoom tiers: slab at 1x, cracks at 3x, cracks and grit at 8x", () => {
  assert.deepEqual(wallDetail(1), { crack: 0, grit: 0 });
  assert.deepEqual(wallDetail(3), { crack: 1, grit: 0 });
  assert.deepEqual(wallDetail(8), { crack: 1, grit: 1 });
});
