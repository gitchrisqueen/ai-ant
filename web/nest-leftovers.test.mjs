// The nest view with new nests: "Nest 2 has ended" is a line about one world, and a restarted world, where nest 2
// lives, does not keep it. The row says which nest is shown when the visitor changes it, and never otherwise.
import test from "node:test";
import assert from "node:assert/strict";

import { CELL, NEST_CELLS, NEST_COLS, SURFACE } from "./farm.js";
import { createNestView } from "./nest.js";
import { nestName } from "./nest-picker.js";

const nest = (number, slot, more = {}) => ({ number, slot, walking: false, queenless: false, ...more });

// A page with a real tree: the row moves, adds and removes its buttons.
function page() {
  const doc = { hidden: false, activeElement: null };
  doc.createElement = () => {
    const listeners = new Map(), attrs = new Map(), classes = new Set();
    const node = {
      children: [], parent: null, textContent: "", className: "", hidden: false, style: {}, ownerDocument: doc,
      scrollLeft: 0, scrollWidth: 0, clientWidth: 0, offsetLeft: 0, offsetWidth: 0,
      classList: {
        toggle: (name, on = !classes.has(name)) => void (on ? classes.add(name) : classes.delete(name)),
        contains: (name) => classes.has(name),
      },
      insertBefore(child, next) {
        child.remove();
        child.parent = node;
        node.children.splice(next ? node.children.indexOf(next) : node.children.length, 0, child);
      },
      append: (...nodes) => nodes.forEach((child) => node.insertBefore(child, null)),
      before: (child) => node.parent.insertBefore(child, node),
      after: (child) => node.parent.insertBefore(child, node.parent.children[node.parent.children.indexOf(node) + 1]),
      remove() {
        if (doc.activeElement === node) doc.activeElement = null;
        if (node.parent) node.parent.children = node.parent.children.filter((child) => child !== node);
        node.parent = null;
      },
      contains: (other) => other === node || node.children.some((child) => child.contains(other)),
      addEventListener: (type, fn) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
      fire: (type, event = {}) => (listeners.get(type) ?? []).forEach((fn) =>
        fn({ preventDefault() {}, stopPropagation() {}, ...event })),
      setAttribute: (key, value) => attrs.set(key, String(value)),
      getAttribute: (key) => attrs.get(key) ?? null,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 500 }),
      focus: () => { doc.activeElement = node; },
    };
    return node;
  };
  const panel = doc.createElement();
  const all = (node) => [node, ...node.children.flatMap(all)];
  const byClass = (name) => all(panel).find((node) => node.className.split(" ").includes(name));
  const row = () => byClass("nest-row").children;
  return { doc, panel, byClass, row, labels: () => row().map((button) => button.textContent) };
}

// A world of 8 dug nests. It writes down which places the panel reads.
function digging() {
  const soil = new Uint8Array(NEST_CELLS);
  soil.fill(CELL.AIR, 0, SURFACE * NEST_COLS);
  soil[SURFACE * NEST_COLS + 96] = CELL.OPEN;
  const reads = new Set();
  return {
    reads,
    readNest: (slot, out) => (reads.add(slot), out.set(soil), NEST_CELLS),
    readNestAnts: (slot) => (reads.add(slot), 0),
    readStats: (slot, out) => (reads.add(slot), out.set([100, 50 + slot, 1, 1, 1, slot * 10]), 1),
  };
}

function view() {
  const p = page(), world = digging(), drawn = [];
  const nests = Array.from({ length: 8 }, (_, slot) => nest(slot + 1, slot));
  const made = createNestView({
    panel: p.panel, toggleBtn: null, storage: null, draw: (canvas, size, colony) => void drawn.push({ ...colony }),
  });
  const stats = new Float32Array(20);
  let now = 0;
  const update = (more = {}) => made.update({
    now: (now += 1000), world, nests, stats0: stats, stats1: stats, antsBuf: new Float32Array(0), antCount: 0,
    hasColony1: true, isDark: false, version: now, ...more,
  });
  const label = () => p.byClass("nest-canvas").getAttribute("aria-label");
  return { ...p, world, drawn, nests, made, update, label };
}

test("the line about an ended nest goes when the world is another one", () => {
  const v = view();
  v.update();
  v.row()[1].fire("click");
  v.update({ nests: v.nests.filter((n) => n.number !== 2) });
  const said = () => v.panel.children.map((node) => node.textContent).find((text) => text.includes("has ended"));
  assert.equal(said(), "Nest 2 has ended. This is nest 1.");
  v.update({ world: digging() }); // a restart: nest 2 lives again
  assert.equal(said(), undefined);
  assert.equal(v.labels().length, 8);
});

test("a polite status says which nest is shown when the visitor changes it, and not while it runs", () => {
  const v = view();
  const status = () => v.panel.children.map((node) => node.textContent).find((text) => text.startsWith("Showing"));
  v.update();
  v.update();
  assert.equal(status(), undefined, "nothing is said for the first nest, or while the simulation runs");
  v.row()[4].fire("click");
  assert.equal(status(), "Showing nest 5.");
  v.update();
  assert.equal(status(), "Showing nest 5.");
  v.made.show(6); // a press on a nest of the field
  v.update();
  assert.equal(status(), "Showing nest 7.");
});

test("each button names its nest and its shape in words, once", () => {
  assert.equal(nestName(1, 0), "Nest 1");
  assert.equal(nestName(2, 1), "Nest 2");
  assert.equal(nestName(9, 2), "Nest 9, circle");
  assert.equal(nestName(4, 5), "Nest 4, diamond");
  assert.equal(nestName(8, 7), "Nest 8, two upright lines");
  const v = view();
  v.update();
  const names = v.row().map((button) => button.getAttribute("aria-label"));
  assert.equal(names[3], "Nest 4, triangle");
  assert.equal(names[6], "Nest 7, two flat lines");
  assert.ok(names.every((name) => !/[○△□◇=‖]/.test(name)), "the symbol is not read out as well");
  assert.equal(v.byClass("nest-row").getAttribute("aria-label"), "Nest to show");
});

test("the button of the nest shown is scrolled clear of the fade at the ends of the row", () => {
  const v = view();
  v.update();
  const row = v.byClass("nest-row");
  // A row 120 px wide of buttons 40 px wide, with more on both sides
  Object.assign(row, { clientWidth: 120, scrollWidth: 400 });
  v.row().forEach((button, i) => Object.assign(button, { offsetLeft: i * 44, offsetWidth: 40 }));
  const fade = 24;
  let dark = false;
  for (const i of [1, 3, 5, 6]) {
    v.row()[i].fire("click");
    v.update({ isDark: dark, nests: v.nests.map((n) => ({ ...n })) });
    row.scrollLeft = v.row()[i].offsetLeft - 5; // the visitor drags the row, so that the nest lies under the fade
    v.update({ isDark: (dark = !dark), nests: v.nests.map((n) => ({ ...n })) });
    const left = v.row()[i].offsetLeft - row.scrollLeft;
    const more = (name) => row.classList.contains(name);
    assert.ok(left >= (more("more-left") ? fade : 0), `nest ${i + 1} is not under the left fade`);
    assert.ok(left + 40 <= 120 - (more("more-right") ? fade : 0), `nest ${i + 1} is not under the right fade`);
  }
});
