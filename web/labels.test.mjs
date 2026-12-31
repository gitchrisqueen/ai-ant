import { test } from "node:test";
import assert from "node:assert/strict";

import { spread } from "./labels.js";

test("labels far apart stay where they are", () => {
  assert.deepEqual(spread([[0.25, 0.5, "1"], null, [0.75, 0.5, "2"]], 800, 400),
    [[0.25, 0.5, "1"], null, [0.75, 0.5, "2"]]);
});

test("a queen who has not left her nest keeps her label off its number", () => {
  const [nest, queen] = spread([[0.5, 0.5, "1"], [0.5, 0.5, "\u265B 3"]], 800, 400);
  assert.equal(nest[1], 0.5);
  assert.equal(Math.round((nest[1] - queen[1]) * 400), 21);
});

test("at the top edge the second label moves down, and none passes a side", () => {
  const [first, second] = spread([[0, 0.06, "1"], [0, 0.06, "2"]], 390, 390);
  assert.ok(second[1] > first[1]);
  assert.ok(first[0] * 390 >= 11);
});
