// Tilted 3D WebGL2 view of the ant farm slab. Zero external packages or assets:
// the engine's own soil grid drives a raymarched carved tunnel relief, 3D surface
// heaps and frame, and the field's baked ant sprites walk inside the channels.

import { createProgram, uniforms } from "./gl.js";
import { SHEETS } from "./sheets.js";
import {
  NEST_COLS,
  NEST_ROWS,
  NEST_ANT_STRIDE,
  SURFACE,
  CELL,
  THEMES,
  noise,
  holeX,
  holeY,
  smoothTop,
} from "./farm.js";

const SOIL_ROWS = NEST_ROWS - SURFACE; // 84 rows of soil (44..127)
const FIELD_SCALE = 4; // 4 texels per soil cell -> 768 x 336 for smooth rounded tunnel walls
export const FIELD_W = NEST_COLS * FIELD_SCALE;
export const FIELD_H = SOIL_ROWS * FIELD_SCALE;

// Start angle and hard limits so the slab is never seen from behind or edge-on.
export const DEFAULT_YAW = -0.26; // ~-15 deg: reveals left slab thickness
export const DEFAULT_PITCH = 0.22; // ~+12.6 deg: reveals top soil surface and heaps
export const YAW_MIN = -0.72; // ~-41 deg
export const YAW_MAX = 0.72; // ~+41 deg
export const PITCH_MIN = -0.32; // ~-18 deg
export const PITCH_MAX = 0.58; // ~+33 deg

export const NOTE_3D = "The slab thickness is an illustration; the tunnels are the real ones.";
export const FALLBACK_NO_WEBGL = "3D view needs WebGL2, so the flat view is shown.";
export const FALLBACK_LOST = "3D graphics were lost, so the flat view is shown.";
export const FALLBACK_STANDIN = "3D view needs the main engine, not the JavaScript stand-in.";
export const FALLBACK_NO_DIG = "3D view needs dug tunnels, so the flat view is shown.";

const FOV_RAD = (34 * Math.PI) / 180;
const ENTRANCE = 96.5;
const ANT_CELLS = 1.65;
const ANT_MIN_PX = 8.5;
const SLOTS = 65536;
const MAX_ANTS_3D = 2000;
const PER_CELL = 1;
const PER_CELL_CLOSE = 2;
const ANT_FLOATS = 8; // x, y, z, heading, step, flags, size, pad
const LIGHT_DIR = normalize3([-0.46, 0.58, 0.67]);

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function normalize3(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function hexRgb(s) {
  return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
}

/** Clamp turn (yaw) and tilt (pitch) so the slab is never seen edge-on or from behind. */
export function clampAngles(yaw, pitch) {
  return {
    yaw: clamp(Number.isFinite(yaw) ? yaw : DEFAULT_YAW, YAW_MIN, YAW_MAX),
    pitch: clamp(Number.isFinite(pitch) ? pitch : DEFAULT_PITCH, PITCH_MIN, PITCH_MAX),
  };
}

/** Turn and tilt state for one 3D farm view. With reducedMotion, angles jump with zero easing. */
export function createFarm3DState() {
  let yaw = DEFAULT_YAW;
  let pitch = DEFAULT_PITCH;
  let targetYaw = DEFAULT_YAW;
  let targetPitch = DEFAULT_PITCH;
  return {
    get yaw() { return yaw; },
    get pitch() { return pitch; },
    get targetYaw() { return targetYaw; },
    get targetPitch() { return targetPitch; },
    isAtStart() {
      return Math.abs(targetYaw - DEFAULT_YAW) < 1e-3 && Math.abs(targetPitch - DEFAULT_PITCH) < 1e-3;
    },
    turn(dyaw, dpitch, reduced = false) {
      const next = clampAngles(targetYaw + dyaw, targetPitch + dpitch);
      targetYaw = next.yaw;
      targetPitch = next.pitch;
      if (reduced) {
        yaw = targetYaw;
        pitch = targetPitch;
      }
    },
    set(nextYaw, nextPitch, reduced = false) {
      const next = clampAngles(nextYaw, nextPitch);
      targetYaw = next.yaw;
      targetPitch = next.pitch;
      if (reduced) {
        yaw = targetYaw;
        pitch = targetPitch;
      }
    },
    reset(reduced = false) {
      targetYaw = DEFAULT_YAW;
      targetPitch = DEFAULT_PITCH;
      if (reduced) {
        yaw = targetYaw;
        pitch = targetPitch;
      }
    },
    /** Advance smooth angle settling. Returns true while still easing. */
    step(dt, reduced = false) {
      if (reduced) {
        yaw = targetYaw;
        pitch = targetPitch;
        return false;
      }
      const dy = targetYaw - yaw;
      const dp = targetPitch - pitch;
      if (Math.abs(dy) + Math.abs(dp) < 5e-4) {
        yaw = targetYaw;
        pitch = targetPitch;
        return false;
      }
      const k = 1 - Math.exp(-clamp(dt, 0, 100) / 55);
      yaw += dy * k;
      pitch += dp * k;
      return true;
    },
  };
}

// --- Minimal column-major 4x4 matrix math ---
export function mat4Perspective(fovy, aspect, near, far, out = new Float32Array(16)) {
  const f = 1 / Math.tan(fovy * 0.5);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / Math.max(aspect, 1e-4);
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

export function mat4LookAt(eye, target, up, out = new Float32Array(16)) {
  let fx = target[0] - eye[0], fy = target[1] - eye[1], fz = target[2] - eye[2];
  const fl = Math.hypot(fx, fy, fz) || 1;
  fx /= fl; fy /= fl; fz /= fl;
  let rx = fy * up[2] - fz * up[1], ry = fz * up[0] - fx * up[2], rz = fx * up[1] - fy * up[0];
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl; ry /= rl; rz /= rl;
  const ux = ry * fz - rz * fy, uy = rz * fx - rx * fz, uz = rx * fy - ry * fx;
  out[0] = rx; out[1] = ux; out[2] = -fx; out[3] = 0;
  out[4] = ry; out[5] = uy; out[6] = -fy; out[7] = 0;
  out[8] = rz; out[9] = uz; out[10] = -fz; out[11] = 0;
  out[12] = -(rx * eye[0] + ry * eye[1] + rz * eye[2]);
  out[13] = -(ux * eye[0] + uy * eye[1] + uz * eye[2]);
  out[14] = fx * eye[0] + fy * eye[1] + fz * eye[2];
  out[15] = 1;
  return out;
}

export function mat4Mul(a, b, out = new Float32Array(16)) {
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4], b1 = b[col * 4 + 1], b2 = b[col * 4 + 2], b3 = b[col * 4 + 3];
    out[col * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

export function mat4Invert(m, out = new Float32Array(16)) {
  const m00 = m[0], m01 = m[1], m02 = m[2], m03 = m[3];
  const m10 = m[4], m11 = m[5], m12 = m[6], m13 = m[7];
  const m20 = m[8], m21 = m[9], m22 = m[10], m23 = m[11];
  const m30 = m[12], m31 = m[13], m32 = m[14], m33 = m[15];
  const b00 = m00 * m11 - m01 * m10, b01 = m00 * m12 - m02 * m10, b02 = m00 * m13 - m03 * m10;
  const b03 = m01 * m12 - m02 * m11, b04 = m01 * m13 - m03 * m11, b05 = m02 * m13 - m03 * m12;
  const b06 = m20 * m31 - m21 * m30, b07 = m20 * m32 - m22 * m30, b08 = m20 * m33 - m23 * m30;
  const b09 = m21 * m32 - m22 * m31, b10 = m21 * m33 - m23 * m31, b11 = m22 * m33 - m23 * m32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-12) return null;
  det = 1 / det;
  out[0] = (m11 * b11 - m12 * b10 + m13 * b09) * det;
  out[1] = (m02 * b10 - m01 * b11 - m03 * b09) * det;
  out[2] = (m31 * b05 - m32 * b04 + m33 * b03) * det;
  out[3] = (m22 * b04 - m21 * b05 - m23 * b03) * det;
  out[4] = (m12 * b08 - m10 * b11 - m13 * b07) * det;
  out[5] = (m00 * b11 - m02 * b08 + m03 * b07) * det;
  out[6] = (m32 * b02 - m30 * b05 - m33 * b01) * det;
  out[7] = (m20 * b05 - m22 * b02 + m23 * b01) * det;
  out[8] = (m10 * b10 - m11 * b08 + m13 * b06) * det;
  out[9] = (m01 * b08 - m00 * b10 - m03 * b06) * det;
  out[10] = (m30 * b04 - m31 * b02 + m33 * b00) * det;
  out[11] = (m21 * b02 - m20 * b04 - m23 * b00) * det;
  out[12] = (m11 * b07 - m10 * b09 - m12 * b06) * det;
  out[13] = (m00 * b09 - m01 * b07 + m02 * b06) * det;
  out[14] = (m31 * b01 - m30 * b03 - m32 * b00) * det;
  out[15] = (m20 * b03 - m21 * b01 + m22 * b00) * det;
  return out;
}

/** Project a 3D world point (x, y, z) to normalized screen [0..1] (top-left origin). */
export function projectPoint(mvp, x, y, z) {
  const cx = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12];
  const cy = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13];
  const cz = mvp[2] * x + mvp[6] * y + mvp[10] * z + mvp[14];
  const cw = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15];
  if (cw <= 1e-5) return null;
  return { fx: (cx / cw) * 0.5 + 0.5, fy: 0.5 - (cy / cw) * 0.5, ndcZ: cz / cw };
}

/** Intersect a screen ray at (fx, fy) in [0..1] with the plane z = planeZ. */
export function unprojectToPlane(invMvp, fx, fy, planeZ) {
  if (!invMvp) return null;
  const nx = fx * 2 - 1, ny = 1 - fy * 2;
  const unproj = (nz) => {
    const x = invMvp[0] * nx + invMvp[4] * ny + invMvp[8] * nz + invMvp[12];
    const y = invMvp[1] * nx + invMvp[5] * ny + invMvp[9] * nz + invMvp[13];
    const z = invMvp[2] * nx + invMvp[6] * ny + invMvp[10] * nz + invMvp[14];
    const w = invMvp[3] * nx + invMvp[7] * ny + invMvp[11] * nz + invMvp[15];
    return Math.abs(w) < 1e-6 ? null : [x / w, y / w, z / w];
  };
  const p0 = unproj(-1), p1 = unproj(1);
  if (!p0 || !p1) return null;
  const dz = p1[2] - p0[2];
  if (Math.abs(dz) < 1e-6) return null;
  const t = (planeZ - p0[2]) / dz;
  return { x: p0[0] + (p1[0] - p0[0]) * t, y: p0[1] + (p1[1] - p0[1]) * t };
}

/** Return the 8 outer 3D corners of the framed slab (soil + frame rails + heaps). */
export function slabBoundingCorners(v, heapHigh = 0) {
  const rail = clamp((v.sx1 - v.sx0) * 0.018, 0.42, 1.15);
  const railZ = v.halfD + rail * 0.25;
  const x0 = v.sx0 - rail, x1 = v.sx1 + rail;
  const y0 = -v.sy1 - rail;
  const heapTop = -(SURFACE - Math.max(0, heapHigh) - 0.6);
  const y1 = Math.max(-v.glassTop + rail * 0.45, heapTop);
  return [
    [x0, y0, -railZ], [x1, y0, -railZ], [x0, y1, -railZ], [x1, y1, -railZ],
    [x0, y0, railZ], [x1, y0, railZ], [x0, y1, railZ], [x1, y1, railZ],
  ];
}

/** Compute deterministic 3D camera matrices and slab dimensions from the farm's view and angles. */
export function computeFarm3DView(farm, slabAspect, angles, slabH = 0) {
  const { base, view, camera } = farm;
  const sx0 = clamp(base.x, 0, NEST_COLS);
  const sx1 = clamp(base.x + base.w, sx0 + 4, NEST_COLS);
  const sy0 = SURFACE;
  const sy1 = clamp(base.y + base.h, SURFACE + 8, NEST_ROWS);
  const glassTop = clamp(base.y, 0, SURFACE - 4);
  const slabW = sx1 - sx0;
  const slabHeightCells = sy1 - glassTop;
  // Illustrated slab thickness stays in crisp ant-farm proportions as the nest grows.
  const slabDepth = clamp(Math.min(slabW, slabHeightCells) * 0.16, 3.6, 10.5);
  const halfD = slabDepth * 0.5;
  const tunnelDepth = slabDepth * 0.56;
  const antTunnelZ = halfD - tunnelDepth * 0.62;
  const antSurfaceZ = halfD * 0.36;

  // Exact camera basis for the current (yaw, pitch) orbit direction.
  const cp = Math.cos(angles.pitch);
  const camDir = [Math.sin(angles.yaw) * cp, Math.sin(angles.pitch), Math.cos(angles.yaw) * cp];
  const fwd = [-camDir[0], -camDir[1], -camDir[2]]; // from camera toward scene
  const right = normalize3([fwd[1] * 0 - fwd[2] * 1, 0, fwd[0] * 1 - fwd[1] * 0]); // cross(fwd, +Y)
  const up = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0],
  ];

  // Fit all 8 corners of the framed slab + heaps inside the safe viewport box, keeping the top
  // button strip (-, +, Fit, Reset) completely clear of the slab at 1x zoom at every allowed angle.
  const heapHigh = Math.max(farm.size?.heapHigh ?? 0, farm.grown?.heapHigh ?? 0);
  const corners = slabBoundingCorners({ sx0, sx1, sy1, glassTop, halfD }, heapHigh);
  const cx0 = (corners[0][0] + corners[1][0]) * 0.5;
  const cy0 = (corners[0][1] + corners[2][1]) * 0.5;
  const boxCenter = [cx0, cy0, 0];

  const topMargin = slabH > 0 ? clamp(48 / slabH, 0.13, 0.25) : 0.14;
  const bottomMargin = 0.045;
  const marginX = 0.04;
  const ndcTop = 1 - 2 * topMargin;
  const ndcBot = -1 + 2 * bottomMargin;
  const halfNdcY = (ndcTop - ndcBot) * 0.5;
  const centerNdcY = (ndcTop + ndcBot) * 0.5;
  const halfNdcX = 1 - 2 * marginX;
  const f = 1 / Math.tan(FOV_RAD * 0.5);
  const fx = f / Math.max(slabAspect, 1e-4);

  // Project corners relative to boxCenter in camera basis (px along right, py along up, pz along fwd).
  const rel = corners.map((c) => {
    const dx = c[0] - boxCenter[0], dy = c[1] - boxCenter[1], dz = c[2] - boxCenter[2];
    return [
      dx * right[0] + dy * right[1] + dz * right[2],
      dx * up[0] + dy * up[1] + dz * up[2],
      dx * fwd[0] + dy * fwd[1] + dz * fwd[2],
    ];
  });

  // Initial exact lower bound, then 4 exact perspective-fit iterations to center and enclose all 8 corners.
  let fitDist = 1;
  for (const [px, py, pz] of rel) {
    fitDist = Math.max(fitDist, (Math.abs(px) * fx) / halfNdcX - pz, (Math.abs(py) * f) / halfNdcY - pz);
  }
  let shiftR = 0, shiftU = 0;
  for (let iter = 0; iter < 5; iter++) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [px, py, pz] of rel) {
      const z = Math.max(0.5, fitDist + pz);
      const sx = ((px - shiftR) * fx) / z;
      const sy = ((py - shiftU) * f) / z;
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
    const spanX = maxX - minX, spanY = maxY - minY;
    const grow = Math.max(spanX / (2 * halfNdcX), spanY / (2 * halfNdcY));
    shiftR += ((minX + maxX) * 0.5 * fitDist) / fx;
    shiftU += (((minY + maxY) * 0.5 - centerNdcY) * fitDist) / f;
    if (grow > 1.0005 || grow < 0.995) fitDist *= grow;
  }
  fitDist *= 1.015; // tiny safety cushion for sub-pixel antialiasing
  const fitTarget = [
    boxCenter[0] + right[0] * shiftR + up[0] * shiftU,
    boxCenter[1] + right[1] * shiftR + up[1] * shiftU,
    boxCenter[2] + right[2] * shiftR + up[2] * shiftU,
  ];

  // Blend cleanly from exact corner-fitted Fit view to zoomed-in view target as zoom increases.
  const zoomT = clamp((camera.zoom - 1) / 0.8, 0, 1);
  const viewTarget = [view.x + view.w * 0.5, -(view.y + view.h * 0.5), 0];
  const zoomDist = (view.h * 0.5) / Math.tan(FOV_RAD * 0.5) + halfD * 1.15;
  const target = [
    fitTarget[0] * (1 - zoomT) + viewTarget[0] * zoomT,
    fitTarget[1] * (1 - zoomT) + viewTarget[1] * zoomT,
    fitTarget[2] * (1 - zoomT) + viewTarget[2] * zoomT,
  ];
  const dist = fitDist * (1 - zoomT) + zoomDist * zoomT;
  const camPos = [
    target[0] + dist * camDir[0],
    target[1] + dist * camDir[1],
    target[2] + dist * camDir[2],
  ];
  const near = Math.max(0.5, dist - Math.max(slabW, slabHeightCells) * 1.8 - slabDepth * 2);
  const far = dist + Math.max(slabW, slabHeightCells) * 2.4 + slabDepth * 4;
  const proj = mat4Perspective(FOV_RAD, slabAspect, near, far);
  const look = mat4LookAt(camPos, target, [0, 1, 0]);
  const mvp = mat4Mul(proj, look);
  const invMvp = mat4Invert(mvp);
  return {
    mvp, invMvp, camPos, target, dist,
    sx0, sx1, sy0, sy1, glassTop, slabDepth, halfD, tunnelDepth, antTunnelZ, antSurfaceZ,
    topMargin,
  };
}

/** Find the nest ant nearest to (clientX, clientY) using exact 3D projection. */
export function pickAnt3D(farm, view3d, slabW, slabH, fx, fy, reach = 16) {
  const { nest, motion } = farm;
  if (!nest || !view3d) return -1;
  const px = fx * slabW, py = fy * slabH;
  let best = reach, found = -1;
  for (let o = 0; o < nest.antCount * NEST_ANT_STRIDE; o += NEST_ANT_STRIDE) {
    const k = nest.ants[o] & (SLOTS - 1);
    const onTop = nest.ants[o + 4] >= 2;
    const z = onTop ? view3d.antSurfaceZ : view3d.antTunnelZ;
    const p = projectPoint(view3d.mvp, motion.x[k], -motion.y[k], z);
    if (!p) continue;
    const d = Math.hypot(p.fx * slabW - px, p.fy * slabH - py);
    if (d < best) {
      best = d;
      found = nest.ants[o];
    }
  }
  return found;
}

// --- Pure JS smooth tunnel depth field (768 x 336 R8), rebuilt only when soil changes ---
const R_CORE = 0.50;
const R_OUTER = 1.28;
let smoothScratch = null;

function stampCapsule(buf, ax, ay, bx, by) {
  const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - R_OUTER) * FIELD_SCALE));
  const x1 = Math.min(FIELD_W - 1, Math.ceil((Math.max(ax, bx) + R_OUTER) * FIELD_SCALE));
  const y0 = Math.max(0, Math.floor((Math.min(ay, by) - R_OUTER) * FIELD_SCALE));
  const y1 = Math.min(FIELD_H - 1, Math.ceil((Math.max(ay, by) + R_OUTER) * FIELD_SCALE));
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const invSpan = 1 / (R_OUTER - R_CORE);
  const invScale = 1 / FIELD_SCALE;
  for (let py = y0; py <= y1; py++) {
    const cy = (py + 0.5) * invScale;
    const row = py * FIELD_W;
    for (let px = x0; px <= x1; px++) {
      const cx = (px + 0.5) * invScale;
      let t = len2 > 1e-6 ? ((cx - ax) * dx + (cy - ay) * dy) / len2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const ex = cx - (ax + dx * t), ey = cy - (ay + dy * t);
      const d = Math.hypot(ex, ey);
      if (d >= R_OUTER) continue;
      // C1-smooth cubic bevel profile: zero slope at the outer lip so rims never stair-step.
      const u = d <= R_CORE ? 1 : (R_OUTER - d) * invSpan;
      const depth = u >= 1 ? 255 : Math.round(u * u * (3 - 2 * u) * 255);
      if (depth > buf[row + px]) buf[row + px] = depth;
    }
  }
}

// Fast separable [1, 2, 1]/4 blur to smooth tunnel outlines and side-wall gradients.
function blurFieldOnce(buf, tmp) {
  for (let y = 0; y < FIELD_H; y++) {
    const row = y * FIELD_W;
    tmp[row] = (buf[row] * 3 + buf[row + 1] + 2) >> 2;
    for (let x = 1; x < FIELD_W - 1; x++) {
      tmp[row + x] = (buf[row + x - 1] + (buf[row + x] << 1) + buf[row + x + 1] + 2) >> 2;
    }
    tmp[row + FIELD_W - 1] = (buf[row + FIELD_W - 2] + buf[row + FIELD_W - 1] * 3 + 2) >> 2;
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

// --- 3D Mesh builder for slab exterior, top surface, frame rails, 3D heaps, grass and back sky ---
// Vertex layout (8 floats): x, y, z, nx, ny, nz, matKind, extra
function pushTri(arr, a, b, c, n, mat, extra = 0) {
  arr.push(
    a[0], a[1], a[2], n[0], n[1], n[2], mat, extra,
    b[0], b[1], b[2], n[0], n[1], n[2], mat, extra,
    c[0], c[1], c[2], n[0], n[1], n[2], mat, extra,
  );
}

function pushQuad(arr, a, b, c, d, n, mat, extra = 0) {
  pushTri(arr, a, b, c, n, mat, extra);
  pushTri(arr, a, c, d, n, mat, extra);
}

function pushBox(arr, x0, y0, z0, x1, y1, z1, mat, extra = 0) {
  // +Z front
  pushQuad(arr, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], mat, extra);
  // -Z back
  pushQuad(arr, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], mat, extra);
  // -X left
  pushQuad(arr, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], mat, extra);
  // +X right
  pushQuad(arr, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], mat, extra);
  // +Y top
  pushQuad(arr, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], mat, extra);
  // -Y bottom
  pushQuad(arr, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], mat, extra);
}

/** Build the 3D sculpted loose-soil heaps sitting on the top surface of the slab. */
export function buildHeapsMesh(heights, sx0, sx1, halfD, out = []) {
  const fromCol = Math.max(0, Math.floor(sx0));
  const toCol = Math.min(NEST_COLS - 1, Math.ceil(sx1) - 1);
  // Gentle 7-slice rounded dome across slab depth so sand meets the glass smoothly without hard creases.
  const zFracs = [-0.96, -0.72, -0.38, 0.0, 0.38, 0.72, 0.96];
  const zArch = [0.76, 0.89, 0.97, 1.0, 0.97, 0.89, 0.76];
  const baseY = -SURFACE;

  for (let start = fromCol; start <= toCol; start++) {
    if (!heights[start]) continue;
    let end = start;
    while (end + 1 <= toCol && heights[end + 1]) end++;
    const raw = [];
    for (let x = start; x <= end; x++) raw.push(Math.max(0.55, smoothTop(heights, x)));
    // Second gentle smoothing pass removes 1-cell column steps for organic sand dunes.
    const xs = [Math.max(sx0, start - 0.6)];
    const hs = [0];
    for (let i = 0; i < raw.length; i++) {
      const l = i > 0 ? raw[i - 1] : raw[i] * 0.45;
      const r = i + 1 < raw.length ? raw[i + 1] : raw[i] * 0.45;
      xs.push(clamp(start + i + 0.5, sx0, sx1));
      hs.push((l + 2 * raw[i] + r) * 0.25);
    }
    xs.push(Math.min(sx1, end + 1.6));
    hs.push(0);

    const cols = xs.length;
    const rows = zFracs.length;
    const pts = [];
    const norms = [];
    for (let r = 0; r < rows; r++) {
      const z = zFracs[r] * halfD;
      const a = zArch[r];
      for (let c = 0; c < cols; c++) {
        pts.push([xs[c], baseY + hs[c] * a, z]);
      }
    }
    // Smooth finite-difference vertex normals across the mound surface.
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const pL = pts[r * cols + Math.max(0, c - 1)];
        const pR = pts[r * cols + Math.min(cols - 1, c + 1)];
        const pB = pts[Math.max(0, r - 1) * cols + c];
        const pF = pts[Math.min(rows - 1, r + 1) * cols + c];
        const tx = pR[0] - pL[0], ty = pR[1] - pL[1];
        const sz = pF[2] - pB[2], sy = pF[1] - pB[1];
        // Cross product (tx, ty, 0) x (0, sy, sz) = (ty*sz, -tx*sz, tx*sy) -> flip so +Y is up
        norms.push(normalize3([-ty * sz, tx * sz, -tx * sy]));
      }
    }
    const pushV = (idx) => {
      const p = pts[idx], n = norms[idx];
      out.push(p[0], p[1], p[2], n[0], n[1], n[2], 1, hs[idx % cols]);
    };
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const i00 = r * cols + c, i10 = i00 + 1, i01 = i00 + cols, i11 = i01 + 1;
        pushV(i00); pushV(i01); pushV(i11);
        pushV(i00); pushV(i11); pushV(i10);
      }
    }
    // Front & back vertical sand skirts touching the glass so mounds look solid against the panes.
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
  const yTop = -sy0; // -44
  const yBot = -sy1;
  const yGlass = -glassTop;
  const rail = clamp((sx1 - sx0) * 0.018, 0.42, 1.15);
  const railZ = halfD + rail * 0.25;

  // Soil block exterior faces (front face is drawn by the POM pass).
  // Top horizontal soil surface (mat 0, extra = 1 marks top surface for entrance cutout)
  pushQuad(arr, [sx0, yTop, halfD], [sx1, yTop, halfD], [sx1, yTop, -halfD], [sx0, yTop, -halfD], [0, 1, 0], 0, 1);
  // Left soil face (-X)
  pushQuad(arr, [sx0, yBot, -halfD], [sx0, yBot, halfD], [sx0, yTop, halfD], [sx0, yTop, -halfD], [-1, 0, 0], 0, 0);
  // Right soil face (+X)
  pushQuad(arr, [sx1, yBot, halfD], [sx1, yBot, -halfD], [sx1, yTop, -halfD], [sx1, yTop, halfD], [1, 0, 0], 0, 0);
  // Bottom soil face (-Y)
  pushQuad(arr, [sx0, yBot, -halfD], [sx1, yBot, -halfD], [sx1, yBot, halfD], [sx0, yBot, halfD], [0, -1, 0], 0, 0);
  // Back soil face (-Z)
  pushQuad(arr, [sx1, yBot, -halfD], [sx0, yBot, -halfD], [sx0, yTop, -halfD], [sx1, yTop, -halfD], [0, 0, -1], 0, 0);

  // Back glass sky pane behind the heaps (mat 4)
  pushQuad(arr, [sx0, yTop, -halfD], [sx1, yTop, -halfD], [sx1, yGlass, -halfD], [sx0, yGlass, -halfD], [0, 0, 1], 4, 0);

  // Slim ant-farm frame rails: left, right, bottom, and a narrow top cap rail (mat 2)
  pushBox(arr, sx0 - rail, yBot - rail, -railZ, sx0, yGlass + rail * 0.45, railZ, 2, 0);
  pushBox(arr, sx1, yBot - rail, -railZ, sx1 + rail, yGlass + rail * 0.45, railZ, 2, 0);
  pushBox(arr, sx0 - rail, yBot - rail, -railZ, sx1 + rail, yBot, railZ, 2, 0);
  // Thin top rim bars along front & back glass edges
  pushBox(arr, sx0, yGlass, -railZ, sx1, yGlass + rail * 0.45, -halfD + rail * 0.2, 2, 1);
  pushBox(arr, sx0, yGlass, halfD - rail * 0.2, sx1, yGlass + rail * 0.45, railZ, 2, 1);

  // 3D sculpted heaps on top of the soil surface (mat 1)
  buildHeapsMesh(heights, sx0, sx1, halfD, arr);

  // Subtle 3D grass blades on bare top soil away from the entrance (mat 3)
  for (let i = 0; i < 90; i++) {
    const gx = noise(i, 5) * NEST_COLS;
    if (gx < sx0 + 0.8 || gx > sx1 - 0.8 || heights[Math.floor(gx)] > 0 || Math.abs(gx - ENTRANCE) < 6.5) continue;
    const gz = (noise(i, 19) - 0.5) * halfD * 1.45;
    for (let b = -1; b <= 1; b++) {
      const tall = 0.85 + noise(i, b + 9) * 1.55;
      const lean = b * (0.45 + noise(i, 3) * 0.5);
      const w = 0.16;
      const bx = gx + b * 0.22;
      pushTri(arr, [bx - w, yTop, gz], [bx + w, yTop, gz], [bx + lean, yTop + tall, gz + b * 0.12], [0, 0.25, 0.97], 3, 0);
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
uniform vec3 u_top;
uniform vec3 u_bot;
out vec4 outColor;
void main() {
  float g = smoothstep(0.0, 1.0, v_uv.y);
  vec3 col = mix(u_bot, u_top, g);
  // Subtle calm studio vignette around edges so the 3D slab reads cleanly.
  vec2 d = (v_uv - 0.5) * vec2(1.15, 1.05);
  col *= 1.0 - dot(d, d) * 0.14;
  outColor = vec4(col, 1.0);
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
  float hd = u_box.w * 1.9;
  // Offset slightly down-right opposite the top-left key light.
  vec3 pos = vec3(cx + a_corner.x * hw + u_box.w * 0.28, u_box.z - 0.28, a_corner.y * hd - u_box.w * 0.15);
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

// Shared deterministic procedural soil strata & grain (matches farm.js palette & feel).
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
  float fy = max(0.0, cellPos.y - ${SURFACE}.0);
  float fx = cellPos.x + depthZ * 0.35;
  float layer = (fy / ${SOIL_ROWS}.0) * 2.3
    + (vnoise(vec2(fx * 0.045, fy * 0.11)) - 0.5) * 0.85
    + (vnoise(vec2(fx * 0.3, fy * 0.5)) - 0.5) * 0.12;
  float k = clamp(layer, 0.0, 1.999);
  float f = clamp((fract(k) - 0.42) * 6.0, 0.0, 1.0);
  vec3 base = k < 1.0 ? mix(s0, s1, f) : mix(s1, s2, f);
  float grain = 0.89
    + 0.12 * vnoise(vec2(fx * 2.3, fy * 2.3))
    + 0.05 * hash21(floor(vec2(fx, fy) * 6.0))
    + 0.09 * vnoise(vec2(fx * 0.35, fy * 0.6))
    - max(0.0, vnoise(vec2(fx * 1.1 + 99.1, fy * 1.4)) - 0.8) * 0.72;
  vec3 col = base * grain;
  // Crisp embedded pebbles scattered in cell space.
  vec2 pCell = floor(vec2(fx, fy) * 0.45);
  vec2 pOff = vec2(hash21(pCell + 11.0), hash21(pCell + 23.0));
  vec2 d = fract(vec2(fx, fy) * 0.45) - (0.2 + 0.6 * pOff);
  float pr = 0.06 + pow(hash21(pCell + 37.0), 3.0) * 0.18;
  float pm = 1.0 - smoothstep(pr * 0.6, pr, length(d * vec2(1.0, 1.35)));
  return mix(col, pebble, pm * 0.75);
}
`;

const MESH_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec3 a_norm;
layout(location = 2) in vec2 a_mat; // matKind, extra
uniform mat4 u_mvp;
out vec3 v_world;
out vec3 v_norm;
flat out float v_mat;
out float v_extra;
void main() {
  v_world = a_pos;
  v_norm = a_norm;
  v_mat = a_mat.x;
  v_extra = a_mat.y;
  gl_Position = u_mvp * vec4(a_pos, 1.0);
}`;

const MESH_FS = `#version 300 es
precision highp float;
in vec3 v_world;
in vec3 v_norm;
flat in float v_mat;
in float v_extra;

uniform vec3 u_light;
uniform vec3 u_soil0, u_soil1, u_soil2, u_pebble;
uniform vec3 u_loose, u_looseDark, u_grain, u_grainDark;
uniform vec3 u_frame, u_grass, u_skyTop, u_skyLow, u_open;
uniform float u_halfD, u_glassTop, u_isDark;
out vec4 outColor;
${SOIL_PROC_GLSL}

void main() {
  vec3 N = normalize(v_norm);
  float ndl = max(dot(N, u_light), 0.0);
  float hemi = 0.5 + 0.5 * N.y;
  float light = mix(0.42, 0.62, hemi) + 0.58 * ndl;
  vec2 cellPos = vec2(v_world.x, -v_world.y);

  if (v_mat < 0.5) {
    // Sedimentary soil exterior faces and top horizontal soil surface.
    vec3 col = soilAlbedo(cellPos, v_world.z, u_soil0, u_soil1, u_soil2, u_pebble);
    if (v_extra > 0.5) {
      // Top surface: slight darkening toward back glass + dark recessed entrance shaft aligned to carved front opening.
      float backShade = mix(0.84, 1.04, (v_world.z / max(u_halfD, 0.1)) * 0.5 + 0.5);
      col *= backShade;
      vec2 ed = vec2((v_world.x - ${ENTRANCE}) / 1.9, (v_world.z - u_halfD * 0.48) / max(u_halfD * 0.62, 0.6));
      float hole = 1.0 - smoothstep(0.68, 1.08, length(ed));
      float rim = smoothstep(0.85, 1.15, length(ed)) * (1.0 - smoothstep(1.15, 1.6, length(ed)));
      col = mix(col, u_open * 0.72, hole);
      col *= 1.0 - rim * 0.2;
    } else {
      // Subtle darkening near the bottom of the slab sides.
      float sideAO = mix(0.86, 1.0, smoothstep(-${NEST_ROWS}.0, -${SURFACE}.0, v_world.y));
      col *= sideAO;
    }
    outColor = vec4(col * light, 1.0);
    return;
  }
  if (v_mat < 1.5) {
    // 3D sculpted loose soil heaps: granular sand texture + warm top-left sunlight.
    float hNorm = clamp((-${SURFACE}.0 - v_world.y) * -0.08, 0.0, 1.0);
    vec3 col = mix(u_looseDark, u_loose, clamp(0.35 + hNorm * 0.65, 0.0, 1.0));
    float g1 = vnoise(vec2(v_world.x * 3.4, v_world.y * 3.4 + v_world.z * 2.1));
    float g2 = hash21(floor(vec2(v_world.x, v_world.y + v_world.z * 0.7) * 5.0));
    col = mix(col, u_grain, smoothstep(0.68, 0.92, g2) * 0.55);
    col = mix(col, u_grainDark, smoothstep(0.72, 0.95, 1.0 - g2) * 0.45);
    col *= 0.92 + 0.16 * g1;
    // Soft contact AO right where the mound meets the surface.
    float baseAO = mix(0.78, 1.0, smoothstep(0.0, 0.9, v_world.y + ${SURFACE}.0));
    outColor = vec4(col * light * baseAO, 1.0);
    return;
  }
  if (v_mat < 2.5) {
    // Beveled ant-farm frame rails: subtle brushed wood/slate variation.
    float grain = 0.95 + 0.1 * vnoise(vec2(v_world.x * 0.6, v_world.y * 0.6 + v_world.z * 0.8));
    float rim = v_extra > 0.5 ? 1.08 : 1.0;
    outColor = vec4(u_frame * grain * rim * (0.48 + 0.62 * ndl), 1.0);
    return;
  }
  if (v_mat < 3.5) {
    // Grass tufts along bare top soil.
    float tip = clamp((v_world.y + ${SURFACE}.0) / 2.2, 0.0, 1.0);
    outColor = vec4(u_grass * mix(0.75, 1.15, tip) * (0.55 + 0.5 * ndl), 1.0);
    return;
  }
  // Back glass sky backdrop behind the heaps.
  float skyT = clamp((v_world.y + ${SURFACE}.0) / max(${SURFACE}.0 - u_glassTop, 1.0), 0.0, 1.0);
  vec3 sky = mix(u_skyLow, u_skyTop, skyT);
  // Slight terrarium back-glass depth tint.
  sky *= u_isDark > 0.5 ? 0.92 : 0.96;
  outColor = vec4(sky, 1.0);
}`;

// Front carved soil face: raymarched Parallax Occlusion Mapping with true gl_FragDepth.
const POM_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner; // 0..1
uniform mat4 u_mvp;
uniform vec4 u_slab; // sx0, sx1, sy0 (SURFACE), sy1
uniform float u_frontZ;
out vec3 v_world;
out vec2 v_cell;
void main() {
  float cx = mix(u_slab.x, u_slab.y, a_corner.x);
  float cy = mix(u_slab.z, u_slab.w, a_corner.y);
  vec3 pos = vec3(cx, -cy, u_frontZ);
  v_world = pos;
  v_cell = vec2(cx, cy);
  gl_Position = u_mvp * vec4(pos, 1.0);
}`;

const POM_FS = `#version 300 es
precision highp float;
in vec3 v_world;
in vec2 v_cell;

uniform sampler2D u_tunnelTex;
uniform mat4 u_mvp;
uniform vec3 u_camPos;
uniform vec3 u_light;
uniform vec4 u_slab; // sx0, sx1, sy0, sy1
uniform float u_frontZ;
uniform float u_tunnelDepth;
uniform vec3 u_soil0, u_soil1, u_soil2, u_pebble, u_wallTint, u_openTint;
uniform float u_isDark;
out vec4 outColor;
${SOIL_PROC_GLSL}

float sampleDepth(vec2 uv) {
  return texture(u_tunnelTex, clamp(uv, vec2(0.001), vec2(0.999))).r;
}

void main() {
  vec2 uv0 = vec2(v_cell.x / ${NEST_COLS}.0, (v_cell.y - ${SURFACE}.0) / ${SOIL_ROWS}.0);
  float d0 = sampleDepth(uv0);

  vec2 hitUV = uv0;
  float hitDepth = 0.0;

  if (d0 > 0.006) {
    // View ray entering the carved opening from the front glass into the slab.
    vec3 V = normalize(v_world - u_camPos);
    float dz = max(-V.z, 0.28);
    vec2 maxShiftCells = vec2(V.x, -V.y) * (u_tunnelDepth / dz);
    vec2 maxShiftUV = maxShiftCells / vec2(${NEST_COLS}.0, ${SOIL_ROWS}.0);

    // Adaptive step count keeps oblique side walls smooth and ledge-free without extra straight-on cost.
    int steps = int(mix(20.0, 44.0, clamp(length(maxShiftCells) / 5.5, 0.0, 1.0)));
    float dt = 1.0 / float(steps);
    float prevT = 0.0;
    float t = dt;
    bool hitWall = false;

    for (int i = 1; i <= 44; i++) {
      if (i > steps) break;
      vec2 uv = uv0 + maxShiftUV * t;
      // Exiting the top entrance mouth into open air above SURFACE reveals the 3D top surface behind.
      if (uv.y < -0.002) discard;
      float h = sampleDepth(uv);
      if (t >= h) {
        // 6 binary-halving refinement steps pinpoint the smooth rounded earthen wall.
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

  // Write true 3D depth so ants inside the carved channels are physically occluded by overhanging soil!
  vec4 clip = u_mvp * vec4(hitWorld, 1.0);
  gl_FragDepth = (clip.z / clip.w) * 0.5 + 0.5;

  // Smooth continuous 3D surface normal (no hard branch seams between front face, side walls and back wall).
  vec2 eps = vec2(1.5 / ${FIELD_W}.0, 1.5 / ${FIELD_H}.0);
  float gx = (sampleDepth(hitUV + vec2(eps.x, 0.0)) - sampleDepth(hitUV - vec2(eps.x, 0.0))) * 1.35;
  float gy = (sampleDepth(hitUV + vec2(0.0, eps.y)) - sampleDepth(hitUV - vec2(0.0, eps.y))) * 1.35;
  float bx = (vnoise(hitCell * 2.6 + vec2(0.2, 0.0)) - 0.5) * 0.24;
  float by = (vnoise(hitCell * 2.6 + vec2(0.0, 0.2)) - 0.5) * 0.24;
  float wallWeight = smoothstep(0.01, 0.10, hitDepth) * (1.0 - smoothstep(0.88, 0.99, hitDepth));
  float slope = u_tunnelDepth * 0.76 * wallWeight;
  float bumpGain = mix(1.0, 1.35, smoothstep(0.75, 0.98, hitDepth));
  vec3 N = normalize(vec3(gx * slope + bx * bumpGain, -gy * slope - by * bumpGain, 1.0));

  // Soft directional self-shadowing from overhanging front soil rim into the carved tunnel.
  float shadow = 1.0;
  if (hitDepth > 0.025) {
    vec2 lStep = vec2(u_light.x, -u_light.y) * (u_tunnelDepth / max(u_light.z, 0.35)) / vec2(${NEST_COLS}.0, ${SOIL_ROWS}.0);
    float occ = 0.0;
    for (int s = 1; s <= 5; s++) {
      float frac = float(s) / 5.5;
      float st = hitDepth * (1.0 - frac);
      vec2 suv = hitUV + lStep * (hitDepth - st);
      if (suv.y >= 0.0) {
        float sh = sampleDepth(suv);
        occ = max(occ, smoothstep(0.0, 0.20, st - sh));
      }
    }
    shadow = 1.0 - occ * (u_isDark > 0.5 ? 0.38 : 0.36);
  }

  vec3 albedo = soilAlbedo(hitCell, hitWorld.z, u_soil0, u_soil1, u_soil2, u_pebble);

  // Warm dark brown carved walls and recessed back wall so depth and ants stay clearly visible in light and dark.
  float inTunnel = smoothstep(0.02, 0.22, hitDepth);
  float backWall = smoothstep(0.72, 0.98, hitDepth);
  vec3 backBrown = u_isDark > 0.5 ? vec3(0.24, 0.17, 0.115) : vec3(0.36, 0.25, 0.165);
  vec3 wallCol = mix(albedo * 0.86, u_wallTint, 0.26);
  vec3 deepCol = mix(albedo * 0.62, backBrown, 0.58);
  vec3 col = mix(albedo, wallCol, inTunnel);
  col = mix(col, deepCol, backWall);

  // Gentle cavity ambient occlusion + warm bounce so the recessed interior reads as dark brown earth, never black.
  float cavAO = mix(1.0, u_isDark > 0.5 ? 0.72 : 0.76, smoothstep(0.0, 1.0, hitDepth));
  float topEdge = smoothstep(0.0, 0.45, hitCell.y - ${SURFACE}.0);
  float ndl = max(dot(N, u_light), 0.0);
  float rimBounce = max(dot(N, normalize(vec3(0.4, -0.5, 0.35))), 0.0) * 0.16 * inTunnel;
  float amb = mix(0.52, u_isDark > 0.5 ? 0.50 : 0.56, backWall) * cavAO;
  vec3 lit = col * (amb + (0.58 * ndl * shadow + rimBounce) * mix(1.0, 0.88, backWall));
  lit *= mix(0.88, 1.0, topEdge);

  // Soft sunlit highlight along the rounded inner rim of carved tunnels.
  float bevelHi = wallWeight * max(ndl - 0.50, 0.0);
  lit += vec3(0.14, 0.10, 0.065) * bevelHi * shadow * (u_isDark > 0.5 ? 0.55 : 0.85);

  outColor = vec4(lit, 1.0);
}`;

// Subtle front glass reflection & crisp glass rim pass.
const GLASS_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner; // 0..1
uniform mat4 u_mvp;
uniform vec4 u_rect; // sx0, sx1, glassTop, sy1
uniform float u_glassZ;
out vec2 v_uv;
void main() {
  float cx = mix(u_rect.x, u_rect.y, a_corner.x);
  float cy = mix(u_rect.z, u_rect.w, a_corner.y);
  v_uv = a_corner;
  gl_Position = u_mvp * vec4(cx, -cy, u_glassZ, 1.0);
}`;

const GLASS_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform float u_yaw;
uniform float u_isDark;
out vec4 outColor;
void main() {
  // Subtle diagonal glass reflection bands that shift gently as the slab turns.
  float diag = v_uv.x * 0.72 + v_uv.y * 0.55 + u_yaw * 0.35;
  float sheen1 = exp(-pow((diag - 0.42) * 8.5, 2.0)) * 0.065;
  float sheen2 = exp(-pow((diag - 0.57) * 18.0, 2.0)) * 0.04;
  // Crisp glass edge highlight around the inner perimeter.
  vec2 e = min(v_uv, 1.0 - v_uv);
  float edge = 1.0 - smoothstep(0.0, 0.014, min(e.x, e.y));
  float alpha = (sheen1 + sheen2) * (u_isDark > 0.5 ? 0.65 : 1.0) + edge * (u_isDark > 0.5 ? 0.12 : 0.16);
  if (alpha < 0.003) discard;
  vec3 tint = u_isDark > 0.5 ? vec3(0.78, 0.86, 0.84) : vec3(1.0, 0.99, 0.96);
  outColor = vec4(tint, alpha);
}`;

// 3D Instanced Ant Pass (reuses baked normal-mapped close sprite sheet + contact shadow + grain).
const ANT3D_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_posHead; // x, y, z, heading
layout(location = 1) in vec4 a_meta;    // step, flags, antLenCells, pad

uniform mat4 u_mvp;
uniform float u_shadow; // 1 = shadow pass, 0 = ant + grain pass
uniform vec3 u_light;

out vec2 v_uv;
out vec2 v_local; // ant units (-8..+8)
flat out vec2 v_heading;
flat out float v_mirror;
flat out float v_cell;
flat out float v_flags;
flat out float v_grain;

void main() {
  bool isGrain = gl_VertexID >= 6;
  int flags = int(a_meta.y + 0.5);
  bool hasGrain = (flags & 1) != 0;
  if (isGrain && (!hasGrain || u_shadow > 0.5)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  const vec2 CORNER[6] = vec2[6](
    vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0),
    vec2(0.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0)
  );
  vec2 uv = CORNER[gl_VertexID % 6];
  float h = a_posHead.w;
  // Engine heading 0 is +X, +pi/2 is +cellY (down = -worldY).
  vec2 dir = vec2(cos(h), -sin(h));
  vec2 side = vec2(-dir.y, dir.x);
  int stepIdx = int(a_meta.x + 0.5) & 15;
  float mirror = stepIdx >= 8 ? -1.0 : 1.0;
  float unit = a_meta.z / 12.0; // cell units per ant unit (ant is 12 units, sprite cell is 16)

  vec2 local = isGrain ? (uv - 0.5) * 5.2 : (uv - 0.5) * 16.0;
  vec2 at = isGrain ? local + vec2(6.2, 0.0) : local;
  vec3 world = a_posHead.xyz + vec3((dir * at.x + side * at.y) * unit, 0.0);
  if (u_shadow > 0.5) {
    // Project soft contact shadow slightly behind the ant opposite the key light.
    world += vec3(-u_light.x * 0.42, -u_light.y * 0.42, -0.35);
  }
  v_uv = vec2(uv.x, mirror > 0.0 ? uv.y : 1.0 - uv.y);
  v_local = local;
  v_heading = vec2(cos(h), sin(h)); // sprite-space heading
  v_mirror = mirror;
  v_cell = float(stepIdx & 7);
  v_flags = a_meta.y;
  v_grain = isGrain ? 1.0 : 0.0;
  gl_Position = u_mvp * vec4(world, 1.0);
}`;

const ANT3D_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec2 v_local;
flat in vec2 v_heading;
flat in float v_mirror;
flat in float v_cell;
flat in float v_flags;
flat in float v_grain;

uniform sampler2D u_close;
uniform float u_hasSheet;
uniform float u_shadow;
uniform float u_colonyB;
uniform vec3 u_tunnelBase, u_tunnelSpot;
uniform vec3 u_surfBase, u_surfSpot;
uniform vec3 u_grainFill, u_grainDark;
uniform vec3 u_light;
out vec4 outColor;

vec2 cellUv(float cell) {
  float col = mod(cell, 4.0);
  float row = floor(cell / 4.0);
  return (vec2(col, row) + v_uv) / vec2(8.0, 4.0);
}

void main() {
  int flags = int(v_flags + 0.5);
  bool onTop = (flags & 2) != 0;
  if (v_grain > 0.5) {
    float r = length(v_local) / 2.2;
    if (r > 1.0) discard;
    float nz = sqrt(max(0.0, 1.0 - r * r));
    vec3 N = normalize(vec3(v_local.x / 2.2, -v_local.y / 2.2, nz));
    float lit = 0.52 + 0.55 * max(dot(N, u_light), 0.0);
    vec3 col = mix(u_grainFill, u_grainDark, smoothstep(0.65, 1.0, r));
    outColor = vec4(col * lit, 1.0 - smoothstep(0.82, 1.0, r));
    return;
  }

  vec3 base = onTop ? u_surfBase : u_tunnelBase;
  vec3 spot = onTop ? u_surfSpot : u_tunnelSpot;

  if (u_hasSheet < 0.5) {
    // Crisp fallback silhouette while the WebP sprite decodes.
    float d1 = length((v_local - vec2(-3.4, 0.0)) / vec2(2.7, 1.9));
    float d2 = length((v_local - vec2(0.3, 0.0)) / vec2(1.6, 1.1));
    float d3 = length((v_local - vec2(3.8, 0.0)) / vec2(1.8, 1.6));
    float d = min(d1, min(d2, d3));
    float a = 1.0 - smoothstep(0.85, 1.05, d);
    if (a < 0.02) discard;
    outColor = u_shadow > 0.5 ? vec4(0.0, 0.0, 0.0, a * 0.34) : vec4(base, a);
    return;
  }

  vec2 uv = cellUv(v_cell);
  vec3 surf = texture(u_close, uv).rgb;
  vec3 mask = texture(u_close, uv + vec2(0.5, 0.0)).rgb;
  float edge = min(min(v_uv.x, v_uv.y), 1.0 - max(v_uv.x, v_uv.y));
  float cover = mask.r * step(0.02, edge);
  if (cover < 0.02) discard;

  if (u_shadow > 0.5) {
    outColor = vec4(0.04, 0.02, 0.01, cover * (onTop ? 0.28 : 0.42));
    return;
  }

  float material = mask.g * 3.0;
  vec2 n = surf.rg * 2.0 - 1.0;
  n.y *= v_mirror;
  // Rotate normal into slab world space (+X right, +Y up, +Z front).
  vec2 nr = vec2(n.x * v_heading.x - n.y * v_heading.y, -(n.x * v_heading.y + n.y * v_heading.x));
  vec3 N = normalize(vec3(nr, sqrt(max(0.0, 1.0 - dot(n, n)))));
  float diff = max(dot(N, u_light), 0.0);
  float light = (0.58 + 0.42 * surf.b) * (0.68 + 0.52 * diff);
  if (material < 0.5) light *= 0.9;

  vec3 col = base;
  if (u_colonyB > 0.5 && material > 1.5) {
    float oval = length((v_local + vec2(3.5, 0.0)) / vec2(2.5, 1.7));
    col = mix(spot, col, smoothstep(0.56, 0.66, oval));
  }
  col *= light;
  // Subtle chitin highlight on the body.
  if (material > 0.5) {
    vec3 H = normalize(u_light + vec3(0.0, 0.0, 1.0));
    col += vec3(0.22) * pow(max(dot(N, H), 0.0), 18.0);
  }
  outColor = vec4(col, cover);
}`;

// Screen-space 2D overlay in WebGL2 for crisp selection ring & keyboard crosshair over the 3D scene.
const UI_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner; // -1..+1
uniform vec2 u_center; // CSS px
uniform vec2 u_size;   // canvas CSS px
uniform float u_radius; // CSS px
out vec2 v_px;
void main() {
  float pad = u_radius + 6.0;
  vec2 p = u_center + a_corner * pad;
  vec2 clip = vec2((p.x / u_size.x) * 2.0 - 1.0, 1.0 - (p.y / u_size.y) * 2.0);
  v_px = a_corner * pad;
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

const UI_FS = `#version 300 es
precision highp float;
in vec2 v_px;
uniform float u_radius;
uniform float u_mode; // 0 = ring, 1 = crosshair
uniform vec3 u_ring;
uniform vec3 u_edge;
out vec4 outColor;
void main() {
  float inner = 0.0, outer = 0.0;
  if (u_mode < 0.5) {
    float d = abs(length(v_px) - u_radius);
    outer = 1.0 - smoothstep(1.8, 2.8, d);
    inner = 1.0 - smoothstep(0.8, 1.5, d);
  } else {
    vec2 a = abs(v_px);
    float hBar = step(4.0, a.x) * (1.0 - step(12.5, a.x));
    float vBar = step(4.0, a.y) * (1.0 - step(12.5, a.y));
    float d = min(hBar > 0.5 ? a.y : 99.0, vBar > 0.5 ? a.x : 99.0);
    outer = 1.0 - smoothstep(1.8, 2.6, d);
    inner = 1.0 - smoothstep(0.8, 1.5, d);
  }
  if (outer < 0.01) discard;
  outColor = vec4(mix(u_edge, u_ring, inner), outer);
}`;

// --- WebGL2 Renderer ---
const THEME_3D = {
  light: {
    bgTop: hexRgb("#ebe4d5"),
    bgBot: hexRgb("#dcd2be"),
    frame: hexRgb("#5c432d"),
    shadowAlpha: 0.24,
  },
  dark: {
    bgTop: hexRgb("#111612"),
    bgBot: hexRgb("#1b211c"),
    frame: hexRgb("#3a3228"),
    shadowAlpha: 0.42,
  },
};

async function loadCloseTexture(gl) {
  if (typeof createImageBitmap !== "function" || typeof atob !== "function") return null;
  const bytes = Uint8Array.from(atob(SHEETS.close.data), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/webp" }), {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  if (gl.isContextLost()) {
    bitmap.close();
    return null;
  }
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
 * Returns null if WebGL2 is unavailable or shader setup fails (never throws).
 */
export function createFarm3DRenderer(canvas, { onReady, onLost, onRestored } = {}) {
  let gl = null;
  try {
    gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: true,
      depth: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
  } catch {
    return null;
  }
  if (!gl) return null;

  let res = null;
  let lost = false;
  let soilField = new Uint8Array(FIELD_W * FIELD_H);
  let antData = new Float32Array(MAX_ANTS_3D * ANT_FLOATS);
  let uploadedSoilKey = "";
  let uploadedMeshKey = "";
  let meshVertCount = 0;
  let closeTex = null;
  let loadingSheet = false;
  let lastView = null;

  function initResources() {
    const bgProg = createProgram(gl, BACKDROP_VS, BACKDROP_FS);
    const shProg = createProgram(gl, SHADOW_VS, SHADOW_FS);
    const meshProg = createProgram(gl, MESH_VS, MESH_FS);
    const pomProg = createProgram(gl, POM_VS, POM_FS);
    const glassProg = createProgram(gl, GLASS_VS, GLASS_FS);
    const antProg = createProgram(gl, ANT3D_VS, ANT3D_FS);
    const uiProg = createProgram(gl, UI_VS, UI_FS);

    const emptyVao = gl.createVertexArray();

    // Unit quad (0..1) for POM and Glass
    const uvQuadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvQuadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    const uvQuadVao = gl.createVertexArray();
    gl.bindVertexArray(uvQuadVao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Centered quad (-1..+1) for Shadow and UI overlays
    const cQuadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cQuadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const cQuadVao = gl.createVertexArray();
    gl.bindVertexArray(cQuadVao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Slab exterior + heaps mesh buffer
    const meshBuf = gl.createBuffer();
    const meshVao = gl.createVertexArray();
    gl.bindVertexArray(meshVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, meshBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);

    // Instanced ants buffer
    const antBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, antBuf);
    gl.bufferData(gl.ARRAY_BUFFER, antData.byteLength, gl.DYNAMIC_DRAW);
    const antVao = gl.createVertexArray();
    gl.bindVertexArray(antVao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, ANT_FLOATS * 4, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, ANT_FLOATS * 4, 16);
    gl.vertexAttribDivisor(1, 1);

    gl.bindVertexArray(null);

    // Tunnel depth field texture (R8, 576 x 252)
    const tunnelTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tunnelTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, FIELD_W, FIELD_H, 0, gl.RED, gl.UNSIGNED_BYTE, soilField);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    uploadedSoilKey = "";
    uploadedMeshKey = "";
    closeTex = null;
    loadingSheet = true;
    loadCloseTexture(gl)
      .then((tex) => {
        closeTex = tex;
        loadingSheet = false;
        if (tex) onReady?.();
      })
      .catch(() => {
        loadingSheet = false;
      });

    return {
      bgProg, shProg, meshProg, pomProg, glassProg, antProg, uiProg,
      emptyVao, uvQuadVao, cQuadVao, meshVao, meshBuf, antVao, antBuf, tunnelTex,
      uBg: uniforms(gl, bgProg, ["u_top", "u_bot"]),
      uSh: uniforms(gl, shProg, ["u_mvp", "u_box", "u_alpha"]),
      uMesh: uniforms(gl, meshProg, [
        "u_mvp", "u_light", "u_soil0", "u_soil1", "u_soil2", "u_pebble",
        "u_loose", "u_looseDark", "u_grain", "u_grainDark",
        "u_frame", "u_grass", "u_skyTop", "u_skyLow", "u_open",
        "u_halfD", "u_glassTop", "u_isDark",
      ]),
      uPom: uniforms(gl, pomProg, [
        "u_tunnelTex", "u_mvp", "u_camPos", "u_light", "u_slab", "u_frontZ", "u_tunnelDepth",
        "u_soil0", "u_soil1", "u_soil2", "u_pebble", "u_wallTint", "u_openTint", "u_isDark",
      ]),
      uGlass: uniforms(gl, glassProg, ["u_mvp", "u_rect", "u_glassZ", "u_yaw", "u_isDark"]),
      uAnt: uniforms(gl, antProg, [
        "u_mvp", "u_shadow", "u_light", "u_close", "u_hasSheet", "u_colonyB",
        "u_tunnelBase", "u_tunnelSpot", "u_surfBase", "u_surfSpot", "u_grainFill", "u_grainDark",
      ]),
      uUi: uniforms(gl, uiProg, ["u_center", "u_size", "u_radius", "u_mode", "u_ring", "u_edge"]),
    };
  }

  try {
    res = initResources();
  } catch (err) {
    console.error("3D ant farm WebGL2 setup failed:", err);
    return null;
  }

  canvas.addEventListener("webglcontextlost", (ev) => {
    ev.preventDefault();
    lost = true;
    res = null;
    closeTex = null;
    onLost?.();
  });

  canvas.addEventListener("webglcontextrestored", () => {
    try {
      res = initResources();
      lost = false;
      onRestored?.();
    } catch {
      lost = true;
      res = null;
      onLost?.();
    }
  });

  let soilBuilds = 0;

  return {
    get isLost() { return lost; },
    get lastView() { return lastView; },
    get soilBuilds() { return soilBuilds; },

    render(farm, colony, slabW, slabH, dpr, angles) {
      if (lost || !res || gl.isContextLost()) return null;
      const pw = Math.max(1, Math.round(slabW * dpr));
      const ph = Math.max(1, Math.round(slabH * dpr));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      gl.viewport(0, 0, pw, ph);

      const { nest, heights, motion, crowd } = farm;
      const themeName = colony.dark ? "dark" : "light";
      const T = THEMES[themeName];
      const T3 = THEME_3D[themeName];
      const b = colony.index === 1 ? 1 : 0;
      const isDark = colony.dark ? 1 : 0;

      const v = computeFarm3DView(farm, slabW / Math.max(1, slabH), angles, slabH);
      lastView = v;

      // Rebuild tunnel depth texture ONLY when this world/colony's soil actually changed.
      const soilKey = `${nest.key}:${nest.soilVersion}`;
      if (soilKey !== uploadedSoilKey) {
        uploadedSoilKey = soilKey;
        buildSoilField(nest.soil, soilField);
        soilBuilds++;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, res.tunnelTex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FIELD_W, FIELD_H, gl.RED, gl.UNSIGNED_BYTE, soilField);
      }

      // Rebuild exterior/heaps mesh only when soil or slab bounds changed.
      const meshKey = `${soilKey}:${v.sx0.toFixed(1)}:${v.sx1.toFixed(1)}:${v.sy1.toFixed(1)}:${v.glassTop.toFixed(1)}:${v.halfD.toFixed(1)}`;
      if (meshKey !== uploadedMeshKey) {
        uploadedMeshKey = meshKey;
        const verts = buildSlabMesh(v, heights);
        meshVertCount = verts.length / 8;
        gl.bindBuffer(gl.ARRAY_BUFFER, res.meshBuf);
        gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
      }

      const soil0 = T.soil[0].map((c) => c / 255);
      const soil1 = T.soil[1].map((c) => c / 255);
      const soil2 = T.soil[2].map((c) => c / 255);
      const pebble = hexRgb(T.pebble);
      const wallTint = hexRgb(T.wall);
      const openTint = hexRgb(T.open);

      gl.clearDepth(1.0);
      gl.clear(gl.DEPTH_BUFFER_BIT);

      // 1. Studio backdrop
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.useProgram(res.bgProg);
      gl.bindVertexArray(res.emptyVao);
      gl.uniform3fv(res.uBg.u_top, T3.bgTop);
      gl.uniform3fv(res.uBg.u_bot, T3.bgBot);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 2. Soft 3D ground shadow beneath the slab
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(res.shProg);
      gl.bindVertexArray(res.cQuadVao);
      gl.uniformMatrix4fv(res.uSh.u_mvp, false, v.mvp);
      gl.uniform4f(res.uSh.u_box, v.sx0, v.sx1, -v.sy1, v.halfD);
      gl.uniform1f(res.uSh.u_alpha, T3.shadowAlpha);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // 3. Solid 3D slab exterior, top surface, frame rails, 3D heaps, grass & back sky
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.useProgram(res.meshProg);
      gl.bindVertexArray(res.meshVao);
      gl.uniformMatrix4fv(res.uMesh.u_mvp, false, v.mvp);
      gl.uniform3fv(res.uMesh.u_light, LIGHT_DIR);
      gl.uniform3fv(res.uMesh.u_soil0, soil0);
      gl.uniform3fv(res.uMesh.u_soil1, soil1);
      gl.uniform3fv(res.uMesh.u_soil2, soil2);
      gl.uniform3fv(res.uMesh.u_pebble, pebble);
      gl.uniform3fv(res.uMesh.u_loose, hexRgb(T.loose));
      gl.uniform3fv(res.uMesh.u_looseDark, hexRgb(T.looseDark));
      gl.uniform3fv(res.uMesh.u_grain, hexRgb(T.grain));
      gl.uniform3fv(res.uMesh.u_grainDark, hexRgb(T.grainDark));
      gl.uniform3fv(res.uMesh.u_frame, T3.frame);
      gl.uniform3fv(res.uMesh.u_grass, hexRgb(T.grass));
      gl.uniform3fv(res.uMesh.u_skyTop, hexRgb(T.skyTop));
      gl.uniform3fv(res.uMesh.u_skyLow, hexRgb(T.skyLow));
      gl.uniform3fv(res.uMesh.u_open, openTint);
      gl.uniform1f(res.uMesh.u_halfD, v.halfD);
      gl.uniform1f(res.uMesh.u_glassTop, v.glassTop);
      gl.uniform1f(res.uMesh.u_isDark, isDark);
      gl.drawArrays(gl.TRIANGLES, 0, meshVertCount);

      // 4. Front carved soil face (POM raymarched tunnels with true gl_FragDepth)
      gl.useProgram(res.pomProg);
      gl.bindVertexArray(res.uvQuadVao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, res.tunnelTex);
      gl.uniform1i(res.uPom.u_tunnelTex, 0);
      gl.uniformMatrix4fv(res.uPom.u_mvp, false, v.mvp);
      gl.uniform3fv(res.uPom.u_camPos, v.camPos);
      gl.uniform3fv(res.uPom.u_light, LIGHT_DIR);
      gl.uniform4f(res.uPom.u_slab, v.sx0, v.sx1, v.sy0, v.sy1);
      gl.uniform1f(res.uPom.u_frontZ, v.halfD - 0.01);
      gl.uniform1f(res.uPom.u_tunnelDepth, v.tunnelDepth);
      gl.uniform3fv(res.uPom.u_soil0, soil0);
      gl.uniform3fv(res.uPom.u_soil1, soil1);
      gl.uniform3fv(res.uPom.u_soil2, soil2);
      gl.uniform3fv(res.uPom.u_pebble, pebble);
      gl.uniform3fv(res.uPom.u_wallTint, wallTint);
      gl.uniform3fv(res.uPom.u_openTint, openTint);
      gl.uniform1f(res.uPom.u_isDark, isDark);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // 5. 3D Ants walking inside carved tunnels and on top of heaps
      const ppc = slabW / Math.max(1, farm.view.w);
      const antLen = Math.max(ANT_CELLS, ANT_MIN_PX / ppc);
      crowd.fill(0);
      const most = farm.camera.zoom > 1.8 ? PER_CELL_CLOSE : PER_CELL;
      let n = 0;
      let chosenSlot = -1;
      let chosenOnTop = false;
      for (let i = 0; i < nest.antCount; i++) {
        const o = i * NEST_ANT_STRIDE;
        const id = nest.ants[o];
        const k = id & (SLOTS - 1);
        const ax = motion.x[k], ay = motion.y[k];
        const flags = nest.ants[o + 4];
        const onTop = flags >= 2;
        if (id === nest.selectedId) {
          chosenSlot = k;
          chosenOnTop = onTop;
        }
        if (ax < v.sx0 - 1.5 || ax > v.sx1 + 1.5 || ay < v.glassTop - 1.5 || ay > v.sy1 + 1.5) continue;
        const cell = nest.ants[o + 2] * NEST_COLS + nest.ants[o + 1];
        if (crowd[cell] >= most && id !== nest.selectedId) continue;
        crowd[cell]++;
        if (n >= MAX_ANTS_3D) break;
        const step = nest.reducedMotion ? 2 : Math.floor(motion.walked[k] * 16) & 15;
        const base = n * ANT_FLOATS;
        antData[base] = ax;
        antData[base + 1] = -ay;
        antData[base + 2] = onTop ? v.antSurfaceZ : v.antTunnelZ;
        antData[base + 3] = motion.heading[k];
        antData[base + 4] = step;
        antData[base + 5] = flags;
        antData[base + 6] = antLen;
        antData[base + 7] = 0;
        n++;
      }

      if (n > 0) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.bindBuffer(gl.ARRAY_BUFFER, res.antBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, antData, 0, n * ANT_FLOATS);
        gl.useProgram(res.antProg);
        gl.bindVertexArray(res.antVao);
        gl.uniformMatrix4fv(res.uAnt.u_mvp, false, v.mvp);
        gl.uniform3fv(res.uAnt.u_light, LIGHT_DIR);
        gl.uniform1f(res.uAnt.u_hasSheet, closeTex ? 1 : 0);
        if (closeTex) {
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, closeTex);
          gl.uniform1i(res.uAnt.u_close, 1);
        }
        gl.uniform1f(res.uAnt.u_colonyB, b);
        gl.uniform3fv(res.uAnt.u_tunnelBase, hexRgb(T.tunnelAnt[b][0]));
        gl.uniform3fv(res.uAnt.u_tunnelSpot, hexRgb(T.tunnelAnt[b][1]));
        gl.uniform3fv(res.uAnt.u_surfBase, hexRgb(T.surfaceAnt[b][0]));
        gl.uniform3fv(res.uAnt.u_surfSpot, hexRgb(T.surfaceAnt[b][1]));
        gl.uniform3fv(res.uAnt.u_grainFill, hexRgb(T.grain));
        gl.uniform3fv(res.uAnt.u_grainDark, hexRgb(T.grainDark));

        // Soft contact shadows behind ants
        gl.uniform1f(res.uAnt.u_shadow, 1);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
        // Lit ants + soil grains in jaws
        gl.uniform1f(res.uAnt.u_shadow, 0);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 12, n);
      }

      // 6. Subtle front glass specular sheen & inner rim
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(res.glassProg);
      gl.bindVertexArray(res.uvQuadVao);
      gl.uniformMatrix4fv(res.uGlass.u_mvp, false, v.mvp);
      gl.uniform4f(res.uGlass.u_rect, v.sx0, v.sx1, v.glassTop, v.sy1);
      gl.uniform1f(res.uGlass.u_glassZ, v.halfD + 0.03);
      gl.uniform1f(res.uGlass.u_yaw, angles.yaw);
      gl.uniform1f(res.uGlass.u_isDark, isDark);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // 7. Crisp screen-space selection ring & keyboard crosshair over the 3D scene
      const showCursor = farm.cursor.shown;
      const showSelected = chosenSlot >= 0;
      if (showCursor || showSelected) {
        gl.disable(gl.DEPTH_TEST);
        gl.useProgram(res.uiProg);
        gl.bindVertexArray(res.cQuadVao);
        gl.uniform2f(res.uUi.u_size, slabW, slabH);
        gl.uniform3fv(res.uUi.u_ring, hexRgb(T.ring));
        gl.uniform3fv(res.uUi.u_edge, hexRgb(T.ringEdge));
        if (showCursor) {
          const cp = projectPoint(v.mvp, farm.cursor.x, -farm.cursor.y, v.halfD + 0.05);
          if (cp) {
            gl.uniform2f(res.uUi.u_center, cp.fx * slabW, cp.fy * slabH);
            gl.uniform1f(res.uUi.u_radius, 12);
            gl.uniform1f(res.uUi.u_mode, 1);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
          }
        }
        if (showSelected) {
          const az = chosenOnTop ? v.antSurfaceZ : v.antTunnelZ;
          const sp = projectPoint(v.mvp, motion.x[chosenSlot], -motion.y[chosenSlot], az);
          if (sp) {
            const rad = Math.max(10, antLen * ppc * 0.85);
            gl.uniform2f(res.uUi.u_center, sp.fx * slabW, sp.fy * slabH);
            gl.uniform1f(res.uUi.u_radius, rad);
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
