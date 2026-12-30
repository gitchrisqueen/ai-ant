// world.copy(): the same world in a second instance of the module. Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine } from "./host.mjs";

const bytes = readFileSync(process.env.ANT_WASM ?? new URL("../build/ant.wasm", import.meta.url));
const engine = await loadEngine(bytes);
const spec = { seed: 1155, width: 1024, height: 640, maxAnts: 2000, colonies: 2, brain0: 0, brain1: 1 };
const worldAt = (ticks) => {
  const world = engine.create(spec);
  world.step(ticks);
  return world;
};

test("a copy and its source reach the same hash when each steps on its own", () => {
  const source = worldAt(600);
  const copy = source.copy();
  assert.equal(copy.hash(), source.hash());
  source.step(300);
  assert.notEqual(copy.hash(), source.hash(), "the copy did not move with its source");
  copy.step(300);
  assert.equal(copy.hash(), source.hash());
  source.free();
  copy.free();
});

test("a change in one does not reach the other", () => {
  const source = worldAt(600);
  const copy = source.copy();
  const untouched = copy.hash();
  assert.ok(source.input(1, 100, 100, 500));
  assert.equal(copy.hash(), untouched);
  const changed = source.hash();
  assert.ok(copy.input(2, 500, 300, 24));
  assert.equal(source.hash(), changed);
  assert.notEqual(copy.hash(), changed);
  source.free();
  copy.free();
});

test("a copy still works after its source is freed", () => {
  const source = worldAt(600);
  const copy = source.copy();
  source.free();
  // Worlds made and stepped afterwards use the memory the source gave back
  const reference = worldAt(900);
  assert.equal(copy.step(300), 900);
  assert.equal(copy.hash(), reference.hash());
  const ants = new Float32Array(spec.maxAnts * 8);
  assert.ok(copy.readAnts(ants) > 0);
  assert.equal(copy.free(), true);
  assert.equal(source.copy(), null, "a freed world has nothing to copy");
  reference.free();
});

test("a copy that reads first gives the same numbers, and its reads change nothing", () => {
  // The first read takes a buffer from the engine's allocator, so an address that is in use would show here
  const source = worldAt(600);
  const copy = source.copy();
  const reads = (world) => {
    const ants = new Float32Array(spec.maxAnts * 8);
    const things = new Float32Array(4096 * 6);
    const field = new Uint8Array(1024 * 640);
    const stats = new Float32Array(20);
    return [world.readAnts(ants), world.readThings(things), world.readField(0, 0, field), world.readStats(0, stats), ants, things, field, stats];
  };
  const before = source.hash();
  const fromCopy = reads(copy);
  assert.ok(fromCopy.slice(0, 4).every((count) => count > 0), "every read gave something");
  assert.equal(copy.hash(), before);
  assert.deepEqual(fromCopy, reads(source));
  source.step(300);
  copy.step(300);
  assert.equal(copy.hash(), source.hash());
  assert.deepEqual(reads(copy), reads(source));
  source.free();
  copy.free();
});

test("the engine keeps nothing outside its memory but the stack pointer", () => {
  // copy() copies the memory only. A second mutable global in the module would be state that it misses.
  let at = 8;
  const number = () => {
    let value = 0;
    let shift = 0;
    let byte;
    do {
      byte = bytes[at++];
      value += (byte & 127) * 2 ** shift;
      shift += 7;
    } while (byte & 128);
    return value;
  };
  let mutable = 0;
  while (at < bytes.length) {
    const section = bytes[at++];
    const end = number() + at;
    if (section === 6) {
      for (let left = number(); left > 0; left -= 1) {
        at += 1; // the type of the global
        mutable += bytes[at++];
        assert.equal(bytes[at++], 0x41, "a global that starts with a plain 32-bit number");
        number();
        assert.equal(bytes[at++], 0x0b);
      }
    }
    at = end;
  }
  assert.equal(mutable, 1);
});
