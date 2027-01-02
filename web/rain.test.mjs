// Rain on the page (web/rain.js), against a small fake engine: docs/contract.md, keys 50 and 51, input 12 and
// the three reads. No WebAssembly is needed.
import test from "node:test";
import assert from "node:assert/strict";

import { keysNow, pickLiveKeys } from "./live-keys.js";
import { buildWorld, createCheck, decodeColonyLink, encodeColonyLink, readRecording, startKeys } from "./recording.js";
import {
  createRainLayer, createRainWatch, drawRain, drawWater, rainLine, rainSupport, waterCells, RAINING,
} from "./rain.js";

const SIZE = { width: 1024, height: 640, maxAnts: 100 };

/** A world that knows rain, or with `old` one that refuses its keys, its input and has no reads. */
function fakeWorld({ old = false } = {}) {
  const log = [];
  let tick = 0;
  const world = {
    log, shower: 0, splashes: 0, full: [0, 0], counts: [0, 0, 0, 0, 0, 0, 0, 0],
    set: (colony, key, value) => {
      if (old && key >= 50) return false;
      log.push(["set", tick, key, value]);
      return true;
    },
    input: (kind, x, y) => {
      if (old || (kind === 12 && world.shower)) return false;
      log.push(["input", tick, kind, x, y]);
      if (kind === 12) world.shower = 1;
      return true;
    },
    step: (n) => (tick += n),
    hash: () => BigInt(log.length * 1000 + tick),
    free: () => {},
  };
  if (old) return world;
  world.readRain = (out) => {
    if (!world.shower) return 0;
    out.set([300, 200, 80, world.shower]);
    for (let i = 1; i <= world.splashes; i++) out.set([300 + i, 200, 4, 0.5], i * 4);
    return 1 + world.splashes;
  };
  world.readNestWater = (colony, out) => {
    out.fill(0);
    out.fill(1, 0, world.full[colony]);
    return world.full[colony];
  };
  world.readRainCounts = (out) => {
    out.set(world.counts);
    return 2;
  };
  return world;
}

const engine = (options) => ({ create: () => fakeWorld(options) });

/** A context that only notes what was called. */
function context() {
  const calls = [];
  const gradient = { addColorStop: () => {} };
  return new Proxy({ calls }, {
    get: (target, name) => {
      if (name === "calls") return calls;
      if (name === "createRadialGradient") return () => gradient;
      return (...args) => calls.push([name, ...args]);
    },
    set: () => true,
  });
}

test("an engine with rain takes both keys, an older one neither", () => {
  assert.deepEqual(rainSupport(engine()), { falls: true, rain: true });
  assert.deepEqual(rainSupport(engine({ old: true })), { falls: false, rain: false });
});

test("an older engine runs on: no rain, no note, no counts and no error", () => {
  const said = { textContent: "" };
  const watch = createRainWatch({ said });
  const world = fakeWorld({ old: true });
  watch.sync(world, [0, 1]);
  assert.equal(watch.view(world), null);
  assert.equal(watch.line(world, 0), "");
  assert.equal(watch.wet(world), false);
  assert.equal(said.textContent, "");
});

test("the counts show only after the first rain", () => {
  const watch = createRainWatch({ said: { textContent: "" } });
  const world = fakeWorld();
  watch.sync(world, [0, 1]);
  assert.equal(watch.line(world, 0), "");
  world.shower = 1;
  world.counts = [3, 2, 5, 1, 0, 0, 0, 0];
  watch.sync(world, [0, 1]);
  assert.equal(watch.line(world, 0), "Rain: 3 ants killed by drops, 2 drowned, 5 loads of food spoiled, 1 brood lost.");
  world.shower = 0;
  watch.sync(world, [0, 1]);
  assert.notEqual(watch.line(world, 0), "", "they stay when it is dry again");
  assert.equal(rainLine(Uint32Array.from([0, 0, 0, 0, 7, 8, 9, 6]), 1),
    "Rain: 7 ants killed by drops, 8 drowned, 9 loads of food spoiled, 6 brood lost.");
});

test("the note names every nest with water in it, and goes when they are dry", () => {
  const said = { textContent: "" };
  const watch = createRainWatch({ said });
  const world = fakeWorld();
  world.shower = 1;
  watch.sync(world, [0, 1]);
  assert.equal(said.textContent, "");
  world.full = [4, 0];
  watch.sync(world, [0, 1]);
  assert.equal(said.textContent, "Water is in the nest of colony A.");
  world.full = [4, 2];
  watch.sync(world, [0, 1]);
  assert.equal(said.textContent, "Water is in the nests of colonies A and B.");
  world.shower = 0;
  watch.sync(world, [0, 1]);
  assert.equal(watch.wet(world), true, "water stays after the shower");
  world.full = [0, 2];
  watch.sync(world, [0, 1]);
  assert.equal(said.textContent, "Water is in the nest of colony B.");
  world.full = [0, 0];
  watch.sync(world, [0, 1]);
  assert.equal(said.textContent, "");
  assert.equal(watch.wet(world), false);
  world.shower = 1;
  world.full = [3, 3];
  watch.sync(world, [0, 1]);
  assert.equal(said.textContent, "Water is in the nests of colonies A and B.");
});

test("a second shower is refused while one falls, and the page says why", () => {
  const watch = createRainWatch({ said: { textContent: "" } });
  const world = fakeWorld();
  assert.equal(world.input(12, 100, 100, 24), true);
  assert.equal(world.input(12, 200, 100, 24), false);
  assert.equal(watch.refusal(world), RAINING);
});

const data = Float32Array.from([300, 200, 80, 0.5, 310, 205, 4, 0.5, 280, 190, 4, 0.9]);
const look = { theme: "light", pixel: 1 };

test("with reduced motion nothing changes from one frame to the next", () => {
  const first = context(), later = context();
  drawRain(first, data, 3, { ...look, still: true, seconds: 1 });
  drawRain(later, Float32Array.from([300, 200, 80, 0.02, 1, 2, 3, 0.1]), 2, { ...look, still: true, seconds: 9.3 });
  assert.deepEqual(later.calls, first.calls);
  assert.ok(!first.calls.some(([name]) => name === "lineTo"), "no streaks");
  assert.ok(first.calls.some(([name]) => name === "ellipse"), "still rings");
});

test("without it the streaks fall and each splash has its ring", () => {
  const first = context(), later = context();
  drawRain(first, data, 3, { ...look, still: false, seconds: 1 });
  drawRain(later, data, 3, { ...look, still: false, seconds: 1.1 });
  assert.notDeepEqual(later.calls, first.calls);
  assert.ok(first.calls.some(([name]) => name === "lineTo"));
  assert.equal(first.calls.filter(([name]) => name === "ellipse").length, 2);
});

test("while it is dry the field has no sheet and nothing is drawn", () => {
  const layer = createRainLayer();
  const canvas = new Proxy({}, { get: () => assert.fail("the canvas was touched") });
  layer.update(canvas, null, { view: { x: 0, y: 0, w: 1024, h: 640 }, theme: "light", timeSec: 1 });
});

test("water is drawn in the full cells of the view only, in both views", () => {
  const water = new Uint8Array(192 * 128);
  water[192 * 50 + 90] = water[192 * 50 + 91] = water[0] = 1;
  const middle = (x) => x + 0.5;
  const ctx = context();
  const atY = (x, y) => y + 0.5;
  assert.equal(drawWater(ctx, water, { x: 80, y: 40, w: 30, h: 20 }, 4, "light", middle, atY), 2);
  assert.equal(ctx.calls.filter(([name]) => name === "fill").length, 1, "one path, so no cell darkens another");
  const { data: cells, count } = waterCells(water, middle, atY);
  assert.equal(count, 4, "three cells, and a point between the two that touch");
  assert.deepEqual([...cells.subarray(0, 8)], [0.5, -0.5, 90.5, -50.5, 91, -50.5, 91.5, -50.5]);
});

const start = {
  seed: 7, colonies: 2, brain0: 0, brain1: 0, adults: 100,
  keys: { ...startKeys(), 21: 1, 31: 1, 32: 1, 50: 1, 51: 240 },
};
const commands = [
  { type: "input", kind: 12, x: 300, y: 200, value: 24, tick: 5 },
  { type: "set", colony: 0, key: 51, value: 0, tick: 9 },
];

/** The hash a world ends on after this run. */
function run() {
  const world = buildWorld(engine(), start, SIZE);
  world.step(5);
  world.input(12, 300, 200, 24);
  world.step(4);
  world.set(0, 51, 0);
  world.step(11);
  return String(world.hash());
}

test("a shower and both settings are in a file and a link, and replay the same", () => {
  const saved = { format: 1, start, commands, endTick: 20, hash: run(), strategists: [] };
  const read = readRecording(JSON.stringify(saved), SIZE);
  assert.equal(read.error, undefined);
  assert.deepEqual(read.saved.start.keys, start.keys);
  assert.deepEqual(read.saved.commands, commands);
  const linked = decodeColonyLink(encodeColonyLink(saved), SIZE);
  assert.deepEqual(linked.saved.commands, commands);
  const check = createCheck(engine(), linked.saved, SIZE);
  assert.deepEqual(check.step(100), { done: true, ok: true, tick: 20, why: "" });
  assert.equal(keysNow(saved)[51], 0);
  assert.deepEqual(pickLiveKeys(start.keys), { 51: 240 });
});

test("an older engine refuses such a file, and an old file still builds there", () => {
  assert.equal(buildWorld(engine({ old: true }), start, SIZE), null);
  const old = { ...start, keys: { ...startKeys() } };
  assert.ok(buildWorld(engine({ old: true }), old, SIZE));
});

test("a file with a value out of range, or food that falls in mid-run, is refused", () => {
  const file = (command) => readRecording(JSON.stringify({
    format: 1, start, commands: [command], endTick: 20, hash: "1",
  }), SIZE);
  assert.match(file({ type: "set", colony: 0, key: 51, value: 3601, tick: 1 }).error, /out of range/);
  assert.match(file({ type: "set", colony: 0, key: 50, value: 0, tick: 1 }).error, /out of range/);
});
