// Small faults of the page with New nests on (issue 229): a line kept across a restart, a family tree that did
// not draw again, biting ants of nests 3 to 8 in the colour of nest 2, and the kinds of more than 512 things.
import assert from "node:assert/strict";
import test from "node:test";
import { ANT_STRIDE, MAX_THINGS } from "./engine.js";
import { COLONY_COLORS } from "./founding.js";
import { createFamilyPanel } from "./family-view.js";
import { createHarvest } from "./harvest.js";
import { createSpiderLayer } from "./spider.js";

// A tree of nodes that keeps what the panels write
function node() {
  const self = {
    children: [], dataset: {}, style: {}, attrs: {}, textContent: "", open: true, hidden: false, clientWidth: 400,
    setAttribute(name, value) { self.attrs[name] = value; },
    append(...nodes) { self.children.push(...nodes); },
    replaceChildren(...nodes) { self.children = nodes; },
    addEventListener() {},
    classList: { toggle() {}, add() {}, remove() {} },
  };
  return self;
}

test("a family tree that was emptied by a restart is drawn again with the same look", () => {
  const ids = {};
  const doc = {
    getElementById: (id) => (ids[id] ??= node()),
    createElement: node,
    createElementNS: node,
  };
  const panel = createFamilyPanel(doc, 100);
  const record = (world) => Object.assign(world, {
    readFamily: (out) => (out.set([1, 0, 0, 0, -1, 0, 1, 100]), 1),
    readAnts: () => 0,
  });
  const nests = [{ number: 1, slot: 0, ants: 100, queenless: false }];
  const svg = () => ids["family-tree"].children[0];
  const drawnBars = () => svg().children.length;

  const first = record({});
  panel.sample(first, 0, nests);
  panel.update(nests, [0, 0], "light", 1000);
  assert.equal(drawnBars(), 1, "a bar");
  const second = record({});
  panel.sample(second, 0, nests); // a restart: the tree is emptied
  assert.equal(drawnBars(), 0);
  panel.update(nests, [0, 0], "light", 3000); // the same clock, theme and width
  assert.equal(drawnBars(), 1, "drawn again, not left empty");
});

test("the kinds of the things are read for every thing the engine can hold", () => {
  const nodes = {};
  const doc = {
    getElementById: (id) => (nodes[id] ??= { textContent: "", classList: { toggle() {} }, addEventListener() {} }),
  };
  let asked = 0;
  const world = {
    readHarvest: (_, read) => (read.fill(0), (read[7] = 2), true),
    readKinds: (which, into) => void (which === 0 && (asked = into.length)),
  };
  const panel = createHarvest(doc, { swap() {}, restart() {} });
  const { things } = panel.look(world, {
    colonies: 1, alive: [100], tick: 30, worldEpoch: 1, thingCount: MAX_THINGS, antCount: 0,
    antsBuf: new Float32Array(0),
  });
  assert.ok(things.length >= MAX_THINGS, `${things.length} places`);
  assert.equal(asked, MAX_THINGS, "no kind is cut off at 512");
});

test("an ant of nest 3 to 8 that bites a spider is drawn in its own nest's colour", () => {
  const fills = [];
  const ctx = new Proxy({}, {
    get: () => () => ({ addColorStop() {} }),
    set: (_, name, value) => (name === "fillStyle" && fills.push(value), true),
  });
  globalThis.document = {
    documentElement: {},
    createElement: () => ({ width: 0, height: 0, setAttribute() {}, getContext: () => ctx }),
  };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => "#000000" });
  const ants = new Float32Array(8 * ANT_STRIDE);
  for (let place = 0; place < 8; place++) ants[place * ANT_STRIDE + 4] = place;
  const spiders = { count: 0, moodCount: 8, records: new Float32Array(0), moods: new Uint8Array(8).fill(2),
    from: new Float32Array(0), walked: [], range: 1, drawnTick: 0 };
  const layer = createSpiderLayer({ width: 800, height: 500, clientWidth: 800, after() {} });
  layer.update({ view: { x: 0, y: 0, w: 512 }, antCount: 8, ants, tick: 1, theme: "light", blend: 1, spiders });
  const colours = fills.filter((fill) => COLONY_COLORS.light.includes(fill));
  assert.deepEqual(colours, COLONY_COLORS.light);
});
