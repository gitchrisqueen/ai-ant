import test from "node:test";
import assert from "node:assert/strict";
import { busiestSpot } from "./capture.mjs";

const ant = (x, y, state = 0) => [x, y, 0, state, 0, 0, 1, 1];

test("the close-up goes to the busiest spot on a trail, not to a nest or a resting heap", () => {
  const things = [3, 100, 100, 24, 0];
  const ants = [
    ant(100, 101), ant(101, 100), ant(102, 100), ant(103, 100), // at the nest
    ant(700, 500, 2), ant(700, 500, 2), ant(700, 500, 2), ant(700, 500, 2), // resting
    ant(900, 50), // alone
    ant(400, 300), ant(405, 302, 1), ant(410, 305),
  ].flat();
  assert.deepEqual(busiestSpot(ants, things), { x: 400, y: 300 });
  assert.deepEqual(busiestSpot([], things), { x: 512, y: 320 });
});
