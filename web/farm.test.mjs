import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as F from "./farm.js";
import { CELL, NEST_CELLS, NEST_COLS, NEST_ROWS, SURFACE, measureNest, planCrop, createNestMotion } from "./farm.js";
import { createNestView, FARM_NOTE, GONE_NOTE, STARTING_NOTE, NOTE, formatFarmSize, OFFER_NOTE, DIG_ON, DIG_OFF } from "./nest.js";

// A slab as the engine starts it: air above, soil below, and a shaft 3 wide and 5 deep.
function slab() {
  const soil = new Uint8Array(NEST_CELLS);
  soil.fill(CELL.AIR, 0, SURFACE * NEST_COLS);
  for (let y = 0; y < 5; y++) for (let x = 95; x < 98; x++) soil[(SURFACE + y) * NEST_COLS + x] = CELL.OPEN;
  return soil;
}

test("measureNest reads the size of the dug part and the heaps", () => {
  const soil = slab();
  const start = measureNest(soil);
  assert.deepEqual([start.cells, start.wide, start.deep, start.heapHigh], [15, 3, 5, 0]);
  soil[(SURFACE + 20) * NEST_COLS + 70] = CELL.OPEN;
  soil[(SURFACE - 1) * NEST_COLS + 120] = CELL.LOOSE;
  soil[(SURFACE - 2) * NEST_COLS + 120] = CELL.LOOSE;
  const grown = measureNest(soil);
  assert.deepEqual([grown.cells, grown.x0, grown.deep, grown.heapHigh], [16, 70, 21, 2]);
});

test("the crop has the frame's shape, stays in the slab and holds the dug part", () => {
  const nests = [measureNest(slab()), { x0: 40, x1: 150, bottom: 110, heapHalf: 70, heapHigh: 24 }];
  for (const size of nests) {
    for (const aspect of [0.8, 1, 1.63, 2.4]) {
      const c = planCrop(size, aspect);
      assert.ok(Math.abs(c.w / c.h - aspect) < 1e-9, "a cell is never stretched");
      // Inside the sides of the slab, or wider than it with the same space at both. Never past its floor.
      assert.ok(c.w > NEST_COLS ? Math.abs(c.x + c.w / 2 - NEST_COLS / 2) < 1e-9 : c.x >= 0 && c.x + c.w <= NEST_COLS + 1e-9);
      assert.ok(c.y + c.h <= NEST_ROWS + 1e-9);
      assert.ok(c.x <= size.x0 && c.x + c.w >= size.x1 + 1, `sideways at ${aspect}`);
      assert.ok(c.y < SURFACE && c.y + c.h >= size.bottom + 1, `depth at ${aspect}`);
    }
  }
  assert.ok(planCrop(nests[0], 0.8).w < planCrop(nests[1], 0.8).w, "the crop grows with the nest");
});

test("an ant walks between two reads, and jumps only when it cannot have walked", () => {
  const motion = createNestMotion();
  const ant = new Float32Array([7, 96, 46, 4, 0]);
  const k = motion.place(ant, 0, 0, 16, false);
  const from = motion.y[k];
  ant[2] = 47;
  motion.place(ant, 0, 100, 16, false);
  motion.place(ant, 0, 150, 16, false);
  assert.ok(motion.y[k] > from && motion.y[k] < from + 1, "on the way");
  motion.place(ant, 0, 400, 16, false);
  assert.ok(Math.abs(motion.y[k] - from - 1) < 1e-4, "arrived");
  ant[2] = 90;
  motion.place(ant, 0, 420, 16, false);
  assert.ok(Math.abs(motion.y[k] - from - 44) < 1e-4);
  ant[2] = 91;
  motion.place(ant, 0, 440, 16, true);
  assert.ok(Math.abs(motion.y[k] - from - 45) < 1e-4, "without motion it stands where the engine has it");
});

// The smallest page the panel needs.
function page() {
  const made = [];
  const element = () => {
    const attrs = new Map();
    const node = {
      children: [], textContent: "", className: "", hidden: false,
      classList: { toggle() {} },
      append(...nodes) { node.children.push(...nodes); },
      contains: () => false,
      addEventListener() {},
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      getBoundingClientRect: () => ({ width: 400, height: 500 }),
    };
    made.push(node);
    return node;
  };
  const doc = { createElement: element };
  const panel = element();
  panel.ownerDocument = doc;
  return { panel, byClass: (name) => made.find((n) => n.className === name) };
}

test("the panel shows the farm when the world digs, and the diagram when it does not", () => {
  const { panel, byClass } = page();
  const drawn = [];
  const view = createNestView({ panel, toggleBtn: null, storage: null, draw: (canvas, size, colony) => drawn.push(colony.nest) });
  const stats = new Float32Array(20);
  stats.set([0, 10, 4, 3, 0, 200]);
  const world = {
    digs: true,
    reads: 0,
    readNest(colony, out) {
      this.reads++;
      if (!this.digs) return 0;
      out.set(slab());
      return NEST_CELLS;
    },
    readNestAnts: () => 0,
  };
  const frame = { world, stats0: stats, stats1: stats, antsBuf: new Float32Array(0), antCount: 0, hasColony1: true, isDark: false };
  view.update({ ...frame, now: 1000 });
  view.update({ ...frame, now: 1016 });
  assert.equal(drawn.length, 2, "the ants are drawn every frame");
  assert.equal(world.reads, 1, "the soil is not read every frame");
  assert.equal(byClass("nest-note").textContent, STARTING_NOTE, "no tunnel yet");
  assert.ok(FARM_NOTE.split(/\s+/).length <= 20 && STARTING_NOTE.split(/\s+/).length <= 20);
  assert.match(byClass("nest-canvas").getAttribute("aria-label"), /Dug: 0 cells\. With the starter shaft/);
  world.digs = false;
  view.update({ ...frame, now: 2000, force: true });
  assert.equal(drawn.at(-1), undefined);
  assert.equal(byClass("nest-note").textContent, NOTE);
});

// A canvas, its context and a document that record what the farm does, for the tests below.
function stage() {
  const context = (log) => new Proxy({}, {
    get: (_, name) => name === "canvas" ? log.canvas : name === "createLinearGradient" ? () => ({ addColorStop() {} })
      : name === "createImageData" ? undefined : (...args) => { log.calls.push([name, ...args]); },
    set: () => true,
  });
  const element = () => {
    const listeners = new Map(), attrs = new Map();
    const node = {
      children: [], textContent: "", className: "", hidden: false, disabled: false, width: 0, height: 0, style: {}, calls: [],
      classList: { toggle() {} },
      append(...nodes) { node.children.push(...nodes); },
      contains: () => false,
      addEventListener(type, fn) { listeners.set(type, [...(listeners.get(type) ?? []), fn]); },
      fire(type, ev = {}) { for (const fn of listeners.get(type) ?? []) fn({ preventDefault() {}, stopPropagation() {}, ...ev }); },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 500 }),
    };
    let ctx = null;
    node.getContext = () => (ctx ??= context({ calls: node.calls, canvas: node }));
    node.ownerDocument = doc;
    made.push(node);
    return node;
  };
  const made = [];
  const doc = { createElement: element };
  const label = (name) => made.find((n) => n.getAttribute("aria-label") === name);
  return { doc, element, made, label, byClass: (name) => made.find((n) => n.className.split(" ").includes(name)) };
}

const farmNest = (over = {}) => ({ key: 1, soil: slab(), soilVersion: 1, ants: new Float32Array(0), antCount: 0, now: 0, reducedMotion: false, selectedId: -1, ...over });
const size = { width: 400, height: 500, dpr: 1 };

test("another world resets the zoom buttons and touch scrolling with the camera", () => {
  const { doc, element, label } = stage();
  const canvas = element(), frame = element();
  F.attachFarmControls(doc, canvas, frame, () => {}).set(true);
  F.drawFarm(canvas, size, { nest: farmNest(), index: 0, dark: false });
  for (let i = 0; i < 8; i++) label("Zoom into the nest").fire("click");
  assert.equal(label("Zoom into the nest").disabled, true);
  assert.equal(canvas.style.touchAction, "none");
  F.drawFarm(canvas, size, { nest: farmNest({ key: 2, now: 500 }), index: 0, dark: false });
  assert.equal(label("Zoom into the nest").disabled, false);
  assert.equal(label("Fit whole nest").disabled, true);
  assert.equal(canvas.style.touchAction, "pan-y");
});

test("a wide frame shows the entrance and the floor of a full-depth nest, with space at the sides", () => {
  const c = planCrop({ x0: 60, x1: 130, bottom: 127, heapHalf: 50, heapHigh: 12 }, 2.4);
  assert.ok(c.y < SURFACE, `the entrance is in view, top ${c.y}`);
  assert.ok(c.y + c.h >= 128, "and the deepest row");
  assert.ok(Math.abs(c.w / c.h - 2.4) < 1e-9);
  assert.ok(Math.abs(c.x + c.w / 2 - NEST_COLS / 2) < 1, "space is the same on both sides");
});

test("a quick drag past the kept margin paints the soil at once", () => {
  const { doc, element, made, label } = stage();
  const canvas = element(), frame = element();
  F.attachFarmControls(doc, canvas, frame, () => {}).set(true);
  const draw = (now) => F.drawFarm(canvas, size, { nest: farmNest({ now }), index: 0, dark: false });
  draw(0); // the first picture of a world starts from the whole view
  const cache = made.at(-1);
  for (let i = 0; i < 3; i++) label("Zoom into the nest").fire("click");
  draw(200);
  const paints = () => cache.calls.filter((c) => c[0] === "setTransform").length;
  const before = paints();
  canvas.fire("pointerdown", { pointerId: 1, pointerType: "mouse", button: 0, clientX: 300, clientY: 300 });
  canvas.fire("pointermove", { pointerId: 1, clientX: 100, clientY: 100 });
  draw(220);
  assert.equal(paints(), before + 1);
});

test("a pointer whose capture is lost no longer counts as a finger", () => {
  const { doc, element, label } = stage();
  const canvas = element(), frame = element();
  F.attachFarmControls(doc, canvas, frame, () => {}).set(true);
  label("Zoom into the nest").fire("click");
  const { camera } = F.farmOf(canvas);
  const zoom = camera.zoom;
  canvas.fire("pointerdown", { pointerId: 1, pointerType: "touch", button: 0, clientX: 50, clientY: 50 });
  canvas.fire("lostpointercapture", { pointerId: 1 });
  canvas.fire("pointerdown", { pointerId: 2, pointerType: "touch", button: 0, clientX: 200, clientY: 200 });
  canvas.fire("pointermove", { pointerId: 2, clientX: 240, clientY: 240 });
  assert.equal(camera.zoom, zoom, "one finger moves, it does not pinch");
});

// The panel on a fake page with a world that digs.
function panelWith(draw) {
  const s = stage();
  const panel = s.element();
  const view = createNestView({ panel, toggleBtn: null, storage: null, ...(draw && { draw }) });
  const stats = new Float32Array(20);
  stats.set([0, 10, 4, 3, 0, 200]);
  const world = {
    soilReads: 0, antReads: 0,
    readNest(colony, out) { this.soilReads++; out.set(slab()); return NEST_CELLS; },
    readNestAnts() { this.antReads++; return 0; },
  };
  const frame = { world, stats0: stats, stats1: stats, antsBuf: new Float32Array(0), antCount: 0, hasColony1: true, isDark: false, version: 1, selectedId: -1 };
  return { ...s, view, world, frame };
}

test("a colony that stands still is not read or drawn again, until something changes", () => {
  let draws = 0;
  const { view, world, frame, byClass } = panelWith(() => { draws++; });
  const at = (now, more) => view.update({ ...frame, ...more, now });
  at(1000);
  at(1016);
  for (let now = 1500; now < 3000; now += 16) at(now);
  const [d, r] = [draws, world.antReads];
  for (let now = 3000; now < 4000; now += 16) assert.equal(at(now), false);
  assert.deepEqual([draws, world.antReads], [d, r]);
  assert.equal(at(4000, { version: 2 }), true, "the world moved on");
  for (let now = 4016; now < 5000; now += 16) at(now, { version: 2 });
  assert.equal(at(5000, { version: 2, selectedId: 7 }), true, "selection");
  assert.equal(at(5016, { version: 2, selectedId: 7, isDark: true }), true, "theme");
  for (let now = 5032; now < 6000; now += 16) at(now, { version: 2, selectedId: 7, isDark: true });
  view.invalidate();
  assert.equal(at(6000, { version: 2, selectedId: 7, isDark: true }), true, "resize");
  for (let now = 6016; now < 7000; now += 16) at(now, { version: 2, selectedId: 7, isDark: true });
  const before = draws;
  byClass("nest-zoom").children[1].fire("click");
  assert.equal(draws, before + 1, "a zoom control");
});

test("after an engine fault the panel reads nothing more, and its controls are off", () => {
  const { view, world, frame, byClass } = panelWith(() => {});
  view.update({ ...frame, now: 1000 });
  view.halt();
  const reads = [world.soilReads, world.antReads];
  byClass("nest-zoom").children[1].fire("click");
  assert.equal(view.update({ ...frame, now: 9000, version: 5, force: true }), false);
  assert.deepEqual([world.soilReads, world.antReads], reads);
  assert.equal(byClass("nest-zoom").hidden, true);
});

test("the spoken description follows the colony at once", () => {
  const { view, frame, byClass } = panelWith(() => {});
  view.update({ ...frame, now: 1000 });
  assert.match(byClass("nest-canvas").getAttribute("aria-label"), /^Colony A nest/);
  byClass("col-b").fire("click");
  view.update({ ...frame, now: 1100 });
  assert.match(byClass("nest-canvas").getAttribute("aria-label"), /^Colony B nest/);
});

test("the starter shaft is named and not counted as dug", () => {
  assert.match(FARM_NOTE, /starter shaft/);
  assert.equal(formatFarmSize(measureNest(slab())), "Dug: 0 cells. With the starter shaft the nest is 3 wide and 5 deep.");
  const soil = slab();
  soil[(SURFACE + 5) * NEST_COLS + 96] = CELL.OPEN;
  assert.match(formatFarmSize(measureNest(soil)), /^Dug: 1 cell\./);
});

test("one button offers digging, and the note is true for the picture shown", () => {
  const asked = [];
  const s = stage();
  const panel = s.element();
  const view = createNestView({ panel, toggleBtn: null, storage: null, draw: () => {}, onDig: (on) => asked.push(on) });
  const stats = new Float32Array(20);
  const world = { digs: false, readNest(colony, out) { if (!this.digs) return 0; out.set(slab()); return NEST_CELLS; }, readNestAnts: () => 0 };
  const frame = { world, stats0: stats, stats1: stats, antsBuf: new Float32Array(0), antCount: 0, hasColony1: true, isDark: false };
  const button = () => s.byClass("nest-dig"), note = () => s.byClass("nest-note").textContent;
  view.update({ ...frame, now: 0, canDig: true, digging: false });
  assert.deepEqual([button().hidden, button().textContent, note()], [false, DIG_ON, OFFER_NOTE]);
  button().fire("click");
  world.digs = true;
  view.update({ ...frame, now: 1000, canDig: true, digging: true, force: true });
  assert.deepEqual([button().textContent, note()], [DIG_OFF, STARTING_NOTE]);
  button().fire("click");
  assert.deepEqual(asked, [true, false]);
  world.digs = false; // an Arena match or the stand-in
  view.update({ ...frame, now: 2000, canDig: false, digging: true, force: true });
  assert.deepEqual([button().hidden, note()], [true, NOTE]);
});

test("the rooms name the food, the brood of every stage, and the queen", () => {
  assert.deepEqual(F.roomLabels({ stored: 12.4, eggs: 3, larvae: 4, pupae: 5 }), ["Food 12", "Brood 12", "Queen"]);
});

test("the rooms take a strip below an upright frame and a column beside a wide one, and no cell is stretched", () => {
  for (const [w, h, upright] of [[420, 509, false], [714, 300, true], [348, 216, true]]) {
    const { slab: soil, rooms } = F.farmLayout(w, h);
    assert.equal(rooms.upright, upright);
    assert.equal(upright ? soil.w + rooms.w : soil.h + rooms.h, upright ? w : h);
    assert.ok(soil.w >= 200 && soil.h >= 180, `${w}x${h} leaves ${soil.w}x${soil.h} for the soil`);
  }
});

test("when the followed ant leaves the nest the picture stays and says so", () => {
  const { doc, element, label } = stage();
  const canvas = element(), frame = element();
  const controls = F.attachFarmControls(doc, canvas, frame, () => {});
  controls.set(true);
  const [line] = controls.lines;
  const { follow } = F.farmOf(canvas);
  const ants = new Float32Array([7, 96, 46, 4, 0]);
  const draw = (now, antCount) => F.drawFarm(canvas, size, { nest: farmNest({ now, ants, antCount, selectedId: 7, selectedHere: true }), index: 0, dark: false });
  draw(0, 1);
  label("Zoom into the nest").fire("click");
  label("Zoom into the nest").fire("click");
  draw(100, 1);
  assert.equal(F.farmOf(canvas).holds, true);
  const before = { ...F.farmOf(canvas).view };
  for (let now = 200; now < 2000; now += 100) draw(now, 0);
  assert.deepEqual(F.farmOf(canvas).view, before);
  assert.equal(line.textContent, "The ant is outside or deeper in the nest.");
  draw(2000, 1);
  assert.equal(line.textContent, "");
  // A drag lets go; a pinch in place does not.
  const drag = (id, from, to) => {
    canvas.fire("pointerdown", { pointerId: id, pointerType: "mouse", button: 0, clientX: from, clientY: from });
    canvas.fire("pointermove", { pointerId: id, clientX: to, clientY: to });
    canvas.fire("pointerup", { pointerId: id, clientX: to, clientY: to });
  };
  assert.equal(follow.wanted, true);
  drag(1, 100, 160);
  assert.equal(follow.wanted, false);
  follow.start(); // "Follow ant", the page's one button
  canvas.fire("keydown", { key: "ArrowLeft" });
  assert.equal(follow.wanted, true, "the pointer moved, the view did not");
  for (let i = 0; i < 3; i++) canvas.fire("keydown", { key: "ArrowLeft", shiftKey: true });
  assert.equal(follow.wanted, false, "the view came along");
});

test("the caption speaks of tunnels once there is one", () => {
  const { view, world, frame, byClass } = panelWith(() => {});
  view.update({ ...frame, now: 1000, canDig: true, digging: true });
  assert.equal(byClass("nest-note").textContent, STARTING_NOTE);
  const tunnel = slab();
  for (let y = 5; y < 30; y++) tunnel[(SURFACE + y) * NEST_COLS + 96] = CELL.OPEN;
  world.readNest = (colony, out) => (out.set(tunnel), NEST_CELLS);
  view.update({ ...frame, now: 2000, version: 2, canDig: true, digging: true });
  assert.equal(byClass("nest-note").textContent, FARM_NOTE);
});

test("the caption of a colony that died out speaks of no living ant or queen", () => {
  const { view, frame, byClass } = panelWith(() => {});
  const died = new Float32Array(20);
  died.set([900, 0, 0, 0, 0, 200]);
  const at = (now, stats0) => view.update({ ...frame, stats0, now, version: now, canDig: true, digging: true });
  at(1000, died);
  assert.equal(byClass("nest-note").textContent, GONE_NOTE);
  at(2000, new Float32Array(20));
  assert.equal(byClass("nest-note").textContent, STARTING_NOTE, "at tick 0 it has not started yet");
});

test("by keyboard, a pointer moves over the soil and Enter inspects the ant under it", () => {
  const { doc, element } = stage();
  const canvas = element(), frame = element();
  F.attachFarmControls(doc, canvas, frame, () => {}).set(true);
  const farm = F.farmOf(canvas);
  const picked = [];
  farm.onPick = (id) => picked.push(id);
  const ants = new Float32Array([7, 0, 0, 4, 0]);
  const draw = () => F.drawFarm(canvas, size, { nest: farmNest({ ants, antCount: 1 }), index: 0, dark: false });
  draw();
  // The ant stands in the middle of the picture, where the pointer first appears.
  [ants[1], ants[2]] = [Math.floor(farm.view.x + farm.view.w / 2), Math.floor(farm.view.y + farm.view.h / 2)];
  farm.motion.reset();
  draw();
  canvas.fire("keydown", { key: "Enter" });
  assert.deepEqual(picked, [7]);
  for (let i = 0; i < 4; i++) canvas.fire("keydown", { key: "ArrowRight", shiftKey: true });
  canvas.fire("keydown", { key: "Enter" });
  assert.deepEqual(picked, [7, -1], "nothing there");
});

test("switching the close view off takes its status line with it", () => {
  const { doc, element } = stage();
  const canvas = element(), frame = element();
  const controls = F.attachFarmControls(doc, canvas, frame, () => {});
  controls.set(true);
  F.drawFarm(canvas, size, { nest: farmNest({ selectedId: 7, selectedHere: true }), index: 0, dark: false });
  assert.notEqual(controls.lines[0].textContent, "");
  controls.set(false); // an Arena match, or a recording without digging
  assert.equal(controls.lines[0].textContent, "");
});

test("the button that reads Fit is named with that word", () => {
  const { doc, element, label } = stage();
  F.attachFarmControls(doc, element(), element(), () => {});
  assert.equal(label("Fit whole nest").textContent, "Fit");
});

// What only the page's source can show without a browser, as page-limits.test.mjs does.
const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");

test("the stand-in starts without digging, which it would refuse", () => {
  assert.match(app, /function createFreshWorld\(customStartAdults, dig = !loaded\.isStandin\)/);
});

test("a new world takes the old death message with it", () => {
  const fresh = app.slice(app.indexOf("function createFreshWorld"), app.indexOf("function readAllBuffers"));
  assert.match(fresh, /inspEmpty\.textContent = INSPECT_HINT;/);
});

test("a narrow page does not put the inspector over a view that follows", () => {
  // The nest draws the pressed ant first: only then does it know whether it holds it.
  assert.match(app, /updateNest\(true\);\n\s*if \(followZoom\(\) === 1 \|\| !sheetScreen\.matches\) showInspector\(\);/);
});

test("Stop following is hidden, not left dead, while the sheet makes the stage inert", () => {
  assert.match(app, /const stageInert = inerted\.length > 0;\n\s*const shown = state\.selectedAntId > 0 && zoom > 1 && !stageInert;/);
});

test("the zoom keys do nothing while the sheet is a dialog", () => {
  const ignore = app.indexOf('else if (inerted.length && ["+", "=", "-", "_", "0"].includes(ev.key)) return;');
  assert.ok(ignore > 0 && ignore < app.indexOf('else if (ev.key === "+" || ev.key === "=") zoomBy(1.5);'), "before the keys zoom");
});

test("a live ant on show takes an earlier death message with it", () => {
  const show = app.slice(app.indexOf("function updateInspectorUI"), app.indexOf("// --- Following the inspected ant"));
  assert.match(show, /inspEmpty\.classList\.add\("hidden"\);\n\s*inspEmpty\.textContent = INSPECT_HINT;/);
});

test("the keyboard's pointer goes when the nest picture loses focus", () => {
  const { doc, element } = stage();
  const canvas = element(), frame = element();
  let redraws = 0;
  F.attachFarmControls(doc, canvas, frame, () => { redraws++; }).set(true);
  F.drawFarm(canvas, size, { nest: farmNest(), index: 0, dark: false });
  canvas.fire("keydown", { key: "ArrowRight" });
  assert.equal(F.farmOf(canvas).cursor.shown, true);
  const before = redraws;
  canvas.fire("blur");
  assert.equal(F.farmOf(canvas).cursor.shown, false);
  assert.equal(redraws, before + 1, "and the picture is drawn again without it");
});

// Follows ant 7 in a new nest at 8x and returns the farm, with `draw(now, column, row, flags)`.
function followAt8x(reducedMotion) {
  const { doc, element, label } = stage();
  const canvas = element(), frame = element();
  F.attachFarmControls(doc, canvas, frame, () => {}).set(true);
  const ants = new Float32Array([7, 96, 47, 4, 0]);
  const draw = (now, column, row, flags = 0) => {
    ants.set([7, column, row, 4, flags]);
    F.drawFarm(canvas, size, { nest: farmNest({ now, ants, antCount: 1, selectedId: 7, reducedMotion }), index: 0, dark: false });
  };
  draw(0, 96, 47);
  for (let i = 0; i < 8; i++) label("Zoom into the nest").fire("click");
  draw(100, 96, 47);
  const farm = F.farmOf(canvas);
  // Where the ant is drawn, in the picture: 0 to 1 is inside it.
  const seen = () => {
    const k = 7;
    return [(farm.motion.x[k] - farm.view.x) / farm.view.w, (farm.motion.y[k] - farm.view.y) / farm.view.h];
  };
  return { farm, draw, seen };
}

for (const reducedMotion of [false, true]) {
  test(`an ant that walks past the dug part and the heaps stays in the picture${reducedMotion ? ", with reduced motion" : ""}`, () => {
    const { farm, draw, seen } = followAt8x(reducedMotion);
    for (let i = 1, column = 96; column <= 180; i++, column += 2) {
      draw(100 + i * 33, column, 43, 2); // on the surface, carrying its soil outward
      const [fx, fy] = seen();
      assert.ok(fx > 0 && fx < 1 && fy > 0 && fy < 1, `column ${column}: at ${fx.toFixed(2)}, ${fy.toFixed(2)}`);
    }
    assert.ok(farm.view.x + farm.view.w <= NEST_COLS + 2, "and the picture does not run off the slab");
  });
}

test("a fast ant is followed where it is drawn, not in the cell the engine has it", () => {
  const { draw, seen } = followAt8x(false);
  let now = 100;
  // Reads 30 ms apart but moves only every 100 ms: the drawing is between two cells at most reads.
  for (let row = 47, i = 0; i < 40; i++) {
    now += 30;
    if (i % 4 === 0) row += 3;
    draw(now, 96, row);
    const [, fy] = seen();
    assert.ok(fy > 0.2 && fy < 0.8, `read ${i}: at ${fy.toFixed(2)} of the height`);
  }
});
