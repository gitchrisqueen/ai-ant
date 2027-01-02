// A world of the engine with every read by name, for measurements that need reads the shared loader
// (scenarios/host.mjs) does not have, or a module with extra exports (books.blood).
import { readFileSync } from "node:fs";

import { buildWorld, startKeys, withLiving, withNest } from "../../web/recording.js";
import { LIVING_VISITS, visitKeys } from "../../web/visits.js";

export const COLS = 192;
export const ROWS = 128;
export const CELLS = COLS * ROWS;
export const SURFACE = 44;

const TYPES = { f32: Float32Array, f64: Float64Array, u8: Uint8Array, u32: Uint32Array };

/** The module as a maker of worlds. Every world has an instance of its own, so worlds never share memory. */
export function openRaw(path) {
  const module = new WebAssembly.Module(readFileSync(path));
  return { create: (options) => rawWorld(module, options) };
}

function rawWorld(module, { seed, width, height, maxAnts, colonies, brain0, brain1 }) {
  const open = () => {
    const e = new WebAssembly.Instance(module, {}).exports;
    e.__wasm_call_ctors?.();
    return e;
  };
  const e = open();
  const handle = e.ant_new(seed, width, height, maxAnts, colonies, brain0, brain1);
  return handle === 0n ? null : wrap(e, handle, open, new Map());
}

function wrap(e, handle, open, slots) {
  return {
    /** Calls a read and returns [its answer, a view of what it wrote]. The view is good until the next call. */
    read(name, type, length, ...args) {
      const key = `${name} ${type}`;
      const Type = TYPES[type];
      if (!slots.has(key)) slots.set(key, [e.blood_alloc(length * Type.BYTES_PER_ELEMENT, 16) >>> 0, length]);
      const [at, room] = slots.get(key);
      if (length > room) throw new Error(`${key}: ask for the longest read first`);
      const answer = e[name](handle, ...args, at, length) >>> 0;
      return [answer, new Type(e.memory.buffer, at, length)];
    },
    step: (n = 1) => e.ant_step(handle, n) >>> 0,
    set: (colony, key, value) => e.ant_set(handle, colony, key, value) !== 0,
    input: (kind, x, y, value) => e.ant_input(handle, kind, x, y, value) !== 0,
    reach: (colony) => e.ant_nest_reach(handle, colony),
    hash: () => BigInt.asUintN(64, e.ant_hash(handle)),
    free: () => e.ant_free(handle) !== 0,
    /** The same world in a second instance, its memory copied byte for byte. */
    copy() {
      const other = open();
      const pages = (e.memory.buffer.byteLength - other.memory.buffer.byteLength) / 65536;
      if (pages > 0) other.memory.grow(pages);
      new Uint8Array(other.memory.buffer).set(new Uint8Array(e.memory.buffer));
      return wrap(other, handle, open, new Map(slots));
    },
  };
}

/** What a new visitor's Living Colony starts with: two colonies, nests on foot, hunger and visiting spiders. */
export function livingColony(engine, seed, extra = {}) {
  const keys = { ...withLiving(withNest(startKeys(), true)), ...visitKeys(LIVING_VISITS) };
  const start = { seed, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys };
  const world = buildWorld(engine, start, { width: 1024, height: 640, maxAnts: 20000 });
  if (!world) throw new Error("the engine made no world");
  for (const [key, value] of Object.entries(extra)) {
    if (!world.set(0, Number(key), value)) throw new Error(`the engine refused key ${key} = ${value}`);
  }
  return world;
}

export const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
export const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
