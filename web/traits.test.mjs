// The trait bars under the field. The last test needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { loadArenaEngine } from "../arena/loader.mjs";
import { traitSpread, queenMark, traitUsed, GENE_LABELS } from "./charts.js";
import { buildWorld } from "./recording.js";

test("a bar runs from the 5th to the 95th percentile, whatever the order of the ants", () => {
  const samples = Float32Array.from({ length: 101 }, (_, i) => ((i * 37) % 101) / 100);
  const before = samples.slice();
  const [lo, hi] = traitSpread(samples);
  assert.ok(Math.abs(lo - 0.05) < 1e-6 && Math.abs(hi - 0.95) < 1e-6, `${lo} to ${hi}`);
  assert.deepEqual(samples, before);
  assert.deepEqual(traitSpread(Float32Array.of(0.5)), [0.5, 0.5]);
  assert.equal(traitSpread(new Float32Array(0)), null);
});

test("the queen's mark is the mean of her two sets, averaged with her mate's", () => {
  const queen = new Float32Array(216);
  queen[3] = 0.2; // set A
  queen[72 + 3] = 0.6; // set B
  queen[144 + 3] = 0.8; // her mate's set
  assert.ok(Math.abs(queenMark(queen, 3) - 0.6) < 1e-6);
});

test("a colony without a queen has no mark", () => {
  assert.equal(queenMark(null, 0), null);
});

test("a network colony does not use the last two traits", () => {
  const unused = (brain) => GENE_LABELS.filter((_, k) => !traitUsed(k, brain));
  assert.deepEqual(unused(1), ["Pull toward scent", "Trail amount"]);
  assert.deepEqual(unused(0), []);
});

test("from mutation rate 0.1 to 1 the mean bar width at least triples in 4 minutes", { timeout: 30000 }, async () => {
  const { module: engine } = await loadArenaEngine();
  function meanWidth(rate) {
    const keys = { 1: 0.04, 2: 0.4, 3: rate, 4: 0.65, 5: 0.35, 6: 1, 7: 0.5, 9: 2 };
    const start = { seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys };
    const world = buildWorld(engine, start, { width: 1024, height: 640, maxAnts: 5000 });
    for (let tick = 0; tick < 4 * 60 * 30; tick += 30) world.step(30);
    const ants = new Float32Array(5000 * 8);
    const count = world.readAnts(ants);
    const genes = new Float32Array(72);
    const widths = [];
    for (const colony of [0, 1]) {
      const samples = GENE_LABELS.map(() => []);
      for (let i = 0; i < count; i++) {
        if (ants[i * 8 + 4] !== colony || !world.readGenes(ants[i * 8 + 7], genes)) continue;
        samples.forEach((list, k) => list.push(genes[k]));
      }
      for (const list of samples) {
        const [lo, hi] = traitSpread(Float32Array.from(list));
        widths.push(hi - lo);
      }
    }
    world.free();
    return widths.reduce((a, b) => a + b, 0) / widths.length;
  }
  const [low, high] = [meanWidth(0.1), meanWidth(1)];
  assert.ok(low > 0 && high >= 3 * low, `${low.toFixed(4)} at 0.1, ${high.toFixed(4)} at 1`);
});
