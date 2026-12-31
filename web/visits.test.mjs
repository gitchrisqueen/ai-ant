// Spiders that come by themselves, on the page: the keys, recordings and links, and what the page says.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { buildWorld, createCheck, decodeColonyLink, encodeColonyLink, readRecording, startKeys } from "./recording.js";
import { CAME, createSpiderWatch } from "./spider.js";
import { createVisitControls, LIVING_VISITS, pickVisitKeys, visitKeys, visitsOf } from "./visits.js";

const wasm = fileURLToPath(new URL("../build/ant.wasm", import.meta.url));
const skip = existsSync(wasm) ? false : "needs ./dev wasm";
const engine = skip ? null : await (await import("../scenarios/host.mjs")).loadEngine(readFileSync(wasm));

const size = { width: 1024, height: 640, maxAnts: 5000 };
const startWith = (keys) =>
  ({ seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys: { ...startKeys(), ...keys } });
const soon = { on: true, first: 10, every: 20, range: 120 };
const element = () => ({ textContent: "" });

test("Living Colony has visits on, after 3 minutes and then every 4", () => {
  assert.deepEqual(visitKeys(LIVING_VISITS), { 35: 180, 36: 240 });
});

test("a choice at the engine's own values adds no key, so such a run is as it was before", () => {
  assert.deepEqual(visitKeys({ ...LIVING_VISITS, on: false }), {});
  assert.deepEqual(visitKeys({ ...soon, on: false }), { 34: 120 });
  assert.deepEqual(visitKeys({ ...soon, every: 0 }), { 34: 120, 35: 10 });
});

test("a recording's keys are taken as they are and shown as they are", () => {
  assert.deepEqual(pickVisitKeys({ 1: 0.04, 36: 5 }), { 36: 5 });
  assert.deepEqual(visitsOf({}), { ...LIVING_VISITS, on: false });
  assert.deepEqual(visitsOf(visitKeys(soon)), soon);
  assert.equal(visitsOf({ 35: 10 }).every, 0);
});

test("the controls keep every change, and a screen reader hears the words on screen", () => {
  const input = () => Object.assign(new EventTarget(), {
    value: "", checked: false, spoken: "",
    setAttribute(name, text) { if (name === "aria-valuetext") this.spoken = text; },
  });
  const controls = { on: input(), first: input(), every: input(), range: input() };
  const outputs = { first: element(), every: element(), range: element() };
  const choices = [];
  const panel = createVisitControls(controls, outputs, (choice) => choices.push(choice));
  panel.show(LIVING_VISITS);
  assert.deepEqual([controls.first.spoken, controls.every.spoken, controls.range.spoken], ["3 min", "4 min", "70"]);

  controls.every.value = "0";
  controls.every.dispatchEvent(new Event("input"));
  controls.range.value = "120";
  controls.range.dispatchEvent(new Event("input"));
  controls.on.checked = false;
  controls.on.dispatchEvent(new Event("change"));
  assert.equal(controls.every.spoken, "once");
  assert.equal(outputs.every.textContent, "once");
  assert.deepEqual(choices.at(-1), { on: false, first: 180, every: 0, range: 120 });
});

test("a recording and a colony link with visits replay to the same hash", { skip }, () => {
  const start = startWith(visitKeys(soon));
  const world = buildWorld(engine, start, size);
  world.step(1500);
  const saved = { format: 1, start, commands: [], endTick: 1500, hash: String(world.hash()), build: "abc" };
  world.free();

  const read = readRecording(JSON.stringify(saved), size);
  assert.equal(read.error, undefined);
  const link = decodeColonyLink(encodeColonyLink(saved), size);
  assert.equal(link.error, undefined);
  for (const run of [read.saved, link.saved]) {
    const result = createCheck(engine, run, size).step(Infinity);
    assert.equal(result.ok, true, result.why);
  }
});

test("a file cannot change a visit key after the start, or hold one out of range", () => {
  const file = (keys, commands = []) =>
    readRecording(JSON.stringify({ format: 1, start: startWith(keys), commands, endTick: 1, hash: "1" }), size);
  assert.equal(file({ 34: 300, 35: 3600, 36: 0 }).error, undefined);
  for (const keys of [{ 34: 9 }, { 34: 301 }, { 35: 3601 }, { 35: 1.5 }, { 36: -1 }]) {
    assert.match(file(keys).error, /world settings/, JSON.stringify(keys));
  }
  assert.match(file({}, [{ type: "set", colony: 0, key: 35, value: 10, tick: 0 }]).error, /out of range/);
});

test("the page sees a spider that came by itself inside a batch of 4 ticks, and says so", { skip }, () => {
  const [line, said] = [element(), element()];
  const watch = createSpiderWatch({ line, said, maxAnts: size.maxAnts });
  const world = buildWorld(engine, startWith(visitKeys(soon)), size);
  watch.expect(world, { visits: true, range: soon.range });
  let tick = 0;
  while (!watch.out(world)) {
    tick = Number(world.step(4));
    watch.tick(world, tick);
    assert.ok(tick <= soon.first * 30 + 4, "the arrival was missed");
  }
  watch.sync(world, tick);
  assert.match(line.textContent, new RegExp(`^${CAME}`));
  assert.equal(said.textContent, CAME);
  assert.equal(watch.view(world).range, soon.range);
  assert.equal(watch.view(world).released, 1);

  // Followed to its end, one tick at a time as the page does while it is out
  while (watch.out(world)) {
    tick = Number(world.step(1));
    watch.tick(world, tick);
  }
  watch.sync(world, tick);
  assert.match(line.textContent, /(gone|killed)/);
  world.free();
});

test("a spider put there by the visitor is not called one that came by itself", { skip }, () => {
  const [line, said] = [element(), element()];
  const watch = createSpiderWatch({ line, said, maxAnts: size.maxAnts });
  const world = buildWorld(engine, startWith(visitKeys(soon)), size);
  watch.expect(world, { visits: true, range: soon.range });
  assert.equal(world.input(6, 300, 200, 1), true);
  watch.released(world, 0);
  const tick = Number(world.step(1));
  watch.tick(world, tick);
  watch.sync(world, tick);
  assert.doesNotMatch(line.textContent, /by itself/);
  assert.equal(said.textContent, "A spider is on the field.");
  world.free();
});
