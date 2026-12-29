import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildWorld, createCheck, parseSeed, readRecording, MAX_FILE_BYTES } from "./recording.js";
import { createRunLog } from "./runlog.js";

const wasm = fileURLToPath(new URL("../build/ant.wasm", import.meta.url));
const engine = existsSync(wasm)
  ? await (await import("../scenarios/host.mjs")).loadEngine(readFileSync(wasm))
  : await (await import("./standin.js")).loadEngine();
const size = { width: 1024, height: 640, maxAnts: 5000 };
const start = { seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys: { 1: 0.04, 2: 0.4, 3: 0.1, 4: 0.65, 5: 0.35, 6: 1, 7: 0.5, 9: 2 } };

function record() {
  const world = buildWorld(engine, start, size);
  const log = createRunLog(start);
  for (let tick = 0; tick < 300; tick++) {
    if (tick === 50) log.apply(world, tick, { type: "set", colony: 0, key: 5, value: 0.9 });
    if (tick === 120) log.apply(world, tick, { type: "input", kind: 2, x: 250, y: 220, value: 16 });
    world.step(1);
  }
  return { format: 1, start, commands: log.commands, endTick: 300, hash: String(world.hash()), strategists: [] };
}

function check(saved) {
  const run = createCheck(engine, saved, size);
  let result;
  do result = run.step(64);
  while (!result.done);
  return result.ok;
}

test("a seed is a whole number from 1 to 4294967295", () => {
  assert.equal(parseSeed("1155"), 1155);
  assert.equal(parseSeed("4294967295"), 4294967295);
  for (const bad of ["4294967296", "0", "-1", "1.5", "", "abc"]) assert.equal(parseSeed(bad), null, bad);
});

test("a saved file loads and still ends on its hash", () => {
  const read = readRecording(JSON.stringify(record()), size);
  assert.equal(read.error, undefined);
  assert.equal(check(read.saved), true);
});

test("wrong and oversized files are refused", () => {
  const good = record();
  const bad = {
    "not JSON": "{ nope",
    "not an AI_ANT": JSON.stringify({ format: 2 }),
    "larger than": " ".repeat(MAX_FILE_BYTES + 1),
    "start settings": JSON.stringify({ ...good, start: undefined }),
    "seed": JSON.stringify({ ...good, start: { ...start, seed: 4294967296 } }),
    "world settings": JSON.stringify({ ...good, start: { ...start, keys: { ...start.keys, 6: 3 } } }),
    "out of order": JSON.stringify({ ...good, commands: [...good.commands].reverse() }),
    "past the end": JSON.stringify({ ...good, endTick: 100 }),
    "out of range": JSON.stringify({ ...good, commands: [{ type: "set", colony: 0, key: 8, value: 5, tick: 0 }] }),
    "hash": JSON.stringify({ ...good, hash: "0x12" }),
  };
  // Between the two ways of choosing parents. The engine refuses it, so the page must too.
  const between = JSON.stringify({ ...good, start: { ...start, keys: { ...start.keys, 9: 0.25 } } });
  assert.match(readRecording(between, size).error, /world settings/);
  for (const [why, text] of Object.entries(bad)) {
    const read = readRecording(text, size);
    assert.ok(read.error?.includes(why) && read.error.endsWith("Nothing was changed."), `${why}: ${read.error}`);
  }
});

test("an altered file fails the check", () => {
  const good = record();
  assert.equal(check({ ...good, start: { ...start, seed: 1156 } }), false);
  assert.equal(check({ ...good, commands: good.commands.slice(1) }), false);
  assert.equal(check({ ...good, hash: "1" }), false);
  // a start setting that the engine refuses gives no world, not a world with the default
  assert.equal(buildWorld(engine, { ...start, keys: { ...start.keys, 9: 0.25 } }, size), null);
  assert.equal(buildWorld(engine, { ...start, adults: 9000 }, size), null);
  // a wall on a nest: the engine refuses it
  assert.equal(check({ ...good, commands: [{ type: "input", kind: 2, x: 256, y: 320, value: 24, tick: 0 }] }), false);
});
