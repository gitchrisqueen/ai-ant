// The settings that change in a running colony: what is sent, what a run holds, and what a file may carry.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createHarvest } from "./harvest.js";
import { keysNow, pickLiveKeys, visitSends, LIVE_KEYS } from "./live-keys.js";
import { readRecording, startKeys } from "./recording.js";
import { createVisitControls, LIVING_VISITS } from "./visits.js";

const size = { width: 1024, height: 640, maxAnts: 5000 };
const set = (key, value, tick = 500) => ({ type: "set", colony: 0, key, value, tick });
const file = (commands, keys = {}) => readRecording(JSON.stringify({
  format: 1, endTick: 900, hash: "1", commands,
  start: { seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys: { ...startKeys(), ...keys } },
}), size);

test("a run has its start keys, then each later command", () => {
  const run = { start: { keys: { 1: 0.04, 40: 1 } }, commands: [set(38, 2), set(1, 0.5), set(40, 0), set(45, 2)] };
  assert.deepEqual(keysNow(run), { 1: 0.04, 38: 2, 40: 0, 45: 2 });
  assert.deepEqual(run.start.keys, { 1: 0.04, 40: 1 }, "the start is not changed");
  assert.deepEqual(pickLiveKeys({ 1: 0.04, 21: 1, 36: 5 }), { 36: 5 });
});

test("spiders turned on send the other two keys before key 35", () => {
  const choice = { on: true, first: 60, every: 0, range: 120 };
  assert.deepEqual(visitSends("on", choice), [[36, 0], [34, 120], [35, 60]]);
  assert.deepEqual(visitSends("on", { ...choice, on: false }), [[35, 0]]);
  assert.deepEqual(visitSends("first", choice), [[35, 60]]);
  assert.deepEqual(visitSends("every", choice), [[36, 0]]);
});

test("a time changed while the spiders are off brings none", () => {
  const off = { ...LIVING_VISITS, on: false };
  assert.deepEqual(visitSends("first", off), []);
  assert.deepEqual(visitSends("every", off), []);
  assert.deepEqual(visitSends("range", off), [[34, 70]], "spiders on the field and released ones sense by it");
});

test("a dragged slider sends once, when it is let go", () => {
  const input = () => Object.assign(new EventTarget(), { value: "", checked: false, setAttribute() {} });
  const controls = { on: input(), first: input(), every: input(), range: input() };
  const outputs = { first: {}, every: {}, range: {} };
  const sent = [];
  createVisitControls(controls, outputs, (choice, part) => sent.push([part, choice[part]])).show(LIVING_VISITS);
  controls.first.value = "60";
  controls.first.dispatchEvent(new Event("input"));
  assert.deepEqual(sent, []);
  controls.first.dispatchEvent(new Event("change"));
  assert.deepEqual(sent, [["first", 60]]);
});

test("a refused Two harvests choice is not kept for the next colony", () => {
  const nodes = {};
  const doc = { getElementById: (id) => (nodes[id] ??= { checked: false, on: {},
    addEventListener(type, run) { this.on[type] = run; } }) };
  let takes = false;
  const harvest = createHarvest(doc, { swap() {}, choose: () => takes });
  const box = nodes["check-harvest"];
  const turnOn = () => {
    box.checked = true;
    box.on.change();
  };
  turnOn();
  assert.deepEqual(harvest.keys(7), {});
  takes = true;
  turnOn();
  assert.deepEqual(harvest.keys(7), { 38: 2 });
  harvest.show(false);
  assert.equal(box.checked, false);
  assert.deepEqual(harvest.keys(7), { 38: 2 }, "showing the world leaves the choice");
});

test("a file may hold a command for each of these keys in mid-run", () => {
  // A key that this page does not take in mid-run yet is left out; each one it takes needs a command here.
  const commands = [
    set(34, 120), set(35, 60), set(36, 0), set(38, 1), set(40, 1), set(45, 2), set(45, 0), set(49, 180), set(51, 240),
  ].filter((c) => LIVE_KEYS.includes(c.key));
  const read = file(commands);
  assert.equal(read.error, undefined);
  assert.deepEqual(read.saved.commands, commands);
  assert.deepEqual([...new Set(commands.map((c) => c.key))].sort(), [...LIVE_KEYS].sort());
});

test("such a command out of range is still refused", () => {
  for (const command of [set(34, 9), set(35, 1.5), set(36, -1), set(40, 2), set(45, 3)]) {
    assert.match(file([command]).error, /out of range/, JSON.stringify(command));
  }
});

test("each switch says that it works at once, and none asks for a restart", () => {
  const page = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  for (const id of ["visits-when", "harvest-when", "war-when", "founding-when"]) {
    assert.match(page, new RegExp(`id="${id}">A change works at once\\.`));
  }
  assert.doesNotMatch(page, /needs a restart|Restart with (this|these)|Restart now/);
});
