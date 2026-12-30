// Shared scenes, batch timing and statistics for bench/bench.js and tools/draw-bench.mjs.

export const CSS_W = 1728; // 1080 high at the world's 16:10
export const CSS_H = 1080;
export const NEST_CSS_W = 960;
export const NEST_CSS_H = 540;
export const FOCUS = [218, 250]; // on a busy trail of colony A, for the zoomed views

const NESTS = [[256, 320], [768, 320]];
const FOOD = [[130, 110, 200], [176, 500, 200], [900, 120, 200], [860, 500, 80], [560, 560, 40], [640, 560, 3]];

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function trails() {
  return [[0, 0], [0, 1], [1, 2], [1, 3]].map(([colony, food]) => {
    const [nx, ny] = NESTS[colony];
    const [fx, fy] = FOOD[food];
    const at = (t) => {
      const bend = Math.sin(t * Math.PI) * 28 + Math.sin(t * Math.PI * 3) * 9;
      const len = Math.hypot(fx - nx, fy - ny);
      return [nx + (fx - nx) * t - ((fy - ny) / len) * bend, ny + (fy - ny) * t + ((fx - nx) / len) * bend];
    };
    return { colony, at };
  });
}

export function makeFields(fieldW = 256, fieldH = 160) {
  const fields = [0, 1, 2, 3].map(() => new Uint8Array(fieldW * fieldH));
  const stamp = (field, x, y, radius, value) => {
    const r = Math.ceil((radius * 2) / 4), ci = Math.floor(x / 4), cj = Math.floor(y / 4);
    for (let j = Math.max(0, cj - r); j <= Math.min(fieldH - 1, cj + r); j++) {
      for (let i = Math.max(0, ci - r); i <= Math.min(fieldW - 1, ci + r); i++) {
        const d = Math.hypot(i * 4 + 2 - x, j * 4 + 2 - y) / radius;
        const v = value * Math.exp(-d * d), o = j * fieldW + i;
        if (v > field[o]) field[o] = v;
      }
    }
  };
  for (const trail of trails()) {
    for (let t = 0; t <= 1; t += 0.004) {
      const [x, y] = trail.at(t);
      stamp(fields[trail.colony * 2], x, y, 10, 90 + 140 * t);
      stamp(fields[trail.colony * 2 + 1], x, y, 22, 200 - 130 * t);
    }
  }
  NESTS.forEach(([x, y], c) => stamp(fields[c * 2 + 1], x, y, 90, 255));
  return fields;
}

// 35% of the ants are outside on the trails, the rest are in the nests. `step` moves them one tick on.
export function makeAnts(count, step, stride = 8) {
  const rand = mulberry32(1155), paths = trails(), ants = new Float32Array(count * stride);
  const outside = Math.round(count * 0.35);
  for (let i = 0; i < count; i++) {
    let x, y, heading, state, colony;
    if (i < outside) {
      const trail = paths[i % paths.length], t = rand(), back = rand() < 0.5;
      const [ax, ay] = trail.at(t), [bx, by] = trail.at(t + 0.01);
      const spread = (rand() - 0.5) * (rand() - 0.5) * 44;
      heading = Math.atan2(by - ay, bx - ax) + (back ? Math.PI : 0) + (rand() - 0.5) * 0.7;
      x = ax - Math.sin(heading) * spread + Math.cos(heading) * step * 1.5;
      y = ay + Math.cos(heading) * spread + Math.sin(heading) * step * 1.5;
      state = back ? 1 : 0; colony = trail.colony;
    } else {
      colony = i & 1;
      const r = 22 * Math.sqrt(rand()), a = rand() * Math.PI * 2;
      x = NESTS[colony][0] + r * Math.cos(a); y = NESTS[colony][1] + r * Math.sin(a);
      heading = rand() * Math.PI * 2; state = 2;
    }
    ants.set([x, y, heading, state, colony, rand(), 0.3 + 0.7 * rand(), i + 1], i * stride);
  }
  return ants;
}

export function makeThings(stride = 5) {
  const list = [];
  NESTS.forEach(([x, y], c) => list.push([3, x, y, 24, c]));
  for (const [x, y, amount] of FOOD) list.push([1, x, y, amount, -1]);
  for (let i = 0; i < 14; i++) list.push([2, 500 + i * 3, 150 + i * 14, 16, -1]);
  const things = new Float32Array(256 * stride);
  list.forEach((t, i) => things.set(t, i * stride));
  return { things, count: list.length };
}

// Dug ant farm scene. Tunnel ants use web/farm.js's exact record: [id, x, y, direction, carrying].
export function makeNestScene(totalAnts, { cols = 192, rows = 128, surface = 44, maxAnts = 2000, stride = 5 } = {}) {
  const soil = new Uint8Array(cols * rows), open = [];
  for (let y = 0; y < surface; y++) soil.fill(2, y * cols, (y + 1) * cols); // CELL.AIR = 2
  const dig = (x, y) => {
    if (x < 6 || x >= cols - 6 || y < surface || y >= rows - 4) return;
    if (soil[y * cols + x] !== 1) { soil[y * cols + x] = 1; open.push([x, y]); } // CELL.OPEN = 1
  };
  for (let y = surface; y < surface + 38; y++) { dig(96, y); if (y < surface + 10) dig(95, y); }
  for (const [sx, sy, dir, len, drop] of [[96, surface + 12, -1, 34, 10], [96, surface + 16, 1, 36, 12],
    [96, surface + 26, -1, 44, 18], [96, surface + 30, 1, 42, 16], [96, surface + 38, -1, 28, 22], [96, surface + 38, 1, 30, 20]]) {
    for (let k = 0; k <= len; k++) {
      const t = k / len, x = Math.round(sx + dir * k), y = Math.round(sy + drop * t + Math.sin(t * Math.PI * 2) * 2.5);
      dig(x, y); dig(x, y + 1);
      if (k === Math.floor(len * 0.55) || k === len) {
        for (let dy = -2; dy <= 2; dy++) for (let dx = -3; dx <= 3; dx++) if (dx * dx / 9 + dy * dy / 4 <= 1) dig(x + dx, y + dy);
      }
    }
  }
  for (let x = 74; x <= 118; x++) {
    const d = Math.abs(x - 96);
    if (d < 2) continue;
    const h = Math.max(0, Math.round(7 * Math.exp(-((d - 7) * (d - 7)) / 48)));
    for (let k = 0; k < h; k++) soil[(surface - 1 - k) * cols + x] = 3; // CELL.LOOSE = 3
  }
  const nestAntCount = Math.min(maxAnts, Math.max(1, Math.round(totalAnts * 0.65)));
  const pair = [0, 1].map((step) => {
    const rand = mulberry32(1155 + totalAnts), buf = new Float32Array(nestAntCount * stride);
    for (let i = 0; i < nestAntCount; i++) {
      const [cx, cy] = open[(i * 17 + step) % open.length];
      const direction = (i + step) % 8; // 0..7, web/farm.js: ((dir - 2) * PI / 4)
      const carrying = rand() < 0.2 ? 1 : 0; // 0 empty, 1 soil in tunnel (< 2 so never surface)
      buf.set([i + 1, cx, cy, direction, carrying], i * stride);
    }
    return buf;
  });
  return { soil, pair, nestAntCount };
}

export function median(list) {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}

export function p95(list) {
  if (!list.length) return 0;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(s.length * 0.95) - 1))];
}

/** One statistics summary used by bench/bench.js, tools/draw-bench.mjs and tests. */
export function summarize(list, { negatives = 0 } = {}) {
  const med = median(list), hi = p95(list), half = list.length >> 1;
  let unstable = false;
  if (half >= 2) {
    const a = median(list.slice(0, half)), b = median(list.slice(half));
    unstable = Math.abs(a - b) > 0.1 * Math.max(a, b) && Math.abs(a - b) > 0.1;
  }
  const negCount = negatives || list.filter((v) => v < 0).length;
  return { medianMs: med, p95Ms: hi, unstable, negatives: negCount };
}

/**
 * Draw-time batch runner: (T_hi - T_lo) / (nHi - nLo) using an explicit readback (`wait`).
 * Negative differences are retried up to `maxRetries` times and otherwise kept and counted, never silently clipped.
 */
export async function measureBatch({
  draw, wait, now = () => performance.now(), samples = 15, nLo = 8, nHi = 24, maxRetries = 2, pause = () => Promise.resolve(),
}) {
  const run = (n) => { const t0 = now(); draw(n); wait(); return now() - t0; };
  const list = [];
  let retries = 0, negatives = 0;
  for (let i = 0; i < samples; i++) {
    let diff = 0;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      run(1);
      diff = (run(nHi) - run(nLo)) / (nHi - nLo);
      if (diff >= 0) break;
      if (attempt < maxRetries) retries++;
    }
    if (diff < 0) negatives++;
    list.push(diff);
    if (i % 4 === 3) await pause();
  }
  return { samples: list, retries, nLo, nHi, ...summarize(list, { negatives }) };
}
