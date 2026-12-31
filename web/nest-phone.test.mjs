// The nest view on a phone: what it says, where the keyboard goes, and when the panel scrolls into view.
import test from "node:test";
import assert from "node:assert/strict";

import { CELL, NEST_CELLS, NEST_COLS, SURFACE, attachFarmControls, farmOf } from "./farm.js";
import { CALM_NOTE, RETRY_3D, createNestView, mostlyOffScreen } from "./nest.js";

// A page with just enough of the DOM for the panel. It has no WebGL2.
function stage() {
  const made = [];
  const context2d = new Proxy({}, {
    get: (_, name) => (name === "measureText" ? () => ({ width: 10 }) : name === "createImageData" ? undefined : () => ({ addColorStop() {} })),
    set: () => true,
  });
  const doc = { hidden: false, activeElement: null };
  doc.createElement = (tag) => {
    const listeners = new Map(), attrs = new Map();
    const node = {
      tagName: tag.toUpperCase(), children: [], textContent: "", className: "", hidden: false, disabled: false, style: {}, ownerDocument: doc,
      classList: { toggle() {} },
      append: (...nodes) => node.children.push(...nodes),
      contains: () => false,
      addEventListener: (type, fn) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
      fire: (type) => (listeners.get(type) ?? []).forEach((fn) => fn({ preventDefault() {}, stopPropagation() {} })),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 420 }),
      getContext: (kind) => (kind === "webgl2" ? null : context2d),
      focus: () => { doc.activeElement = node; },
    };
    made.push(node);
    return node;
  };
  return { doc, panel: doc.createElement("section"), byClass: (name) => made.find((n) => n.className.split(" ").includes(name)), byText: (t) => made.find((n) => n.textContent === t) };
}

const digging = () => {
  const soil = new Uint8Array(NEST_CELLS);
  soil.fill(CELL.AIR, 0, SURFACE * NEST_COLS);
  for (let y = 0; y < 5; y++) soil[(SURFACE + y) * NEST_COLS + 96] = CELL.OPEN;
  return { readNest: (_, out) => (out.set(soil), NEST_CELLS), readNestAnts: () => 0 };
};

function shown(reducedMotion) {
  const s = stage();
  const view = createNestView({ panel: s.panel, toggleBtn: null, storage: null });
  const stats = new Float32Array(20);
  view.update({ now: 1000, world: digging(), stats0: stats, stats1: stats, antsBuf: new Float32Array(0), antCount: 0, hasColony1: true, isDark: false, reducedMotion, version: 1, canDig: true, digging: true });
  return s;
}

test("with less motion asked for, one short line says why the view is flat, until a view is chosen", () => {
  const s = shown(true);
  const note = s.byClass("nest-calm-note");
  assert.equal(note.getAttribute("role"), "status");
  assert.equal(note.textContent, CALM_NOTE);
  assert.ok(CALM_NOTE.length <= 80);
  s.byText("Flat").fire("click");
  assert.equal(note.textContent, "");
  assert.equal(shown(false).byClass("nest-calm-note").textContent, "");
});

test("the way back after lost graphics is hidden until they are lost", () => {
  assert.equal(shown(false).byText(RETRY_3D).hidden, true);
});

test("a zoom button that turns itself off by keyboard hands the focus to the picture", () => {
  const { doc } = stage();
  const canvas = doc.createElement("canvas"), frame = doc.createElement("div");
  const farm = farmOf(canvas);
  let atStart = false;
  farm.is3d = () => true;
  farm.is3dAtStart = () => atStart;
  farm.reset3d = () => { atStart = true; };
  attachFarmControls(doc, canvas, frame, () => {}).set(true);
  const [, closer, , reset] = frame.children[0].children;
  reset.focus();
  reset.fire("click");
  assert.equal(doc.activeElement, canvas);
  closer.focus();
  closer.fire("click"); // still on: it keeps the focus
  assert.equal(doc.activeElement, closer);
});

test("a panel is scrolled to only when less than half of what could show of it shows", () => {
  const rect = (top, height) => ({ top, height, bottom: top + height });
  assert.equal(mostlyOffScreen(rect(900, 600), 844), true);
  assert.equal(mostlyOffScreen(rect(-500, 600), 844), true);
  assert.equal(mostlyOffScreen(rect(200, 600), 844), false);
  assert.equal(mostlyOffScreen(rect(0, 2000), 844), false);
});
