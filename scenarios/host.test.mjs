// Tests for the shared loader. Needs a built engine:
//   node --test scenarios/host.test.mjs        (reads build/ant.wasm)
//   ANT_WASM=path/to/ant.wasm node --test scenarios/host.test.mjs

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { loadEngine, STAT, STATS_LEN } from "./host.mjs";

const wasm = readFileSync(process.env.ANT_WASM ?? new URL("../build/ant.wasm", import.meta.url));
const engine = await loadEngine(wasm);

/** Reads stats into a buffer prefilled with -1, after ten simulated seconds. */
function read(length) {
  const w = engine.create({ seed: 101, width: 1024, height: 640, maxAnts: 2000, colonies: 1 });
  try {
    w.step(300);
    const out = new Float32Array(length).fill(-1);
    assert.equal(w.readStats(0, out), 1);
    return out;
  } finally {
    w.free();
  }
}

test("a 23-float buffer gets the three extra stats", () => {
  const out = read(23);
  assert.ok(out[20] >= 0, `old-age deaths not copied: ${out[20]}`);
  assert.ok(out[21] >= 0, `adult-ticks high part not copied: ${out[21]}`);
  // 100 adults for 300 ticks is about 30,000 adult-ticks.
  const adultTicks = out[21] * 16_777_216 + out[22];
  assert.ok(adultTicks >= 300 * 50 && adultTicks <= 300 * 2000, `adult-ticks ${adultTicks}`);
});

test("shorter buffers get 20 floats and nothing past them", () => {
  for (const length of [STATS_LEN, 22]) {
    const out = read(length);
    assert.equal(out[STAT.TICK], 300);
    assert.deepEqual(Array.from(out.subarray(STATS_LEN)), Array(length - STATS_LEN).fill(-1));
  }
});

test("a longer buffer gets 23 floats and nothing past them", () => {
  const out = read(30);
  assert.ok(out[22] >= 0);
  assert.deepEqual(Array.from(out.subarray(23)), Array(7).fill(-1));
});
