import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildWorld, createCheck, readRecording } from "./recording.js";
import { createRunLog } from "./runlog.js";

// The JavaScript stand-in has no spider, so these need the built engine.
const wasm = fileURLToPath(new URL("../build/ant.wasm", import.meta.url));
const skip = existsSync(wasm) ? false : "needs ./dev wasm";
const engine = skip ? null : await (await import("../scenarios/host.mjs")).loadEngine(readFileSync(wasm));
const size = { width: 1024, height: 640, maxAnts: 5000 };
const start = { seed: 1155, colonies: 1, brain0: 0, brain1: 0, adults: 100, keys: { 1: 0.04, 2: 0.4, 3: 0.1, 4: 0.65, 5: 0.35, 6: 1, 7: 0.5, 9: 2 } };
const fight = (value, tick) => ({ type: "set", colony: 0, key: 13, value, tick });
const release = { type: "input", kind: 6, x: 552, y: 320, value: 1 };

function record(script) {
  const world = buildWorld(engine, start, size);
  const log = createRunLog(start);
  for (let tick = 0; tick < 300; tick++) {
    for (const [at, command] of script) if (at === tick) assert.equal(log.apply(world, tick, command), true);
    world.step(1);
  }
  const hash = String(world.hash());
  world.free();
  return { format: 1, start, commands: log.commands, endTick: 300, hash, strategists: [] };
}

function load(saved) {
  const read = readRecording(JSON.stringify(saved), size);
  assert.equal(read.error, undefined);
  const run = createCheck(engine, read.saved, size);
  let result;
  do result = run.step(64);
  while (!result.done);
  return result.ok;
}

test("a run with a spider loads and ends on the same hash", { skip }, () => {
  for (const value of [0, 1]) {
    const saved = record([[0, { type: "set", colony: 0, key: 13, value }], [20, release]]);
    assert.equal(saved.commands.length, 2);
    assert.equal(load(saved), true);
  }
});

test("a recording from before the spider still loads", { skip }, () => {
  assert.equal(load(record([[50, { type: "set", colony: 0, key: 5, value: 0.9 }]])), true);
});

test("key 13 is taken only as 0 or 1 at tick zero", { skip }, () => {
  const good = record([]);
  for (const command of [fight(2, 0), fight(0.5, 0), fight(0, 1)]) {
    assert.match(readRecording(JSON.stringify({ ...good, commands: [command] }), size).error, /setting out of range/);
  }
});
