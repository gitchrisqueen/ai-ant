// Two harvests on the page: the keys of a choice, the panel's words and what a recording may hold.
import assert from "node:assert/strict";
import test from "node:test";

import { answerText, colonyText, createShare, harvestKeys, pickHarvestKeys } from "./harvest.js";
import { createMotion } from "./motion.js";
import { SETTINGS } from "./recording.js";

test("off adds no key, and the seed picks the food that harms", () => {
  assert.deepEqual(harvestKeys({ on: false, learn: true }, 5), {});
  assert.deepEqual(harvestKeys({ on: true, learn: true }, 4), { 38: 1, 39: 1 });
  assert.deepEqual(harvestKeys({ on: true, learn: false }, 5), { 38: 2 });
});

test("a recording keeps its own harvest keys and no others", () => {
  assert.deepEqual(pickHarvestKeys({ 1: 0.5, 35: 60, 38: 2, 39: 1 }), { 38: 2, 39: 1 });
  assert.deepEqual(pickHarvestKeys({ 1: 0.5 }), {});
  assert.equal(SETTINGS[38].missing, 0);
  assert.equal(SETTINGS[39].startOnly, true);
});

test("the panel says ill from a quarter of hurt ants, and the share of good loads", () => {
  const read = (hurt) => [12, 5, 0, 0, 0, 0, hurt];
  assert.match(colonyText("Colony A", read(24), 100, 0.5), /^Colony A: not ill\. 50% of new loads are good\./);
  assert.match(colonyText("Colony A", read(25), 100, null), /^Colony A: ill\. no loads picked up lately/);
  assert.match(colonyText("Colony A", read(0), 100, 1), /● 12 gold, ◆ 5 purple/);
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
  assert.equal(flags(new Uint8Array([2])) - flags(new Uint8Array([1])), 128);
});
