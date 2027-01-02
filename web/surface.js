// Pure choosing and placing for the nest circle reach and the surface strip above a nest (issue 233).
// No DOM, no canvas, no engine calls. Reuses the arrays the page already fills on each look.

import { ANT_STRIDE, THING_STRIDE } from "./engine.js";
import { CATERPILLAR_COLONY } from "./caterpillar.js";

export const NEST_COLS = 192;
export const ENTRANCE_CELL = 96.5;
export const SURFACE_ROW = 44;
export const WORLD_PER_CELL = 2; // 2 world units per nest cell, matching the circle reach
export const HALF_WIDTH = (NEST_COLS * WORLD_PER_CELL) / 2; // 192 world units to each side
export const STRIP_DEPTH = 60; // world units in front of or behind the entrance line
export const BACK_LIFT = 2.6; // cells of visual ground rise from front edge to back edge
export const DEFAULT_NEST_RADIUS = 24; // NEST_RADIUS in core/world.blood

const CREATURE_STRIDE = 8;
const MAX_SURFACE_ANTS = 96;
const REACH_TAU_MS = 180; // soft easing constant for the nest circle
const REACH_EPS = 0.05;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** True while the ant's mood is 1 (coming) or 2 (biting): core/spider.blood. */
export const isFighting = (mood) => (mood & 7) === 1 || (mood & 7) === 2;

/**
 * True when an ant is inside its nest and must not be drawn on the field or the small map.
 * State 2 is "in the nest" with digging on or off. A beetle can call a resting ant out
 * (core/beetle.blood): it keeps state 2, and after the beetle has gone it can still stand outside.
 * `away` is its distance from its nest. Resting ants arrive within the nest radius and stay in it.
 */
export function isAntInside(state, mood = 0, away = 0, radius = DEFAULT_NEST_RADIUS) {
  if (Math.round(state) !== 2 || isFighting(mood)) return false;
  return !(away > radius + 1);
}

/** Write 1 into `out[i]` for every ant that is inside its nest, else 0. */
export function markInside(ants, count, things, thingCount, moods, moodCount, out) {
  const nests = [];
  for (let o = 0; o < thingCount * THING_STRIDE; o += THING_STRIDE) {
    if (things[o] === 3) nests[Math.round(things[o + 4])] = o;
  }
  for (let i = 0; i < count; i++) {
    const o = i * ANT_STRIDE;
    const nest = nests[Math.round(ants[o + 4])];
    const away = nest === undefined ? 0 : Math.hypot(ants[o] - things[nest + 1], ants[o + 1] - things[nest + 2]);
    const radius = nest === undefined ? DEFAULT_NEST_RADIUS : things[nest + 3];
    out[i] = isAntInside(ants[o + 3], moods && i < moodCount ? moods[i] : 0, away, radius) ? 1 : 0;
  }
  return out;
}

/**
 * Read target nest reaches from the current nest things and optional `world.nestReach(slot)`.
 * Never shrinks below the nest thing's own base radius (NEST_RADIUS = 24).
 */
export function readNestReaches(world, things, thingCount, out) {
  out.fill(0);
  const hasReach = typeof world?.nestReach === "function";
  for (let o = 0; o < thingCount * THING_STRIDE; o += THING_STRIDE) {
    if (things[o] !== 3) continue;
    const slot = Math.round(things[o + 4]);
    if (slot < 0 || slot >= out.length) continue;
    const base = things[o + 3] > 0 ? things[o + 3] : DEFAULT_NEST_RADIUS;
    const raw = hasReach ? world.nestReach(slot) : 0;
    out[slot] = raw > base ? raw : base;
  }
  return out;
}

/**
 * Step smoothed nest circle radii toward `targets`. Jumps at once when `reducedMotion` or `snap` is true.
 * Returns true if any slot is still moving.
 */
export function stepNestReaches(drawn, targets, dtMs, reducedMotion, snap = false) {
  let moving = false;
  const dt = clamp(Number.isFinite(dtMs) ? dtMs : 0, 0, 100);
  const k = reducedMotion || snap ? 1 : 1 - Math.exp(-dt / REACH_TAU_MS);
  for (let i = 0; i < drawn.length; i++) {
    const target = targets[i];
    if (!(target > 0)) {
      drawn[i] = 0;
      continue;
    }
    const cur = drawn[i];
    if (snap || reducedMotion || !(cur > 0) || Math.abs(target - cur) <= REACH_EPS) {
      drawn[i] = target;
      continue;
    }
    const next = cur + (target - cur) * k;
    if (Math.abs(target - next) <= REACH_EPS) {
      drawn[i] = target;
    } else {
      drawn[i] = next;
      moving = true;
    }
  }
  return moving;
}

/** Find the world position and base radius of `colony`'s nest in `things`, or null. */
export function findNestPosition(things, thingCount, colony) {
  if (!things || !thingCount) return null;
  for (let o = 0; o < thingCount * THING_STRIDE; o += THING_STRIDE) {
    if (things[o] === 3 && Math.round(things[o + 4]) === colony) {
      return { x: things[o + 1], y: things[o + 2], radius: things[o + 3] || DEFAULT_NEST_RADIUS };
    }
  }
  return null;
}

/**
 * Map a world offset (dx, dy) from a nest entrance into side-view cell placement.
 * `depth` is in [-1, 1]: -1 is closest in front (+STRIP_DEPTH), +1 is farthest behind (-STRIP_DEPTH).
 * Things farther back are slightly smaller and higher on the ground strip, never below SURFACE_ROW.
 */
export function placeOnStrip(dx, dy) {
  const cellX = ENTRANCE_CELL + dx / WORLD_PER_CELL;
  const depth = clamp(-dy / STRIP_DEPTH, -1, 1);
  const depthT = (depth + 1) * 0.5; // 0 front, 0.5 entrance line, 1 back
  const scale = depth >= 0 ? 1 - depth * 0.22 : 1 - depth * 0.12;
  const groundY = SURFACE_ROW - depthT * BACK_LIFT;
  return { cellX, depth, scale, groundY };
}

/**
 * Compute whether an active rain shower overlaps the nest's surface strip, and its cell span [x0, x1].
 * `rain` is what `rain.view(world)` returned: `{ rows, data }` with `data[0..3] = [x, y, radius, left]`.
 */
export function surfaceRainSpan(rain, nestX, nestY) {
  if (!rain || !(rain.rows > 0) || !rain.data) return null;
  const rx = rain.data[0];
  const ry = rain.data[1];
  const r = rain.data[2];
  const left = rain.data[3];
  if (!(r > 0)) return null;
  const cx = clamp(rx, nestX - HALF_WIDTH, nestX + HALF_WIDTH);
  const cy = clamp(ry, nestY - STRIP_DEPTH, nestY + STRIP_DEPTH);
  const d2 = (rx - cx) * (rx - cx) + (ry - cy) * (ry - cy);
  if (d2 > r * r) return null;
  const dyStrip = Math.abs(ry - cy);
  const halfX = Math.sqrt(Math.max(0, r * r - dyStrip * dyStrip));
  const x0 = clamp(ENTRANCE_CELL + (rx - halfX - nestX) / WORLD_PER_CELL, 0, NEST_COLS);
  const x1 = clamp(ENTRANCE_CELL + (rx + halfX - nestX) / WORLD_PER_CELL, 0, NEST_COLS);
  if (x1 - x0 < 0.25) return null;
  return { x0, x1, left, strength: Math.min(1, 0.25 + left * 7.5) };
}

// Tie-break order at equal depth: back structures first, ants on top.
const ORDER = { wall: 0, food: 1, caterpillar: 2, spider: 3, beetle: 4, ant: 5 };

function byDepthBackToFront(a, b) {
  const dd = b.depth - a.depth;
  if (dd !== 0) return dd;
  const ko = ORDER[a.kind] - ORDER[b.kind];
  if (ko !== 0) return ko;
  return a.cellX - b.cellX;
}

// Thin dense ant crowds on the surface by column + depth band so big colonies stay crisp and fast.
const surfaceBins = new Uint8Array(NEST_COLS * 4);

/**
 * Choose and place everything visible on the surface strip around `nestPos` ({ x, y }).
 * Returns `{ items, rain }` where `items` is sorted back-to-front (largest `depth` first).
 */
export function collectSurface({
  nestPos,
  things = null,
  thingCount = 0,
  thingKinds = null,
  ants = null,
  antCount = 0,
  antKinds = null,
  inside = null,
  spiders = null,
  fights = null,
  caterpillars = null,
  rain = null,
}, out = { items: [], rain: null }) {
  const items = out.items;
  items.length = 0;
  out.rain = null;
  if (!nestPos) return out;

  const { x: nx, y: ny } = nestPos;

  // 1. Walls and food heaps (skip nests and dead caterpillar parts, which come from `caterpillars`).
  if (things && thingCount > 0) {
    for (let i = 0; i < thingCount; i++) {
      const o = i * THING_STRIDE;
      const kind = things[o];
      if (kind !== 1 && kind !== 2) continue;
      const size = things[o + 3];
      if (!(size > 0)) continue;
      const colony = Math.round(things[o + 4]);
      if (kind === 1 && colony === CATERPILLAR_COLONY) continue;
      const wx = things[o + 1];
      const wy = things[o + 2];
      const rWorld = kind === 1 ? clamp(2 * Math.sqrt(size), 4, 40) : size;
      const dx = wx - nx;
      const dy = wy - ny;
      if (Math.abs(dx) > HALF_WIDTH + rWorld || Math.abs(dy) > STRIP_DEPTH + rWorld * 0.5) continue;
      const p = placeOnStrip(dx, dy);
      if (kind === 2) {
        items.push({
          kind: "wall",
          cellX: p.cellX,
          depth: p.depth,
          scale: p.scale,
          groundY: p.groundY,
          radiusCells: rWorld / WORLD_PER_CELL,
          seed: (Math.round(wx) * 73856093) ^ (Math.round(wy) * 19349663),
        });
      } else {
        items.push({
          kind: "food",
          cellX: p.cellX,
          depth: p.depth,
          scale: p.scale,
          groundY: p.groundY,
          radiusCells: rWorld / WORLD_PER_CELL,
          amount: size,
          secondFood: thingKinds?.[i] === 2,
          dropped: colony === -2,
          seed: (Math.round(wx) * 83492791) ^ (Math.round(wy) * 2971215073),
        });
      }
    }
  }

  // 2. Spiders.
  if (spiders && spiders.count > 0 && spiders.records) {
    for (let i = 0; i < spiders.count; i++) {
      const o = i * CREATURE_STRIDE;
      const dx = spiders.records[o + 1] - nx;
      const dy = spiders.records[o + 2] - ny;
      if (Math.abs(dx) > HALF_WIDTH + 16 || Math.abs(dy) > STRIP_DEPTH + 10) continue;
      const p = placeOnStrip(dx, dy);
      items.push({
        kind: "spider",
        cellX: p.cellX,
        depth: p.depth,
        scale: p.scale,
        groundY: p.groundY,
        facing: Math.cos(spiders.records[o + 3]) >= 0 ? 1 : -1,
        health: spiders.records[o + 4],
        state: spiders.records[o + 5],
        walked: spiders.walked?.[i] ?? 0,
      });
    }
  }

  // 3. Beetles.
  if (fights && fights.count > 0 && fights.records) {
    for (let i = 0; i < fights.count; i++) {
      const o = i * CREATURE_STRIDE;
      const dx = fights.records[o + 1] - nx;
      const dy = fights.records[o + 2] - ny;
      if (Math.abs(dx) > HALF_WIDTH + 16 || Math.abs(dy) > STRIP_DEPTH + 10) continue;
      const p = placeOnStrip(dx, dy);
      items.push({
        kind: "beetle",
        cellX: p.cellX,
        depth: p.depth,
        scale: p.scale,
        groundY: p.groundY,
        facing: Math.cos(fights.records[o + 3]) >= 0 ? 1 : -1,
        health: fights.records[o + 4],
        holders: fights.records[o + 6],
      });
    }
  }

  // 4. Caterpillars (alive and dead).
  if (caterpillars && caterpillars.bodies?.length) {
    for (const body of caterpillars.bodies) {
      if (!body.parts?.length) continue;
      const placedParts = [];
      let sumDepth = 0;
      let sumX = 0;
      for (const part of body.parts) {
        const dx = part.x - nx;
        const dy = part.y - ny;
        if (Math.abs(dx) > HALF_WIDTH + part.radius || Math.abs(dy) > STRIP_DEPTH + part.radius) continue;
        const p = placeOnStrip(dx, dy);
        const peak = caterpillars.peakFood?.(body.id, part.index) || part.food;
        placedParts.push({
          index: part.index,
          cellX: p.cellX,
          depth: p.depth,
          scale: p.scale,
          groundY: p.groundY,
          radiusCells: part.radius / WORLD_PER_CELL,
          food: part.food,
          peak: peak > 0 ? peak : 1,
        });
        sumDepth += p.depth;
        sumX += p.cellX;
      }
      if (!placedParts.length) continue;
      // Head-to-tail direction along x so the head faces cleanly left or right.
      let facing = 1;
      if (placedParts.length >= 2) {
        const diff = placedParts[0].cellX - placedParts[1].cellX;
        if (Math.abs(diff) > 0.05) facing = diff >= 0 ? 1 : -1;
      }
      items.push({
        kind: "caterpillar",
        id: body.id,
        alive: body.alive,
        cellX: sumX / placedParts.length,
        depth: sumDepth / placedParts.length,
        facing,
        walked: caterpillars.walked?.get(body.id) ?? 0,
        parts: placedParts,
      });
    }
  }

  // 5. Outside ants (with loads).
  if (ants && antCount > 0) {
    const moods = fights?.moods ?? null;
    const moodCount = fights?.moodCount ?? 0;
    surfaceBins.fill(0);
    let kept = 0;
    for (let i = 0; i < antCount && kept < MAX_SURFACE_ANTS; i++) {
      const o = i * ANT_STRIDE;
      const dx = ants[o] - nx;
      if (dx < -HALF_WIDTH - 4 || dx > HALF_WIDTH + 4) continue;
      const dy = ants[o + 1] - ny;
      if (dy < -STRIP_DEPTH || dy > STRIP_DEPTH) continue;
      const state = Math.round(ants[o + 3]);
      const mood = moods && i < moodCount ? moods[i] : 0;
      if (inside ? inside[i] : isAntInside(state, mood)) continue;
      const p = placeOnStrip(dx, dy);
      const col = clamp(Math.floor(p.cellX), 0, NEST_COLS - 1);
      const band = clamp(Math.floor((p.depth + 1) * 2), 0, 3);
      const bin = col * 4 + band;
      if (surfaceBins[bin] >= 1) continue;
      surfaceBins[bin]++;
      const carrying = state === 1;
      const heading = ants[o + 2];
      items.push({
        kind: "ant",
        id: Math.round(ants[o + 7]),
        cellX: p.cellX,
        depth: p.depth,
        scale: p.scale,
        groundY: p.groundY,
        colony: Math.round(ants[o + 4]),
        facing: Math.cos(heading) >= 0 ? 1 : -1,
        carrying,
        secondFood: carrying && antKinds?.[i] === 2,
        injured: mood >= 8,
        phase: (Math.round(ants[o + 7]) * 0.6180339887) % 1,
      });
      kept++;
    }
  }

  items.sort(byDepthBackToFront);
  out.rain = surfaceRainSpan(rain, nx, ny);
  return out;
}

/** Deterministic fraction in [0, 1) for surface rain and stone texture. */
export function frac(n) {
  return n - Math.floor(n);
}
