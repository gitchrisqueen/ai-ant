import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildWorld, createCheck, decodeColonyLink, encodeColonyLink, readRecording } from "./recording.js";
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

// Recorded with the engine and page of commit 1d40ebe (turning at edges and walls), before the spider.
// The hash is that engine's: a change to default behaviour or to what ant_hash covers ends it.
const BEFORE_THE_SPIDER = {"format": 1, "start": {"seed": 1155, "colonies": 2, "brain0": 0, "brain1": 1, "adults": 100, "keys": {"1": 0.04, "2": 0.4, "3": 0.1, "4": 0.65, "5": 0.35, "6": 1, "7": 0.5, "9": 2}}, "commands": [{"type": "set", "colony": 0, "key": 5, "value": 0.9, "tick": 50}, {"type": "input", "kind": 2, "x": 250, "y": 220, "value": 16, "tick": 120}], "endTick": 600, "hash": "11089356273445662039", "strategists": []};

test("a recording from before the spider still loads", { skip }, () => {
  assert.equal(load(BEFORE_THE_SPIDER), true);
});

test("a spider release needs a value above 0 as a 32-bit float", { skip }, () => {
  const good = record([]);
  for (const value of [0, 1e-50]) {
    const commands = [{ ...release, value, tick: 0 }];
    assert.match(readRecording(JSON.stringify({ ...good, commands }), size).error, /value out of range/);
  }
});

test("key 13 is taken only as 0 or 1 at tick zero", { skip }, () => {
  const good = record([]);
  for (const command of [fight(2, 0), fight(0.5, 0), fight(0, 1)]) {
    assert.match(readRecording(JSON.stringify({ ...good, commands: [command] }), size).error, /setting out of range/);
  }
});

test("the loader takes every spider release value that the engine takes", { skip }, () => {
  for (const value of [1001, 1e30]) {
    const saved = record([[20, { ...release, value }]]);
    assert.equal(saved.commands.length, 1, `the engine refused ${value}`);
    assert.equal(load(saved), true);
  }
  // Too large for a 32-bit float: the engine refuses it, so the loader does too.
  const good = record([]);
  const world = buildWorld(engine, start, size);
  assert.equal(world.input(release.kind, release.x, release.y, 1e39), false);
  world.free();
  for (const value of [1e39, "1"]) {
    const commands = [{ ...release, value, tick: 0 }];
    assert.match(readRecording(JSON.stringify({ ...good, commands }), size).error, /value out of range/);
  }
});

test("a key 13 value that is 0 or 1 as a 32-bit float loads, as the engine takes it", { skip }, () => {
  for (const value of [1 + Number.EPSILON, 1e-50]) {
    const saved = record([[0, { type: "set", colony: 0, key: 13, value }]]);
    assert.equal(saved.commands.length, 1, `the engine refused ${value}`);
    assert.equal(load(saved), true);
  }
});

test("a colony link carries a spider and key 13", { skip }, () => {
  const saved = record([[0, fight(0, 0)], [20, release]]);
  const { saved: read, error } = decodeColonyLink(encodeColonyLink(saved), size);
  assert.equal(error, undefined);
  assert.deepEqual(read.commands.map(({ type, key, kind }) => [type, key ?? kind]), [["set", 13], ["input", 6]]);
  assert.equal(load(read), true);
});
