// Two harvests on the page: the keys of a choice, the panel's words and what a recording may hold.
import assert from "node:assert/strict";
import test from "node:test";

import { answerText, colonyText, createHarvest, createShare, harvestKeys, pickHarvestKeys } from "./harvest.js";
import { createMotion } from "./motion.js";
import { SETTINGS } from "./recording.js";

test("off adds no key, and the seed picks the food that harms", () => {
  assert.deepEqual(harvestKeys({ on: false }, 5), {});
  assert.deepEqual(harvestKeys({ on: true }, 4), { 38: 1 });
  assert.deepEqual(harvestKeys({ on: true }, 5), { 38: 2 });
});

test("a recording keeps its own harvest keys and no others", () => {
  assert.deepEqual(pickHarvestKeys({ 1: 0.5, 35: 60, 38: 2 }), { 38: 2 });
  assert.deepEqual(pickHarvestKeys({ 1: 0.5 }), {});
  assert.equal(SETTINGS[38].missing, 0);
});

test("the panel says ill from a quarter of hurt ants, and the share of good loads", () => {
  const read = (hurt) => [12, 5, 0, 0, 0, 0, hurt];
  assert.match(colonyText("Colony A", read(24), 100, 0.5), /^Colony A: not ill\. 50% of new loads are good\./);
  assert.match(colonyText("Colony A", read(25), 100, null), /^Colony A: ill\. no loads picked up lately/);
  assert.match(colonyText("Colony A", read(0), 100, 1), /●\u00a012\u00a0gold, ◆\u00a05\u00a0purple/);
  assert.equal(answerText(2), "The purple diamonds make ants ill.");
});

test("the share of good loads forgets what is older than 30 seconds", () => {
  const share = createShare();
  assert.equal(share.look(0, 0, 0), null);
  assert.equal(share.look(30, 0, 10), 0);
  for (let tick = 60; tick <= 930; tick += 30) share.look(tick, 0, 10);
  assert.equal(share.look(960, 4, 10), 1);
});

test("an ant with the second food is flagged for the drawing", () => {
  const ants = new Float32Array([10, 10, 0, 1, 0, 0, 50, 0]);
  const view = { x: 0, y: 0, w: 100, h: 100 };
  const flags = (kinds) => {
    const motion = createMotion(), out = new Float32Array(8);
    motion.update(ants, 1, 1, 0, 8);
    motion.pack(ants, 1, view, 0, -1, true, out, kinds);
    return out[7];
  };
  assert.equal(flags(new Uint8Array([2])) - flags(new Uint8Array([1])), 1024);
});

test("the panel asks, answers, says that the foods were swapped, and asks again in a new world", () => {
  const nodes = {};
  const doc = { getElementById: (id) => (nodes[id] ??= { textContent: "", on: {}, classList: { toggle() {} },
    addEventListener(type, run) { this.on[type] = run; } }) };
  let mode = 1, worldEpoch = 1;
  const world = { readHarvest: (_, read) => (read.fill(0), (read[7] = mode), true), readKinds() {} };
  const look = () => panel.look(world, { colonies: 1, alive: [100], tick: 30, worldEpoch, thingCount: 0, antCount: 0 });
  const panel = createHarvest(doc, { swap: (next) => { mode = next; look(); }, restart() {} });
  const said = () => nodes["harvest-answer"].textContent;
  look();
  assert.match(said(), /check your guess/);
  nodes["btn-harvest-answer"].on.click();
  assert.equal(said(), answerText(1));
  nodes["btn-harvest-swap"].on.click();
  assert.match(said(), /^Swapped/);
  look();
  assert.match(said(), /^Swapped/);
  nodes["btn-harvest-answer"].on.click();
  assert.equal(said(), answerText(2));
  worldEpoch = 2;
  look();
  assert.match(said(), /check your guess/);
});
