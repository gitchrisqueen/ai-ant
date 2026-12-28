// PLACEHOLDER smoke test for the toolchain spike. Usage: node smoke/smoke.mjs build/ant.wasm
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const path = process.argv[2];
assert.ok(path, "usage: node smoke.mjs <file.wasm>");

const bytes = readFileSync(path);
const mod = await WebAssembly.compile(bytes);
assert.equal(WebAssembly.Module.imports(mod).length, 0, "wasm must have zero imports");

const COUNT = 10_000;
const STEPS = 600;
const W = 800;
const H = 600;
const SEED = 1155;

function run() {
  const e = new WebAssembly.Instance(mod, {}).exports;
  e.__wasm_call_ctors();
  const floats = COUNT * 4;
  const ptr = e.blood_alloc(floats * 4, 16) >>> 0;
  assert.notEqual(ptr, 0, "blood_alloc failed");
  // Rebuild the view after any call that may grow memory.
  const view = () => new Float32Array(e.memory.buffer, ptr, floats);
  let v = view();
  for (let i = 0; i < COUNT; i++) {
    v[i * 4] = W / 2;
    v[i * 4 + 1] = H / 2;
    v[i * 4 + 2] = 1 + (i % 7) * 0.25;
    v[i * 4 + 3] = 0.5 + (i % 5) * 0.2;
  }
  let seed = SEED;
  for (let s = 0; s < STEPS; s++) {
    seed = e.ant_step(ptr, floats, W, H, seed) >>> 0;
    v = view();
  }
  const out = Buffer.from(v.buffer, v.byteOffset, v.byteLength).subarray();
  return { bytes: Buffer.from(out), seed, v: new Float32Array(v) };
}

const a = run();
const b = run();
assert.ok(a.bytes.equals(b.bytes), "two runs differ byte for byte");
assert.equal(a.seed, b.seed, "final seed differs");
for (let i = 0; i < COUNT; i++) {
  const x = a.v[i * 4];
  const y = a.v[i * 4 + 1];
  assert.ok(x >= 0 && x <= W && y >= 0 && y <= H, `ant ${i} outside walls: ${x}, ${y}`);
}
console.log(
  `smoke ok: ${COUNT} ants x ${STEPS} steps, ${bytes.length} bytes, imports 0, runs identical, final seed ${a.seed}`,
);
