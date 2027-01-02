// Tilted 3D WebGL2 view of the ant farm slab. Zero external packages or assets:
// the engine's own soil grid drives a raymarched carved tunnel relief, 3D surface
// heaps and frame, instanced food seeds in cells, and baked ant sprites in channels.

import { createProgram, uniforms } from "./gl.js";
import { SHEETS } from "./sheets.js";
import { NEST_COLS, NEST_ROWS, NEST_ANT_STRIDE, SURFACE, CELL, THEMES, noise, holeX, holeY, smoothTop } from "./farm.js";
import { createWaterPass } from "./rain.js";
import { HAS_FOOD, ON_HEAP, PILE, SEED_EDGE, SEED_FILL } from "./nest-food.js";
import { SECOND_FOOD, SECOND_KIND } from "./harvest.js";

const SOIL_ROWS = NEST_ROWS - SURFACE; // 84 rows of soil (44..127)
const FIELD_SCALE = 4; // 4 texels per soil cell -> 768 x 336 for smooth rounded tunnel walls
export const FIELD_W = NEST_COLS * FIELD_SCALE;
export const FIELD_H = SOIL_ROWS * FIELD_SCALE;

// Start angle and hard limits so the slab is never seen from behind or edge-on.
export const DEFAULT_YAW = -0.26;
export const DEFAULT_PITCH = 0.22;
export const YAW_MIN = -0.72;
export const YAW_MAX = 0.72;
export const PITCH_MIN = -0.32;
export const PITCH_MAX = 0.58;

export const NOTE_3D = "The slab thickness is an illustration. The tunnels are the real ones.";
export const FALLBACK_NO_WEBGL = "This browser or device cannot draw the 3D view, so the flat view is shown.";
export const FALLBACK_LOST = "3D graphics were lost, so the flat view is shown.";
export const FALLBACK_STANDIN = "The ant engine did not load, so there is no 3D view.";
export const FALLBACK_NO_DIG = "Digging is off in this world, so the flat view is shown.";

const FOV_RAD = (34 * Math.PI) / 180;
const ENTRANCE = 96.5;
const ANT_CELLS = 1.65;
const ANT_MIN_PX = 8.5;
const SLOTS = 65536;
const MAX_ANTS_3D = 2000;
const PER_CELL = 1;
const PER_CELL_CLOSE = 2;
const INST_FLOATS = 8; // x, y, z, heading, step, flags, size, kind (0 = ant, 1 = cell seed)
const SOFTWARE = /swiftshader|llvmpipe|software|mesa offscreen|basic render/i;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = (v) => {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
};
const hexRgb = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
const LIGHT_DIR = norm3([-0.46, 0.58, 0.67]);
const SEED_FILL_RGB = hexRgb(SEED_FILL);
const SEED_EDGE_RGB = hexRgb(SEED_EDGE);

/** Clamp turn (yaw) and tilt (pitch) so the slab is never seen edge-on or from behind. */
export function clampAngles(yaw, pitch) {
  return {
    yaw: clamp(Number.isFinite(yaw) ? yaw : DEFAULT_YAW, YAW_MIN, YAW_MAX),
    pitch: clamp(Number.isFinite(pitch) ? pitch : DEFAULT_PITCH, PITCH_MIN, PITCH_MAX),
  };
}

/** Turn and tilt state for one 3D farm view. With reducedMotion, angles jump with zero easing. */
export function createFarm3DState() {
  let yaw = DEFAULT_YAW, pitch = DEFAULT_PITCH, targetYaw = DEFAULT_YAW, targetPitch = DEFAULT_PITCH;
  function aim(ny, np, reduced) {
    const next = clampAngles(ny, np);
    targetYaw = next.yaw;
    targetPitch = next.pitch;
    if (reduced) {
      yaw = targetYaw;
      pitch = targetPitch;
    }
  }
  return {
    get yaw() { return yaw; },
    get pitch() { return pitch; },
    get targetYaw() { return targetYaw; },
    get targetPitch() { return targetPitch; },
    isAtStart: () => Math.abs(targetYaw - DEFAULT_YAW) < 1e-3 && Math.abs(targetPitch - DEFAULT_PITCH) < 1e-3,
    turn: (dyaw, dpitch, reduced = false) => aim(targetYaw + dyaw, targetPitch + dpitch, reduced),
    reset: (reduced = false) => aim(DEFAULT_YAW, DEFAULT_PITCH, reduced),
    /** Advance smooth angle settling. Returns true while still easing. */
    step(dt, reduced = false) {
      if (reduced || Math.abs(targetYaw - yaw) + Math.abs(targetPitch - pitch) < 5e-4) {
        yaw = targetYaw;
        pitch = targetPitch;
        return false;
      }
      const k = 1 - Math.exp(-clamp(dt, 0, 100) / 55);
      yaw += (targetYaw - yaw) * k;
      pitch += (targetPitch - pitch) * k;
      return true;
    },
  };
}

/** Project a 3D world point (x, y, z) to normalized screen [0..1] (top-left origin). */
export function projectPoint(mvp, x, y, z) {
  const cw = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15];
  if (cw <= 1e-5) return null;
  const cx = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12];
  const cy = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13];
  const cz = mvp[2] * x + mvp[6] * y + mvp[10] * z + mvp[14];
  return { fx: (cx / cw) * 0.5 + 0.5, fy: 0.5 - (cy / cw) * 0.5, ndcZ: cz / cw };
}

/** Intersect a screen ray at (fx, fy) in [0..1] with the plane z = planeZ using the view's camera basis. */
export function unprojectToPlane(v, fx, fy, planeZ) {
  if (!v?.camPos) return null;
  const rx = (fx * 2 - 1) / v.fx, ry = (1 - fy * 2) / v.f;
  const dz = v.fwd[2] + v.right[2] * rx + v.up[2] * ry;
  if (Math.abs(dz) < 1e-6) return null;
  const s = (planeZ - v.camPos[2]) / dz;
  const dx = v.fwd[0] + v.right[0] * rx + v.up[0] * ry;
  const dy = v.fwd[1] + v.right[1] * rx + v.up[1] * ry;
  return { x: v.camPos[0] + dx * s, y: v.camPos[1] + dy * s };
}

/** Return the 8 outer 3D corners of the framed slab (soil + frame rails + heaps). */
export function slabBoundingCorners(v, heapHigh = 0) {
  const rail = clamp((v.sx1 - v.sx0) * 0.018, 0.42, 1.15);
  const railZ = v.halfD + rail * 0.25;
  const x0 = v.sx0 - rail, x1 = v.sx1 + rail, y0 = -v.sy1 - rail;
  const y1 = Math.max(-v.glassTop + rail * 0.45, -(SURFACE - Math.max(0, heapHigh) - 0.6));
  return [
    [x0, y0, -railZ], [x1, y0, -railZ], [x0, y1, -railZ], [x1, y1, -railZ],
    [x0, y0, railZ], [x1, y0, railZ], [x0, y1, railZ], [x1, y1, railZ],
  ];
}

/** Compute deterministic 3D camera matrices and slab dimensions from the farm's view and angles. */
export function computeFarm3DView(farm, slabAspect, angles) {
  const { base, view, camera } = farm;
  const sx0 = clamp(base.x, 0, NEST_COLS);
  const sx1 = clamp(base.x + base.w, sx0 + 4, NEST_COLS);
  const sy0 = SURFACE;
  const sy1 = clamp(base.y + base.h, SURFACE + 8, NEST_ROWS);
  const glassTop = clamp(base.y, 0, SURFACE - 4);
  const slabW = sx1 - sx0, slabHeightCells = sy1 - glassTop;
  const slabDepth = clamp(Math.min(slabW, slabHeightCells) * 0.16, 3.6, 10.5);
  const halfD = slabDepth * 0.5;
  const tunnelDepth = slabDepth * 0.56;
  const antTunnelZ = halfD - tunnelDepth * 0.62;
  const seedZ = halfD - tunnelDepth * 0.78;
  const antSurfaceZ = halfD * 0.36;

  // Camera basis for the current (yaw, pitch) orbit direction.
  const cp = Math.cos(angles.pitch);
  const camDir = [Math.sin(angles.yaw) * cp, Math.sin(angles.pitch), Math.cos(angles.yaw) * cp];
  const fwd = [-camDir[0], -camDir[1], -camDir[2]];
  const right = norm3([-fwd[2], 0, fwd[0]]);
  const up = cross3(right, fwd);

  // Fit all 8 corners of the framed slab + heaps to ~90% of the tighter side at zoom 1.
  const heapHigh = Math.max(farm.size?.heapHigh ?? 0, farm.grown?.heapHigh ?? 0);
  const corners = slabBoundingCorners({ sx0, sx1, sy1, glassTop, halfD }, heapHigh);
  const boxCenter = [(corners[0][0] + corners[1][0]) * 0.5, (corners[0][1] + corners[2][1]) * 0.5, 0];

  const ndcTop = 1 - 2 * 0.05, ndcBot = -1 + 2 * 0.045;
  const halfNdcY = (ndcTop - ndcBot) * 0.5, centerNdcY = (ndcTop + ndcBot) * 0.5;
  const halfNdcX = 1 - 2 * 0.045;
  const f = 1 / Math.tan(FOV_RAD * 0.5);
  const fx = f / Math.max(slabAspect, 1e-4);

  const rel = corners.map((c) => {
    const d = [c[0] - boxCenter[0], c[1] - boxCenter[1], c[2] - boxCenter[2]];
    return [dot3(d, right), dot3(d, up), dot3(d, fwd)];
  });

  let fitDist = 1;
  for (const [px, py, pz] of rel) {
    fitDist = Math.max(fitDist, (Math.abs(px) * fx) / halfNdcX - pz, (Math.abs(py) * f) / halfNdcY - pz);
  }
  let shiftR = 0, shiftU = 0;
  for (let iter = 0; iter < 8; iter++) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [px, py, pz] of rel) {
      const z = Math.max(0.5, fitDist + pz);
      const sx = ((px - shiftR) * fx) / z, sy = ((py - shiftU) * f) / z;
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
    const grow = Math.max((maxX - minX) / (2 * halfNdcX), (maxY - minY) / (2 * halfNdcY));
    shiftR += ((minX + maxX) * 0.5 * fitDist) / fx;
    shiftU += (((minY + maxY) * 0.5 - centerNdcY) * fitDist) / f;
    if (grow > 1.0005 || grow < 0.995) fitDist *= grow;
  }
  fitDist *= 1.005;

  const zoomT = clamp((camera.zoom - 1) / 0.8, 0, 1);
  const viewTarget = [view.x + view.w * 0.5, -(view.y + view.h * 0.5), 0];
  const fitTarget = [0, 1, 2].map((i) => boxCenter[i] + right[i] * shiftR + up[i] * shiftU);
  const target = [0, 1, 2].map((i) => fitTarget[i] * (1 - zoomT) + viewTarget[i] * zoomT);
  const zoomDist = (view.h * 0.5) / Math.tan(FOV_RAD * 0.5) + halfD * 1.15;
  const dist = fitDist * (1 - zoomT) + zoomDist * zoomT;
  const camPos = [0, 1, 2].map((i) => target[i] + dist * camDir[i]);

  const near = Math.max(0.5, dist - Math.max(slabW, slabHeightCells) * 1.8 - slabDepth * 2);
  const far = dist + Math.max(slabW, slabHeightCells) * 2.4 + slabDepth * 4;
  const nf = 1 / (near - far), p10 = (far + near) * nf, p14 = 2 * far * near * nf;
  const mvp = new Float32Array(16);
  for (let c = 0; c < 3; c++) {
    mvp[c * 4] = fx * right[c];
    mvp[c * 4 + 1] = f * up[c];
    mvp[c * 4 + 2] = -p10 * fwd[c];
    mvp[c * 4 + 3] = fwd[c];
  }
  const fEye = dot3(fwd, camPos);
  mvp[12] = -fx * dot3(right, camPos);
  mvp[13] = -f * dot3(up, camPos);
  mvp[14] = p10 * fEye + p14;
  mvp[15] = -fEye;

  return {
    mvp, camPos, right, up, fwd, f, fx,
    sx0, sx1, sy0, sy1, glassTop, slabDepth, halfD, tunnelDepth, antTunnelZ, seedZ, antSurfaceZ,
  };
}

/** Whether an ant at cell position (ax, ay) lies inside the drawn slab bounds. */
export function antInsideSlab(ax, ay, v) {
  return ax >= v.sx0 && ax <= v.sx1 && ay >= v.glassTop && ay <= v.sy1;
}

/**
 * Project a surface item at (cellX, depth in [-1 front .. +1 back]) onto the top ground plane
 * of the 3D slab (y = -SURFACE). Returns pixel coordinates, local perspective scale and bounds flag.
 */
export function projectSurface(v, cellX, depth, sw, sh) {
  if (!v) return null;
  const inside = cellX >= v.sx0 - 1 && cellX <= v.sx1 + 1;
  const z = -depth * v.halfD * 0.85;
  const p0 = projectPoint(v.mvp, cellX, -SURFACE, z);
  const p1 = projectPoint(v.mvp, cellX, -SURFACE + 1, z);
  if (!p0 || !p1) return null;
  const ppc = Math.max(1, (p0.fy - p1.fy) * sh);
  return { x: p0.fx * sw, y: p0.fy * sh, ppc, ndcZ: p0.ndcZ, inside };
}

/**
 * Screen-space clip bounds above the slab's front top soil rim, so surface items stand on top
 * of the ground and never cover the carved 3D tunnels.
 */
export function surfaceClip3D(v, sw, sh) {
  if (!v) return null;
  const fl = projectPoint(v.mvp, v.sx0, -SURFACE, v.halfD);
  const fr = projectPoint(v.mvp, v.sx1, -SURFACE, v.halfD);
  const bl = projectPoint(v.mvp, v.sx0, -SURFACE, -v.halfD);
  const br = projectPoint(v.mvp, v.sx1, -SURFACE, -v.halfD);
  const top = -v.glassTop - 0.6; // below the upper rail of the frame
  const tl = projectPoint(v.mvp, v.sx0, top, v.halfD);
  const tr = projectPoint(v.mvp, v.sx1, top, v.halfD);
  if (!fl || !fr || !bl || !br || !tl || !tr) return null;
  return {
    leftX: Math.min(fl.fx, bl.fx) * sw,
    rightX: Math.max(fr.fx, br.fx) * sw,
    frontLeftY: fl.fy * sh,
    frontRightY: fr.fy * sh,
    topLeftY: tl.fy * sh,
    topRightY: tr.fy * sh,
  };
}

/** Find the nest ant nearest to (fx, fy) using exact 3D projection. */
export function pickAnt3D(farm, view3d, slabW, slabH, fx, fy, reach = 16) {
  const { nest, motion } = farm;
  if (!nest || !view3d) return -1;
  const px = fx * slabW, py = fy * slabH;
  let best = reach, found = -1;
  for (let o = 0; o < nest.antCount * NEST_ANT_STRIDE; o += NEST_ANT_STRIDE) {
    const k = nest.ants[o] & (SLOTS - 1);
    const ax = motion.x[k], ay = motion.y[k];
    if (!antInsideSlab(ax, ay, view3d)) continue;
    const onTop = (nest.ants[o + 4] & ON_HEAP) !== 0;
    const p = projectPoint(view3d.mvp, ax, -ay, onTop ? view3d.antSurfaceZ : view3d.antTunnelZ);
    if (!p) continue;
    const d = Math.hypot(p.fx * slabW - px, p.fy * slabH - py);
    if (d < best) {
      best = d;
      found = nest.ants[o];
    }
  }
  return found;
}

/** Pack every food seed in `food` into instanced 3D seed records (8 floats each). */
export function buildFoodSeeds(food, seedZ, out = new Float32Array(1024 * INST_FLOATS)) {
  if (!food) return { data: out, count: 0 };
  let count = 0;
  for (let y = SURFACE; y < NEST_ROWS; y++) {
    const row = y * NEST_COLS;
    for (let x = 0; x < NEST_COLS; x++) {
      const loads = food[row + x];
      if (!loads) continue;
      const cx = holeX(x, y), cy = holeY(x, y);
      const n = Math.min(loads, PILE.length);
      if ((count + n) * INST_FLOATS > out.length) {
        const grown = new Float32Array(Math.max(out.length * 2, (count + n) * INST_FLOATS));
        grown.set(out);
        out = grown;
      }
      for (let k = 0; k < n; k++) {
        const o = count * INST_FLOATS;
        out[o] = cx + PILE[k][0];
        out[o + 1] = -(cy + PILE[k][1]);
        out[o + 2] = seedZ + (k % 3) * 0.03;
        out[o + 3] = ((x * 7 + y * 13 + k * 5) % 9 - 4) * 0.08;
        out[o + 4] = 0;
        out[o + 5] = 0;
        out[o + 6] = 1;
        out[o + 7] = 1; // kind = cell seed
        count++;
      }
    }
  }
  return { data: out, count };
}

// --- Smooth tunnel depth field (768 x 336 R8), rebuilt only when soil changes ---
const R_CORE = 0.50;
const R_OUTER = 1.28;
let smoothScratch = null;

function stampCapsule(buf, ax, ay, bx, by) {
  const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - R_OUTER) * FIELD_SCALE));
  const x1 = Math.min(FIELD_W - 1, Math.ceil((Math.max(ax, bx) + R_OUTER) * FIELD_SCALE));
  const y0 = Math.max(0, Math.floor((Math.min(ay, by) - R_OUTER) * FIELD_SCALE));
  const y1 = Math.min(FIELD_H - 1, Math.ceil((Math.max(ay, by) + R_OUTER) * FIELD_SCALE));
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  const invSpan = 1 / (R_OUTER - R_CORE), invScale = 1 / FIELD_SCALE;
  for (let py = y0; py <= y1; py++) {
    const cy = (py + 0.5) * invScale, row = py * FIELD_W;
    for (let px = x0; px <= x1; px++) {
      const cx = (px + 0.5) * invScale;
      const t = len2 > 1e-6 ? clamp(((cx - ax) * dx + (cy - ay) * dy) / len2, 0, 1) : 0;
      const d = Math.hypot(cx - (ax + dx * t), cy - (ay + dy * t));
      if (d >= R_OUTER) continue;
      const u = d <= R_CORE ? 1 : (R_OUTER - d) * invSpan;
      const depth = u >= 1 ? 255 : Math.round(u * u * (3 - 2 * u) * 255);
      if (depth > buf[row + px]) buf[row + px] = depth;
    }
  }
}

function blurFieldOnce(buf, tmp) {
  for (let y = 0; y < FIELD_H; y++) {
    const r = y * FIELD_W;
    tmp[r] = (buf[r] * 3 + buf[r + 1] + 2) >> 2;
    for (let x = 1; x < FIELD_W - 1; x++) tmp[r + x] = (buf[r + x - 1] + (buf[r + x] << 1) + buf[r + x + 1] + 2) >> 2;
    tmp[r + FIELD_W - 1] = (buf[r + FIELD_W - 2] + buf[r + FIELD_W - 1] * 3 + 2) >> 2;
  }
  for (let x = 0; x < FIELD_W; x++) {
    buf[x] = (tmp[x] * 3 + tmp[FIELD_W + x] + 2) >> 2;
    for (let y = 1; y < FIELD_H - 1; y++) {
      const i = y * FIELD_W + x;
      buf[i] = (tmp[i - FIELD_W] + (tmp[i] << 1) + tmp[i + FIELD_W] + 2) >> 2;
    }
    const last = (FIELD_H - 1) * FIELD_W + x;
    buf[last] = (tmp[last - FIELD_W] + tmp[last] * 3 + 2) >> 2;
  }
}

/** Build the 768x336 tunnel depth field (0 = solid soil, 255 = carved tunnel) from the engine's soil grid. */
export function buildSoilField(soil, out = new Uint8Array(FIELD_W * FIELD_H)) {
  out.fill(0);
  const open = (x, y) => x >= 0 && x < NEST_COLS && y >= SURFACE && y < NEST_ROWS && soil[y * NEST_COLS + x] === CELL.OPEN;
  for (let y = SURFACE; y < NEST_ROWS; y++) {
    for (let x = 0; x < NEST_COLS; x++) {
      if (!open(x, y)) continue;
      const ax = holeX(x, y), ay = holeY(x, y) - SURFACE;
      stampCapsule(out, ax, ay, ax, ay);
      if (y === SURFACE) stampCapsule(out, ax, ay, x + 0.5, -0.45);
      const right = open(x + 1, y), down = open(x, y + 1), left = open(x - 1, y);
      if (right) stampCapsule(out, ax, ay, holeX(x + 1, y), holeY(x + 1, y) - SURFACE);
      if (down) stampCapsule(out, ax, ay, holeX(x, y + 1), holeY(x, y + 1) - SURFACE);
      if (!right && !down && open(x + 1, y + 1)) stampCapsule(out, ax, ay, holeX(x + 1, y + 1), holeY(x + 1, y + 1) - SURFACE);
      if (!left && !down && open(x - 1, y + 1)) stampCapsule(out, ax, ay, holeX(x - 1, y + 1), holeY(x - 1, y + 1) - SURFACE);
    }
  }
  smoothScratch ??= new Uint8Array(FIELD_W * FIELD_H);
  blurFieldOnce(out, smoothScratch);
  blurFieldOnce(out, smoothScratch);
  return out;
}

// --- 3D Mesh builder (8 floats/vert: x, y, z, nx, ny, nz, matKind, extra) ---
function pushTri(arr, a, b, c, n, mat, extra = 0) {
  arr.push(...a, ...n, mat, extra, ...b, ...n, mat, extra, ...c, ...n, mat, extra);
}

function pushQuad(arr, a, b, c, d, n, mat, extra = 0) {
  pushTri(arr, a, b, c, n, mat, extra);
  pushTri(arr, a, c, d, n, mat, extra);
}

function pushBox(arr, x0, y0, z0, x1, y1, z1, mat, extra = 0) {
  pushQuad(arr, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], mat, extra);
  pushQuad(arr, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], mat, extra);
  pushQuad(arr, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], mat, extra);
  pushQuad(arr, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], mat, extra);
  pushQuad(arr, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], mat, extra);
  pushQuad(arr, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], mat, extra);
}

/** Build the 3D sculpted loose-soil heaps sitting on the top surface of the slab. */
export function buildHeapsMesh(heights, sx0, sx1, halfD, out = []) {
  const fromCol = Math.max(0, Math.floor(sx0)), toCol = Math.min(NEST_COLS - 1, Math.ceil(sx1) - 1);
  const zFracs = [-0.96, -0.72, -0.38, 0.0, 0.38, 0.72, 0.96];
  const zArch = [0.76, 0.89, 0.97, 1.0, 0.97, 0.89, 0.76];
  const baseY = -SURFACE, rows = zFracs.length;

  for (let start = fromCol; start <= toCol; start++) {
    if (!heights[start]) continue;
    let end = start;
    while (end + 1 <= toCol && heights[end + 1]) end++;
    const raw = [];
    for (let x = start; x <= end; x++) raw.push(Math.max(0.55, smoothTop(heights, x)));
    const xs = [Math.max(sx0, start - 0.6)], hs = [0];
    for (let i = 0; i < raw.length; i++) {
      const l = i > 0 ? raw[i - 1] : raw[i] * 0.45, r = i + 1 < raw.length ? raw[i + 1] : raw[i] * 0.45;
      xs.push(clamp(start + i + 0.5, sx0, sx1));
      hs.push((l + 2 * raw[i] + r) * 0.25);
    }
    xs.push(Math.min(sx1, end + 1.6));
    hs.push(0);

    const cols = xs.length, pts = [], norms = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) pts.push([xs[c], baseY + hs[c] * zArch[r], zFracs[r] * halfD]);
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const pL = pts[r * cols + Math.max(0, c - 1)], pR = pts[r * cols + Math.min(cols - 1, c + 1)];
        const pB = pts[Math.max(0, r - 1) * cols + c], pF = pts[Math.min(rows - 1, r + 1) * cols + c];
        const tx = pR[0] - pL[0], ty = pR[1] - pL[1], sy = pF[1] - pB[1], sz = pF[2] - pB[2];
        norms.push(norm3([-ty * sz, tx * sz, -tx * sy]));
      }
    }
    const pushV = (idx) => out.push(...pts[idx], ...norms[idx], 1, hs[idx % cols]);
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const i00 = r * cols + c, i10 = i00 + 1, i01 = i00 + cols, i11 = i01 + 1;
        pushV(i00); pushV(i01); pushV(i11);
        pushV(i00); pushV(i11); pushV(i10);
      }
    }
    for (const [r, nz] of [[0, -1], [rows - 1, 1]]) {
      const z = zFracs[r] * halfD;
      for (let c = 0; c < cols - 1; c++) {
        const p0 = pts[r * cols + c], p1 = pts[r * cols + c + 1];
        const b0 = [p0[0], baseY, z], b1 = [p1[0], baseY, z];
        if (nz > 0) pushQuad(out, b0, b1, p1, p0, [0, 0, 1], 1, hs[c]);
        else pushQuad(out, b1, b0, p0, p1, [0, 0, -1], 1, hs[c]);
      }
    }
    start = end;
  }
  return out;
}

function buildSlabMesh(v, heights) {
  const arr = [];
  const { sx0, sx1, sy0, sy1, glassTop, halfD } = v;
  const yTop = -sy0, yBot = -sy1, yGlass = -glassTop;
  const rail = clamp((sx1 - sx0) * 0.018, 0.42, 1.15), railZ = halfD + rail * 0.25;

  // Soil exterior (front face is drawn by the POM pass): top, left, right, bottom, back.
  pushQuad(arr, [sx0, yTop, halfD], [sx1, yTop, halfD], [sx1, yTop, -halfD], [sx0, yTop, -halfD], [0, 1, 0], 0, 1);
  pushQuad(arr, [sx0, yBot, -halfD], [sx0, yBot, halfD], [sx0, yTop, halfD], [sx0, yTop, -halfD], [-1, 0, 0], 0, 0);
  pushQuad(arr, [sx1, yBot, halfD], [sx1, yBot, -halfD], [sx1, yTop, -halfD], [sx1, yTop, halfD], [1, 0, 0], 0, 0);
  pushQuad(arr, [sx0, yBot, -halfD], [sx1, yBot, -halfD], [sx1, yBot, halfD], [sx0, yBot, halfD], [0, -1, 0], 0, 0);
  pushQuad(arr, [sx1, yBot, -halfD], [sx0, yBot, -halfD], [sx0, yTop, -halfD], [sx1, yTop, -halfD], [0, 0, -1], 0, 0);
  // Back glass sky pane behind the heaps (mat 4)
  pushQuad(arr, [sx0, yTop, -halfD], [sx1, yTop, -halfD], [sx1, yGlass, -halfD], [sx0, yGlass, -halfD], [0, 0, 1], 4, 0);
  // Ant-farm frame rails (mat 2)
  pushBox(arr, sx0 - rail, yBot - rail, -railZ, sx0, yGlass + rail * 0.45, railZ, 2, 0);
  pushBox(arr, sx1, yBot - rail, -railZ, sx1 + rail, yGlass + rail * 0.45, railZ, 2, 0);
  pushBox(arr, sx0 - rail, yBot - rail, -railZ, sx1 + rail, yBot, railZ, 2, 0);
  pushBox(arr, sx0, yGlass, -railZ, sx1, yGlass + rail * 0.45, -halfD + rail * 0.2, 2, 1);
  pushBox(arr, sx0, yGlass, halfD - rail * 0.2, sx1, yGlass + rail * 0.45, railZ, 2, 1);

  buildHeapsMesh(heights, sx0, sx1, halfD, arr);

  for (let i = 0; i < 90; i++) {
    const gx = noise(i, 5) * NEST_COLS;
    if (gx < sx0 + 0.8 || gx > sx1 - 0.8 || heights[Math.floor(gx)] > 0 || Math.abs(gx - ENTRANCE) < 6.5) continue;
    const gz = (noise(i, 19) - 0.5) * halfD * 1.45;
    for (let b = -1; b <= 1; b++) {
      const tall = 0.85 + noise(i, b + 9) * 1.55, lean = b * (0.45 + noise(i, 3) * 0.5), bx = gx + b * 0.22;
      pushTri(arr, [bx - 0.16, yTop, gz], [bx + 0.16, yTop, gz], [bx + lean, yTop + tall, gz + b * 0.12], [0, 0.25, 0.97], 3, 0);
    }
  }
  return new Float32Array(arr);
}

// --- GLSL Shaders ---
const BACKDROP_VS = `#version 300 es
precision highp float;
out vec2 v_uv;
void main() {
  const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  v_uv = P[gl_VertexID] * 0.5 + 0.5;
  gl_Position = vec4(P[gl_VertexID], 0.999, 1.0);
}`;

const BACKDROP_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform vec3 u_top, u_bot;
out vec4 outColor;
void main() {
  vec3 col = mix(u_bot, u_top, smoothstep(0.0, 1.0, v_uv.y));
  vec2 d = (v_uv - 0.5) * vec2(1.15, 1.05);
  outColor = vec4(col * (1.0 - dot(d, d) * 0.14), 1.0);
}`;

const SHADOW_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
uniform mat4 u_mvp;
uniform vec4 u_box; // sx0, sx1, yBot, halfD
out vec2 v_local;
void main() {
  float cx = 0.5 * (u_box.x + u_box.y);
  float hw = 0.5 * (u_box.y - u_box.x) + u_box.w * 0.9;
  vec3 pos = vec3(cx + a_corner.x * hw + u_box.w * 0.28, u_box.z - 0.28, a_corner.y * u_box.w * 1.9 - u_box.w * 0.15);
  v_local = a_corner;
  gl_Position = u_mvp * vec4(pos, 1.0);
}`;

const SHADOW_FS = `#version 300 es
precision highp float;
in vec2 v_local;
uniform float u_alpha;
out vec4 outColor;
void main() {
  vec2 q = max(abs(v_local) - vec2(0.55, 0.32), 0.0) / vec2(0.45, 0.68);
  float a = exp(-dot(q, q) * 3.4) * (1.0 - smoothstep(0.85, 1.0, max(abs(v_local.x), abs(v_local.y))));
  if (a < 0.004) discard;
  outColor = vec4(0.06, 0.04, 0.02, a * u_alpha);
}`;

const SOIL_PROC_GLSL = `
float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
vec3 soilAlbedo(vec2 cellPos, float depthZ, vec3 s0, vec3 s1, vec3 s2, vec3 pebble) {
  float fy = max(0.0, cellPos.y - ${SURFACE}.0), fx = cellPos.x + depthZ * 0.35;
  float layer = (fy / ${SOIL_ROWS}.0) * 2.3
    + (vnoise(vec2(fx * 0.045, fy * 0.11)) - 0.5) * 0.85
    + (vnoise(vec2(fx * 0.3, fy * 0.5)) - 0.5) * 0.12;
  float k = clamp(layer, 0.0, 1.999), f = clamp((fract(k) - 0.42) * 6.0, 0.0, 1.0);
  vec3 base = k < 1.0 ? mix(s0, s1, f) : mix(s1, s2, f);
  float grain = 0.89 + 0.12 * vnoise(vec2(fx * 2.3, fy * 2.3)) + 0.05 * hash21(floor(vec2(fx, fy) * 6.0))
    + 0.09 * vnoise(vec2(fx * 0.35, fy * 0.6)) - max(0.0, vnoise(vec2(fx * 1.1 + 99.1, fy * 1.4)) - 0.8) * 0.72;
  vec2 pCell = floor(vec2(fx, fy) * 0.45);
  vec2 pOff = vec2(hash21(pCell + 11.0), hash21(pCell + 23.0));
  float pr = 0.06 + pow(hash21(pCell + 37.0), 3.0) * 0.18;
  float pm = 1.0 - smoothstep(pr * 0.6, pr, length((fract(vec2(fx, fy) * 0.45) - (0.2 + 0.6 * pOff)) * vec2(1.0, 1.35)));
  return mix(base * grain, pebble, pm * 0.75);
}
`;

const MESH_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec3 a_norm;
layout(location = 2) in vec2 a_mat;
uniform mat4 u_mvp;
out vec3 v_world, v_norm;
flat out float v_mat;
out float v_extra;
void main() {
  v_world = a_pos; v_norm = a_norm; v_mat = a_mat.x; v_extra = a_mat.y;
  gl_Position = u_mvp * vec4(a_pos, 1.0);
}`;

const MESH_FS = `#version 300 es
precision highp float;
in vec3 v_world, v_norm;
flat in float v_mat;
in float v_extra;
uniform vec3 u_light, u_soil0, u_soil1, u_soil2, u_pebble, u_loose, u_looseDark, u_grain, u_grainDark, u_frame, u_grass, u_skyTop, u_skyLow, u_open;
uniform float u_halfD, u_glassTop, u_isDark;
out vec4 outColor;
${SOIL_PROC_GLSL}
void main() {
  vec3 N = normalize(v_norm);
  float ndl = max(dot(N, u_light), 0.0);
  float light = mix(0.42, 0.62, 0.5 + 0.5 * N.y) + 0.58 * ndl;
  if (v_mat < 0.5) {
    vec3 col = soilAlbedo(vec2(v_world.x, -v_world.y), v_world.z, u_soil0, u_soil1, u_soil2, u_pebble);
    if (v_extra > 0.5) {
      col *= mix(0.84, 1.04, (v_world.z / max(u_halfD, 0.1)) * 0.5 + 0.5);
      float ed = length(vec2((v_world.x - ${ENTRANCE}) / 1.9, (v_world.z - u_halfD * 0.48) / max(u_halfD * 0.62, 0.6)));
      col = mix(col, u_open * 0.72, 1.0 - smoothstep(0.68, 1.08, ed));
      col *= 1.0 - smoothstep(0.85, 1.15, ed) * (1.0 - smoothstep(1.15, 1.6, ed)) * 0.2;
    } else {
      col *= mix(0.86, 1.0, smoothstep(-${NEST_ROWS}.0, -${SURFACE}.0, v_world.y));
    }
    outColor = vec4(col * light, 1.0);
    return;
  }
  if (v_mat < 1.5) {
    float hNorm = clamp((-${SURFACE}.0 - v_world.y) * -0.08, 0.0, 1.0);
    vec3 col = mix(u_looseDark, u_loose, clamp(0.35 + hNorm * 0.65, 0.0, 1.0));
    float g1 = vnoise(vec2(v_world.x * 3.4, v_world.y * 3.4 + v_world.z * 2.1));
    float g2 = hash21(floor(vec2(v_world.x, v_world.y + v_world.z * 0.7) * 5.0));
    col = mix(col, u_grain, smoothstep(0.68, 0.92, g2) * 0.55);
    col = mix(col, u_grainDark, smoothstep(0.72, 0.95, 1.0 - g2) * 0.45);
    float baseAO = mix(0.78, 1.0, smoothstep(0.0, 0.9, v_world.y + ${SURFACE}.0));
    outColor = vec4(col * (0.92 + 0.16 * g1) * light * baseAO, 1.0);
    return;
  }
  if (v_mat < 2.5) {
    float grain = 0.95 + 0.1 * vnoise(vec2(v_world.x * 0.6, v_world.y * 0.6 + v_world.z * 0.8));
    outColor = vec4(u_frame * grain * (v_extra > 0.5 ? 1.08 : 1.0) * (0.48 + 0.62 * ndl), 1.0);
    return;
  }
  if (v_mat < 3.5) {
    float tip = clamp((v_world.y + ${SURFACE}.0) / 2.2, 0.0, 1.0);
    outColor = vec4(u_grass * mix(0.75, 1.15, tip) * (0.55 + 0.5 * ndl), 1.0);
    return;
  }
  float skyT = clamp((v_world.y + ${SURFACE}.0) / max(${SURFACE}.0 - u_glassTop, 1.0), 0.0, 1.0);
  outColor = vec4(mix(u_skyLow, u_skyTop, skyT) * (u_isDark > 0.5 ? 0.92 : 0.96), 1.0);
}`;

// Front carved soil face: raymarched Parallax Occlusion Mapping with true gl_FragDepth.
const POM_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
uniform mat4 u_mvp;
uniform vec4 u_slab; // sx0, sx1, sy0, sy1
uniform float u_frontZ;
out vec3 v_world;
out vec2 v_cell;
void main() {
  vec2 uv = a_corner * 0.5 + 0.5;
  vec2 cell = vec2(mix(u_slab.x, u_slab.y, uv.x), mix(u_slab.z, u_slab.w, uv.y));
  v_cell = cell;
  v_world = vec3(cell.x, -cell.y, u_frontZ);
  gl_Position = u_mvp * vec4(v_world, 1.0);
}`;

const POM_FS = `#version 300 es
precision highp float;
in vec3 v_world;
in vec2 v_cell;
uniform sampler2D u_tunnelTex;
uniform mat4 u_mvp;
uniform vec3 u_camPos, u_light, u_soil0, u_soil1, u_soil2, u_pebble, u_wallTint;
uniform float u_frontZ, u_tunnelDepth, u_isDark;
out vec4 outColor;
${SOIL_PROC_GLSL}
float sampleDepth(vec2 uv) { return texture(u_tunnelTex, clamp(uv, vec2(0.001), vec2(0.999))).r; }
void main() {
  vec2 uv0 = vec2(v_cell.x / ${NEST_COLS}.0, (v_cell.y - ${SURFACE}.0) / ${SOIL_ROWS}.0);
  vec2 hitUV = uv0;
  float hitDepth = 0.0;
  if (sampleDepth(uv0) > 0.006) {
    vec3 V = normalize(v_world - u_camPos);
    vec2 maxShiftCells = vec2(V.x, -V.y) * (u_tunnelDepth / max(-V.z, 0.28));
    vec2 maxShiftUV = maxShiftCells / vec2(${NEST_COLS}.0, ${SOIL_ROWS}.0);
    int steps = int(mix(20.0, 44.0, clamp(length(maxShiftCells) / 5.5, 0.0, 1.0)));
    float dt = 1.0 / float(steps), prevT = 0.0, t = dt;
    bool hitWall = false;
    for (int i = 1; i <= 44; i++) {
      if (i > steps) break;
      vec2 uv = uv0 + maxShiftUV * t;
      if (uv.y < -0.002) discard;
      if (t >= sampleDepth(uv)) {
        float lo = prevT, hi = t;
        for (int b = 0; b < 6; b++) {
          float mid = 0.5 * (lo + hi);
          if (mid >= sampleDepth(uv0 + maxShiftUV * mid)) hi = mid;
          else lo = mid;
        }
        hitDepth = 0.5 * (lo + hi);
        hitUV = uv0 + maxShiftUV * hitDepth;
        hitWall = true;
        break;
      }
      prevT = t;
      t = min(1.0, t + dt);
    }
    if (!hitWall) {
      hitDepth = 1.0;
      hitUV = uv0 + maxShiftUV;
      if (hitUV.y < -0.002) discard;
    }
  }
  vec2 hitCell = vec2(hitUV.x * ${NEST_COLS}.0, hitUV.y * ${SOIL_ROWS}.0 + ${SURFACE}.0);
  vec3 hitWorld = vec3(hitCell.x, -hitCell.y, u_frontZ - hitDepth * u_tunnelDepth);
  vec4 clip = u_mvp * vec4(hitWorld, 1.0);
  gl_FragDepth = (clip.z / clip.w) * 0.5 + 0.5;

  vec2 eps = vec2(1.5 / ${FIELD_W}.0, 1.5 / ${FIELD_H}.0);
  float gx = (sampleDepth(hitUV + vec2(eps.x, 0.0)) - sampleDepth(hitUV - vec2(eps.x, 0.0))) * 1.35;
  float gy = (sampleDepth(hitUV + vec2(0.0, eps.y)) - sampleDepth(hitUV - vec2(0.0, eps.y))) * 1.35;
  float bx = (vnoise(hitCell * 2.6 + vec2(0.2, 0.0)) - 0.5) * 0.24;
  float by = (vnoise(hitCell * 2.6 + vec2(0.0, 0.2)) - 0.5) * 0.24;
  float wallWeight = smoothstep(0.01, 0.10, hitDepth) * (1.0 - smoothstep(0.88, 0.99, hitDepth));
  float slope = u_tunnelDepth * 0.76 * wallWeight, bumpGain = mix(1.0, 1.35, smoothstep(0.75, 0.98, hitDepth));
  vec3 N = normalize(vec3(gx * slope + bx * bumpGain, -gy * slope - by * bumpGain, 1.0));

  float shadow = 1.0;
  if (hitDepth > 0.025) {
    vec2 lStep = vec2(u_light.x, -u_light.y) * (u_tunnelDepth / max(u_light.z, 0.35)) / vec2(${NEST_COLS}.0, ${SOIL_ROWS}.0);
    float occ = 0.0;
    for (int s = 1; s <= 5; s++) {
      float st = hitDepth * (1.0 - float(s) / 5.5);
      vec2 suv = hitUV + lStep * (hitDepth - st);
      if (suv.y >= 0.0) occ = max(occ, smoothstep(0.0, 0.20, st - sampleDepth(suv)));
    }
    shadow = 1.0 - occ * (u_isDark > 0.5 ? 0.38 : 0.36);
  }
  vec3 albedo = soilAlbedo(hitCell, hitWorld.z, u_soil0, u_soil1, u_soil2, u_pebble);
  float inTunnel = smoothstep(0.02, 0.22, hitDepth), backWall = smoothstep(0.72, 0.98, hitDepth);
  vec3 backBrown = u_isDark > 0.5 ? vec3(0.24, 0.17, 0.115) : vec3(0.36, 0.25, 0.165);
  vec3 col = mix(mix(albedo, mix(albedo * 0.86, u_wallTint, 0.26), inTunnel), mix(albedo * 0.62, backBrown, 0.58), backWall);

  float cavAO = mix(1.0, u_isDark > 0.5 ? 0.72 : 0.76, hitDepth);
  float ndl = max(dot(N, u_light), 0.0);
  float rimBounce = max(dot(N, normalize(vec3(0.4, -0.5, 0.35))), 0.0) * 0.16 * inTunnel;
  float amb = mix(0.52, u_isDark > 0.5 ? 0.50 : 0.56, backWall) * cavAO;
  vec3 lit = col * (amb + (0.58 * ndl * shadow + rimBounce) * mix(1.0, 0.88, backWall));
  lit *= mix(0.88, 1.0, smoothstep(0.0, 0.45, hitCell.y - ${SURFACE}.0));
  lit += vec3(0.14, 0.10, 0.065) * wallWeight * max(ndl - 0.50, 0.0) * shadow * (u_isDark > 0.5 ? 0.55 : 0.85);
  outColor = vec4(lit, 1.0);
}`;

const GLASS_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
uniform mat4 u_mvp;
uniform vec4 u_rect; // sx0, sx1, glassTop, sy1
uniform float u_glassZ;
out vec2 v_uv;
void main() {
  v_uv = a_corner * 0.5 + 0.5;
  gl_Position = u_mvp * vec4(mix(u_rect.x, u_rect.y, v_uv.x), -mix(u_rect.z, u_rect.w, v_uv.y), u_glassZ, 1.0);
}`;

const GLASS_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform float u_yaw, u_isDark;
out vec4 outColor;
void main() {
  float diag = v_uv.x * 0.72 + v_uv.y * 0.55 + u_yaw * 0.35;
  float sheen = exp(-pow((diag - 0.42) * 8.5, 2.0)) * 0.065 + exp(-pow((diag - 0.57) * 18.0, 2.0)) * 0.04;
  vec2 e = min(v_uv, 1.0 - v_uv);
  float edge = 1.0 - smoothstep(0.0, 0.014, min(e.x, e.y));
  float alpha = sheen * (u_isDark > 0.5 ? 0.65 : 1.0) + edge * (u_isDark > 0.5 ? 0.12 : 0.16);
  if (alpha < 0.003) discard;
  outColor = vec4(u_isDark > 0.5 ? vec3(0.78, 0.86, 0.84) : vec3(1.0, 0.99, 0.96), alpha);
}`;

// Instanced pass shared by cell food seeds (kind = 1) and ants + jaw seed + soil grain (kind = 0).
const ANT3D_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_posHead; // x, y, z, heading/angle
layout(location = 1) in vec4 a_meta;    // step, flags, size, kind (0 = ant, 1 = cell seed)
uniform mat4 u_mvp;
uniform float u_shadow, u_seedR, u_jawMin;
uniform vec3 u_light;
out vec2 v_uv, v_local;
out float v_worldX;
flat out vec2 v_heading;
flat out float v_mirror, v_cell, v_flags, v_part; // part: 0 = ant, 1 = food seed, 2 = soil grain
void main() {
  const vec2 CORNER[6] = vec2[6](vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0));
  vec2 uv = CORNER[gl_VertexID % 6];
  float h = a_posHead.w;
  vec2 dir = vec2(cos(h), -sin(h)), side = vec2(-dir.y, dir.x);
  if (a_meta.w > 0.5) {
    vec2 local = (uv - 0.5) * 2.2;
    vec3 world = a_posHead.xyz + vec3((dir * local.x + side * local.y) * u_seedR, 0.0);
    v_uv = uv; v_local = local; v_worldX = world.x; v_heading = vec2(1.0, 0.0); v_mirror = 1.0; v_cell = 0.0; v_flags = 0.0; v_part = 1.0;
    gl_Position = u_mvp * vec4(world, 1.0);
    return;
  }
  int flags = int(a_meta.y + 0.5);
  int part = gl_VertexID / 6; // 0 = ant, 1 = jaw food seed, 2 = jaw soil grain
  if ((part == 1 && ((flags & ${HAS_FOOD}) == 0 || u_shadow > 0.5)) || (part == 2 && ((flags & 1) == 0 || u_shadow > 0.5))) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  int stepIdx = int(a_meta.x + 0.5) & 15;
  float mirror = stepIdx >= 8 ? -1.0 : 1.0, unit = a_meta.z / 12.0;
  vec2 local;
  vec3 world;
  if (part == 0) {
    local = (uv - 0.5) * 16.0;
    world = a_posHead.xyz + vec3((dir * local.x + side * local.y) * unit, 0.0);
    if (u_shadow > 0.5) world += vec3(-u_light.x * 0.42, -u_light.y * 0.42, -0.35);
  } else if (part == 1) {
    local = (uv - 0.5) * 2.2;
    float sr = max(2.3 * unit, u_jawMin);
    vec2 sd = vec2(cos(h + 0.5), -sin(h + 0.5)), ss = vec2(-sd.y, sd.x);
    world = a_posHead.xyz + vec3(dir * 6.6 * unit + (sd * local.x + ss * local.y) * sr, 0.06);
  } else {
    local = (uv - 0.5) * 2.2;
    float gr = max(2.0 * unit, u_jawMin * 0.9);
    world = a_posHead.xyz + vec3(dir * 6.3 * unit + (dir * local.x + side * local.y) * gr, 0.06);
  }
  v_uv = vec2(uv.x, mirror > 0.0 ? uv.y : 1.0 - uv.y);
  v_local = local;
  v_worldX = world.x;
  v_heading = vec2(cos(h), sin(h));
  v_mirror = mirror;
  v_cell = float(stepIdx & 7);
  v_flags = a_meta.y;
  v_part = float(part);
  gl_Position = u_mvp * vec4(world, 1.0);
}`;

const ANT3D_FS = `#version 300 es
precision highp float;
in vec2 v_uv, v_local;
in float v_worldX;
flat in vec2 v_heading;
flat in float v_mirror, v_cell, v_flags, v_part;
uniform sampler2D u_close;
uniform vec2 u_slabX;
uniform float u_hasSheet, u_shadow, u_colonyB;
uniform vec3 u_tunnelBase, u_tunnelSpot, u_surfBase, u_surfSpot, u_grainFill, u_grainDark, u_seedFill, u_seedEdge, u_light;
uniform vec3 u_seed2Fill, u_seed2Edge;
out vec4 outColor;
void main() {
  if (v_worldX < u_slabX.x || v_worldX > u_slabX.y) discard;
  if (v_part > 1.5) {
    float r = length(v_local);
    if (r > 1.0) discard;
    vec3 N = normalize(vec3(v_local.x, -v_local.y, sqrt(max(0.0, 1.0 - r * r))));
    float lit = 0.52 + 0.55 * max(dot(N, u_light), 0.0);
    outColor = vec4(mix(u_grainFill, u_grainDark, smoothstep(0.65, 1.0, r)) * lit, 1.0 - smoothstep(0.84, 1.0, r));
    return;
  }
  if (v_part > 0.5 && (int(v_flags + 0.5) & ${SECOND_KIND}) != 0) {
    // The second food of Two harvests, held in the jaws: a diamond
    float d = abs(v_local.x) + abs(v_local.y) / 0.78;
    if (d > 1.0) discard;
    outColor = vec4(mix(u_seed2Fill, u_seed2Edge, smoothstep(0.55, 0.9, d)), 1.0);
    return;
  }
  if (v_part > 0.5) {
    vec2 e = vec2(v_local.x, v_local.y / 0.66);
    float r = length(e);
    if (r > 1.0) discard;
    vec3 N = normalize(vec3(e.x, -e.y, sqrt(max(0.0, 1.0 - r * r))));
    float diff = max(dot(N, u_light), 0.0);
    float edge = smoothstep(0.68, 0.92, r);
    vec3 col = mix(u_seedFill * (0.76 + 0.36 * diff), u_seedEdge * (0.68 + 0.32 * diff), edge);
    vec3 H = normalize(u_light + vec3(0.0, 0.0, 1.0));
    col += vec3(0.16, 0.14, 0.06) * pow(max(dot(N, H), 0.0), 14.0) * (1.0 - edge);
    outColor = vec4(col, 1.0 - smoothstep(0.88, 1.0, r));
    return;
  }
  bool onTop = (int(v_flags + 0.5) & ${ON_HEAP}) != 0;
  vec3 base = onTop ? u_surfBase : u_tunnelBase;
  vec3 spot = onTop ? u_surfSpot : u_tunnelSpot;
  if (u_hasSheet < 0.5) {
    float d = min(length((v_local - vec2(-3.4, 0.0)) / vec2(2.7, 1.9)),
      min(length((v_local - vec2(0.3, 0.0)) / vec2(1.6, 1.1)), length((v_local - vec2(3.8, 0.0)) / vec2(1.8, 1.6))));
    float a = 1.0 - smoothstep(0.85, 1.05, d);
    if (a < 0.02) discard;
    outColor = u_shadow > 0.5 ? vec4(0.0, 0.0, 0.0, a * 0.34) : vec4(base, a);
    return;
  }
  vec2 uv = (vec2(mod(v_cell, 4.0), floor(v_cell / 4.0)) + v_uv) / vec2(8.0, 4.0);
  vec3 surf = texture(u_close, uv).rgb, mask = texture(u_close, uv + vec2(0.5, 0.0)).rgb;
  float cover = mask.r * step(0.02, min(min(v_uv.x, v_uv.y), 1.0 - max(v_uv.x, v_uv.y)));
  if (cover < 0.02) discard;
  if (u_shadow > 0.5) { outColor = vec4(0.04, 0.02, 0.01, cover * (onTop ? 0.28 : 0.42)); return; }
  float material = mask.g * 3.0;
  vec2 n = surf.rg * 2.0 - 1.0;
  n.y *= v_mirror;
  vec3 N = normalize(vec3(n.x * v_heading.x - n.y * v_heading.y, -(n.x * v_heading.y + n.y * v_heading.x), sqrt(max(0.0, 1.0 - dot(n, n)))));
  float light = (0.58 + 0.42 * surf.b) * (0.68 + 0.52 * max(dot(N, u_light), 0.0)) * (material < 0.5 ? 0.9 : 1.0);
  vec3 col = base;
  if (u_colonyB > 0.5 && material > 1.5) col = mix(spot, col, smoothstep(0.56, 0.66, length((v_local + vec2(3.5, 0.0)) / vec2(2.5, 1.7))));
  col *= light;
  if (material > 0.5) col += vec3(0.22) * pow(max(dot(N, normalize(u_light + vec3(0.0, 0.0, 1.0))), 0.0), 18.0);
  outColor = vec4(col, cover);
}`;

const UI_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
uniform vec2 u_center, u_size;
uniform float u_radius;
out vec2 v_px;
void main() {
  float pad = u_radius + 6.0;
  vec2 p = u_center + a_corner * pad;
  v_px = a_corner * pad;
  gl_Position = vec4((p.x / u_size.x) * 2.0 - 1.0, 1.0 - (p.y / u_size.y) * 2.0, 0.0, 1.0);
}`;

const UI_FS = `#version 300 es
precision highp float;
in vec2 v_px;
uniform float u_radius, u_mode; // 0 = ring, 1 = crosshair
uniform vec3 u_ring, u_edge;
out vec4 outColor;
void main() {
  float d;
  if (u_mode < 0.5) {
    d = abs(length(v_px) - u_radius);
  } else {
    vec2 a = abs(v_px);
    float h = step(4.0, a.x) * (1.0 - step(12.5, a.x)), v = step(4.0, a.y) * (1.0 - step(12.5, a.y));
    d = min(h > 0.5 ? a.y : 99.0, v > 0.5 ? a.x : 99.0);
  }
  float outer = 1.0 - smoothstep(1.8, 2.7, d);
  if (outer < 0.01) discard;
  outColor = vec4(mix(u_edge, u_ring, 1.0 - smoothstep(0.8, 1.5, d)), outer);
}`;

// --- Pre-converted RGB palettes (zero per-frame hex parsing) ---
function buildPalette(T, extra) {
  return {
    ...extra,
    soil: T.soil.map((c) => c.map((v) => v / 255)),
    pebble: hexRgb(T.pebble), loose: hexRgb(T.loose), looseDark: hexRgb(T.looseDark),
    grain: hexRgb(T.grain), grainDark: hexRgb(T.grainDark), grass: hexRgb(T.grass),
    skyTop: hexRgb(T.skyTop), skyLow: hexRgb(T.skyLow), wall: hexRgb(T.wall), open: hexRgb(T.open),
    ring: hexRgb(T.ring), ringEdge: hexRgb(T.ringEdge),
    tunnelAnt: T.tunnelAnt.map((pair) => pair.map(hexRgb)),
    surfaceAnt: T.surfaceAnt.map((pair) => pair.map(hexRgb)),
  };
}
const PALETTES = {
  light: buildPalette(THEMES.light, { bgTop: hexRgb("#ebe4d5"), bgBot: hexRgb("#dcd2be"), frame: hexRgb("#5c432d"), shadowAlpha: 0.24 }),
  dark: buildPalette(THEMES.dark, { bgTop: hexRgb("#111612"), bgBot: hexRgb("#1b211c"), frame: hexRgb("#3a3228"), shadowAlpha: 0.42 }),
};

async function loadCloseTexture(gl) {
  if (typeof createImageBitmap !== "function" || typeof atob !== "function") return null;
  const bytes = Uint8Array.from(atob(SHEETS.close.data), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/webp" }), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  if (gl.isContextLost()) { bitmap.close(); return null; }
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, bitmap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 3);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.generateMipmap(gl.TEXTURE_2D);
  bitmap.close();
  return tex;
}

/**
 * Create a WebGL2 renderer for the 3D ant farm canvas.
 * Returns null without a GPU / WebGL2 (unless ?draw=webgl overrides) or if shader setup fails.
 */
export function createFarm3DRenderer(canvas, { onReady, onLost, onRestored } = {}) {
  const forced = Boolean(globalThis.location?.search?.includes("draw=webgl"));
  let gl = null;
  try {
    gl = canvas.getContext("webgl2", {
      alpha: false, antialias: true, depth: true, powerPreference: "high-performance",
      preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: !forced,
    });
  } catch {
    return null;
  }
  if (!gl) return null;
  if (!forced) {
    const dbg = gl.getExtension?.("WEBGL_debug_renderer_info");
    const name = gl.getParameter?.(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || "";
    if (SOFTWARE.test(name)) {
      gl.getExtension?.("WEBGL_lose_context")?.loseContext();
      return null;
    }
  }

  let res = null, lost = false, closeTex = null, loadingSheet = false, lastView = null;
  let uploadedDigKey = "", uploadedMeshKey = "", uploadedFoodKey = "";
  let meshVertCount = 0, seedCount = 0;
  const soilField = new Uint8Array(FIELD_W * FIELD_H);
  const antData = new Float32Array(MAX_ANTS_3D * INST_FLOATS);
  let seedData = new Float32Array(1024 * INST_FLOATS);

  function makeVao(data, attribs, usage = gl.STATIC_DRAW) {
    const buf = gl.createBuffer();
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    if (data !== null) gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    for (const [loc, size, stride, offset, divisor] of attribs) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
      if (divisor) gl.vertexAttribDivisor(loc, divisor);
    }
    gl.bindVertexArray(null);
    return { vao, buf };
  }

  function initResources() {
    const bgProg = createProgram(gl, BACKDROP_VS, BACKDROP_FS);
    const shProg = createProgram(gl, SHADOW_VS, SHADOW_FS);
    const meshProg = createProgram(gl, MESH_VS, MESH_FS);
    const pomProg = createProgram(gl, POM_VS, POM_FS);
    const glassProg = createProgram(gl, GLASS_VS, GLASS_FS);
    const antProg = createProgram(gl, ANT3D_VS, ANT3D_FS);
    const uiProg = createProgram(gl, UI_VS, UI_FS);

    const emptyVao = gl.createVertexArray();
    const quad = makeVao(new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), [[0, 2, 0, 0, 0]]);
    const mesh = makeVao(null, [[0, 3, 32, 0, 0], [1, 3, 32, 12, 0], [2, 2, 32, 24, 0]], gl.DYNAMIC_DRAW);
    const instAttribs = [[0, 4, INST_FLOATS * 4, 0, 1], [1, 4, INST_FLOATS * 4, 16, 1]];
    const ants = makeVao(antData.byteLength, instAttribs, gl.DYNAMIC_DRAW);
    const seeds = makeVao(seedData.byteLength, instAttribs, gl.DYNAMIC_DRAW);

    const tunnelTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tunnelTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, FIELD_W, FIELD_H, 0, gl.RED, gl.UNSIGNED_BYTE, soilField);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    uploadedDigKey = uploadedMeshKey = uploadedFoodKey = "";
    closeTex = null;
    loadingSheet = true;
    loadCloseTexture(gl).then((tex) => {
      closeTex = tex;
      loadingSheet = false;
      if (tex) onReady?.();
    }).catch(() => { loadingSheet = false; });

    const vec3s = (u, vals) => { for (const k in vals) gl.uniform3fv(u[k], vals[k]); };
    return {
      vec3s,
      bgProg, shProg, meshProg, pomProg, glassProg, antProg, uiProg,
      emptyVao, quadVao: quad.vao, meshVao: mesh.vao, meshBuf: mesh.buf,
      antVao: ants.vao, antBuf: ants.buf, seedVao: seeds.vao, seedBuf: seeds.buf, tunnelTex,
      uBg: uniforms(gl, bgProg, ["u_top", "u_bot"]),
      uSh: uniforms(gl, shProg, ["u_mvp", "u_box", "u_alpha"]),
      uMesh: uniforms(gl, meshProg, ["u_mvp", "u_light", "u_soil0", "u_soil1", "u_soil2", "u_pebble",
        "u_loose", "u_looseDark", "u_grain", "u_grainDark", "u_frame", "u_grass", "u_skyTop", "u_skyLow", "u_open",
        "u_halfD", "u_glassTop", "u_isDark"]),
      uPom: uniforms(gl, pomProg, ["u_tunnelTex", "u_mvp", "u_camPos", "u_light", "u_slab", "u_frontZ", "u_tunnelDepth",
        "u_soil0", "u_soil1", "u_soil2", "u_pebble", "u_wallTint", "u_isDark"]),
      uGlass: uniforms(gl, glassProg, ["u_mvp", "u_rect", "u_glassZ", "u_yaw", "u_isDark"]),
      uAnt: uniforms(gl, antProg, ["u_mvp", "u_slabX", "u_shadow", "u_seedR", "u_jawMin", "u_light", "u_close", "u_hasSheet",
        "u_colonyB", "u_tunnelBase", "u_tunnelSpot", "u_surfBase", "u_surfSpot",
        "u_grainFill", "u_grainDark", "u_seedFill", "u_seedEdge",
        "u_seed2Fill", "u_seed2Edge"]),
      uUi: uniforms(gl, uiProg, ["u_center", "u_size", "u_radius", "u_mode", "u_ring", "u_edge"]),
    };
  }

  try { res = initResources(); } catch (err) { console.error("3D ant farm WebGL2 setup failed:", err); return null; }

  canvas.addEventListener("webglcontextlost", (ev) => {
    ev.preventDefault();
    lost = true; res = null; closeTex = null;
    onLost?.();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    try { res = initResources(); lost = false; onRestored?.(); }
    catch { lost = true; res = null; onLost?.(); }
  });

  return {
    get lastView() { return lastView; },

    render(farm, colony, slabW, slabH, dpr, angles) {
      if (lost || !res || gl.isContextLost()) return null;
      const pw = Math.max(1, Math.round(slabW * dpr)), ph = Math.max(1, Math.round(slabH * dpr));
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      gl.viewport(0, 0, pw, ph);

      const { nest, heights, motion, crowd } = farm;
      const P = colony.dark ? PALETTES.dark : PALETTES.light;
      const b = colony.index, isDark = colony.dark ? 1 : 0;
      const v = computeFarm3DView(farm, slabW / Math.max(1, slabH), angles);
      lastView = v;

      // Rebuild carved tunnel field and exterior mesh only when dug soil or slab bounds change.
      const digKey = `${nest.key}:${nest.digVersion ?? nest.soilVersion}`;
      if (digKey !== uploadedDigKey) {
        uploadedDigKey = digKey;
        buildSoilField(nest.soil, soilField);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, res.tunnelTex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FIELD_W, FIELD_H, gl.RED, gl.UNSIGNED_BYTE, soilField);
      }
      const meshKey = `${digKey}:${v.sx0.toFixed(1)}:${v.sx1.toFixed(1)}:${v.sy1.toFixed(1)}:${v.glassTop.toFixed(1)}:${v.halfD.toFixed(1)}`;
      if (meshKey !== uploadedMeshKey) {
        uploadedMeshKey = meshKey;
        const verts = buildSlabMesh(v, heights);
        meshVertCount = verts.length / 8;
        gl.bindBuffer(gl.ARRAY_BUFFER, res.meshBuf);
        gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
      }
      // Rebuild food seed instances only when food cells or tunnel floor depth change.
      const foodKey = nest.food ? `${nest.key}:${nest.soilVersion}:${nest.foodVersion}:${v.seedZ.toFixed(2)}` : "";
      if (foodKey !== uploadedFoodKey) {
        uploadedFoodKey = foodKey;
        if (nest.food) {
          const built = buildFoodSeeds(nest.food, v.seedZ, seedData);
          seedData = built.data;
          seedCount = built.count;
          if (seedCount > 0) {
            gl.bindBuffer(gl.ARRAY_BUFFER, res.seedBuf);
            gl.bufferData(gl.ARRAY_BUFFER, seedData.subarray(0, seedCount * INST_FLOATS), gl.DYNAMIC_DRAW);
          }
        } else {
          seedCount = 0;
        }
      }

      gl.clearDepth(1.0);
      gl.clear(gl.DEPTH_BUFFER_BIT);

      // 1. Studio backdrop
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.useProgram(res.bgProg);
      gl.bindVertexArray(res.emptyVao);
      res.vec3s(res.uBg, { u_top: P.bgTop, u_bot: P.bgBot });
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 2. Soft 3D ground shadow beneath the slab
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(res.shProg);
      gl.bindVertexArray(res.quadVao);
      gl.uniformMatrix4fv(res.uSh.u_mvp, false, v.mvp);
      gl.uniform4f(res.uSh.u_box, v.sx0, v.sx1, -v.sy1, v.halfD);
      gl.uniform1f(res.uSh.u_alpha, P.shadowAlpha);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // 3. Solid 3D slab exterior, frame rails, 3D heaps, grass and back sky
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.useProgram(res.meshProg);
      gl.bindVertexArray(res.meshVao);
      gl.uniformMatrix4fv(res.uMesh.u_mvp, false, v.mvp);
      res.vec3s(res.uMesh, {
        u_light: LIGHT_DIR, u_soil0: P.soil[0], u_soil1: P.soil[1], u_soil2: P.soil[2], u_pebble: P.pebble,
        u_loose: P.loose, u_looseDark: P.looseDark, u_grain: P.grain, u_grainDark: P.grainDark,
        u_frame: P.frame, u_grass: P.grass, u_skyTop: P.skyTop, u_skyLow: P.skyLow, u_open: P.open,
      });
      gl.uniform1f(res.uMesh.u_halfD, v.halfD);
      gl.uniform1f(res.uMesh.u_glassTop, v.glassTop);
      gl.uniform1f(res.uMesh.u_isDark, isDark);
      gl.drawArrays(gl.TRIANGLES, 0, meshVertCount);

      // 4. Front carved soil face (raymarched POM with true gl_FragDepth)
      gl.useProgram(res.pomProg);
      gl.bindVertexArray(res.quadVao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, res.tunnelTex);
      gl.uniform1i(res.uPom.u_tunnelTex, 0);
      gl.uniformMatrix4fv(res.uPom.u_mvp, false, v.mvp);
      res.vec3s(res.uPom, {
        u_camPos: v.camPos, u_light: LIGHT_DIR, u_soil0: P.soil[0], u_soil1: P.soil[1], u_soil2: P.soil[2],
        u_pebble: P.pebble, u_wallTint: P.wall,
      });
      gl.uniform4f(res.uPom.u_slab, v.sx0, v.sx1, v.sy0, v.sy1);
      gl.uniform1f(res.uPom.u_frontZ, v.halfD - 0.01);
      gl.uniform1f(res.uPom.u_tunnelDepth, v.tunnelDepth);
      gl.uniform1f(res.uPom.u_isDark, isDark);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // 5. Food seeds in cells + ants (with carried food seeds and soil grains)
      const ppc = slabW / Math.max(1, farm.view.w);
      const antLen = Math.max(ANT_CELLS, ANT_MIN_PX / ppc);
      crowd.fill(0);
      const most = farm.camera.zoom > 1.8 ? PER_CELL_CLOSE : PER_CELL;
      let n = 0, chosenSlot = -1, chosenOnTop = false;
      for (let i = 0; i < nest.antCount; i++) {
        const o = i * NEST_ANT_STRIDE, id = nest.ants[o], k = id & (SLOTS - 1);
        const ax = motion.x[k], ay = motion.y[k], flags = nest.ants[o + 4];
        if (!antInsideSlab(ax, ay, v)) continue;
        const onTop = (flags & ON_HEAP) !== 0;
        if (id === nest.selectedId) { chosenSlot = k; chosenOnTop = onTop; }
        const cell = nest.ants[o + 2] * NEST_COLS + nest.ants[o + 1];
        if (crowd[cell] >= most && id !== nest.selectedId && !nest.hurt?.has(id)) continue;
        crowd[cell]++;
        if (n >= MAX_ANTS_3D) break;
        const base = n * INST_FLOATS;
        antData[base] = ax;
        antData[base + 1] = -ay;
        antData[base + 2] = onTop ? v.antSurfaceZ : v.antTunnelZ;
        antData[base + 3] = motion.heading[k];
        antData[base + 4] = nest.reducedMotion ? 2 : Math.floor(motion.walked[k] * 16) & 15;
        antData[base + 5] = flags;
        antData[base + 6] = antLen;
        antData[base + 7] = 0;
        n++;
      }

      gl.enable(gl.BLEND);
      gl.depthMask(false);
      if (nest.water) { // under food and ants
        res.water ??= createWaterPass(gl);
        res.water.draw({
          water: nest.water, key: `${nest.key}:${nest.waterVersion}`, matrix: v.mvp, depth: v.seedZ - 0.05,
          theme: colony.dark ? "dark" : "light", atX: holeX, atY: holeY,
        });
      }
      if (seedCount > 0 || n > 0) {
        gl.useProgram(res.antProg);
        gl.uniformMatrix4fv(res.uAnt.u_mvp, false, v.mvp);
        gl.uniform2f(res.uAnt.u_slabX, v.sx0, v.sx1);
        res.vec3s(res.uAnt, { u_light: LIGHT_DIR, u_seedFill: SEED_FILL_RGB, u_seedEdge: SEED_EDGE_RGB });
        const second = SECOND_FOOD[colony.dark ? "dark" : "light"];
        res.vec3s(res.uAnt, { u_seed2Fill: hexRgb(second.fill), u_seed2Edge: hexRgb(second.edge) });
        gl.uniform1f(res.uAnt.u_seedR, Math.max(0.25, 1.3 / ppc));
        gl.uniform1f(res.uAnt.u_jawMin, 1.8 / ppc);
        if (seedCount > 0) {
          gl.bindVertexArray(res.seedVao);
          gl.uniform1f(res.uAnt.u_shadow, 0);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, seedCount);
        }
        if (n > 0) {
          gl.bindBuffer(gl.ARRAY_BUFFER, res.antBuf);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, antData, 0, n * INST_FLOATS);
          gl.bindVertexArray(res.antVao);
          gl.uniform1f(res.uAnt.u_hasSheet, closeTex ? 1 : 0);
          if (closeTex) {
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, closeTex);
            gl.uniform1i(res.uAnt.u_close, 1);
          }
          gl.uniform1f(res.uAnt.u_colonyB, b === 1 ? 1 : 0);
          res.vec3s(res.uAnt, {
            u_tunnelBase: P.tunnelAnt[b][0], u_tunnelSpot: P.tunnelAnt[b][1],
            u_surfBase: P.surfaceAnt[b][0], u_surfSpot: P.surfaceAnt[b][1],
            u_grainFill: P.grain, u_grainDark: P.grainDark,
          });
          gl.uniform1f(res.uAnt.u_shadow, 1);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
          gl.uniform1f(res.uAnt.u_shadow, 0);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 18, n);
        }
      }

      // 6. Subtle front glass reflection sheen & inner rim
      gl.useProgram(res.glassProg);
      gl.bindVertexArray(res.quadVao);
      gl.uniformMatrix4fv(res.uGlass.u_mvp, false, v.mvp);
      gl.uniform4f(res.uGlass.u_rect, v.sx0, v.sx1, v.glassTop, v.sy1);
      gl.uniform1f(res.uGlass.u_glassZ, v.halfD + 0.03);
      gl.uniform1f(res.uGlass.u_yaw, angles.yaw);
      gl.uniform1f(res.uGlass.u_isDark, isDark);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // 7. Crisp screen-space selection ring & keyboard crosshair over the 3D scene
      if (farm.cursor.shown || chosenSlot >= 0) {
        gl.disable(gl.DEPTH_TEST);
        gl.useProgram(res.uiProg);
        gl.bindVertexArray(res.quadVao);
        gl.uniform2f(res.uUi.u_size, slabW, slabH);
        gl.uniform3fv(res.uUi.u_ring, P.ring);
        gl.uniform3fv(res.uUi.u_edge, P.ringEdge);
        if (farm.cursor.shown) {
          const cp = projectPoint(v.mvp, farm.cursor.x, -farm.cursor.y, v.halfD + 0.05);
          if (cp) {
            gl.uniform2f(res.uUi.u_center, cp.fx * slabW, cp.fy * slabH);
            gl.uniform1f(res.uUi.u_radius, 12);
            gl.uniform1f(res.uUi.u_mode, 1);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
          }
        }
        if (chosenSlot >= 0) {
          const sp = projectPoint(v.mvp, motion.x[chosenSlot], -motion.y[chosenSlot], chosenOnTop ? v.antSurfaceZ : v.antTunnelZ);
          if (sp) {
            gl.uniform2f(res.uUi.u_center, sp.fx * slabW, sp.fy * slabH);
            gl.uniform1f(res.uUi.u_radius, Math.max(10, antLen * ppc * 0.85));
            gl.uniform1f(res.uUi.u_mode, 0);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
          }
        }
      }

      gl.depthMask(true);
      gl.bindVertexArray(null);
      return { ok: true, moving: loadingSheet };
    },
  };
}
