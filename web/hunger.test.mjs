import assert from "node:assert/strict";
import { test } from "node:test";
import { createFedLines, fedState, LIVING_KEYS } from "./hunger.js";
import { startKeys, withLiving } from "./recording.js";

test("how fed a colony is, with a gap between the states", () => {
  assert.equal(fedState(1), "fed");
  assert.equal(fedState(0.95), "fed");
  assert.equal(fedState(0.76, "fed"), "smaller");
  assert.equal(fedState(0.97, "fed"), "fed");
  assert.equal(fedState(0.97, "smaller"), "smaller");
  assert.equal(fedState(1, "smaller"), "fed");
  assert.equal(fedState(0.74, "smaller"), "short");
  assert.equal(fedState(0.78, "short"), "short");
  assert.equal(fedState(0.81, "short"), "smaller");
  assert.equal(fedState(0.29, "short"), "starving");
  assert.equal(fedState(0.32, "starving"), "starving");
  assert.equal(fedState(0.36, "starving"), "short");
  assert.equal(fedState(0.1, "fed"), "starving");
  assert.equal(fedState(1, "starving"), "fed");
});

test("a new colony gets the hunger keys, and a recording keeps its own", () => {
  assert.deepEqual(withLiving({ 1: 0.04 }), { 1: 0.04, ...LIVING_KEYS });
  assert.deepEqual(withLiving({ 1: 0.04 }, { 1: 0.04 }), { 1: 0.04 });
  assert.deepEqual(withLiving({}, { 25: 0.5, 37: 1 }), { 25: 0.5, 37: 1 });
  assert.equal(25 in startKeys() || 37 in startKeys(), false);
});

test("the words are written on a change only, and a screen reader hears both colonies at once", () => {
  const places = new Map();
  const doc = { getElementById: (id) => places.get(id) ?? places.set(id, { hidden: true, textContent: "" }).get(id) };
  const lines = createFedLines(doc);
  let share = 1;
  const world = { readShare: () => share };
  lines.update(world, true);
  assert.equal(places.get("line-0-fed").textContent, "Well fed");
  assert.equal(places.get("fed-status").textContent, "", "nothing is said about a world's first state");
  share = 0.5;
  lines.update(world, true);
  assert.equal(places.get("fed-status").textContent,
    "Colony A: Short of food: ants are slowing down. Colony B: Short of food: ants are slowing down.");
  lines.update(world, false);
  assert.equal(places.get("c1-fed").hidden, true);
});
