// The scent and the family marks of later nests.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { FIELD_W, FIELD_H } from "./engine.js";
import { spreadLabels } from "./charts.js";
import { NEST_SHAPES } from "./founding.js";
import { familyBrain, familyRoot, kindCaption, kindPair } from "./nest-kinds.js";
import { composeNests, createNestScent } from "./nest-scent.js";

const CELLS = FIELD_W * FIELD_H;
const plane = (at, value) => {
  const cells = new Uint8Array(CELLS);
  cells[at] = value;
  return cells;
};

test("only the planes shown of later nests are read, and none in a world with two nests", () => {
  const asked = [];
  const read = createNestScent();
  const world = { readField: (slot, channel, cells) => (asked.push([slot, channel]), cells.fill(9), cells.length) };
  assert.equal(read(world, [{ slot: 0 }, { slot: 1 }], true, true), null);
  assert.equal(read(world, null, true, true), null);
  assert.deepEqual(asked, []);
  const [layer] = read(world, [{ slot: 0 }, { slot: 4 }], true, false);
  assert.deepEqual(asked, [[4, 0]]);
  assert.equal(layer.food[0], 9);
  assert.equal(layer.home[0], 0, "a plane not shown is empty");
});

test("a slot used again shows nothing of the nest that had it before", () => {
  const read = createNestScent();
  read({ readField: (slot, channel, cells) => (cells.fill(200), cells.length) }, [{ slot: 2 }], true, true);
  const [layer] = read({ readField: () => 0 }, [{ slot: 2 }], true, true);
  assert.ok(layer.food.every((v) => v === 0) && layer.home.every((v) => v === 0));
});

test("each cell takes the colour of the nests on it, and the shape of the strongest", () => {
  const rgba = new Uint8ClampedArray(CELLS * 4), top = new Uint8Array(CELLS);
  const none = new Uint8Array(CELLS);
  composeNests([{ slot: 2, food: plane(0, 255), home: none }, { slot: 3, food: plane(1, 255), home: plane(0, 40) }],
    "light", rgba, top);
  assert.deepEqual([top[0], top[1], top[2]], [2, 3, 0]);
  assert.deepEqual([...rgba.slice(4, 7)], [0x5b, 0x21, 0x76], "alone, a nest has its own colour");
  assert.equal(rgba[11], 0, "no scent, nothing drawn");
});

test("every later place has a shape of its own, in the list and in the scent", () => {
  const later = NEST_SHAPES.slice(2);
  assert.equal(NEST_SHAPES.length, 8);
  assert.equal(new Set(later).size, later.length);
  assert.ok(later.every(Boolean));
});

test("a family is the founding nest its mothers lead back to, with that nest's brain", () => {
  const mothers = new Map([[1, 0], [2, 0], [3, 1], [5, 3], [4, 2]]);
  assert.deepEqual([1, 5, 4, 2].map((n) => familyRoot(n, mothers)), [1, 1, 2, 2]);
  assert.equal(familyBrain({ family: 2 }, [0, 1]), 1);
  assert.equal(familyBrain({ family: 1 }, [0, 1]), 0);
});

test("the trait chart shows a nest under its mother, the newest daughter until another is picked", () => {
  const rows = [{ number: 1, mother: 0 }, { number: 2, mother: 0 }, { number: 3, mother: 1 }, { number: 6, mother: 3 }];
  const newest = kindPair(rows, 0);
  assert.deepEqual(newest.pair.map((r) => r.number), [3, 6]);
  assert.equal(kindCaption(newest), "Upper bar: nest 3, the mother nest. Lower bar: nest 6.");
  assert.deepEqual(kindPair(rows, 3).pair.map((r) => r.number), [1, 3]);
  assert.equal(kindCaption(kindPair(rows, 2)), "Upper bar: nest 2. Lower bar: nest 1.");
  const orphan = kindPair(rows.filter((r) => r.number !== 3), 6);
  assert.equal(orphan.pair[0], null);
  assert.equal(kindCaption(orphan), "Nest 3, the mother nest, has ended. Lower bar: nest 6.");
});

test("the switches for war and new nests say that one family never fights", () => {
  const page = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  assert.equal(page.match(/Nests of one family never fight\./g).length, 2);
});

test("the numbers at the line ends never cover each other, and none leaves the chart", () => {
  const ends = [3, 4, 5, 6].map((number) => ({ number, slot: number - 1, x: 400, y: 130 + number / 10 }));
  const placed = spreadLabels([{ number: 1, slot: 0, x: 400, y: 60 }, ...ends], 130);
  const ys = placed.map(({ y }) => y).sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= 11);
  assert.ok(Math.max(...ys) <= 130);
  assert.equal(placed.find(({ number }) => number === 1).y, 60);
});
