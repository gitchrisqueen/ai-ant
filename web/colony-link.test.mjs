// Sharing a living colony as a link. Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine } from "../scenarios/host.mjs";
import { buildWorld, createCheck, decodeColonyLink, encodeColonyLink, readRecording } from "./recording.js";
import { createRunLog } from "./runlog.js";

const engine = await loadEngine(readFileSync(new URL("../build/ant.wasm", import.meta.url)));
const size = { width: 1024, height: 640, maxAnts: 20000 };
const keys = { 1: 0.04, 2: 0.4, 3: 0.1, 4: 0.65, 5: 0.35, 6: 1, 7: 0.5, 9: 2 };
const startWith = (seed) => ({ seed, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys });

function record(seed) {
  const start = startWith(seed);
  const world = buildWorld(engine, start, size);
  const log = createRunLog(start);
  // Food, a wall, then ants removed at one nest
  const commands = {
    30: { type: "input", kind: 1, x: 420.5, y: 200.25, value: 96 },
    90: { type: "input", kind: 2, x: 500, y: 320, value: 24 },
    600: { type: "input", kind: 4, x: 256, y: 320, value: 40 },
  };
  for (let tick = 0; tick < 900; tick++) {
    if (commands[tick]) assert.ok(log.apply(world, tick, commands[tick]), `seed ${seed}, tick ${tick}`);
    world.step(1);
  }
  const hash = String(world.hash());
  world.free();
  return { format: 1, start, commands: log.commands, endTick: 900, hash, strategists: [{ private: "log" }] };
}

function endsOnHash(saved) {
  const run = createCheck(engine, saved, size);
  let result;
  do result = run.step(64);
  while (!result.done);
  return result.ok;
}

test("for five seeds the link and the saved file end on the same hash", () => {
  for (const seed of [1, 1155, 2009, 31337, 4294967295]) {
    const saved = record(seed);
    const file = readRecording(JSON.stringify(saved), size).saved;
    const link = decodeColonyLink(encodeColonyLink(saved), size).saved;
    assert.equal(link.hash, file.hash);
    assert.deepEqual(link.commands, file.commands);
    assert.deepEqual(link.strategists, []);
    assert.ok(endsOnHash(file) && endsOnHash(link), `seed ${seed}`);
  }
});

test("a run too long for a link gives no link", () => {
  const saved = { format: 1, start: startWith(1), commands: [], endTick: 0, hash: "1", strategists: [] };
  const many = Array.from({ length: 200 }, () => ({ type: "set", colony: 0, key: 5, value: 0.5, tick: 0 }));
  assert.equal(encodeColonyLink({ ...saved, commands: many }), null);
  assert.equal(encodeColonyLink({ ...saved, endTick: 108001 }), null);
  assert.ok(encodeColonyLink({ ...saved, endTick: 108000 }));
});

test("a damaged or hostile link is refused with one message", () => {
  const good = { format: 1, start: startWith(1), commands: [], endTick: 0, hash: "1" };
  const link = (text) => `#colony=${Buffer.from(text).toString("base64url")}`;
  const whole = link(JSON.stringify(good));
  assert.equal(decodeColonyLink(whole, size).error, undefined);
  const bad = [
    "#colony=",
    "#colony=%%%",
    whole.slice(0, -5),
    `#colony=${"A".repeat(9000)}`,
    link("not JSON"),
    link("null"),
    link("[".repeat(5000)),
    link(JSON.stringify({ ...good, endTick: 108001 })),
    link(JSON.stringify({ ...good, start: { ...good.start, adults: 1e9 } })),
    link(JSON.stringify({ ...good, start: { ...good.start, keys: { ...keys, 9: 0 } } })),
    link(JSON.stringify({ ...good, commands: [{ type: "input", kind: 1, x: -1, y: 0, value: 1, tick: 0 }] })),
  ];
  const messages = new Set(bad.map((hash) => decodeColonyLink(hash, size).error));
  assert.equal(messages.size, 1);
  assert.match([...messages][0], /cannot be used.*Nothing was changed\.$/);
});
