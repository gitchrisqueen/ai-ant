// Recordings and restarts with digging on and off. Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine, NEST_COLS, NEST_ROWS } from "../scenarios/host.mjs";
import { buildWorld, createCheck, readRecording, withDigging } from "./recording.js";

const size = { width: 1024, height: 640, maxAnts: 5000 };
const TICKS = 2400;
// The settings the page's controls hold
const controls = { 1: 0.04, 2: 0.4, 3: 0.1, 4: 0.65, 5: 0.35, 6: 1, 7: 0.5, 9: 2 };
const engine = () => loadEngine(readFileSync(new URL("../build/ant.wasm", import.meta.url)));

// A run with digging alone (key 21), saved the way the page saves one.
function run(loaded, dig) {
  const start = { seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys: withDigging(controls, dig) };
  const world = buildWorld(loaded, start, size);
  world.step(TICKS);
  const cells = world.readNest(0, new Uint8Array(NEST_COLS * NEST_ROWS));
  const ants = new Float32Array(size.maxAnts * 8);
  const field = [...ants.subarray(0, world.readAnts(ants) * 8)];
  const saved = { format: 1, start, commands: [], endTick: TICKS, hash: String(world.hash()), strategists: [] };
  world.free();
  return { saved, cells, field };
}

function check(loaded, saved) {
  const replay = createCheck(loaded, saved, size);
  let done;
  do done = replay.step(600);
  while (!done.done);
  return done.ok;
}

test("a run with digging off is saved and replayed as before, without key 21", async () => {
  const loaded = await engine();
  const { saved, cells } = run(loaded, false);
  assert.deepEqual(Object.keys(saved.start.keys), Object.keys(controls));
  assert.equal(cells, 0);
  const file = readRecording(JSON.stringify(saved), size);
  assert.equal(check(loaded, file.saved), true);
});

test("a run with digging on holds key 21 and replays to its hash", async () => {
  const loaded = await engine();
  const { saved, cells } = run(loaded, true);
  assert.equal(saved.start.keys[21], 1);
  assert.equal(cells, NEST_COLS * NEST_ROWS);
  const file = readRecording(JSON.stringify(saved), size);
  assert.equal(check(loaded, file.saved), true);
});

test("digging moves no ant on the field, and only its own runs have another hash", async () => {
  const loaded = await engine();
  const off = run(loaded, false), on = run(loaded, true);
  assert.deepEqual(on.field, off.field);
  assert.notEqual(on.saved.hash, off.saved.hash);
});

test("a restart digs or not as chosen, whatever the last run did", () => {
  assert.equal(withDigging({ ...controls, 21: 1 }, true)[21], 1);
  assert.equal(21 in withDigging(controls, false), false);
});

test("key 21 takes 0 or 1 at the start of a file, and no command sets it", () => {
  const start = { seed: 1, colonies: 1, brain0: 0, brain1: 0, adults: 100, keys: { ...controls } };
  const file = (keys, commands = []) => readRecording(JSON.stringify({ format: 1, start: { ...start, keys }, commands, endTick: 9, hash: "1" }), size);
  assert.ok(file({ ...controls, 21: 0 }).saved);
  for (const bad of [2, -1, "1", 0.5]) assert.match(file({ ...controls, 21: bad }).error, /world settings/);
  assert.match(file({ ...controls, 22: 1 }).error, /world settings/);
  assert.match(file(controls, [{ type: "set", colony: 0, key: 21, value: 1, tick: 0 }]).error, /setting out of range/);
});
