// Shared statistics, geometry, and world setup helpers for AI_ANT scenarios.

import {
  ANT_STATE,
  ANT_STRIDE,
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  FIELD_CHANNEL,
  INPUT,
  MAX_THINGS,
  NEST_COLS,
  NEST_ROWS,
  SETTING,
  STAT,
  STATS_LEN,
  THING_KIND,
  THING_STRIDE,
  fieldSize,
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
 * Finds the nest for a given colony and fails if the world has none.
 */
export function findNest(world, colony = 0) {
  const things = readAllThings(world);
  const nest = things.find(
    (t) => t.kind === THING_KIND.NEST && Math.round(t.colony) === colony,
  );
  if (!nest) {
    throw new Error(`Setup failed: no nest for colony ${colony} in readThings`);
  }
  return nest;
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
 * Applies a setting and fails with a clear message if the engine refuses it
 * (or if START_ADULTS does not change antsAlive to the requested count).
 */
export function assertSet(
  world,
  colony,
  key,
  value,
  label = `key ${key}`,
  statsBuf = new Float32Array(STATS_LEN),
) {
  const ok = world.set(colony, key, value);
  if (!ok) {
    throw new Error(
      `Intervention failed: set(${label}, colony=${colony}, key=${key}, value=${value}) returned false`,
    );
  }
  if (key === SETTING.START_ADULTS) {
    const alive = Math.round(getAlive(world, colony, statsBuf));
    const expected = Math.round(value);
    if (alive !== expected) {
      throw new Error(
        `Intervention failed: START_ADULTS=${expected} on colony ${colony} did not take effect (antsAlive=${alive})`,
      );
    }
  }
}

/**
 * Applies a world input and fails with a clear message if the engine refuses it.
 */
export function assertInput(world, kind, x, y, value, label = `input ${kind}`) {
  const ok = world.input(kind, x, y, value);
  if (!ok) {
    throw new Error(
      `Intervention failed: input(${label}, kind=${kind}, x=${fmt(x, 1)}, y=${fmt(y, 1)}, value=${value}) returned false`,
    );
  }
}

/**
 * Erases every food heap and verifies via readThings that zero food remains.
 */
export function assertEraseAllFood(world, label = "erase all food") {
  const before = readAllThings(world).filter((t) => t.kind === THING_KIND.FOOD);
  for (const t of before) {
    assertInput(world, INPUT.ERASE, t.x, t.y, 55, label);
  }
  const remaining = readAllThings(world).filter((t) => t.kind === THING_KIND.FOOD);
  if (remaining.length > 0) {
    throw new Error(
      `Intervention failed: ${label} left ${remaining.length} food heap(s) in world`,
    );
  }
  return before.length;
}

/**
 * Erases food near (x, y) and verifies via readThings that no food remains inside radius.
 */
export function assertEraseFoodAt(world, x, y, radius, label = "erase food") {
  assertInput(world, INPUT.ERASE, x, y, radius, label);
  const stillThere = readAllThings(world).filter(
    (t) => t.kind === THING_KIND.FOOD && Math.hypot(t.x - x, t.y - y) <= radius,
  );
  if (stillThere.length > 0) {
    throw new Error(
      `Intervention failed: ${label} left ${stillThere.length} food heap(s) within radius ${radius} of (${fmt(x, 1)}, ${fmt(y, 1)})`,
    );
  }
}

/**
 * Adds a food heap and verifies via readThings that it actually appeared.
 */
export function assertAddFood(world, x, y, amount, label = "add food") {
  assertInput(world, INPUT.ADD_FOOD, x, y, amount, label);
  const found = readAllThings(world).some(
    (t) =>
      t.kind === THING_KIND.FOOD &&
      Math.hypot(t.x - x, t.y - y) <= 2.5 &&
      t.size >= amount * 0.99,
  );
  if (!found) {
    throw new Error(
      `Intervention failed: ${label} (${amount} at ${fmt(x, 1)},${fmt(y, 1)}) did not appear in readThings`,
    );
  }
}

/**
 * Places wall circles and verifies via readThings that every wall was created.
 */
export function assertAddWalls(world, wallSpecs, label = "add walls") {
  const beforeWalls = readAllThings(world).filter((t) => t.kind === THING_KIND.WALL).length;
  for (const spec of wallSpecs) {
    assertInput(world, INPUT.ADD_WALL, spec.x, spec.y, spec.r, label);
  }
  const afterWalls = readAllThings(world).filter((t) => t.kind === THING_KIND.WALL).length;
  if (afterWalls < beforeWalls + wallSpecs.length) {
    throw new Error(
      `Intervention failed: ${label} expected +${wallSpecs.length} walls, got +${afterWalls - beforeWalls}`,
    );
  }
}

/**
 * Verifies that scent fields for a colony stay zero when SCENT_STRENGTH = 0.
 */
export function assertScentFieldZero(world, colony = 0) {
  const fSize = fieldSize(world.width, world.height);
  const buf = new Uint8Array(fSize.cells);
  for (const ch of [FIELD_CHANNEL.FOOD, FIELD_CHANNEL.HOME]) {
    const n = world.readField(colony, ch, buf);
    if (n !== fSize.cells) {
      throw new Error(
        `Intervention failed: readField(colony=${colony}, ch=${ch}) returned ${n}, expected ${fSize.cells}`,
      );
    }
    for (let i = 0; i < n; i++) {
      if (buf[i] !== 0) {
        throw new Error(
          `Intervention failed: SCENT_STRENGTH=0 did not take effect (non-zero byte ${buf[i]} in channel ${ch})`,
        );
      }
    }
  }
}

/**
 * Verifies that SCENT_STRENGTH > 0 left some scent in the colony's fields.
 */
export function assertScentFieldPresent(world, colony = 0) {
  const buf = new Uint8Array(fieldSize(world.width, world.height).cells);
  for (const ch of [FIELD_CHANNEL.FOOD, FIELD_CHANNEL.HOME]) {
    const n = world.readField(colony, ch, buf);
    if (n !== buf.length) {
      throw new Error(
        `Intervention failed: readField(colony=${colony}, ch=${ch}) returned ${n}, expected ${buf.length}`,
      );
    }
    if (buf.some((v) => v !== 0)) return;
  }
  throw new Error("Intervention failed: scent is on but both scent fields are empty");
}

/** The colony field of a food heap that is the dropped load of a dead ant (docs/contract.md). */
export const DROPPED_FOOD = -2;

/** The food heaps that a scenario placed or the world spawned. A dropped load is not new food. */
export function placedOrSpawnedHeaps(world) {
  return readAllThings(world).filter((t) => t.kind === THING_KIND.FOOD && t.colony !== DROPPED_FOOD);
}

/**
 * Verifies that FOOD_SPAWN = 0 held: no more heaps than the scenario placed.
 */
export function assertNoSpawnedFood(world, placed, label = "FOOD_SPAWN=0") {
  const heaps = placedOrSpawnedHeaps(world).length;
  if (heaps > placed) {
    throw new Error(
      `Intervention failed: ${label} did not take effect (${heaps} food heaps, placed ${placed})`,
    );
  }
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

/**
 * Follows every ant tick by tick. `onPair(prev, cur)` runs for each ant present
 * before and after one tick; `prev.mark` is free for the caller and is carried
 * to `cur`. Returns how many carriers vanished (died), so a caller can check
 * its own delivery count against the engine's.
 */
export function makeTracker(world, maxAnts) {
  const buf = new Float32Array(maxAnts * ANT_STRIDE);
  let prev = new Map();
  let lostCarriers = 0;
  const read = () => {
    const n = world.readAnts(buf);
    const map = new Map();
    for (let i = 0; i < n; i++) {
      const o = i * ANT_STRIDE;
      map.set(buf[o + 7], {
        id: buf[o + 7],
        x: buf[o],
        y: buf[o + 1],
        state: Math.round(buf[o + 3]),
        colony: Math.round(buf[o + 4]),
        mark: undefined,
      });
    }
    return map;
  };
  prev = read();
  return {
    tick(onPair) {
      world.step(1);
      const cur = read();
      for (const [id, p] of prev) {
        const c = cur.get(id);
        if (!c) {
          if (p.state === ANT_STATE.CARRYING) lostCarriers++;
          continue;
        }
        c.mark = p.mark;
        onPair(p, c);
      }
      prev = cur;
    },
    get lostCarriers() {
      return lostCarriers;
    },
  };
}

/** Fails unless tracked deliveries agree with the engine's own count. */
export function assertTrackedDeliveries(tracked, counted, lostCarriers, label) {
  if (tracked > counted || counted - tracked > lostCarriers) {
    throw new Error(
      `Measurement failed: ${label} tracked ${tracked} deliveries, engine counted ${counted} (${lostCarriers} carriers died)`,
    );
  }
}

// A nest from world.readNest: 0 soil, 1 open, 2 air, 3 loose. Every new nest has a shaft
// 3 cells wide and 5 deep under the middle of the surface line, row 44.
const NEST_SURFACE = 44;
const NEST_STARTER = 15;
const NEST_OPEN = 1;

/** Soil cells dug out. The starter shaft is not counted. */
export function nestSize(cells) {
  let open = 0;
  for (let i = 0; i < cells.length; i++) if (cells[i] === NEST_OPEN) open++;
  return open - NEST_STARTER;
}

/**
 * Side arms of a nest. Take the walking distance from the entrance to every open
 * cell, then flood from the farthest cells back. A dead end is an arm if you walk
 * back at least `length` cells from it before you meet a way to a deeper dead end.
 * Of equally deep dead ends, one counts as the deeper.
 */
export function nestSideArms(cells, length = 10) {
  const n = NEST_COLS * NEST_ROWS;
  const top = NEST_SURFACE * NEST_COLS;
  const around = [-NEST_COLS - 1, -NEST_COLS, -NEST_COLS + 1, -1, 1, NEST_COLS - 1, NEST_COLS, NEST_COLS + 1];
  const dist = new Int32Array(n).fill(-1);
  const order = [];
  for (let x = NEST_COLS / 2 - 1; x <= NEST_COLS / 2 + 1; x++) {
    dist[top + x] = 0;
    order.push(top + x);
  }
  for (let q = 0; q < order.length; q++) {
    for (const d of around) {
      const j = order[q] + d;
      if (j >= top && j < n && cells[j] === NEST_OPEN && dist[j] < 0) {
        dist[j] = dist[order[q]] + 1;
        order.push(j);
      }
    }
  }
  const root = new Int32Array(n).fill(-1);
  const deepest = new Int32Array(n);
  const find = (i) => {
    while (root[i] !== i) {
      root[i] = root[root[i]];
      i = root[i];
    }
    return i;
  };
  let arms = 0;
  for (let q = order.length - 1; q >= 0; q--) {
    const i = order[q];
    root[i] = i;
    deepest[i] = dist[i];
    for (const d of around) {
      const j = i + d;
      if (j < top || j >= n || root[j] < 0) continue;
      const a = find(i);
      const b = find(j);
      if (a === b) continue;
      const [lo, hi] = deepest[a] < deepest[b] ? [a, b] : [b, a];
      if (deepest[lo] - dist[i] >= length) arms++;
      root[lo] = hi;
    }
  }
  return arms;
}
