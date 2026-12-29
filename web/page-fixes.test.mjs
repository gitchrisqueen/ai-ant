// Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import * as arena from "../arena/index.js";
import { loadArenaEngine } from "../arena/loader.mjs";
import { mountArenaViewer } from "./arena-view.js";
import { createNestView, REDRAW_INTERVAL_MS } from "./nest.js";

// Just enough of an element for the two views
function fakeElement() {
  const listeners = {};
  return {
    textContent: "",
    value: "",
    dataset: {},
    children: [],
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    fire: (type) => listeners[type]?.({}),
    setAttribute() {},
    append() {},
    replaceChildren() {},
    contains: () => false,
    focus() {},
    getBoundingClientRect() { this.measured = (this.measured ?? 0) + 1; return { width: 300, height: 200 }; },
  };
}

test("a restarted match does not keep the last winner on screen", async (t) => {
  const { module } = await loadArenaEngine();
  const ids = new Map();
  const byId = (id) => ids.get(id) ?? ids.set(id, fakeElement()).get(id);
  const fakes = {
    document: { getElementById: byId, createElement: fakeElement, createTextNode: fakeElement, querySelectorAll: () => [] },
    window: { addEventListener() {}, scrollTo() {} },
    location: { hash: "", href: "http://test/", pathname: "/", search: "" },
    history: { replaceState() {} },
  };
  for (const [name, value] of Object.entries(fakes)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => { for (const name of Object.keys(fakes)) delete globalThis[name]; });

  const entry = arena.checkEntry(JSON.stringify({ format: 1, name: "x", author: "a", brain: 0 })).entry;
  let world;
  mountArenaViewer({
    engine: module,
    isStandin: false,
    loadArena: async () => arena,
    readSetup: () => ({ a: entry, b: entry, seed: 1155, ticks: 300 }),
    showMatch: (next) => { world = next; },
    finish() {},
  });
  await byId("btn-arena-watch").fire("click");
  world.step(300);
  assert.match(byId("watch-status").textContent, /^Finished/);
  await byId("btn-watch-restart").fire("click");
  assert.equal(byId("watch-status").textContent, "");
});

test("a paused nest view does no work until something it shows changes", () => {
  const made = [];
  const create = () => { const el = fakeElement(); made.push(el); return el; };
  const panel = fakeElement();
  panel.ownerDocument = { createElement: create };
  let draws = 0;
  const view = createNestView({ panel, storage: null, draw: () => draws++ });
  const canvas = () => made.find((el) => el.className === "nest-canvas");
  const stats = new Float32Array(20);
  let now = 0;
  let reads = 0;
  const ants = new Proxy(new Float32Array(8), { get: (a, key) => (key === "length" ? (reads++, a.length) : a[key]) });
  const update = (more) => view.update({ now: (now += REDRAW_INTERVAL_MS + 1), stats0: stats, stats1: stats, antsBuf: ants, antCount: 1, hasColony1: true, isDark: false, version: 1, ...more });

  update();
  const after = [reads, canvas().measured, draws];
  update();
  update();
  assert.deepEqual([reads, canvas().measured, draws], after, "the same world is not looked at again");
  update({ version: 2 });
  assert.ok(canvas().measured > after[1], "a changed world is");
  view.invalidate(); // a resize, or the other colony picked
  update({ version: 2 });
  update({ version: 2, isDark: true });
  assert.equal(draws, 3, "first, after invalidate, and in the other theme");
});
