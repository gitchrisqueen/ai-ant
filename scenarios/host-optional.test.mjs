// The reads of caterpillars and of rain are there exactly when the engine has them. Needs ./dev wasm.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadEngine } from "./host.mjs";

const bytes = readFileSync(process.env.AI_ANT_WASM || new URL("../build/ant.wasm", import.meta.url));
const exported = new Set(WebAssembly.Module.exports(new WebAssembly.Module(bytes)).map((entry) => entry.name));
const engine = await loadEngine(bytes);
const READS = {
  readCaterpillars: ["ant_read_caterpillars", (world) => world.readCaterpillars(new Float32Array(4096))],
  readRain: ["ant_read_rain", (world) => world.readRain(new Float32Array(256))],
  readRainCounts: ["ant_read_rain_counts", (world) => world.readRainCounts(new Uint32Array(32))],
  readNestWater: ["ant_read_nest_water", (world) => world.readNestWater(0, new Uint8Array(192 * 128))],
  nestReach: ["ant_nest_reach", (world) => world.nestReach(0)],
};
const create = () => engine.create({ seed: 7, width: 640, height: 400, maxAnts: 500, colonies: 1 });

test("an optional read is there exactly when the engine exports it", () => {
  const world = create();
  for (const [name, [wasm]] of Object.entries(READS)) {
    assert.equal(typeof world[name], exported.has(wasm) ? "function" : "undefined", name);
  }
  world.free();
});

test("the optional reads that are there take only their own kind of list, and give 0 in a freed world", () => {
  const world = create();
  const there = Object.entries(READS).filter(([name]) => world[name]);
  for (const [name, [, read]] of there) {
    assert.ok(Number.isFinite(read(world)), name);
    if (name === "nestReach") continue;
    assert.throws(() => (name === "readNestWater" ? world[name](0, []) : world[name]([])), TypeError, name);
  }
  world.free();
  for (const [name, [, read]] of there) assert.equal(read(world), 0, name);
});
