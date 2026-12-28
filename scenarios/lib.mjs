// Shared statistics, geometry, and world setup helpers for AI_ANT scenarios.

import {
  ANT_STATE,
  ANT_STRIDE,
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  INPUT,
  MAX_THINGS,
  STAT,
  STATS_LEN,
  THING_KIND,
  THING_STRIDE,
} from "./host.mjs";

export function mean(values) {
  if (values.length === 0) return NaN;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

export function percentile(values, p) {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function median(values) {
  return percentile(values, 50);
}

export function fmt(n, digits = 2) {
  if (!Number.isFinite(n)) return String(n);
  return n.toFixed(digits);
}

/**
 * Reads all things currently in a world and returns structured records.
 */
export function readAllThings(world) {
  const buf = new Float32Array(MAX_THINGS * THING_STRIDE);
  const count = world.readThings(buf);
  const things = [];
  for (let i = 0; i < count; i++) {
    const o = i * THING_STRIDE;
    things.push({
      kind: buf[o],
      x: buf[o + 1],
      y: buf[o + 2],
      size: buf[o + 3],
      colony: buf[o + 4],
    });
  }
  return things;
}

/**
 * Finds the nest for a given colony, falling back to world center if absent.
 */
export function findNest(world, colony = 0) {
  const things = readAllThings(world);
  const nest = things.find(
    (t) => t.kind === THING_KIND.NEST && Math.round(t.colony) === colony,
  );
  if (nest) return nest;
  return {
    kind: THING_KIND.NEST,
    x: world.width / 2,
    y: world.height / 2,
    size: 20,
    colony,
  };
}

/**
 * Erases every existing food heap in the world.
 * Returns { erased, failed } where failed counts refused INPUT.ERASE calls.
 */
export function eraseAllFood(world) {
  const things = readAllThings(world);
  let erased = 0;
  let failed = 0;
  for (const t of things) {
    if (t.kind === THING_KIND.FOOD) {
      // Food radius is clamped to [4, 40]; radius 55 safely covers the whole heap.
      const ok = world.input(INPUT.ERASE, t.x, t.y, 55);
      if (ok) erased++;
      else failed++;
    }
  }
  return { erased, failed };
}

/**
 * Picks a food site at distance `dist` from the nest, staying `margin` away from edges.
 */
export function pickFoodSite(
  nest,
  width = DEFAULT_WIDTH,
  height = DEFAULT_HEIGHT,
  dist = 200,
  margin = 80,
) {
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [dx, dy] of dirs) {
    const x = nest.x + dx * dist;
    const y = nest.y + dy * dist;
    if (x >= margin && x <= width - margin && y >= margin && y <= height - margin) {
      return { x, y };
    }
  }
  return {
    x: Math.max(margin, Math.min(width - margin, nest.x + dist)),
    y: Math.max(margin, Math.min(height - margin, nest.y)),
  };
}

/**
 * Picks two well-separated food sites at distance `dist` from the nest.
 */
export function pickTwoFoodSites(
  nest,
  width = DEFAULT_WIDTH,
  height = DEFAULT_HEIGHT,
  dist = 200,
  margin = 80,
) {
  const inBounds = (x, y) =>
    x >= margin && x <= width - margin && y >= margin && y <= height - margin;

  const pairs = [
    [
      [1, 0],
      [-1, 0],
    ],
    [
      [0, 1],
      [0, -1],
    ],
    [
      [1, 0],
      [0, 1],
    ],
    [
      [1, 0],
      [0, -1],
    ],
    [
      [-1, 0],
      [0, 1],
    ],
    [
      [-1, 0],
      [0, -1],
    ],
  ];
  for (const [[ax, ay], [bx, by]] of pairs) {
    const a = { x: nest.x + ax * dist, y: nest.y + ay * dist };
    const b = { x: nest.x + bx * dist, y: nest.y + by * dist };
    if (inBounds(a.x, a.y) && inBounds(b.x, b.y)) {
      return [a, b];
    }
  }
  return [
    { x: Math.max(margin, nest.x - dist), y: nest.y },
    { x: Math.min(width - margin, nest.x + dist), y: nest.y },
  ];
}

/**
 * Checks if point (px, py) lies inside the rectangular corridor along segment A->B
 * with half-width `halfWidth` (extending slightly past endpoints by `pad`).
 */
export function inCorridor(px, py, ax, ay, bx, by, halfWidth, pad = 20) {
  const abx = bx - ax;
  const aby = by - ay;
  const len = Math.hypot(abx, aby);
  if (len === 0) return false;
  const ux = abx / len;
  const uy = aby / len;
  const rx = px - ax;
  const ry = py - ay;
  const along = rx * ux + ry * uy;
  if (along < -pad || along > len + pad) return false;
  const perp = Math.abs(rx * -uy + ry * ux);
  return perp <= halfWidth;
}

/**
 * Counts active outside ants (searching or carrying) for colony 0 and how many
 * lie inside one or more corridors.
 */
export function sampleCorridors(world, antsBuf, corridors, colony = 0) {
  const count = world.readAnts(antsBuf);
  let outside = 0;
  const hits = new Array(corridors.length).fill(0);
  for (let i = 0; i < count; i++) {
    const o = i * ANT_STRIDE;
    const state = Math.round(antsBuf[o + 3]);
    const antColony = Math.round(antsBuf[o + 4]);
    if (antColony !== colony || state === ANT_STATE.NEST) continue;
    const x = antsBuf[o];
    const y = antsBuf[o + 1];
    outside++;
    for (let c = 0; c < corridors.length; c++) {
      const cor = corridors[c];
      if (inCorridor(x, y, cor.ax, cor.ay, cor.bx, cor.by, cor.halfWidth, cor.pad ?? 20)) {
        hits[c]++;
      }
    }
  }
  return { outside, hits };
}

/**
 * Reads stats for `colony` into a fresh Float32Array(20) and asserts success.
 */
export function readStatsOrThrow(world, colony = 0, buf = new Float32Array(STATS_LEN)) {
  const ok = world.readStats(colony, buf);
  if (ok === 0) {
    throw new Error(`world.readStats(${colony}) returned 0`);
  }
  return buf;
}

export function getAlive(world, colony = 0, buf = new Float32Array(STATS_LEN)) {
  readStatsOrThrow(world, colony, buf);
  return buf[STAT.ANTS_ALIVE];
}

export function getDelivered(world, colony = 0, buf = new Float32Array(STATS_LEN)) {
  readStatsOrThrow(world, colony, buf);
  return buf[STAT.TOTAL_FOOD_DELIVERED];
}

export function l2Norm(vec) {
  let s = 0;
  for (let i = 0; i < vec.length; i++) s += vec[i] * vec[i];
  return Math.sqrt(s);
}
