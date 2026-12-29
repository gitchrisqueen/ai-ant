import test from "node:test";
import assert from "node:assert/strict";
import {
  packWalls,
  wallArcs,
  wallDetail,
  wallOutlineWidth,
  ARC_STRIDE,
  WALL_OUTLINE,
  WALL_STRIDE,
} from "./renderer.js";

const TAU = Math.PI * 2;
const things = (...records) => Float32Array.from(records.flat());
const walls = (...records) => Float32Array.from(records.flat());
const unpackArcs = (buf) =>
  Array.from({ length: buf.length / ARC_STRIDE }, (_, i) =>
    Array.from(buf.subarray(i * ARC_STRIDE, (i + 1) * ARC_STRIDE)),
  );

// Shortest distance from (px, py) to an inset arc of centreline radius r - width/2.
function distToArc(px, py, [x, y, r, start, end], width) {
  const rc = r - width * 0.5;
  const mid = 0.5 * (start + end);
  const half = Math.min(0.5 * (end - start), Math.PI);
  const dx = px - x, dy = py - y;
  const c = Math.cos(mid), s = Math.sin(mid);
  const qx = dx * c + dy * s;
  const qy = Math.abs(-dx * s + dy * c);
  const ac = half >= Math.PI - 1e-5 ? -1 : Math.cos(half);
  const as = half >= Math.PI - 1e-5 ? 0 : Math.sin(half);
  return qy * ac > qx * as ? Math.hypot(qx - ac * rc, qy - as * rc) : Math.abs(Math.hypot(qx, qy) - rc);
}

test("packWalls keeps only walls with a positive radius", () => {
  const buf = things([1, 100, 100, 80, -1], [2, 200, 150, 24, -1], [3, 256, 320, 24, 0], [2, 0, 320, 16, -1], [2, 500, 500, 0, -1]);
  const out = new Float32Array(5 * WALL_STRIDE);
  const count = packWalls(buf, 5, out);
  assert.equal(count, 2);
  assert.deepEqual(Array.from(out.subarray(0, count * WALL_STRIDE)), [200, 150, 24, 0, 320, 16]);
});

test("wallOutlineWidth stays inside the wall's real radius across desktop, tablet and phone widths", () => {
  for (const cssWidth of [1072, 736, 366]) {
    for (const dpr of [1, 2]) {
      const pxPerUnit = (cssWidth * dpr) / 1024;
      for (const radius of [8, 16, 24, 80]) {
        const outline = wallOutlineWidth(radius, pxPerUnit, dpr);
        assert.ok(outline > 0 && outline <= radius * 0.35 + 1e-9);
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

test("a single wall keeps one full outer arc at its real radius", () => {
  const arcs = unpackArcs(wallArcs(walls([100, 100, 24]), 1));
  assert.equal(arcs.length, 1);
  assert.deepEqual(arcs[0].slice(0, 3), [100, 100, 24]);
  assert.ok(Math.abs(arcs[0][4] - arcs[0][3] - TAU) < 1e-5);
});

test("two walls of radius 24 placed 46 apart leave no outline across the join", () => {
  const list = walls([0, 0, 24], [46, 0, 24]);
  const arcs = unpackArcs(wallArcs(list, 2));
  assert.equal(arcs.length, 2);
  const expectedSpan = TAU - 2 * Math.acos(46 / 48);
  for (const arc of arcs) {
    assert.ok(Math.abs(arc[4] - arc[3] - expectedSpan) < 1e-4, `span ${arc[4] - arc[3]} vs ${expectedSpan}`);
  }
  // Midpoint (23, 0) lies inside both full-radius fills and clear of every outline arc, even at 390 px width.
  for (const width of [WALL_OUTLINE, wallOutlineWidth(24, 366 / 1024, 1)]) {
    for (const arc of arcs) {
      assert.ok(distToArc(23, 0, arc, width) > width * 0.5 + 1, `outline hits join midpoint at width ${width}`);
    }
    // Outer left edge (-24, 0) and outer right edge (70, 0) lie on the outline.
    assert.ok(Math.min(...arcs.map((a) => distToArc(-24, 0, a, width))) <= width * 0.5 + 1e-4);
    assert.ok(Math.min(...arcs.map((a) => distToArc(70, 0, a, width))) <= width * 0.5 + 1e-4);
  }
});

test("the same wall twice keeps one full outer arc, not zero and not two", () => {
  const arcs = unpackArcs(wallArcs(walls([100, 100, 24], [100, 100, 24]), 2));
  assert.equal(arcs.length, 1);
  assert.deepEqual(arcs[0].slice(0, 3), [100, 100, 24]);
  assert.ok(Math.abs(arcs[0][4] - arcs[0][3] - TAU) < 1e-5);
});

test("a wall inside a bigger one emits no inner outline", () => {
  const arcs = unpackArcs(wallArcs(walls([100, 100, 30], [105, 100, 12], [118, 100, 12]), 3));
  assert.equal(arcs.length, 1);
  assert.deepEqual(arcs[0].slice(0, 3), [100, 100, 30]);
  assert.ok(Math.abs(arcs[0][4] - arcs[0][3] - TAU) < 1e-5);
});

test("a wall surrounded on all sides by overlapping neighbours emits no arcs", () => {
  const list = walls([100, 100, 24], [120, 100, 24], [80, 100, 24], [100, 120, 24], [100, 80, 24]);
  const arcs = unpackArcs(wallArcs(list, 5));
  assert.equal(arcs.filter(([x, y]) => x === 100 && y === 100).length, 0);
  assert.equal(arcs.length, 4);
});
