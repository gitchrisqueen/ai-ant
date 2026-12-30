import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { loadEngine } from "../scenarios/host.mjs";
import { CELL, NEST_CELLS, NEST_COLS, SURFACE, farmOf, drawFarm, attachFarmControls } from "./farm.js";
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
  pickAnt3D,
  buildSoilField,
  buildHeapsMesh,
} from "./farm3d.js";
import { createNestView } from "./nest.js";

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
  const context2d = () => new Proxy({}, {
    get: (_, name) => name === "createLinearGradient" ? () => ({ addColorStop() {} })
      : name === "createImageData" ? undefined : () => {},
    set: () => true,
  });
  const element = () => {
    const listeners = new Map(), attrs = new Map();
    const node = {
      children: [], textContent: "", className: "", hidden: false, disabled: false, width: 0, height: 0, style: {},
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
    node.getContext = (kind) => {
      if (kind === "webgl2") return typeof webgl === "function" ? webgl(node) : webgl;
      return (ctx2d ??= context2d());
    };
    node.ownerDocument = doc;
    made.push(node);
    return node;
  };
  const doc = { createElement: element, hidden: false };
  const panel = element();
  return {
    doc, panel, made,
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
  // Smooth easing advances without reduced motion
  assert.equal(s.step(16, false), true);
  assert.ok(s.yaw < DEFAULT_YAW && s.pitch > DEFAULT_PITCH);
  // With reduced motion, turn and reset snap immediately with zero easing
  s.reset(true);
  assert.equal(s.yaw, DEFAULT_YAW);
  assert.equal(s.pitch, DEFAULT_PITCH);
  assert.equal(s.step(16, true), false);
  s.turn(0.25, -0.15, true);
  assert.ok(Math.abs(s.yaw - (DEFAULT_YAW + 0.25)) < 1e-6);
  assert.equal(s.step(16, true), false);
});

test("3D projection, plane unprojection, and exact 3D ant picking round-trip", () => {
  const { doc, panel } = makeFakeStage();
  const canvas = doc.createElement("canvas");
  const farm = farmOf(canvas);
  const ants = new Float32Array([42, 96, 46, 4, 0, 99, 102, 43, 2, 2]);
  drawFarm(canvas, { width: 400, height: 500, dpr: 1 }, {
    index: 0, dark: false, stored: 10, eggs: 1, larvae: 2, pupae: 1, atHome: 2,
    nest: { key: 1, soil: starterSlab(), soilVersion: 1, ants, antCount: 2, now: 100, reducedMotion: true, selectedId: -1 },
  });
  const angles = { yaw: -0.35, pitch: 0.28 };
  const v = computeFarm3DView(farm, farm.slab.w / farm.slab.h, angles);

  // Project ant 42 (in tunnel) and verify pickAnt3D selects it at its exact projected screen position
  const slot = 42 & 65535;
  const p = projectPoint(v.mvp, farm.motion.x[slot], -farm.motion.y[slot], v.antTunnelZ);
  assert.ok(p && p.fx > 0 && p.fx < 1 && p.fy > 0 && p.fy < 1);
  assert.equal(pickAnt3D(farm, v, farm.slab.w, farm.slab.h, p.fx, p.fy, 16), 42);

  // Project a point on the front plane and unproject back to the front plane
  const fp = projectPoint(v.mvp, 96.5, -48.0, v.halfD);
  const back = unprojectToPlane(v.invMvp, fp.fx, fp.fy, v.halfD);
  assert.ok(back && Math.abs(back.x - 96.5) < 1e-3 && Math.abs(back.y + 48.0) < 1e-3);
  assert.ok(panel);
});

test("buildSoilField carves tunnels from the engine soil grid and buildHeapsMesh builds 3D mounds", () => {
  const soil = starterSlab();
  const field = buildSoilField(soil);
  assert.equal(field.length, FIELD_W * FIELD_H);
  // Entrance shaft at col 96, row 46 -> row offset 2 -> fully carved (~255)
  const scale = FIELD_W / NEST_COLS;
  const openIdx = (2 * scale + 2) * FIELD_W + (96 * scale + 2);
  assert.ok(field[openIdx] >= 250, `expected carved entrance near 255, got ${field[openIdx]}`);
  // Far solid soil at col 20, row 100 -> untouched (0)
  const solidIdx = (56 * scale + 2) * FIELD_W + (20 * scale + 2);
  assert.equal(field[solidIdx], 0);

  const heights = new Uint8Array(NEST_COLS);
  heights[90] = 3;
  heights[91] = 5;
  heights[92] = 2;
  const verts = buildHeapsMesh(heights, 80, 112, 4);
  assert.ok(verts.length > 0 && verts.length % 24 === 0, "valid triangle vertices");
});

test("at Fit, all 8 corners of the slab with heaps stay inside the picture at all four extreme angles, on desktop and phone", () => {
  const shapes = [
    { name: "desktop", w: 416, h: 416 },
    { name: "phone", w: 244, h: 216 },
  ];
  const anglesList = [
    { name: "start", yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH },
    { name: "min-yaw min-pitch", yaw: YAW_MIN, pitch: PITCH_MIN },
    { name: "min-yaw max-pitch", yaw: YAW_MIN, pitch: PITCH_MAX },
    { name: "max-yaw min-pitch", yaw: YAW_MAX, pitch: PITCH_MIN },
    { name: "max-yaw max-pitch", yaw: YAW_MAX, pitch: PITCH_MAX },
  ];
  // Check both a starter nest and a large dug nest with tall loose-soil heaps.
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
        const v = computeFarm3DView(farm, aspect, a, h);
        const corners = slabBoundingCorners(v, heapHigh);
        const minTop = (44 / h) - 0.01; // clear of the top button strip (-, +, Fit, Reset)
        for (const [cx, cy, cz] of corners) {
          const p = projectPoint(v.mvp, cx, cy, cz);
          assert.ok(p, `${shapeName} ${nestName} ${a.name}: corner in front of camera`);
          assert.ok(p.fx >= 0.01 && p.fx <= 0.99, `${shapeName} ${nestName} ${a.name}: fx=${p.fx.toFixed(3)} out of [0.01,0.99]`);
          assert.ok(p.fy >= minTop && p.fy <= 0.99, `${shapeName} ${nestName} ${a.name}: fy=${p.fy.toFixed(3)} outside [${minTop.toFixed(3)},0.99]`);
        }
      }
    }
  }
});

test("visitor text lines for 3D note and fallbacks are plain and at most 80 characters", () => {
  for (const line of [NOTE_3D, FALLBACK_NO_WEBGL, FALLBACK_LOST, FALLBACK_STANDIN, FALLBACK_NO_DIG]) {
    assert.ok(line.length > 10 && line.length <= 80, `line length ${line.length}: ${line}`);
  }
  assert.match(NOTE_3D, /illustration/i);
  assert.match(NOTE_3D, /tunnels/i);
});

test("starts flat by default (including reduced motion) and falls back cleanly with one-line reasons", () => {
  const s = makeFakeStage({ webgl: null });
  const view = createNestView({ panel: s.panel, toggleBtn: null, storage: null });
  const stats = new Float32Array(20);
  stats.set([0, 20, 2, 2, 2, 100]);
  const world = {
    digs: true,
    readNest(colony, out) { if (!this.digs) return 0; out.set(starterSlab()); return NEST_CELLS; },
    readNestAnts: () => 0,
  };
  const baseFrame = { world, stats0: stats, stats1: stats, antsBuf: new Float32Array(0), antCount: 0, hasColony1: true, isDark: false, reducedMotion: true, version: 1 };

  view.update({ ...baseFrame, now: 1000, canDig: true, digging: true });
  const flatBtn = s.byText("Flat");
  const btn3d = s.byText("3D");
  const status = s.byClass("nest-mode-status");
  const note3d = s.byClass("nest-3d-note");
  assert.equal(flatBtn.getAttribute("aria-pressed"), "true", "Flat is default");
  assert.equal(btn3d.getAttribute("aria-pressed"), "false");
  assert.equal(note3d.hidden, true);
  assert.equal(status.textContent, "");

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
  view.toggle(); // close panel
  assert.equal(view.update({ ...frame, now: 3000, version: 3, force: true }), false);
  assert.equal(draws, 1, "does not draw while panel is closed");
});

test("3D view never changes the simulation: identical world hash after the same steps with 3D on or off", async () => {
  const wasmPath = resolve(ROOT, "build", "ant.wasm");
  const engine = await loadEngine(readFileSync(wasmPath));

  function makeWorld() {
    const w = engine.create({ seed: 1155, width: 1024, height: 640, maxAnts: 5000, colonies: 2, brain0: 0, brain1: 1 });
    assert.ok(w, "world created");
    assert.equal(w.set(0, 21, 1), true, "digging enabled before step 0");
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

    // Wire a working 3D render hook onto c3d to exercise full 3D math, soil rebuilds, turning, tilting & picking
    const state3d = createFarm3DState();
    let soilBuilds = 0;
    let lastSoilVer = -1;
    const field = new Uint8Array(FIELD_W * FIELD_H);
    const f3d = farmOf(c3d);
    f3d.is3d = () => true;
    f3d.is3dAtStart = () => state3d.isAtStart();
    f3d.turn3d = (dy, dp) => state3d.turn(dy, dp, false);
    f3d.reset3d = () => state3d.reset(false);
    f3d.render3d = (farm, col, slab, dpr, dt) => {
      state3d.step(dt, false);
      if (farm.nest.soilVersion !== lastSoilVer) {
        lastSoilVer = farm.nest.soilVersion;
        buildSoilField(farm.nest.soil, field);
        buildHeapsMesh(farm.heights, 0, NEST_COLS, 5);
        soilBuilds++;
      }
      const v = computeFarm3DView(farm, slab.w / slab.h, state3d);
      pickAnt3D(farm, v, slab.w, slab.h, 0.5, 0.5, 16);
      return { ok: true, moving: false };
    };

    const soilA = new Uint8Array(NEST_CELLS);
    const soilB = new Uint8Array(NEST_CELLS);
    const antsA = new Float32Array(2000 * 5);
    const antsB = new Float32Array(2000 * 5);
    const statsA = new Float32Array(20);
    const statsB = new Float32Array(20);

    let verA = 0, verB = 0;
    for (let round = 0; round < 12; round++) {
      wFlat.step(50);
      w3d.step(50);
      wFlat.readStats(0, statsA);
      w3d.readStats(0, statsB);
      wFlat.readNest(0, soilA);
      w3d.readNest(0, soilB);
      const nA = wFlat.readNestAnts(0, antsA);
      const nB = w3d.readNestAnts(0, antsB);
      if (round % 3 === 0) { verA++; verB++; }

      drawFarm(cFlat, { width: 420, height: 500, dpr: 1 }, {
        index: 0, dark: false, stored: statsA[5], eggs: statsA[2], larvae: statsA[3], pupae: statsA[4], atHome: nA,
        nest: { key: 1, soil: soilA, soilVersion: verA, ants: antsA, antCount: nA, now: round * 250, reducedMotion: false, selectedId: -1 },
      });

      // Turn, tilt, zoom and reset the 3D view during the run
      if (round === 2) c3d.fire("keydown", { key: "d" });
      if (round === 4) c3d.fire("keydown", { key: "w" });
      if (round === 6) c3d.fire("keydown", { key: "+" });
      if (round === 9) c3d.fire("keydown", { key: "Home" });

      drawFarm(c3d, { width: 420, height: 500, dpr: 1 }, {
        index: 0, dark: false, stored: statsB[5], eggs: statsB[2], larvae: statsB[3], pupae: statsB[4], atHome: nB,
        nest: { key: 1, soil: soilB, soilVersion: verB, ants: antsB, antCount: nB, now: round * 250, reducedMotion: false, selectedId: -1 },
      });
    }

    assert.equal(soilBuilds, 4, "soil field rebuilt only when soilVersion changed");
    assert.equal(w3d.hash(), wFlat.hash(), "world hash is identical with 3D on or off");
  } finally {
    wFlat.free();
    w3d.free();
  }
});
