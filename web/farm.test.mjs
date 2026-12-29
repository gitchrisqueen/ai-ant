import test from "node:test";
import assert from "node:assert/strict";
import { CELL, NEST_CELLS, NEST_COLS, NEST_ROWS, SURFACE, measureNest, planCrop, createNestMotion } from "./farm.js";
import { createNestView, FARM_NOTE, NOTE, formatFarmCounts } from "./nest.js";

// A slab as the engine starts it: air above, soil below, and a shaft 3 wide and 5 deep.
function slab() {
  const soil = new Uint8Array(NEST_CELLS);
  soil.fill(CELL.AIR, 0, SURFACE * NEST_COLS);
  for (let y = 0; y < 5; y++) for (let x = 95; x < 98; x++) soil[(SURFACE + y) * NEST_COLS + x] = CELL.OPEN;
  return soil;
}

test("measureNest reads the size of the dug part and the heaps", () => {
  const soil = slab();
  const start = measureNest(soil);
  assert.deepEqual([start.cells, start.wide, start.deep, start.heapHigh], [15, 3, 5, 0]);
  soil[(SURFACE + 20) * NEST_COLS + 70] = CELL.OPEN;
  soil[(SURFACE - 1) * NEST_COLS + 120] = CELL.LOOSE;
  soil[(SURFACE - 2) * NEST_COLS + 120] = CELL.LOOSE;
  const grown = measureNest(soil);
  assert.deepEqual([grown.cells, grown.x0, grown.deep, grown.heapHigh], [16, 70, 21, 2]);
});

test("the crop has the frame's shape, stays in the slab and holds the dug part", () => {
  const nests = [measureNest(slab()), { x0: 40, x1: 150, bottom: 110, heapHalf: 70, heapHigh: 24 }];
  for (const size of nests) {
    for (const aspect of [0.8, 1, 1.63, 2.4]) {
      const c = planCrop(size, aspect);
      assert.ok(Math.abs(c.w / c.h - aspect) < 1e-9, "a cell is never stretched");
      // Never past the sides or the floor of the slab. Above it is sky.
      assert.ok(c.x >= 0 && c.x + c.w <= NEST_COLS + 1e-9 && c.y + c.h <= NEST_ROWS + 1e-9);
      assert.ok(c.x <= size.x0 && c.x + c.w >= size.x1 + 1, `sideways at ${aspect}`);
      assert.ok(c.y < SURFACE && c.y + c.h >= size.bottom + 1, `depth at ${aspect}`);
    }
  }
  assert.ok(planCrop(nests[0], 0.8).w < planCrop(nests[1], 0.8).w, "the crop grows with the nest");
});

test("an ant walks between two reads, and jumps only when it cannot have walked", () => {
  const motion = createNestMotion();
  const ant = new Float32Array([7, 96, 46, 4, 0]);
  const k = motion.place(ant, 0, 0, 16, false);
  const from = motion.y[k];
  ant[2] = 47;
  motion.place(ant, 0, 100, 16, false);
  motion.place(ant, 0, 150, 16, false);
  assert.ok(motion.y[k] > from && motion.y[k] < from + 1, "on the way");
  motion.place(ant, 0, 400, 16, false);
  assert.ok(Math.abs(motion.y[k] - from - 1) < 1e-4, "arrived");
  ant[2] = 90;
  motion.place(ant, 0, 420, 16, false);
  assert.ok(Math.abs(motion.y[k] - from - 44) < 1e-4);
  ant[2] = 91;
  motion.place(ant, 0, 440, 16, true);
  assert.ok(Math.abs(motion.y[k] - from - 45) < 1e-4, "without motion it stands where the engine has it");
});

// The smallest page the panel needs.
function page() {
  const made = [];
  const element = () => {
    const attrs = new Map();
    const node = {
      children: [], textContent: "", className: "", hidden: false,
      classList: { toggle() {} },
      append(...nodes) { node.children.push(...nodes); },
      contains: () => false,
      addEventListener() {},
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      getBoundingClientRect: () => ({ width: 400, height: 500 }),
    };
    made.push(node);
    return node;
  };
  const doc = { createElement: element };
  const panel = element();
  panel.ownerDocument = doc;
  return { panel, byClass: (name) => made.find((n) => n.className === name) };
}

test("the panel shows the farm when the world digs, and the diagram when it does not", () => {
  const { panel, byClass } = page();
  const drawn = [];
  const view = createNestView({ panel, toggleBtn: null, storage: null, draw: (canvas, size, colony) => drawn.push(colony.nest) });
  const stats = new Float32Array(20);
  stats.set([0, 10, 4, 3, 0, 200]);
  const world = {
    digs: true,
    reads: 0,
    readNest(colony, out) {
      this.reads++;
      if (!this.digs) return 0;
      out.set(slab());
      return NEST_CELLS;
    },
    readNestAnts: () => 0,
  };
  const frame = { world, stats0: stats, stats1: stats, antsBuf: new Float32Array(0), antCount: 0, hasColony1: true, isDark: false };
  view.update({ ...frame, now: 1000 });
  view.update({ ...frame, now: 1016 });
  assert.equal(drawn.length, 2, "the ants are drawn every frame");
  assert.equal(world.reads, 1, "the soil is not read every frame");
  assert.equal(byClass("nest-note").textContent, FARM_NOTE);
  assert.ok(FARM_NOTE.split(/\s+/).length <= 20);
  assert.equal(byClass("nest-counts").textContent, formatFarmCounts({ stored: 200, eggs: 4, larvae: 3 }));
  assert.match(byClass("nest-canvas").getAttribute("aria-label"), /Dug: 15 cells, 3 wide and 5 deep\./);
  world.digs = false;
  view.update({ ...frame, now: 2000, force: true });
  assert.equal(drawn.at(-1), undefined);
  assert.equal(byClass("nest-note").textContent, NOTE);
  assert.equal(byClass("nest-counts").hidden, true);
});
