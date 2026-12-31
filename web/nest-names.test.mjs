import { test } from "node:test";
import assert from "node:assert/strict";

import { renamed, slotNames } from "./nest-names.js";

test("without the key, every word stays", () => {
  assert.equal(slotNames(null), null);
  assert.equal(renamed("Colony A ants", null), "Colony A ants");
});

test("with the key, the two first places carry their nest numbers", () => {
  const names = slotNames([{ slot: 1, number: 2 }, { slot: 0, number: 5 }, { slot: 2, number: 3 }]);
  assert.deepEqual(names, ["Nest 5", "Nest 2"]);
  assert.equal(renamed("Colony A ants and colony B", names), "Nest 5 ants and nest 2");
  assert.equal(renamed("A is the upper bar, B the lower.", names), "Nest 5 is the upper bar, Nest 2 the lower.");
  assert.equal(renamed("Colony Ants", names), "Colony Ants");
  assert.equal(renamed("not used by B", names), "not used by nest 2");
});

test("a place without a nest says so", () => {
  assert.deepEqual(slotNames([{ slot: 1, number: 2 }]), ["Empty nest place", "Nest 2"]);
});
