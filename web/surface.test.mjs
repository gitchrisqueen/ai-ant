// Unit tests for the nest reach circle, inside-ant hiding, and the nest view's surface strip (issue 233).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  BACK_LIFT,
  DEFAULT_NEST_RADIUS,
  ENTRANCE_CELL,
  HALF_WIDTH,
  NEST_COLS,
  STRIP_DEPTH,
  SURFACE_ROW,
  WORLD_PER_CELL,
  collectSurface,
  findNestPosition,
  isAntInside,
  markInside,
  placeOnStrip,
  readNestReaches,
  stepNestReaches,
  surfaceRainSpan,
} from "./surface.js";
import { drawSurfaceFlat, drawSurface3D } from "./surface-draw.js";
import { createMotion, PACKED } from "./motion.js";
import {
  createNestView,
  FARM_NOTE,
  FOOD_NOTE,
  FOOD_STARTING_NOTE,
  STARTING_NOTE,
} from "./nest.js";
import { GLOSSARY } from "./glossary.js";
import { CATERPILLAR_COLONY } from "./caterpillar.js";

test("isAntInside hides state 2 ants unless a beetle called them out onto the field", () => {
  assert.equal(isAntInside(0, 0), false, "searching is outside");
  assert.equal(isAntInside(1, 0), false, "carrying is outside");
  assert.equal(isAntInside(3, 0), false, "moving with founding queen is outside");
  assert.equal(isAntInside(2, 0), true, "calm state 2 is inside");
  assert.equal(isAntInside(2, 8), true, "injured ant healing in nest is inside");
  assert.equal(isAntInside(2, 1), false, "state 2 coming for beetle is outside");
  assert.equal(isAntInside(2, 2), false, "state 2 biting beetle is outside");
  assert.equal(isAntInside(2, 9), false, "injured bit + mood 1 is outside");
  assert.equal(isAntInside(2, 10), false, "injured bit + mood 2 is outside");
});

test("readNestReaches reads world.nestReach, never shrinks below NEST_RADIUS, and falls back cleanly", () => {
  const things = new Float32Array([
    3, 256, 320, 24, 0,
    3, 768, 320, 24, 1,
  ]);
  const out = new Float32Array(8);
  readNestReaches({}, things, 2, out);
  assert.equal(out[0], 24);
  assert.equal(out[1], 24);
  assert.equal(out[2], 0);

  const world = { nestReach: (c) => (c === 0 ? 110 : c === 1 ? 12 : 0) };
  readNestReaches(world, things, 2, out);
  assert.equal(out[0], 110, "grows with tunnel reach");
  assert.equal(out[1], DEFAULT_NEST_RADIUS, "never smaller than today's NEST_RADIUS");
  assert.equal(out[2], 0, "empty slot stays 0");
});

test("stepNestReaches eases softly normally and jumps at once with reduced motion", () => {
  const targets = new Float32Array([150, 60, 0, 0, 0, 0, 0, 0]);
  const drawn = new Float32Array([24, 24, 0, 0, 0, 0, 0, 0]);
  const moving = stepNestReaches(drawn, targets, 16, false);
  assert.equal(moving, true);
  assert.ok(drawn[0] > 24 && drawn[0] < 45, `soft step, got ${drawn[0]}`);
  assert.ok(drawn[1] > 24 && drawn[1] < 35, `soft step, got ${drawn[1]}`);

  const snapMoving = stepNestReaches(drawn, targets, 16, true);
  assert.equal(snapMoving, false);
  assert.equal(drawn[0], 150);
  assert.equal(drawn[1], 60);
});

test("placeOnStrip maps 2 world units per cell, shrinks and lifts farther back, never below ground", () => {
  assert.equal(WORLD_PER_CELL, 2);
  assert.equal(HALF_WIDTH, 192);
  const center = placeOnStrip(0, 0);
  const right = placeOnStrip(20, 0);
  const left = placeOnStrip(-40, 0);
  const back = placeOnStrip(0, -STRIP_DEPTH);
  const front = placeOnStrip(0, STRIP_DEPTH);

  assert.equal(center.cellX, ENTRANCE_CELL);
  assert.equal(right.cellX, ENTRANCE_CELL + 10);
  assert.equal(left.cellX, ENTRANCE_CELL - 20);
  assert.ok(back.scale < center.scale && center.scale < front.scale, "farther back is smaller");
  assert.ok(back.groundY < center.groundY && center.groundY < front.groundY, "farther back is higher");
  assert.equal(front.groundY, SURFACE_ROW, "front edge sits right on SURFACE_ROW");
  assert.ok(back.groundY >= SURFACE_ROW - BACK_LIFT - 1e-6, "back sits on the ground strip, never floating");
});

test("collectSurface places ants, heaps, walls, spider, beetle, caterpillars and rain within 1 cell", () => {
  const nestPos = { x: 300, y: 320, radius: 24 };
  const things = new Float32Array([
    3, 300, 320, 24, 0, // the nest itself (not a surface item)
    1, 340, 300, 100, -1, // food heap: +40 world -> +20 cells right, behind (-20)
    1, 310, 320, 50, CATERPILLAR_COLONY, // dead caterpillar part: ignored here
    2, 240, 350, 24, -1, // wall: -60 world -> -30 cells left, in front (+30)
    2, 900, 320, 20, -1, // far outside strip
  ]);
  const ants = new Float32Array([
    // Outside searching ant at +10 world (+5 cells)
    310, 320, 0, 0, 0, 0.2, 0.8, 1,
    // Outside carrying ant of colony B at -16 world (-8 cells), facing left
    284, 335, Math.PI, 1, 1, 0.3, 0.9, 2,
    // Inside resting ant: MUST NOT appear on surface
    302, 322, 0, 2, 0, 0.1, 0.9, 3,
    // Resting ant called out by a beetle (mood 2): MUST appear on surface
    318, 325, 0, 2, 0, 0.4, 0.8, 4,
    // Ant too far back (dy = -90 > 60): excluded
    300, 230, 0, 0, 0, 0.2, 0.8, 5,
  ]);
  const moods = new Uint8Array([0, 0, 0, 2, 0]);
  const spiders = {
    count: 1,
    records: new Float32Array([1, 360, 290, Math.PI, 0.8, 1, 0, 0]),
    walked: new Float32Array([3.2]),
  };
  const fights = {
    count: 1,
    records: new Float32Array([2, 290, 325, 0, 0.9, 0, 2, 0]),
    moods,
    moodCount: 5,
  };
  const caterpillars = {
    bodies: [
      { id: 10, alive: true, parts: [{ index: 0, x: 380, y: 310, radius: 6, food: 0, life: 1 }] },
      { id: 11, alive: false, parts: [{ index: 0, x: 260, y: 330, radius: 6, food: 12, life: 0 }] },
    ],
    walked: new Map([[10, 5]]),
    peakFood: (id, index) => (id === 11 && index === 0 ? 20 : 0),
  };
  const rain = { rows: 1, data: new Float32Array([320, 320, 80, 0.5]) };

  const out = collectSurface({
    nestPos,
    things,
    thingCount: 5,
    thingKinds: new Uint8Array([0, 2, 0, 0, 0]),
    ants,
    antCount: 5,
    antKinds: new Uint8Array([0, 2, 0, 0, 0]),
    spiders,
    fights,
    caterpillars,
    rain,
  });

  const byKind = (k) => out.items.filter((it) => it.kind === k);
  assert.equal(byKind("food").length, 1, "includes normal heap, skips dead caterpillar part");
  assert.equal(byKind("food")[0].cellX, ENTRANCE_CELL + 20);
  assert.equal(byKind("food")[0].secondFood, true);
  assert.equal(byKind("wall").length, 1, "includes nearby wall, skips far wall");
  assert.equal(byKind("wall")[0].cellX, ENTRANCE_CELL - 30);
  assert.equal(byKind("spider").length, 1);
  assert.equal(byKind("spider")[0].cellX, ENTRANCE_CELL + 30);
  assert.equal(byKind("beetle").length, 1);
  assert.equal(byKind("beetle")[0].cellX, ENTRANCE_CELL - 5);
  assert.equal(byKind("caterpillar").length, 2, "includes alive and dead caterpillars");
  const dead = byKind("caterpillar").find((c) => !c.alive);
  assert.equal(dead.parts[0].peak, 20, "a dead part shrinks from its fullest food, as on the field");
  assert.equal(byKind("ant").length, 3, "excludes inside ant #3 and far ant #5, includes beetle-called #4");
  assert.deepEqual(byKind("ant").map((a) => a.id).sort((a, b) => a - b), [1, 2, 4]);
  const carrier = byKind("ant").find((a) => a.id === 2);
  assert.equal(carrier.carrying, true);
  assert.equal(carrier.secondFood, true);
  assert.equal(carrier.facing, -1);

  // Back-to-front ordering: depth is non-increasing.
  for (let i = 1; i < out.items.length; i++) {
    assert.ok(out.items[i - 1].depth >= out.items[i].depth, "items sorted back-to-front");
  }
  assert.ok(out.rain, "rain patch over the strip is included");
  assert.ok(out.rain.x0 >= 0 && out.rain.x1 <= NEST_COLS && out.rain.x1 > out.rain.x0);
  assert.equal(surfaceRainSpan({ rows: 1, data: new Float32Array([900, 320, 40, 0.5]) }, 300, 320), null);
});

test("motion hides inside ants when resting=false, keeps beetle-called ants, and emerges at the opening", () => {
  const motion = createMotion();
  const things = new Float32Array([3, 200, 300, 24, 0]);
  const view = { x: 0, y: 0, w: 1024, h: 640 };
  const out = new Float32Array(3 * PACKED);

  // Tick 1: ant 1 inside (strolling at 214, 312), ant 2 state 2 called by beetle (mood 2).
  const tick1 = new Float32Array([
    214, 312, 0, 2, 0, 0, 1, 1,
    220, 305, 0, 2, 0, 0, 1, 2,
  ]);
  const moods = new Uint8Array([0, 2]);
  const hidden = new Uint8Array(2);
  markInside(tick1, 2, things, 1, moods, 2, hidden);
  motion.update(tick1, 2, 1, 0, 12, hidden, things, 1);
  const n1 = motion.pack(tick1, 2, view, 0, -1, false, out, null, hidden);
  assert.equal(n1, 1, "only the beetle-called ant is packed");
  assert.equal(out[2], 220);
  assert.equal((out[7] >> 1) & 3, 0, "beetle-called ant packs with walking state 0");

  // Tick 2: ant 1 leaves the nest (state 0 at 208, 304) -> old position starts at opening (200, 300).
  const tick2 = new Float32Array([
    208, 304, 0.4, 0, 0, 0, 1, 1,
    221, 305, 0, 2, 0, 0, 1, 2,
  ]);
  markInside(tick2, 2, things, 1, moods, 2, hidden);
  motion.update(tick2, 2, 2, 0, 12, hidden, things, 1);
  const n2 = motion.pack(tick2, 2, view, 0, -1, false, out, null, hidden);
  assert.equal(n2, 2);
  assert.deepEqual([out[0], out[1], out[2], out[3]], [200, 300, 208, 304], "emerges from nest opening");
});

test("a resting ant that a beetle left outside its nest is drawn", () => {
  const things = new Float32Array([3, 200, 300, 24, 1]);
  const ants = new Float32Array([
    210, 300, 0, 2, 1, 0, 1, 1, // resting at the nest
    260, 300, 0, 2, 1, 0, 1, 2, // state 2, calm again, 60 units out
    224, 300, 0, 2, 1, 0, 1, 3, // arrived at the edge of the nest
    260, 300, 0, 0, 1, 0, 1, 4, // searching
  ]);
  assert.deepEqual([...markInside(ants, 4, things, 1, null, 0, new Uint8Array(4))], [1, 0, 1, 0]);
});

test("findNestPosition finds a colony's nest and returns null when absent", () => {
  const things = new Float32Array([3, 120, 240, 24, 0, 3, 640, 400, 24, 3]);
  assert.deepEqual(findNestPosition(things, 2, 3), { x: 640, y: 400, radius: 24 });
  assert.equal(findNestPosition(things, 2, 1), null);
});

test("closed nest view reads nothing and draws nothing for the surface", () => {
  const el = () => ({
    hidden: false, textContent: "", className: "", style: {},
    classList: { toggle() {}, contains: () => false },
    setAttribute() {}, addEventListener() {}, append() {}, before() {}, after() {},
    getBoundingClientRect: () => ({ width: 320, height: 240, top: 0, bottom: 240 }),
  });
  const panel = { ...el(), ownerDocument: { createElement: el, hidden: false, activeElement: null } };
  const store = { getItem: () => "0", setItem() {} };
  let readCalled = 0;
  let drawCalled = 0;
  const view = createNestView({ panel, storage: store, draw: () => { drawCalled++; } });
  assert.equal(view.isOpen(), false);
  const world = {
    readNest: () => { readCalled++; return 0; },
    readNestAnts: () => { readCalled++; return 0; },
  };
  const updated = view.update({
    now: 1000, world, stats0: new Float32Array(20), stats1: new Float32Array(20),
    antsBuf: new Float32Array(0), antCount: 0, things: new Float32Array(0), thingCount: 0,
    hasColony1: false, isDark: false,
  });
  assert.equal(updated, false);
  assert.equal(readCalled, 0);
  assert.equal(drawCalled, 0);
});

test("drawSurfaceFlat and drawSurface3D clip above tunnels and stay still under reduced motion", () => {
  const ops = [];
  const makeCtx = () => ({
    save() { ops.push("save"); },
    restore() { ops.push("restore"); },
    setTransform() {},
    beginPath() {},
    closePath() {},
    rect(x, y, w, h) { ops.push(["rect", x, y, w, h]); },
    moveTo(x, y) { ops.push(["m", Math.round(x), Math.round(y)]); },
    lineTo(x, y) { ops.push(["l", Math.round(x), Math.round(y)]); },
    quadraticCurveTo() {},
    ellipse() {},
    arc() {},
    fill() {},
    stroke() {},
    fillRect() {},
    clip() { ops.push("clip"); },
    translate() {},
    scale() {},
    createLinearGradient: () => ({ addColorStop() {} }),
  });

  const surface = {
    items: [{
      kind: "ant", id: 1, cellX: 96.5, depth: 0, scale: 1, groundY: SURFACE_ROW - 1.3,
      colony: 0, facing: 1, carrying: true, secondFood: false, injured: false, phase: 0.2,
    }],
    rain: { x0: 60, x1: 130, left: 0.5, strength: 1 },
  };

  ops.length = 0;
  const move1 = drawSurfaceFlat(makeCtx(), surface, {
    view: { x: 0, y: 20, w: 192, h: 100 }, ppc: 2, sw: 384, sh: 200, dpr: 1, theme: "light", nowSec: 1, reduced: true,
  });
  const snap1 = JSON.stringify(ops);
  ops.length = 0;
  const move2 = drawSurfaceFlat(makeCtx(), surface, {
    view: { x: 0, y: 20, w: 192, h: 100 }, ppc: 2, sw: 384, sh: 200, dpr: 1, theme: "light", nowSec: 99, reduced: true,
  });
  assert.equal(move1, false, "reduced motion returns no self-animation");
  assert.equal(move2, false);
  assert.equal(JSON.stringify(ops), snap1, "identical drawing at different times under reduced motion");
  const movePaused = drawSurfaceFlat(makeCtx(), surface, {
    view: { x: 0, y: 20, w: 192, h: 100 }, ppc: 2, sw: 384, sh: 200,
    dpr: 1, theme: "light", nowSec: 1, reduced: false, paused: true,
  });
  assert.equal(movePaused, false, "paused rain returns no self-animation");
  const clipRect = ops.find((op) => Array.isArray(op) && op[0] === "rect");
  assert.equal(clipRect[4], (SURFACE_ROW - 20) * 2, "clipped strictly at SURFACE_ROW so nothing covers tunnels");

  ops.length = 0;
  const move3d = drawSurface3D(makeCtx(), surface, {
    surfaceAt: (cx) => ({ x: cx * 2, y: 50, ppc: 2, ndcZ: 0.5, inside: true }),
    surfaceClip: () => ({ leftX: 10, rightX: 370, frontLeftY: 60, frontRightY: 62, topLeftY: 5, topRightY: 6 }),
    ppc: 2, sw: 384, sh: 200, dpr: 1, theme: "dark", nowSec: 5, reduced: true,
  });
  assert.equal(move3d, false);
  assert.ok(ops.includes("clip"), "3D surface drawing clips above the front soil rim");
});

test("glossary and nest picture notes stay short (<= 20 words/sentence) and use plain words", () => {
  const circle = GLOSSARY.flatMap((g) => g.terms).find((t) => t.id === "nest-circle");
  assert.ok(circle, "glossary includes nest-circle");
  for (const text of [circle.text, STARTING_NOTE, FARM_NOTE, FOOD_STARTING_NOTE, FOOD_NOTE]) {
    assert.doesNotMatch(text, /physics-based|ants know|ants plan/i);
    for (const sentence of text.split(/(?<=[.?!])\s+/)) {
      const words = sentence.split(/\s+/).filter(Boolean).length;
      assert.ok(words <= 20, `sentence > 20 words (${words}): ${sentence}`);
    }
  }
  const published = readFileSync(new URL("../tools/release/published.txt", import.meta.url), "utf8");
  assert.ok(published.includes("simulation/surface.js"));
  assert.ok(published.includes("simulation/surface-draw.js"));
});
