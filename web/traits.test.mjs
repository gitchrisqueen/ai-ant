// The trait bars under the field. The last test needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { loadArenaEngine } from "../arena/loader.mjs";
import { readFileSync } from "node:fs";
import { traitSpread, queenMark, traitUsed, createKinds, GENE_LABELS } from "./charts.js";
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

// Just enough of a list element for createKinds
function fakeList() {
  const element = () => {
    const classes = new Set();
    return {
      children: [], style: {}, textContent: "", className: "",
      classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)), has: (name) => classes.has(name) },
      setAttribute() {},
      append(child) { this.children.push(child); },
    };
  };
  return Object.assign(element(), { ownerDocument: { createElement: element } });
}
/** What row k shows for colony c, read back from the elements. */
function shown(list, k, c) {
  const [, track, text] = list.children[k].children;
  const [bar, mark] = track.children.slice(c * 3, c * 3 + 2);
  const at = (node, key) => (node.classList.has("hidden") ? null : parseFloat(node.style[key]) / 100);
  return { left: at(bar, "left"), width: at(bar, "width"), mark: at(mark, "left"), said: text.textContent };
}

test("the rows are drawn from the world's ants, again each second, only while open", async () => {
  const { module: engine } = await loadArenaEngine();
  const keys = { 1: 0.04, 2: 0.4, 3: 1, 4: 0.65, 5: 0.35, 6: 1, 7: 0.5, 9: 2 };
  const start = { seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys };
  const world = buildWorld(engine, start, { width: 1024, height: 640, maxAnts: 5000 });
  const ants = new Float32Array(5000 * 8);
  const frame = () => ({ world, ants, count: world.readAnts(ants), brains: [0, 1] });
  const list = fakeList();
  const kinds = createKinds(list, 5000);
  assert.equal(list.children.length, GENE_LABELS.length);

  kinds.update(frame(), { open: false, now: 0 });
  assert.equal(shown(list, 0, 0).said, "", "nothing is drawn while closed");

  const first = frame();
  kinds.update(first, { now: 1000 });
  const genes = new Float32Array(72);
  const speeds = [];
  for (let i = 0; i < first.count; i++) {
    if (ants[i * 8 + 4] === 0 && world.readGenes(ants[i * 8 + 7], genes)) speeds.push(genes[0]);
  }
  const [lo, hi] = traitSpread(Float32Array.from(speeds));
  const queen = new Float32Array(216);
  world.readQueen(0, queen);
  const before = shown(list, 0, 0);
  assert.ok(Math.abs(before.left - lo) < 1e-6 && Math.abs(before.width - (hi - lo)) < 1e-6);
  assert.ok(Math.abs(before.mark - queenMark(queen, 0)) < 1e-6);
  assert.match(before.said, /colony A 0\.\d\d to 0\.\d\d \(queen and mate 0\.\d\d\), colony B/);
  assert.match(shown(list, 6, 1).said, /not used by colony B\./);
  assert.equal(shown(list, 6, 1).left, null);

  for (let tick = 0; tick < 3600; tick += 30) world.step(30);
  kinds.update(frame(), { now: 1500 });
  assert.deepEqual(shown(list, 0, 0), before, "less than a second later nothing is read");
  kinds.update(frame(), { now: 2100 });
  assert.notEqual(shown(list, 0, 0).width, before.width, "the bar follows the ants");
  world.free();
});

test("a colony with no ants says so beside its queen's mark", () => {
  const list = fakeList();
  const world = { readGenes: () => 0, readQueen: (colony, out) => (out.fill(0.5), 1) };
  createKinds(list, 10).update({ world, ants: new Float32Array(80), count: 0, brains: [0] }, { now: 0 });
  assert.equal(shown(list, 0, 0).mark, 0.5);
  assert.match(shown(list, 0, 0).said, /colony A has no ants \(queen and mate 0\.50\)\./);
});

test("above 200 ants the sample is spread evenly over the whole colony", () => {
  const ants = new Float32Array(1000 * 8);
  for (let i = 0; i < 1000; i++) ants[i * 8 + 7] = i + 1;
  const read = [];
  const world = { readGenes: (id) => read.push(id), readQueen: () => 0 };
  createKinds(fakeList(), 1000).update({ world, ants, count: 1000, brains: [0] }, { now: 0 });
  assert.deepEqual(read, Array.from({ length: 200 }, (_, j) => j * 5 + 1));
});

test("the page draws the rows each frame, after a restart, and when the section opens", () => {
  const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");
  assert.match(app, /kinds\.update\(frame, \{ open: chartsSection\.open, force \}\)/);
  assert.match(app, /updateCharts\(\);\n      updateKinds\(\);/);
  assert.match(app, /updateCharts\(\);\n    updateKinds\(true\);\n    updateNest\(true\);/);
  assert.match(app, /addEventListener\("toggle", \(\) => \{\n    updateCharts\(\);\n    if \(state\.world\) updateKinds\(true\);/);
});
