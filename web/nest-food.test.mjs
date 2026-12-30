// Food in the nest on the page: the rule for "no room", the seeds, the picture's line and the recordings.
// Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine } from "../scenarios/host.mjs";
import { createFoodWatch, drawFood, NO_ROOM_TEXT } from "./nest-food.js";
import { buildWorld, createCheck, readRecording, withDigging, withNest, NEST_KEYS } from "./recording.js";

test("a long search with places to spare is not called no room", () => {
  const watch = createFoodWatch();
  for (let t = 0; t <= 600; t += 10) assert.equal(watch.look(t, 0, 1, false), false);
  assert.equal(watch.look(610, 0, 1, true), true);
  assert.equal(watch.look(620, 0, 1, false), false, "gone as soon as there are places again");
});

test("no room is said only after 300 ticks, when a search takes over 100 ticks or nothing is put down", () => {
  // 10 carriers. A load every 5 ticks is a search of 50; every 20 ticks is 200.
  const run = (perTick, carriers, ticks = 600) => {
    const watch = createFoodWatch();
    let full = false;
    for (let t = 0; t <= ticks; t += 10) full = watch.look(t, Math.floor(t * perTick), carriers);
    return full;
  };
  assert.equal(run(1 / 5, 10), false);
  assert.equal(run(1 / 20, 10), true);
  assert.equal(run(0, 1), true);
  assert.equal(run(0, 0), false, "nobody carries, so nobody searches");
  assert.equal(run(0, 10, 290), false, "too soon to tell");
});

test("once said it stays for 300 ticks, though nobody carries for a moment", () => {
  const watch = createFoodWatch();
  for (let t = 0; t <= 600; t += 30) watch.look(t, 0, 5);
  assert.equal(watch.look(630, 0, 0), true);
  assert.equal(watch.look(890, 0, 0), true);
  assert.equal(watch.look(930, 0, 0), false);
});

test("another world starts the watch again", () => {
  const watch = createFoodWatch();
  for (let t = 0; t <= 600; t += 30) watch.look(t, 0, 5);
  assert.equal(watch.look(630, 0, 5), true);
  assert.equal(watch.look(30, 0, 5), false, "the tick went back");
  watch.reset();
  assert.equal(watch.look(900, 0, 5), false);
});

test("a cell's loads are drawn as that many seeds, and only cells in view", () => {
  const food = new Uint8Array(192 * 128);
  food[50 * 192 + 90] = 8;
  food[50 * 192 + 91] = 3;
  food[120 * 192 + 5] = 4; // out of view
  const ctx = new Proxy({}, { get: (t, k) => t[k] ?? (() => {}), set: (t, k, v) => ((t[k] = v), true) });
  const at = (x, y) => x + 0.5, down = (x, y) => y + 0.5;
  assert.equal(drawFood(ctx, food, { x: 80, y: 44, w: 24, h: 16 }, 12, 1, at, down), 11);
});

const size = { width: 1024, height: 640, maxAnts: 5000 };
const controls = { 1: 0.04, 2: 0.4, 3: 0.1, 4: 0.65, 5: 0.35, 6: 1, 7: 0.5, 9: 2 };
const engine = () => loadEngine(readFileSync(new URL("../build/ant.wasm", import.meta.url)));

function run(loaded, keys) {
  const start = { seed: 1155, colonies: 1, brain0: 0, brain1: 0, adults: 100, keys };
  const world = buildWorld(loaded, start, size);
  world.step(2400);
  const saved = { format: 1, start, commands: [], endTick: 2400, hash: String(world.hash()), strategists: [] };
  world.free();
  return saved;
}

function replays(loaded, saved) {
  const file = readRecording(JSON.stringify(saved), size);
  const replay = createCheck(loaded, file.saved, size);
  let done;
  do done = replay.step(600);
  while (!done.done);
  return done.ok;
}

test("a new colony on the page holds keys 21, 31 and 32 and replays to its hash", async () => {
  const loaded = await engine();
  const keys = withNest(controls, true);
  for (const key of NEST_KEYS) assert.equal(keys[key], 1);
  assert.equal(replays(loaded, run(loaded, keys)), true);
});

test("a recording replays with the keys it names and no others", async () => {
  const loaded = await engine();
  const old = run(loaded, withDigging(controls, true)); // made before keys 31 and 32
  assert.deepEqual(withNest(controls, old.start.keys), withDigging(controls, true));
  assert.equal(replays(loaded, old), true);
  assert.deepEqual(withNest(controls, false), controls);
});

test("a file cannot name key 31 without digging, or key 32 without key 31", async () => {
  const loaded = await engine();
  const saved = run(loaded, controls);
  const read = (extra) => readRecording(JSON.stringify({ ...saved, start: { ...saved.start, keys: { ...controls, ...extra } } }), size);
  assert.ok(read({ 21: 1, 31: 1, 32: 0 }).saved);
  for (const bad of [{ 31: 1 }, { 21: 1, 32: 1 }, { 21: 0, 31: 1 }, { 21: 1, 31: 2 }]) assert.match(read(bad).error, /world settings/);
});

test("the line is plain English", () => {
  assert.equal(NO_ROOM_TEXT, "No room for food. The ants must dig.");
});
