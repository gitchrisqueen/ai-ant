import assert from "node:assert/strict";
import { test } from "node:test";
import { beetleNear, nestTroubles } from "./fights.js";

// One beetle at (100, 100), and three ants: the second is injured, the third injured and of the other colony
const fights = { count: 1, records: new Float32Array([2, 100, 100, 0, 1, 0, 0, 0]), moodCount: 3, moods: new Uint8Array([0, 8, 8]) };
const ants = new Float32Array(24);
ants.set([0, 0, 0, 2, 0, 0, 1, 11], 0);
ants.set([0, 0, 0, 2, 0, 0, 1, 12], 8);
ants.set([0, 0, 0, 2, 1, 0, 1, 13], 16);
const world = { things: new Float32Array([3, 104, 100, 12, 0, 3, 500, 100, 12, 1, 3, 100, 100, 12, 2]), thingCount: 3, ants, antCount: 3 };

test("a nest has the beetle that stands on it, and its own injured ants", () => {
  assert.deepEqual(nestTroubles(fights, world, 0), { beetle: true, hurt: new Set([12]) });
  assert.deepEqual(nestTroubles(fights, world, 1), { beetle: false, hurt: new Set([13]) });
});

test("a daughter's nest in slot 2 is not colony B's", () => {
  assert.equal(nestTroubles(fights, world, 1).beetle, false);
  assert.equal(nestTroubles(fights, world, 2).beetle, true);
});

test("without a beetle or a war there is nothing to show", () => {
  assert.deepEqual(nestTroubles(null, world, 0), { beetle: false, hurt: new Set() });
  assert.equal(beetleNear(null, 100, 100, 12), false);
});
