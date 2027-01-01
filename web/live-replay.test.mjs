// A run with settings changed in mid-run, saved and replayed. Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { visitSends } from "./live-keys.js";
import { buildWorld, createCheck, decodeColonyLink, encodeColonyLink, readRecording, startKeys } from "./recording.js";
import { createRunLog } from "./runlog.js";

const wasm = fileURLToPath(new URL("../build/ant.wasm", import.meta.url));
const skip = existsSync(wasm) ? false : "needs ./dev wasm";
const engine = skip ? null : await (await import("../scenarios/host.mjs")).loadEngine(readFileSync(wasm));
const size = { width: 1024, height: 640, maxAnts: 5000 };

test("every switch on and off in a running colony replays to the same hash, from a file and a link", { skip }, () => {
  const start = { seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys: startKeys() };
  const world = buildWorld(engine, start, size);
  const run = createRunLog(start);
  let tick = 0;
  const go = (ticks) => (tick = Number(world.step(ticks)));
  const set = (key, value) => assert.ok(run.apply(world, tick, { type: "set", colony: 0, key, value }), `key ${key}`);
  const spiders = { on: true, first: 10, every: 20, range: 120 };
  go(300);
  for (const [key, value] of [[40, 1], [38, 2], [45, 2], ...visitSends("on", spiders)]) set(key, value);
  go(900);
  const off = visitSends("on", { ...spiders, on: false });
  for (const [key, value] of [[40, 0], [38, 0], [45, 0], ...off]) set(key, value);
  go(600);
  const saved = { format: 1, start, commands: run.commands, endTick: tick, hash: String(world.hash()), build: "abc" };
  world.free();

  const read = readRecording(JSON.stringify(saved), size);
  assert.equal(read.error, undefined);
  const link = decodeColonyLink(encodeColonyLink(saved), size);
  assert.equal(link.error, undefined);
  for (const replayed of [read.saved, link.saved]) {
    const result = createCheck(engine, replayed, size).step(Infinity);
    assert.equal(result.ok, true, result.why);
  }
});
