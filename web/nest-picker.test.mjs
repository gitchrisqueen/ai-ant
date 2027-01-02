// With new nests (key 45) the nest view shows any of the 8 nests, one at a time, and reads no other.
import test from "node:test";
import assert from "node:assert/strict";

import { CELL, NEST_CELLS, NEST_COLS, SURFACE, THEMES, roomLabels } from "./farm.js";
import { COLONY_COLORS } from "./founding.js";
import { createNestView, formatNestSummary } from "./nest.js";
import { endedText, nestToShow, openNests } from "./nest-picker.js";

const nest = (number, slot, more = {}) => ({ number, slot, walking: false, queenless: false, ...more });

test("a queen still walking has no inside, and the nests stand by number", () => {
  const nests = [nest(9, 0), nest(2, 1), nest(5, 2, { walking: true })];
  assert.deepEqual(openNests(nests).map((n) => n.number), [2, 9]);
});

test("the nest to show: the one pressed, else the one shown, else the first there is", () => {
  const nests = [nest(2, 1), nest(4, 3), nest(9, 0), nest(10, 5, { walking: true })];
  assert.equal(nestToShow(nests, 2, 3).number, 4, "a press on the field");
  assert.equal(nestToShow(nests, 4, null).number, 4, "kept");
  assert.equal(nestToShow(nests, 1, null).number, 2, "nest 1 has ended; nest 9 in its place is another nest");
  assert.equal(nestToShow(nests, 4, 5).number, 4, "a walking queen's place opens nothing");
  assert.equal(nestToShow([nest(3, 2, { walking: true })], 1, null), null);
});

test("what is said when a nest has ended", () => {
  assert.equal(endedText(3, 1), "Nest 3 has ended. This is nest 1.");
  assert.equal(endedText(3), "Nest 3 has ended. A queen is walking to a new place.");
});

test("every nest place has its own ant colours in both themes", () => {
  for (const theme of ["light", "dark"]) {
    for (const ants of [THEMES[theme].tunnelAnt, THEMES[theme].surfaceAnt]) {
      assert.equal(ants.length, 8);
      assert.equal(new Set(ants.map(([base]) => base.toLowerCase())).size, 8);
    }
  }
});

test("a nest without a queen says so, and a nest's name is said once", () => {
  assert.equal(roomLabels({ stored: 1, eggs: 0, larvae: 0, pupae: 0, queenless: true })[2], "No queen");
  const counts = { alive: 5, eggs: 1, larvae: 1, pupae: 1, stored: 2, atHome: 3 };
  assert.match(formatNestSummary("Nest 7", counts), /^Nest 7: 2 stored food/);
});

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

test("the row has a button for each nest, and a press shows that nest and reads no other", () => {
  const v = view();
  v.update({ nests: null });
  assert.equal(v.byClass("nest-picker"), undefined, "without new nests the two buttons stay");
  v.update();
  assert.equal(v.byClass("nest-switch").hidden, true);
  assert.deepEqual(v.labels(), ["1", "2", "3 ○", "4 △", "5 □", "6 ◇", "7 =", "8 ‖"]);
  assert.match(v.label(), /^Nest 1: /);

  v.world.reads.clear();
  v.row()[6].fire("click");
  v.update();
  assert.deepEqual([...v.world.reads], [6], "only the nest shown is read");
  assert.equal(v.drawn.at(-1).index, 6);
  assert.equal(v.drawn.at(-1).stored, 60);
  assert.match(v.label(), /^Nest 7: 60 stored food/);
  assert.equal(v.byClass("nest-frame").style.borderLeftColor, COLONY_COLORS.light[6]);
  assert.deepEqual(v.row().map((b) => b.getAttribute("aria-checked")).indexOf("true"), 6);
  assert.deepEqual(v.row().map((b) => b.tabIndex), [-1, -1, -1, -1, -1, -1, 0, -1], "one stop for the Tab key");
});

test("the arrow keys, Home and End walk the row, and the focus goes along", () => {
  const v = view();
  v.update();
  v.row()[0].focus();
  const walk = [["ArrowRight", "2"], ["End", "8 ‖"], ["ArrowRight", "1"], ["ArrowLeft", "8 ‖"], ["Home", "1"]];
  for (const [key, text] of walk) {
    v.byClass("nest-row").fire("keydown", { key });
    assert.equal(v.doc.activeElement.textContent, text, key);
    assert.equal(v.doc.activeElement.getAttribute("aria-checked"), "true", key);
  }
});

test("when the nest shown ends, the first nest is shown and the page says so; the focus stays in the row", () => {
  const v = view();
  v.update();
  v.row()[2].fire("click");
  v.row()[2].focus();
  // Nest 9 takes over the place of nest 3.
  v.update({ nests: [...v.nests.filter((n) => n.number !== 3), nest(9, 2)] });
  const said = () => v.panel.children.map((node) => node.textContent).find((text) => text.includes("has ended"));
  assert.equal(said(), "Nest 3 has ended. This is nest 1.");
  assert.equal(v.drawn.at(-1).index, 0);
  assert.equal(v.doc.activeElement.textContent, "1");
  assert.equal(v.labels().at(-1), "9 ○");
  v.row().at(-1).fire("click");
  assert.equal(said(), undefined, "the line goes at the next choice");
  assert.match(v.label(), /^Nest 9: /);
});

test("with only a walking queen left, the last picture stays and the page says why", () => {
  const v = view();
  v.update();
  const pictures = v.drawn.length, left = [nest(9, 3, { walking: true })];
  assert.equal(v.update({ nests: left }), false);
  assert.equal(v.update({ nests: left }), false);
  assert.equal(v.drawn.length, pictures);
  assert.ok(v.panel.children.some((node) => node.textContent === endedText(1)));
});

test("another world says nothing about nests of the one before", () => {
  const v = view();
  v.update();
  v.row()[7].fire("click");
  v.update({ world: digging(), nests: v.nests.slice(0, 2) });
  assert.equal(v.panel.children.some((node) => node.textContent.includes("has ended")), false);
  assert.match(v.label(), /^Nest 1: /);
});

test("a press on a nest of the field opens it, also with the panel closed until then", () => {
  const v = view();
  v.made.show(4);
  v.update();
  assert.match(v.label(), /^Nest 5: /);
  v.made.toggle();
  v.made.show(1);
  v.update();
  assert.match(v.label(), /^Nest 2: /);
});

test("with new nests off again, the two buttons are back", () => {
  const v = view();
  v.update();
  v.row()[5].fire("click");
  v.update({ nests: null });
  assert.equal(v.byClass("nest-picker").hidden, true);
  assert.equal(v.byClass("nest-switch").hidden, false);
  assert.match(v.label(), /^Colony A nest: /);
  assert.equal(v.drawn.at(-1).index, 0);
});

test("the queen's room is empty in a nest that lost her", () => {
  const v = view();
  v.nests[3].queenless = true;
  v.update();
  v.row()[3].fire("click");
  assert.equal(v.drawn.at(-1).queenless, true);
  assert.match(v.label(), /No queen\.$/);
  v.row()[0].fire("click");
  assert.equal(v.drawn.at(-1).queenless, false);
});
