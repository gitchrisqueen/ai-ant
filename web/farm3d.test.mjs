import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { loadEngine } from "../scenarios/host.mjs";
import { CELL, NEST_CELLS, NEST_COLS, SURFACE, farmOf, drawFarm, attachFarmControls, decideFarmDrag, holeX, holeY } from "./farm.js";
import { HAS_FOOD, NO_ROOM_TEXT, ON_HEAP, PILE } from "./nest-food.js";
import {
  DEFAULT_YAW,
  DEFAULT_PITCH,
  YAW_MIN,
  YAW_MAX,
  PITCH_MIN,
  PITCH_MAX,
  FIELD_W,
  FIELD_H,
  NOTE_3D,
  FALLBACK_NO_WEBGL,
  FALLBACK_LOST,
  FALLBACK_STANDIN,
  FALLBACK_NO_DIG,
  clampAngles,
  createFarm3DState,
  slabBoundingCorners,
  computeFarm3DView,
  projectPoint,
  unprojectToPlane,
  antInsideSlab,
  pickAnt3D,
  buildFoodSeeds,
  buildSoilField,
  buildHeapsMesh,
  createFarm3DRenderer,
} from "./farm3d.js";
import { createNestView, FOOD_STARTING_NOTE } from "./nest.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

function starterSlab() {
  const soil = new Uint8Array(NEST_CELLS);
  soil.fill(CELL.AIR, 0, SURFACE * NEST_COLS);
  for (let y = 0; y < 5; y++) for (let x = 95; x < 98; x++) soil[(SURFACE + y) * NEST_COLS + x] = CELL.OPEN;
  return soil;
}

function makeFakeStage({ webgl = null } = {}) {
  const made = [];
  const webglCalls = [];
  const context2d = (log) => new Proxy({}, {
    get: (_, name) => name === "createLinearGradient" ? () => ({ addColorStop() {} })
      : name === "createImageData" ? undefined
      : name === "measureText" ? (t) => ({ width: String(t).length * 7 })
      : (...args) => { log.push([name, ...args]); },
    set: () => true,
  });
  const element = (tag = "div") => {
    const listeners = new Map(), attrs = new Map(), calls = [];
    const node = {
      tagName: tag.toUpperCase(), children: [], textContent: "", className: "", hidden: false, disabled: false, width: 0, height: 0, style: {}, calls,
      classList: { toggle() {} },
      append(...nodes) { node.children.push(...nodes); },
      contains: () => false,
      addEventListener(type, fn) { listeners.set(type, [...(listeners.get(type) ?? []), fn]); },
      fire(type, ev = {}) { for (const fn of listeners.get(type) ?? []) fn({ preventDefault() {}, stopPropagation() {}, ...ev }); },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 500 }),
    };
    let ctx2d = null;
    node.getContext = (kind, opts) => {
      if (kind === "webgl2") {
        webglCalls.push({ node, opts });
        return typeof webgl === "function" ? webgl(node, opts) : webgl;
      }
      return (ctx2d ??= context2d(calls));
    };
    node.ownerDocument = doc;
    made.push(node);
    return node;
  };
  const doc = { createElement: element, hidden: false };
  const panel = element("section");
  return {
    doc, panel, made, webglCalls,
    byClass: (name) => made.find((n) => n.className.split(" ").includes(name)),
    allByClass: (name) => made.filter((n) => n.className.split(" ").includes(name)),
    byText: (text) => made.find((n) => n.textContent === text),
  };
}

test("turn and tilt angles are strictly clamped so the slab is never seen edge-on or from behind", () => {
  assert.ok(YAW_MIN > -Math.PI / 2 && YAW_MAX < Math.PI / 2);
  assert.ok(PITCH_MIN > -Math.PI / 2 && PITCH_MAX < Math.PI / 2);
  assert.deepEqual(clampAngles(-10, -10), { yaw: YAW_MIN, pitch: PITCH_MIN });
  assert.deepEqual(clampAngles(10, 10), { yaw: YAW_MAX, pitch: PITCH_MAX });
  assert.deepEqual(clampAngles(NaN, Infinity), { yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH });

  const s = createFarm3DState();
  assert.equal(s.isAtStart(), true);
  s.turn(-5, 5, false);
  assert.equal(s.targetYaw, YAW_MIN);
  assert.equal(s.targetPitch, PITCH_MAX);
  assert.equal(s.isAtStart(), false);
  assert.equal(s.step(16, false), true);
  assert.ok(s.yaw < DEFAULT_YAW && s.pitch > DEFAULT_PITCH);
  s.reset(true);
  assert.equal(s.yaw, DEFAULT_YAW);
  assert.equal(s.pitch, DEFAULT_PITCH);
  assert.equal(s.step(16, true), false);
  s.turn(0.25, -0.15, true);
  assert.ok(Math.abs(s.yaw - (DEFAULT_YAW + 0.25)) < 1e-6);
  assert.equal(s.step(16, true), false);
});

test("3D projection, plane unprojection, and exact 3D ant picking handle tunnel, food-carrying and heap ants", () => {
  const { doc } = makeFakeStage();
  const canvas = doc.createElement("canvas");
  const farm = farmOf(canvas);
  // Ant 42: plain in tunnel (0); Ant 77: carrying food in tunnel (HAS_FOOD=4); Ant 99: on heap (ON_HEAP=2)
  const ants = new Float32Array([
    42, 96, 46, 4, 0,
    77, 96, 48, 4, HAS_FOOD,
    99, 102, 43, 2, ON_HEAP,
  ]);
  drawFarm(canvas, { width: 400, height: 500, dpr: 1 }, {
    index: 0, dark: false, stored: 10, eggs: 1, larvae: 2, pupae: 1, atHome: 3,
    nest: { key: 1, soil: starterSlab(), soilVersion: 1, ants, antCount: 3, now: 100, reducedMotion: true, selectedId: -1 },
  });
  const angles = { yaw: -0.35, pitch: 0.28 };
  const v = computeFarm3DView(farm, farm.slab.w / farm.slab.h, angles);

  // Plain tunnel ant and food-carrying tunnel ant both sit at antTunnelZ (not antSurfaceZ)
  for (const [id, z] of [[42, v.antTunnelZ], [77, v.antTunnelZ], [99, v.antSurfaceZ]]) {
    const slot = id & 65535;
    const p = projectPoint(v.mvp, farm.motion.x[slot], -farm.motion.y[slot], z);
    assert.ok(p && p.fx > 0 && p.fx < 1 && p.fy > 0 && p.fy < 1);
    assert.equal(pickAnt3D(farm, v, farm.slab.w, farm.slab.h, p.fx, p.fy, 16), id, `pick ant ${id}`);
  }

  // Project a point on the front plane and unproject back to the front plane
  const fp = projectPoint(v.mvp, 96.5, -48.0, v.halfD);
  const back = unprojectToPlane(v, fp.fx, fp.fy, v.halfD);
  assert.ok(back && Math.abs(back.x - 96.5) < 1e-3 && Math.abs(back.y + 48.0) < 1e-3);
});

test("buildFoodSeeds packs each cell's 0..8 food loads in tunnel depth behind ants", () => {
  const { doc } = makeFakeStage();
  const canvas = doc.createElement("canvas");
  drawFarm(canvas, { width: 400, height: 500, dpr: 1 }, {
    index: 0, dark: false, stored: 200, eggs: 0, larvae: 0, pupae: 0, atHome: 0,
    nest: { key: 1, soil: starterSlab(), soilVersion: 1, ants: new Float32Array(0), antCount: 0, now: 100, reducedMotion: true, selectedId: -1 },
  });
  const v = computeFarm3DView(farmOf(canvas), 1, { yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH });
  assert.ok(v.seedZ < v.antTunnelZ && v.seedZ > v.halfD - v.tunnelDepth, "seeds sit behind tunnel ants and in front of the back wall");

  assert.equal(buildFoodSeeds(null, v.seedZ).count, 0);

  const food = new Uint8Array(NEST_CELLS);
  food[50 * NEST_COLS + 90] = 8;
  food[50 * NEST_COLS + 91] = 3;
  food[51 * NEST_COLS + 92] = 12; // capped at PILE.length (8)
  const built = buildFoodSeeds(food, v.seedZ);
  assert.equal(built.count, 8 + 3 + 8);
  assert.ok(Math.abs(built.data[0] - (holeX(90, 50) + PILE[0][0])) < 1e-4);
  assert.ok(Math.abs(built.data[1] - (-(holeY(90, 50) + PILE[0][1]))) < 1e-4);
  assert.ok(Math.abs(built.data[2] - v.seedZ) < 1e-4);
  assert.equal(built.data[7], 1, "marked as cell seed");

  // Buffer grows automatically past initial 1024-seed capacity
  const big = new Uint8Array(NEST_CELLS);
  for (let i = 0; i < 200; i++) big[(SURFACE + 6 + Math.floor(i / 180)) * NEST_COLS + (i % 180)] = 8;
  assert.equal(buildFoodSeeds(big, v.seedZ).count, 200 * 8);
});

test("buildSoilField carves tunnels from the engine soil grid and buildHeapsMesh builds 3D mounds", () => {
  const soil = starterSlab();
  const field = buildSoilField(soil);
  assert.equal(field.length, FIELD_W * FIELD_H);
  const scale = FIELD_W / NEST_COLS;
  const openIdx = (2 * scale + 2) * FIELD_W + (96 * scale + 2);
  assert.ok(field[openIdx] >= 250, `expected carved entrance near 255, got ${field[openIdx]}`);
  const solidIdx = (56 * scale + 2) * FIELD_W + (20 * scale + 2);
  assert.equal(field[solidIdx], 0);

  const heights = new Uint8Array(NEST_COLS);
  heights[90] = 3;
  heights[91] = 5;
  heights[92] = 2;
  const verts = buildHeapsMesh(heights, 80, 112, 4);
  assert.ok(verts.length > 0 && verts.length % 24 === 0, "valid triangle vertices");
});

test("antInsideSlab excludes ants past the slab's left/right edges and pickAnt3D ignores them", () => {
  const { doc } = makeFakeStage();
  const canvas = doc.createElement("canvas");
  const farm = farmOf(canvas);
  const vStub = { sx0: 85, sx1: 108, glassTop: 36, sy1: 58 };
  assert.equal(antInsideSlab(96, 46, vStub), true);
  assert.equal(antInsideSlab(85, 44, vStub), true);
  assert.equal(antInsideSlab(108, 58, vStub), true);
  assert.equal(antInsideSlab(84.99, 43, vStub), false, "past left edge");
  assert.equal(antInsideSlab(108.01, 43, vStub), false, "past right edge");
  assert.equal(antInsideSlab(96, 35.9, vStub), false, "above glass top");
  assert.equal(antInsideSlab(96, 58.1, vStub), false, "below slab floor");

  // Ant 55 walks on the surface past the left edge of the starter slab; ant 42 is inside.
  const ants = new Float32Array([42, 96, 46, 4, 0, 55, 60, 43, 6, ON_HEAP]);
  drawFarm(canvas, { width: 400, height: 500, dpr: 1 }, {
    index: 0, dark: false, stored: 10, eggs: 1, larvae: 1, pupae: 1, atHome: 2,
    nest: { key: 1, soil: starterSlab(), soilVersion: 1, ants, antCount: 2, now: 100, reducedMotion: true, selectedId: -1 },
  });
  const v = computeFarm3DView(farm, farm.slab.w / farm.slab.h, { yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH });
  const outSlot = 55 & 65535;
  assert.equal(antInsideSlab(farm.motion.x[outSlot], farm.motion.y[outSlot], v), false);
  const outP = projectPoint(v.mvp, farm.motion.x[outSlot], -farm.motion.y[outSlot], v.antSurfaceZ);
  if (outP) assert.equal(pickAnt3D(farm, v, farm.slab.w, farm.slab.h, outP.fx, outP.fy, 24), -1);
});

test("at Fit, all 8 corners stay inside at all extreme angles and span at least 85% of one side at default angle", () => {
  const shapes = [
    { name: "desktop", w: 416, h: 416 },
    { name: "desktop-upright", w: 420, h: 392 },
    { name: "phone", w: 244, h: 216 },
  ];
  const anglesList = [
    { name: "start", yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, isDefault: true },
    { name: "min-yaw min-pitch", yaw: YAW_MIN, pitch: PITCH_MIN },
    { name: "min-yaw max-pitch", yaw: YAW_MIN, pitch: PITCH_MAX },
    { name: "max-yaw min-pitch", yaw: YAW_MAX, pitch: PITCH_MIN },
    { name: "max-yaw max-pitch", yaw: YAW_MAX, pitch: PITCH_MAX },
  ];
  const soilGrown = starterSlab();
  for (let y = 44; y <= 95; y++) soilGrown[y * NEST_COLS + 96] = CELL.OPEN;
  for (let x = 68; x <= 124; x++) soilGrown[70 * NEST_COLS + x] = CELL.OPEN;
  for (let x = 80; x <= 90; x++) {
    for (let h = 1; h <= 12; h++) soilGrown[(SURFACE - h) * NEST_COLS + x] = CELL.LOOSE;
  }

  for (const { name: shapeName, w, h } of shapes) {
    for (const [nestName, soil] of [["starter", starterSlab()], ["grown", soilGrown]]) {
      const { doc } = makeFakeStage();
      const canvas = doc.createElement("canvas");
      drawFarm(canvas, { width: w + 110, height: h + 110, dpr: 1 }, {
        index: 0, dark: false, stored: 50, eggs: 2, larvae: 2, pupae: 2, atHome: 5,
        nest: { key: 1, soil, soilVersion: 1, ants: new Float32Array(0), antCount: 0, now: 100, reducedMotion: true, selectedId: -1 },
      });
      const farm = farmOf(canvas);
      const aspect = w / h;
      const heapHigh = Math.max(farm.size?.heapHigh ?? 0, farm.grown?.heapHigh ?? 0);
      for (const a of anglesList) {
        const v = computeFarm3DView(farm, aspect, a);
        const corners = slabBoundingCorners(v, heapHigh);
        let minFx = Infinity, maxFx = -Infinity, minFy = Infinity, maxFy = -Infinity;
        for (const [cx, cy, cz] of corners) {
          const p = projectPoint(v.mvp, cx, cy, cz);
          assert.ok(p, `${shapeName} ${nestName} ${a.name}: corner in front of camera`);
          assert.ok(p.fx >= 0.01 && p.fx <= 0.99, `${shapeName} ${nestName} ${a.name}: fx=${p.fx.toFixed(3)} out of [0.01,0.99]`);
          assert.ok(p.fy >= 0.01 && p.fy <= 0.99, `${shapeName} ${nestName} ${a.name}: fy=${p.fy.toFixed(3)} out of [0.01,0.99]`);
          if (p.fx < minFx) minFx = p.fx;
          if (p.fx > maxFx) maxFx = p.fx;
          if (p.fy < minFy) minFy = p.fy;
          if (p.fy > maxFy) maxFy = p.fy;
        }
        if (a.isDefault) {
          const fill = Math.max(maxFx - minFx, maxFy - minFy);
          assert.ok(fill >= 0.85, `${shapeName} ${nestName} default fill=${fill.toFixed(3)} < 0.85`);
        }
      }
    }
  }
});

test("nest panel header puts title and Close in row 1, colony and Flat/3D switches in row 2 in DOM order", () => {
  const s = makeFakeStage();
  createNestView({ panel: s.panel, toggleBtn: null, storage: null });
  const head = s.byClass("nest-head");
  assert.equal(head.children.length, 2);
  const [topRow, ctrlRow] = head.children;
  assert.equal(topRow.className, "nest-head-top");
  assert.deepEqual(topRow.children.map((n) => n.className), ["nest-title", "nest-close"]);
  assert.equal(ctrlRow.className, "nest-head-controls");
  assert.deepEqual(ctrlRow.children.map((n) => n.className), ["speed-group nest-switch", "speed-group nest-mode-switch"]);
});

test("in 3D mode only Reset is shown (Fit is hidden), while flat shows Fit and hides Reset", () => {
  const { doc, made } = makeFakeStage();
  const canvas = doc.createElement("canvas");
  const frame = doc.createElement("div");
  const farm = farmOf(canvas);
  let in3d = false, atStart = true, resets = 0;
  farm.is3d = () => in3d;
  farm.is3dAtStart = () => atStart;
  farm.reset3d = () => { resets++; atStart = true; };
  const ctrl = attachFarmControls(doc, canvas, frame, () => {});
  ctrl.set(true);
  const fitBtn = made.find((n) => n.textContent === "Fit");
  const resetBtn = made.find((n) => n.textContent === "Reset");
  assert.match(resetBtn.getAttribute("aria-label"), /^Reset/, "the spoken name starts with the word on the button");

  assert.equal(fitBtn.hidden, false);
  assert.equal(resetBtn.hidden, true);

  in3d = true;
  atStart = false;
  ctrl.sync();
  assert.equal(fitBtn.hidden, true, "Fit hidden in 3D");
  assert.equal(resetBtn.hidden, false, "Reset shown in 3D");
  assert.equal(resetBtn.disabled, false);

  resetBtn.fire("click");
  assert.equal(resets, 1);
  assert.equal(resetBtn.disabled, true);
});

test("decideFarmDrag chooses scroll, orbit, pan or wait from zoom, pointer type and start direction", () => {
  // Flat mode always pans
  assert.equal(decideFarmDrag({ in3d: false, zoom: 1, pointerType: "touch", dx: 20, dy: 0 }), "pan");
  assert.equal(decideFarmDrag({ in3d: false, zoom: 1, pointerType: "mouse" }), "pan");
  // 3D mouse behaves as before
  assert.equal(decideFarmDrag({ in3d: true, zoom: 1, pointerType: "mouse", button: 0 }), "orbit");
  assert.equal(decideFarmDrag({ in3d: true, zoom: 2, pointerType: "mouse", button: 0 }), "pan");
  assert.equal(decideFarmDrag({ in3d: true, zoom: 2, pointerType: "mouse", button: 2 }), "orbit");
  assert.equal(decideFarmDrag({ in3d: true, zoom: 2, pointerType: "mouse", button: 0, shiftKey: true }), "orbit");
  // 3D touch above zoom 1 pans
  assert.equal(decideFarmDrag({ in3d: true, zoom: 2, pointerType: "touch", dx: 0, dy: 20 }), "pan");
  // 3D touch at zoom 1: wait below threshold, vertical scrolls page, sideways orbits
  assert.equal(decideFarmDrag({ in3d: true, zoom: 1, pointerType: "touch", dx: 2, dy: 2 }), "wait");
  assert.equal(decideFarmDrag({ in3d: true, zoom: 1, pointerType: "touch", dx: 2, dy: 14 }), "scroll");
  assert.equal(decideFarmDrag({ in3d: true, zoom: 1, pointerType: "touch", dx: -3, dy: -12 }), "scroll");
  assert.equal(decideFarmDrag({ in3d: true, zoom: 1, pointerType: "touch", dx: 14, dy: 3 }), "orbit");
  assert.equal(decideFarmDrag({ in3d: true, zoom: 1, pointerType: "touch", dx: -10, dy: 10 }), "orbit");
});

test("3D touch uses pan-y at zoom 1: vertical swipe leaves slab alone, sideways drag turns then tilts", () => {
  const { doc, made } = makeFakeStage();
  const canvas = doc.createElement("canvas");
  const frame = doc.createElement("div");
  const farm = farmOf(canvas);
  const turns = [];
  farm.is3d = () => true;
  farm.is3dAtStart = () => true;
  farm.turn3d = (dyaw, dpitch) => turns.push([dyaw, dpitch]);
  const ctrl = attachFarmControls(doc, canvas, frame, () => {});
  ctrl.set(true);
  assert.equal(canvas.style.touchAction, "pan-y", "zoom 1 allows vertical page scroll");

  // Vertical touch swipe at zoom 1 does not turn or tilt the slab
  canvas.fire("pointerdown", { pointerId: 1, pointerType: "touch", button: 0, clientX: 100, clientY: 100 });
  canvas.fire("pointermove", { pointerId: 1, pointerType: "touch", clientX: 102, clientY: 120 });
  canvas.fire("pointermove", { pointerId: 1, pointerType: "touch", clientX: 104, clientY: 150 });
  canvas.fire("pointerup", { pointerId: 1, pointerType: "touch", clientX: 104, clientY: 150 });
  assert.equal(turns.length, 0, "vertical swipe scrolled page without turning slab");

  // Sideways touch drag at zoom 1 turns the slab, and moving vertically in the same drag tilts it
  canvas.fire("pointerdown", { pointerId: 2, pointerType: "touch", button: 0, clientX: 100, clientY: 100 });
  canvas.fire("pointermove", { pointerId: 2, pointerType: "touch", clientX: 120, clientY: 102 });
  canvas.fire("pointermove", { pointerId: 2, pointerType: "touch", clientX: 120, clientY: 130 });
  canvas.fire("pointerup", { pointerId: 2, pointerType: "touch", clientX: 120, clientY: 130 });
  assert.equal(turns.length, 2);
  assert.ok(turns[0][0] !== 0, "sideways movement turned slab");
  assert.ok(turns[1][1] !== 0, "vertical movement after locking sideways tilted slab");

  // Zooming in switches touch-action to none
  made.find((n) => n.textContent === "+").fire("click");
  assert.equal(canvas.style.touchAction, "none");
});

test("visitor text lines for 3D note and fallbacks are plain and at most 80 characters", () => {
  for (const line of [NOTE_3D, FALLBACK_NO_WEBGL, FALLBACK_LOST, FALLBACK_STANDIN, FALLBACK_NO_DIG]) {
    assert.ok(line.length > 10 && line.length <= 80, `line length ${line.length}: ${line}`);
    assert.doesNotMatch(line, /—/, "no em dashes");
  }
  assert.match(NOTE_3D, /illustration/i);
  assert.match(NOTE_3D, /tunnels/i);
});

test("createFarm3DRenderer refuses software WebGL renderers without a GPU", () => {
  let lostCalled = 0;
  let requestedOpts = null;
  const fakeCanvas = {
    getContext(kind, opts) {
      assert.equal(kind, "webgl2");
      requestedOpts = opts;
      return {
        RENDERER: 0x1F01,
        getExtension: (name) => name === "WEBGL_lose_context" ? { loseContext() { lostCalled++; } } : null,
        getParameter: () => "Google SwiftShader",
      };
    },
  };
  assert.equal(createFarm3DRenderer(fakeCanvas), null);
  assert.equal(requestedOpts.failIfMajorPerformanceCaveat, true);
  assert.equal(lostCalled, 1);
});

test("starts flat with zero WebGL setup, preserves food notes and rooms, and falls back with one-line reasons", () => {
  const s = makeFakeStage({ webgl: null });
  const view = createNestView({ panel: s.panel, toggleBtn: null, storage: null });
  const stats = new Float32Array(20);
  stats.set([0, 20, 2, 2, 2, 200]);
  const food = new Uint8Array(NEST_CELLS);
  food[50 * NEST_COLS + 90] = 8;
  const world = {
    digs: true,
    readNest(colony, out) { if (!this.digs) return 0; out.set(starterSlab()); return NEST_CELLS; },
    readNestFood(colony, out) { if (!this.digs) return 0; out.set(food); return NEST_CELLS; },
    readNestAnts: () => 0,
  };
  const baseFrame = { world, stats0: stats, stats1: stats, antsBuf: new Float32Array(0), antCount: 0, hasColony1: true, isDark: false, reducedMotion: true, version: 1 };

  view.update({ ...baseFrame, now: 1000, canDig: true, digging: true });
  const flatBtn = s.byText("Flat");
  const btn3d = s.byText("3D");
  const status = s.byClass("nest-mode-status");
  const note3d = s.byClass("nest-3d-note");
  const note = s.byClass("nest-note");
  const hungry = s.byClass("nest-hungry");
  assert.equal(flatBtn.getAttribute("aria-pressed"), "true", "Flat is default");
  assert.equal(btn3d.getAttribute("aria-pressed"), "false");
  assert.equal(note3d.hidden, true);
  assert.equal(note.textContent, FOOD_STARTING_NOTE);
  assert.equal(hungry.getAttribute("role"), "status");
  assert.equal(status.textContent, "");
  assert.equal(s.webglCalls.length, 0, "no WebGL2 context touched while flat is shown");
  assert.equal(s.byClass("nest-canvas-3d"), undefined, "no 3D canvas created while flat");

  // Drawn Brood, Queen and store number in flat view
  const mainCanvas = s.byClass("nest-canvas");
  const texts = mainCanvas.calls.filter((c) => c[0] === "fillText").map((c) => c[1]);
  assert.deepEqual(texts, ["Food 200", "Brood 6", "Queen"]);

  // Clicking 3D with no WebGL2 stays flat and says why
  btn3d.fire("click");
  assert.equal(flatBtn.getAttribute("aria-pressed"), "true");
  assert.equal(status.textContent, FALLBACK_NO_WEBGL);

  // Clicking 3D on the JavaScript stand-in says why
  view.update({ ...baseFrame, now: 1500, isStandin: true, canDig: false, digging: false, force: true });
  btn3d.fire("click");
  assert.equal(status.textContent, FALLBACK_STANDIN);

  // Clicking 3D when digging is off on the main engine says why
  world.digs = false;
  view.update({ ...baseFrame, now: 2000, isStandin: false, canDig: true, digging: false, force: true });
  btn3d.fire("click");
  assert.equal(status.textContent, FALLBACK_NO_DIG);

  // Switching back to Flat clears the status line
  flatBtn.fire("click");
  assert.equal(status.textContent, "");
});

test("in 3D mode, drawFarm still draws the same Food store number, Brood and Queen rooms as flat view", () => {
  const { doc } = makeFakeStage();
  const canvas = doc.createElement("canvas");
  const farm = farmOf(canvas);
  const food = new Uint8Array(NEST_CELLS);
  food[50 * NEST_COLS + 90] = 8;
  const colony = {
    index: 0, dark: false, stored: 200, eggs: 3, larvae: 4, pupae: 5, atHome: 10,
    nest: { key: 1, soil: starterSlab(), food, soilVersion: 1, ants: new Float32Array(0), antCount: 0, now: 100, reducedMotion: true, selectedId: -1 },
  };
  drawFarm(canvas, { width: 420, height: 500, dpr: 1 }, colony);
  const flatTexts = canvas.calls.filter((c) => c[0] === "fillText").map((c) => c[1]);
  canvas.calls.length = 0;
  let called3d = 0;
  farm.render3d = () => { called3d++; return { ok: true, moving: false }; };
  drawFarm(canvas, { width: 420, height: 500, dpr: 1 }, colony);
  const threeDTexts = canvas.calls.filter((c) => c[0] === "fillText").map((c) => c[1]);
  assert.equal(called3d, 1);
  assert.deepEqual(threeDTexts, flatTexts);
  assert.deepEqual(threeDTexts, ["Food 200", "Brood 12", "Queen"]);
});

test("stops drawing when the panel is closed or the document is hidden", () => {
  let draws = 0;
  const s = makeFakeStage();
  const view = createNestView({ panel: s.panel, toggleBtn: null, storage: null, draw: () => { draws++; } });
  const stats = new Float32Array(20);
  const world = { readNest: (_, out) => (out.set(starterSlab()), NEST_CELLS), readNestAnts: () => 0 };
  const frame = { world, stats0: stats, stats1: stats, antsBuf: new Float32Array(0), antCount: 0, hasColony1: true, isDark: false, version: 1 };

  assert.equal(view.update({ ...frame, now: 1000 }), true);
  assert.equal(draws, 1);
  s.doc.hidden = true;
  assert.equal(view.update({ ...frame, now: 2000, version: 2, force: true }), false);
  assert.equal(draws, 1, "does not draw while document is hidden");
  s.doc.hidden = false;
  view.toggle();
  assert.equal(view.update({ ...frame, now: 3000, version: 3, force: true }), false);
  assert.equal(draws, 1, "does not draw while panel is closed");
});

test("3D view never changes the simulation: identical world hash with keys 21, 31 and 32 on", async () => {
  const wasmPath = resolve(ROOT, "build", "ant.wasm");
  const engine = await loadEngine(readFileSync(wasmPath));

  function makeWorld() {
    const w = engine.create({ seed: 1155, width: 1024, height: 640, maxAnts: 5000, colonies: 2, brain0: 0, brain1: 1 });
    assert.ok(w, "world created");
    assert.equal(w.set(0, 21, 1), true, "digging enabled");
    assert.equal(w.set(0, 31, 1), true, "walking in and out enabled");
    assert.equal(w.set(0, 32, 1), true, "food places enabled");
    return w;
  }

  const wFlat = makeWorld();
  const w3d = makeWorld();
  try {
    const sFlat = makeFakeStage();
    const s3d = makeFakeStage();
    const cFlat = sFlat.doc.createElement("canvas");
    const c3d = s3d.doc.createElement("canvas");
    const ctrl3d = attachFarmControls(s3d.doc, c3d, s3d.panel, () => {});
    ctrl3d.set(true);

    const state3d = createFarm3DState();
    let soilBuilds = 0, lastDigVer = -1, lastSeedCount = 0;
    const field = new Uint8Array(FIELD_W * FIELD_H);
    const f3d = farmOf(c3d);
    f3d.is3d = () => true;
    f3d.is3dAtStart = () => state3d.isAtStart();
    f3d.turn3d = (dy, dp) => state3d.turn(dy, dp, false);
    f3d.reset3d = () => state3d.reset(false);
    f3d.render3d = (farm, col, slab, dpr, dt) => {
      state3d.step(dt, false);
      const digVer = farm.nest.digVersion ?? farm.nest.soilVersion;
      if (digVer !== lastDigVer) {
        lastDigVer = digVer;
        buildSoilField(farm.nest.soil, field);
        buildHeapsMesh(farm.heights, 0, NEST_COLS, 5);
        soilBuilds++;
      }
      const v = computeFarm3DView(farm, slab.w / slab.h, state3d);
      lastSeedCount = buildFoodSeeds(farm.nest.food, v.seedZ).count;
      pickAnt3D(farm, v, slab.w, slab.h, 0.5, 0.5, 16);
      return { ok: true, moving: false };
    };

    const soilA = new Uint8Array(NEST_CELLS), soilB = new Uint8Array(NEST_CELLS);
    const foodA = new Uint8Array(NEST_CELLS), foodB = new Uint8Array(NEST_CELLS);
    const antsA = new Float32Array(2000 * 5), antsB = new Float32Array(2000 * 5);
    const statsA = new Float32Array(20), statsB = new Float32Array(20);

    let verA = 0, verB = 0, digVerB = 0;
    for (let round = 0; round < 12; round++) {
      wFlat.step(50);
      w3d.step(50);
      wFlat.readStats(0, statsA);
      w3d.readStats(0, statsB);
      wFlat.readNest(0, soilA);
      w3d.readNest(0, soilB);
      wFlat.readNestFood(0, foodA);
      w3d.readNestFood(0, foodB);
      const nA = wFlat.readNestAnts(0, antsA);
      const nB = w3d.readNestAnts(0, antsB);
      verA++;
      verB++;
      if (round % 3 === 0) digVerB++;

      drawFarm(cFlat, { width: 420, height: 500, dpr: 1 }, {
        index: 0, dark: false, stored: statsA[5], eggs: statsA[2], larvae: statsA[3], pupae: statsA[4], atHome: nA,
        nest: { key: 1, soil: soilA, food: foodA, soilVersion: verA, ants: antsA, antCount: nA, now: round * 250, reducedMotion: false, selectedId: -1 },
      });

      if (round === 2) c3d.fire("keydown", { key: "d" });
      if (round === 4) c3d.fire("keydown", { key: "w" });
      if (round === 6) c3d.fire("keydown", { key: "+" });
      if (round === 9) c3d.fire("keydown", { key: "Home" });

      drawFarm(c3d, { width: 420, height: 500, dpr: 1 }, {
        index: 0, dark: false, stored: statsB[5], eggs: statsB[2], larvae: statsB[3], pupae: statsB[4], atHome: nB,
        nest: { key: 1, soil: soilB, food: foodB, soilVersion: verB, digVersion: digVerB, ants: antsB, antCount: nB, now: round * 250, reducedMotion: false, selectedId: -1 },
      });
    }

    assert.equal(soilBuilds, 4, "soil field rebuilt only when digVersion changed, not on food-only updates");
    assert.ok(lastSeedCount > 0, `expected 3D seeds from live food grid, got ${lastSeedCount}`);
    assert.equal(w3d.hash(), wFlat.hash(), "world hash is identical with 3D on or off");
  } finally {
    wFlat.free();
    w3d.free();
  }
});

test("createFarm3DRenderer runs full render with food seeds and falls back on context loss", () => {
  const listeners = new Map();
  let lost = false;
  let instancedCalls = [];
  const gl = new Proxy({
    RENDERER: 0x1F01, VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
    ARRAY_BUFFER: 5, STATIC_DRAW: 6, DYNAMIC_DRAW: 7, FLOAT: 8, TEXTURE0: 9, TEXTURE1: 10,
    TEXTURE_2D: 11, UNPACK_ALIGNMENT: 12, R8: 13, RED: 14, UNSIGNED_BYTE: 15,
    TEXTURE_MIN_FILTER: 16, TEXTURE_MAG_FILTER: 17, LINEAR: 18, TEXTURE_WRAP_S: 19,
    TEXTURE_WRAP_T: 20, CLAMP_TO_EDGE: 21, DEPTH_BUFFER_BIT: 22, DEPTH_TEST: 23,
    BLEND: 24, LEQUAL: 25, SRC_ALPHA: 26, ONE_MINUS_SRC_ALPHA: 27, TRIANGLES: 28,
    isContextLost: () => lost,
    getExtension: () => null,
    getParameter: () => "Apple M2",
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    createShader: () => ({}),
    createProgram: () => ({}),
    createBuffer: () => ({}),
    createVertexArray: () => ({}),
    createTexture: () => ({}),
    getUniformLocation: (_, name) => name,
    drawArraysInstanced: (_, first, count, instances) => instancedCalls.push({ first, count, instances }),
  }, {
    get(target, prop) { return prop in target ? target[prop] : () => {}; },
  });

  const s = makeFakeStage({ webgl: (node) => {
    node.fireLost = () => { lost = true; node.fire("webglcontextlost"); };
    node.fireRestored = () => { lost = false; node.fire("webglcontextrestored"); };
    return gl;
  } });
  const view = createNestView({ panel: s.panel, toggleBtn: null, storage: null });
  const stats = new Float32Array(20);
  stats.set([0, 20, 2, 2, 2, 200]);
  const food = new Uint8Array(NEST_CELLS);
  food[50 * NEST_COLS + 90] = 5;
  // Include a third ant past the left slab edge (x=40) to verify it is excluded from instanced draw.
  const ants = new Float32Array([42, 96, 46, 4, HAS_FOOD, 99, 97, 46, 2, 1, 105, 40, 43, 6, ON_HEAP]);
  const world = {
    readNest: (_, out) => (out.set(starterSlab()), NEST_CELLS),
    readNestFood: (_, out) => (out.set(food), NEST_CELLS),
    readNestAnts: (_, out) => (out.set(ants), 3),
  };
  const frame = { world, stats0: stats, stats1: stats, antsBuf: new Float32Array(0), antCount: 0, hasColony1: true, isDark: false, reducedMotion: true, version: 1, canDig: true, digging: true };

  view.update({ ...frame, now: 1000 });
  s.byText("3D").fire("click");
  assert.equal(s.byText("3D").getAttribute("aria-pressed"), "true");
  assert.equal(s.byClass("nest-3d-note").hidden, false);
  // Seeds (5 instances, 6 verts), ant shadows (2 instances, 6 verts), ants+jaw seeds+grains (2 instances, 18 verts)
  assert.deepEqual(instancedCalls, [
    { first: 0, count: 6, instances: 5 },
    { first: 0, count: 6, instances: 2 },
    { first: 0, count: 18, instances: 2 },
  ]);

  const c3d = s.byClass("nest-canvas-3d");
  c3d.fireLost();
  assert.equal(s.byText("Flat").getAttribute("aria-pressed"), "true");
  assert.equal(s.byClass("nest-mode-status").textContent, FALLBACK_LOST);
  assert.equal(s.byClass("nest-3d-note").hidden, true);

  c3d.fireRestored();
  assert.equal(s.byClass("nest-mode-status").textContent, "");
  s.byText("3D").fire("click");
  assert.equal(s.byText("3D").getAttribute("aria-pressed"), "true");
  assert.ok(listeners);
});

test("no-room food warning stays defined for both views", () => {
  assert.equal(NO_ROOM_TEXT, "No room for food. The ants must dig.");
});
