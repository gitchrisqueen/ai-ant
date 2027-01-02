// The ant farm: a cut through the soil of one nest, as the engine holds it. It draws the sky, the heaps of
// loose soil, the tunnels the ants dug and the ants in them, and it owns the close view of that picture.
// The soil is painted into an offscreen canvas and painted again only when it or the view changes.
// A browser may empty a canvas that is not on screen, and tells nobody (`keepSheets`).

import { createCamera, createFollow, followView, isTwoFingerDrag } from "./camera.js";
import { drawBeetle } from "./fights.js";
import { SHEETS } from "./sheets.js";
import { drawWater } from "./rain.js";
import { drawFood, drawSeed, HAS_FOOD, ON_HEAP, ROOM_CELLS } from "./nest-food.js";
import { SECOND_FOOD, SECOND_KIND } from "./harvest.js";
import { COLONY_COLORS } from "./founding.js";
import { BACK_LIFT } from "./surface.js";
import { drawSurfaceFlat, drawSurface3D } from "./surface-draw.js";

// docs/contract.md, "Digging": 192 by 128 cells, rows from the top, the soil starts at row 44.
export const NEST_COLS = 192;
export const NEST_ROWS = 128;
export const NEST_CELLS = NEST_COLS * NEST_ROWS;
export const NEST_ANT_STRIDE = 5;
export const NEST_ANTS_MAX = 2000;
export const SURFACE = 44;
export const STARTER_CELLS = 15; // the shaft a new nest has before any ant digs
const ENTRANCE = 96.5; // the middle of the shaft
export const CELL = Object.freeze({ SOIL: 0, OPEN: 1, AIR: 2, LOOSE: 3 });

const ANT_CELLS = 1.65; // length of an ant, in cells
const ANT_MIN_PX = 8.5; // and on screen, in CSS pixels
const TUNNEL_CELLS = 1.55;
const TUNNEL_MIN_PX = 4.2;
const MAX_ZOOM = 8;
// Ants drawn on one cell at most, in the whole view and close up. More than this on one spot is only a blot.
const PER_CELL = 1;
const PER_CELL_CLOSE = 2;
const SOIL_PX = 8; // pixels per cell of the baked soil texture
const CACHE_MARGIN = 0.12;
const CHECK_MS = 1000; // between two looks at the pictures kept off screen
const TAU = Math.PI * 2;
const SLOTS = 65536;

// The ants of the nests after the first two, in the colour of their nest. Tunnels are dark in both themes, so the
// ants in them are light. Only colony B has a spot.
const laterAnts = (theme) => COLONY_COLORS[theme].slice(2).map((colour) => [colour, colour]);

export const THEMES = {
  light: {
    skyTop: "#e4dccb", skyLow: "#f4ecdb", groundFar: "#d9ccb4", groundNear: "#c2a179",
    soil: [[186, 143, 94], [154, 111, 70], [122, 85, 55]], pebble: "#d4b689", pebbleDark: "#6f4b2f",
    loose: "#c99d68", looseDark: "#a87b4c", grain: "#e6c794", grainDark: "#8d643d", line: "#6a4a2e", grass: "#7d8a4a",
    halo: "rgba(70,40,18,0.30)", wall: "#6d4a2e", open: "#2f2016", ring: "#fffaf0", ringEdge: "#24211b",
    tunnelAnt: [["#ee8d55", "#ffd9bd"], ["#62b8f2", "#e3f4ff"], ...laterAnts("dark")],
    surfaceAnt: [["#5e1b05", "#c9632f"], ["#082f4d", "#cfe6f5"], ...laterAnts("light")],
  },
  dark: {
    skyTop: "#0f1312", skyLow: "#1d221f", groundFar: "#252b24", groundNear: "#463829",
    soil: [[108, 81, 56], [86, 63, 44], [66, 49, 36]], pebble: "#8a7052", pebbleDark: "#35271c",
    loose: "#86684a", looseDark: "#6b5139", grain: "#c5a375", grainDark: "#4e3a28", line: "#9a7a55", grass: "#53643c",
    halo: "rgba(0,0,0,0.34)", wall: "#33261c", open: "#0d0a08", ring: "#e8e4d8", ringEdge: "#000000",
    tunnelAnt: [["#ffb27a", "#ffe3cc"], ["#8fd3ff", "#0a3a5e"], ...laterAnts("dark")],
    surfaceAnt: [["#ffb27a", "#ffe3cc"], ["#8fd3ff", "#0a3a5e"], ...laterAnts("dark")],
  },
};

// A fixed number from 0 to 1 for a place. Never Math.random: the same picture every time.
export function noise(x, y) {
  let h = Math.imul((x * 374761393 + y * 668265263) | 0, 1274126177);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

const smooth = (x, y) => {
  const a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  return (noise(a, b) * (1 - s) + noise(a + 1, b) * s) * (1 - t) + (noise(a, b + 1) * (1 - s) + noise(a + 1, b + 1) * s) * t;
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** What is dug and heaped: { cells, x0, x1, bottom, heapHalf, heapHigh } and the height of each heap column. */
export function measureNest(soil, heights = new Uint8Array(NEST_COLS)) {
  let cells = 0, x0 = 95, x1 = 97, bottom = SURFACE + 4, heapHalf = 0, heapHigh = 0;
  heights.fill(0);
  for (let i = 0; i < NEST_CELLS; i++) {
    const v = soil[i];
    if (v !== CELL.OPEN && v !== CELL.LOOSE) continue;
    const x = i % NEST_COLS, y = (i / NEST_COLS) | 0;
    if (v === CELL.OPEN) {
      cells++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y > bottom) bottom = y;
    } else {
      heights[x]++;
    }
  }
  for (let x = 0; x < NEST_COLS; x++) {
    // Lone grains far out do not widen the picture.
    if (heights[x] < 2) continue;
    const away = Math.abs(x + 0.5 - ENTRANCE);
    if (away > heapHalf) heapHalf = away;
    if (heights[x] > heapHigh) heapHigh = heights[x];
  }
  return { cells, x0, x1, bottom, heapHalf, heapHigh, deep: bottom - SURFACE + 1, wide: x1 - x0 + 1 };
}

/**
 * The part of the slab to show in a frame `aspect` times as wide as high, as { x, y, w, h } in cells. It has the
 * frame's shape, so that a cell is never stretched. The entrance is in the middle, and the dug part is inside.
 */
export function planCrop(size, aspect, out = { x: 0, y: 0, w: 0, h: 0 }) {
  const half = Math.max(ENTRANCE - size.x0, size.x1 + 1 - ENTRANCE) + 4;
  // A wide, low frame cuts the tops of high heaps rather than make the tunnels small.
  const low = aspect > 1.2;
  const top = SURFACE - Math.max(5, Math.min(size.heapHigh + 4, low ? 11 : NEST_ROWS));
  const bottom = Math.min(NEST_ROWS, Math.max(SURFACE + 10, size.bottom + 5));
  let w = Math.max(22, half * 2, (bottom - top) * aspect);
  // Room for more of the heaps, if that does not make everything else small.
  if (!low) w = Math.max(w, Math.min((size.heapHalf + 3) * 2, w * 1.2, NEST_COLS));
  const h = w / aspect;
  // Spare height goes mostly to the soil, so that the ground stays in the upper part.
  const spare = h - (bottom - top);
  // A wide frame on a deep nest is wider than the slab: the glass frame shows at both sides. An upright frame
  // on a wide nest is taller than the slab: the rest is sky.
  out.x = w > NEST_COLS ? (NEST_COLS - w) / 2 : clamp(ENTRANCE - w / 2, 0, NEST_COLS - w);
  out.y = h > NEST_ROWS ? NEST_ROWS - h : clamp(top - spare * 0.28, 0, NEST_ROWS - h);
  out.w = w;
  out.h = h;
  return out;
}

// --- The baked soil: layers and grain, once per theme ---
const soilSheets = new Map();
function soilSheet(doc, theme) {
  let sheet = soilSheets.get(theme);
  if (sheet !== undefined) return sheet;
  const T = THEMES[theme], w = NEST_COLS * SOIL_PX, h = (NEST_ROWS - SURFACE) * SOIL_PX;
  sheet = doc.createElement("canvas");
  sheet.width = w;
  sheet.height = h;
  const ctx = sheet.getContext("2d");
  const image = ctx?.createImageData?.(w, h);
  if (!image) {
    soilSheets.set(theme, null);
    return null;
  }
  const px = image.data;
  for (let y = 0, o = 0; y < h; y++) {
    const fy = y / SOIL_PX;
    for (let x = 0; x < w; x++, o += 4) {
      const fx = x / SOIL_PX;
      const layer = (fy / (NEST_ROWS - SURFACE)) * 2.3 + (smooth(fx * 0.045, fy * 0.11) - 0.5) * 0.85 + (smooth(fx * 0.3, fy * 0.5) - 0.5) * 0.12;
      const k = clamp(layer, 0, 1.999), n = Math.floor(k), f = clamp((k - n - 0.42) * 6, 0, 1);
      const g = 0.89 + 0.13 * smooth(fx * 2.3, fy * 2.3) + 0.05 * noise(x, y) + 0.1 * smooth(fx * 0.35, fy * 0.6) - Math.max(0, smooth(fx * 1.1 + 991, fy * 1.4) - 0.8) * 0.8;
      for (let q = 0; q < 3; q++) px[o + q] = (T.soil[n][q] * (1 - f) + T.soil[n + 1][q] * f) * g;
      px[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  soilSheets.set(theme, sheet);
  return sheet;
}

// --- The soil picture of one view, in cell units ---
export const smoothTop = (heights, x) => ((heights[x - 1] ?? 0) + 2 * heights[x] + (heights[x + 1] ?? 0)) / 4;

function drawSky(ctx, T, x, y, w, h) {
  if (y >= SURFACE) return;
  const sky = ctx.createLinearGradient(0, SURFACE - 40, 0, SURFACE);
  sky.addColorStop(0, T.skyTop);
  sky.addColorStop(1, T.skyLow);
  ctx.fillStyle = sky;
  ctx.fillRect(x, y, w, Math.min(h, SURFACE - y));
  // Subtle receding ground plane behind the cut line so distant surface items stand on earth.
  const backY = SURFACE - BACK_LIFT;
  if (y + h > backY) {
    const strip = ctx.createLinearGradient(0, backY, 0, SURFACE);
    strip.addColorStop(0, T.groundFar);
    strip.addColorStop(1, T.groundNear);
    ctx.fillStyle = strip;
    ctx.fillRect(x, backY, w, BACK_LIFT);
  }
}

function drawGround(ctx, T, sheet, x, y, w, h) {
  if (y + h <= SURFACE) return;
  // Always the plain soil first: if the sheet is empty, the last picture must not show through.
  ctx.fillStyle = `rgb(${T.soil[1]})`;
  ctx.fillRect(x, SURFACE, w, NEST_ROWS - SURFACE);
  if (sheet) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(sheet, 0, 0, NEST_COLS * SOIL_PX, (NEST_ROWS - SURFACE) * SOIL_PX, 0, SURFACE, NEST_COLS, NEST_ROWS - SURFACE);
  }
  // Pebbles, drawn as shapes so that they stay sharp close up.
  for (let i = 0; i < 420; i++) {
    const px = noise(i, 11) * NEST_COLS, py = SURFACE + 1.5 + noise(i, 23) * (NEST_ROWS - SURFACE - 2);
    if (px < x - 2 || px > x + w + 2 || py < y - 2 || py > y + h + 2) continue;
    const r = 0.18 + noise(i, 37) ** 3 * 0.9, a = (noise(i, 41) - 0.5) * 1.2;
    ctx.fillStyle = T.pebbleDark;
    ctx.beginPath();
    ctx.ellipse(px, py + r * 0.18, r, r * 0.66, a, 0, TAU);
    ctx.fill();
    ctx.fillStyle = T.pebble;
    ctx.beginPath();
    ctx.ellipse(px - r * 0.08, py - r * 0.08, r * 0.78, r * 0.46, a, 0, TAU);
    ctx.fill();
  }
}

function drawGrass(ctx, T, heights, x, w) {
  ctx.strokeStyle = T.grass;
  ctx.lineCap = "round";
  ctx.lineWidth = 0.22;
  ctx.beginPath();
  for (let i = 0; i < 90; i++) {
    const gx = noise(i, 5) * NEST_COLS;
    if (gx < x - 2 || gx > x + w + 2 || heights[Math.floor(gx)] > 0 || Math.abs(gx - ENTRANCE) < 7) continue;
    for (let b = -1; b <= 1; b++) {
      const tall = 1 + noise(i, b + 9) * 1.8;
      ctx.moveTo(gx + b * 0.25, SURFACE);
      ctx.quadraticCurveTo(gx + b * 0.4, SURFACE - tall * 0.7, gx + b * (0.7 + noise(i, 3)), SURFACE - tall);
    }
  }
  ctx.stroke();
}

function drawHeaps(ctx, T, heights) {
  for (let from = 0; from < NEST_COLS; from++) {
    if (!heights[from]) continue;
    let to = from;
    while (to + 1 < NEST_COLS && heights[to + 1]) to++;
    let high = 0;
    for (let x = from; x <= to; x++) high = Math.max(high, heights[x]);
    const fill = ctx.createLinearGradient(0, SURFACE - high, 0, SURFACE);
    fill.addColorStop(0, T.loose);
    fill.addColorStop(1, T.looseDark);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(from - 0.35, SURFACE);
    let px = from - 0.35, py = SURFACE;
    for (let x = from; x <= to; x++) {
      const nx = x + 0.5, ny = SURFACE - Math.max(0.55, smoothTop(heights, x));
      ctx.quadraticCurveTo(px, py, (px + nx) / 2, (py + ny) / 2);
      px = nx;
      py = ny;
    }
    ctx.quadraticCurveTo(px, py, to + 1.35, SURFACE);
    ctx.closePath();
    ctx.fill();
    from = to;
  }
  // Loose grains, in two shades
  for (let shade = 0; shade < 2; shade++) {
    ctx.fillStyle = shade ? T.grainDark : T.grain;
    ctx.beginPath();
    for (let x = 0; x < NEST_COLS; x++) {
      for (let k = 0; k < heights[x]; k++) {
        const gx = x + noise(x, k * 4 + shade) * 1.1 - 0.05;
        const gy = SURFACE - k - 0.12 - noise(x + shade * 251, k * 4 + 2) * 0.75;
        const r = 0.14 + noise(x, k * 4 + 3 + shade * 7) * 0.2;
        ctx.moveTo(gx + r, gy);
        ctx.arc(gx, gy, r, 0, TAU);
      }
    }
    ctx.fill();
  }
}

// Where the middle of an open cell is drawn: a little off the grid, so that walls are not ruled lines.
export const holeX = (x, y) => x + 0.5 + (noise(x, y) - 0.5) * 0.34;
export const holeY = (x, y) => y + 0.5 + (noise(y + 77, x) - 0.5) * 0.34;

function link(ctx, ax, ay, bx, by) {
  ctx.moveTo(holeX(ax, ay), holeY(ax, ay));
  ctx.lineTo(holeX(bx, by), holeY(bx, by));
}

function tunnelPath(ctx, soil, x0, y0, x1, y1) {
  const open = (x, y) => x >= 0 && x < NEST_COLS && y >= SURFACE && y < NEST_ROWS && soil[y * NEST_COLS + x] === CELL.OPEN;
  ctx.beginPath();
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!open(x, y)) continue;
      const cx = holeX(x, y), cy = holeY(x, y);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + 0.01, cy);
      const right = open(x + 1, y), down = open(x, y + 1), left = open(x - 1, y);
      if (right) link(ctx, x, y, x + 1, y);
      if (down) link(ctx, x, y, x, y + 1);
      // A slant, only where no corner already joins the two
      if (!right && !down && open(x + 1, y + 1)) link(ctx, x, y, x + 1, y + 1);
      if (!left && !down && open(x - 1, y + 1)) link(ctx, x, y, x - 1, y + 1);
    }
  }
}

function drawTunnels(ctx, T, soil, x, y, w, h, ppc) {
  tunnelPath(ctx, soil, Math.max(0, Math.floor(x) - 2), Math.max(SURFACE, Math.floor(y) - 2), Math.min(NEST_COLS - 1, Math.ceil(x + w) + 2), Math.min(NEST_ROWS - 1, Math.ceil(y + h) + 2));
  const wide = Math.max(TUNNEL_CELLS, TUNNEL_MIN_PX / ppc);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = T.halo;
  ctx.lineWidth = wide + 0.95;
  ctx.stroke();
  ctx.strokeStyle = T.wall;
  ctx.lineWidth = wide + 0.38;
  ctx.stroke();
  ctx.strokeStyle = T.open;
  ctx.lineWidth = wide;
  ctx.stroke();
}

/** Paint the soil of the cells x..x+w, y..y+h. `ctx` already maps cells to pixels, `ppc` of them to a cell. */
export function drawSoil(ctx, doc, soil, heights, theme, x, y, w, h, ppc) {
  const T = THEMES[theme];
  drawSky(ctx, T, x, y, w, h);
  drawGround(ctx, T, soilSheet(doc, theme), x, y, w, h);
  // The surface, broken at the entrance
  ctx.fillStyle = T.line;
  ctx.fillRect(x, SURFACE - 0.12, Math.max(0, ENTRANCE - 1.7 - x), 0.42);
  ctx.fillRect(ENTRANCE + 1.7, SURFACE - 0.12, Math.max(0, x + w - ENTRANCE - 1.7), 0.42);
  drawGrass(ctx, T, heights, x, w);
  drawHeaps(ctx, T, heights);
  drawTunnels(ctx, T, soil, x, y, w, h, ppc);
  // Past the sides of the slab there is only the frame of the glass.
  ctx.fillStyle = T.line;
  if (x < 0) ctx.fillRect(x, y, -x, h);
  if (x + w > NEST_COLS) ctx.fillRect(NEST_COLS, y, x + w - NEST_COLS, h);
}

// --- The ants: the field's close sprite, painted in the colony's colour, once per colour ---
const SPRITE = 96; // one cell of an ant picture
const SPRITE_SMALL = 40;
const FRAMES = 9; // eight steps of the walk; the other eight are their mirror
let closeSheet = null; // Uint8ClampedArray of the close sheet at half size, or null while it loads
let closeAsked = false;
let closeDue = false; // the sprites are on their way
const antSheets = new Map();

function loadCloseSheet(doc) {
  if (closeAsked || typeof createImageBitmap !== "function" || typeof atob !== "function") return;
  closeAsked = closeDue = true;
  const bytes = Uint8Array.from(atob(SHEETS.close.data), (c) => c.charCodeAt(0));
  createImageBitmap(new Blob([bytes], { type: "image/webp" }), { premultiplyAlpha: "none", colorSpaceConversion: "none" })
    .then((bitmap) => {
      const canvas = doc.createElement("canvas");
      canvas.width = SPRITE * SHEETS.close.cols * 2;
      canvas.height = SPRITE * SHEETS.close.rows;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      closeSheet = ctx.getImageData(0, 0, canvas.width, canvas.height);
    })
    .catch((err) => console.error("The ant sprites did not load:", err))
    .finally(() => { closeDue = false; });
}

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));

function antSheet(doc, colour, mark, spotted) {
  const key = `${colour}${mark}${spotted}`;
  let made = antSheets.get(key);
  if (made || !closeSheet) return made ?? null;
  const base = hex(colour), spot = hex(mark), cols = SHEETS.close.cols, half = SPRITE * cols;
  const big = doc.createElement("canvas");
  big.width = SPRITE * FRAMES;
  big.height = SPRITE;
  const ctx = big.getContext("2d");
  const image = ctx.createImageData(big.width, SPRITE), from = closeSheet.data, to = image.data;
  for (let cell = 0; cell < FRAMES; cell++) {
    const sx = (cell % cols) * SPRITE, sy = Math.floor(cell / cols) * SPRITE;
    for (let y = 0; y < SPRITE; y++) {
      for (let x = 0; x < SPRITE; x++) {
        const s = ((sy + y) * closeSheet.width + sx + x) * 4, m = s + half * 4, o = (y * big.width + cell * SPRITE + x) * 4;
        const cover = from[m];
        if (!cover) continue;
        const material = (from[m + 1] / 255) * 3;
        const nx = (from[s] / 255) * 2 - 1, ny = (from[s + 1] / 255) * 2 - 1, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        const diffuse = Math.max(0, -0.3 * nx - 0.62 * ny + 0.72 * nz);
        let light = (0.62 + 0.38 * (from[s + 2] / 255)) * (0.66 + 0.48 * diffuse);
        if (material < 0.5) light *= 0.9;
        // Colony B carries a spot on its hind body, as on the field.
        const ux = (x / SPRITE - 0.5) * 16, uy = (y / SPRITE - 0.5) * 16;
        const c = spotted && material > 1.5 && Math.hypot((ux + 3.5) / 2.5, uy / 1.7) < 0.62 ? spot : base;
        to[o] = c[0] * light;
        to[o + 1] = c[1] * light;
        to[o + 2] = c[2] * light;
        to[o + 3] = cover;
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  const small = doc.createElement("canvas");
  small.width = SPRITE_SMALL * FRAMES;
  small.height = SPRITE_SMALL;
  const down = small.getContext("2d");
  down.imageSmoothingQuality = "high";
  down.drawImage(big, 0, 0, small.width, small.height);
  made = { big, small };
  antSheets.set(key, made);
  return made;
}

// A browser may empty canvases that are not on screen and tells nobody. That is the likely cause of a nest seen on an
// iPad without soil and ants (issue 155). One pixel of each picture, solid when it was made, tells. An empty one is
// forgotten and made again on its next use. Returns whether any was empty.
let probe = null;
let checkedMs = -Infinity;
function keepSheets(doc, now) {
  if (Math.abs(now - checkedMs) < CHECK_MS) return false;
  checkedMs = now;
  const kept = [];
  for (const [key, sheet] of soilSheets) if (sheet) kept.push([soilSheets, key, sheet, 0, 0]);
  for (const [key, { big, small }] of antSheets) {
    kept.push([antSheets, key, big, SPRITE / 2, SPRITE / 2], [antSheets, key, small, SPRITE_SMALL / 2, SPRITE_SMALL / 2]);
  }
  if (!kept.length) return false;
  // Read through a small canvas of its own: reading the pictures themselves would make them slow to draw.
  probe ??= doc.createElement("canvas");
  probe.width = kept.length; // this clears it too
  probe.height = 1;
  const ctx = probe.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  kept.forEach(([, , sheet, x, y], i) => ctx.drawImage(sheet, x, y, 1, 1, i, 0, 1, 1));
  const px = ctx.getImageData(0, 0, kept.length, 1).data;
  let empty = false;
  kept.forEach(([map, key], i) => {
    if (px[i * 4 + 3] > 0) return;
    map.delete(key);
    empty = true;
  });
  return empty;
}

// Until the sprites are there: three body parts and six legs, as lines.
function plainAnt(ctx, colour, unit) {
  ctx.fillStyle = colour;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 0.6 * unit;
  ctx.beginPath();
  for (let l = -1; l <= 1; l++) {
    for (let side = -1; side <= 1; side += 2) {
      ctx.moveTo(l * unit, 0);
      ctx.lineTo(l * 3 * unit, side * 4 * unit);
    }
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(-3.4 * unit, 0, 2.7 * unit, 1.9 * unit, 0, 0, TAU);
  ctx.ellipse(0.3 * unit, 0, 1.6 * unit, 1.1 * unit, 0, 0, TAU);
  ctx.ellipse(3.8 * unit, 0, 1.8 * unit, 1.6 * unit, 0, 0, TAU);
  ctx.fill();
}

// --- The motion of the ants between two reads ---
export function createNestMotion() {
  const id = new Float64Array(SLOTS);
  const fromX = new Float32Array(SLOTS), fromY = new Float32Array(SLOTS), toX = new Float32Array(SLOTS), toY = new Float32Array(SLOTS);
  const x = new Float32Array(SLOTS), y = new Float32Array(SLOTS), heading = new Float32Array(SLOTS), walked = new Float32Array(SLOTS);
  const since = new Float64Array(SLOTS), span = new Float32Array(SLOTS);
  return {
    x,
    y,
    heading,
    walked,
    reset() {
      id.fill(0);
    },
    /**
     * Take in record `o` of the ants at time `now` (ms) and return the ant's slot, whose x, y and heading then
     * say where to draw it. With `still`, an ant stands where the engine has it.
     */
    place(ants, o, now, dt, still) {
      const ant = ants[o] + 1, k = ants[o] & (SLOTS - 1);
      const surface = (ants[o + 4] & ON_HEAP) !== 0;
      const jx = (noise(ants[o] | 0, 7) - 0.5) * (surface ? 0.3 : 0.5), jy = surface ? 0.12 : (noise(ants[o] | 0, 9) - 0.5) * 0.5;
      // Rounded as the arrays hold them, or an ant that stands still would never compare equal.
      const tx = Math.fround(ants[o + 1] + 0.5 + jx), ty = Math.fround(ants[o + 2] + 0.5 + jy);
      const angle = ((ants[o + 3] - 2) * Math.PI) / 4;
      if (id[k] !== ant || Math.abs(tx - toX[k]) > 3 || Math.abs(ty - toY[k]) > 3) {
        id[k] = ant;
        x[k] = fromX[k] = toX[k] = tx;
        y[k] = fromY[k] = toY[k] = ty;
        heading[k] = angle;
        walked[k] = noise(ants[o] | 0, 3);
        since[k] = now;
        span[k] = 0;
        return k;
      }
      if (tx !== toX[k] || ty !== toY[k]) {
        // Walk to the new cell in about the time the last move took. The walk began at the last frame, not at this
        // one: at 4x an ant has a new cell in every frame, and would begin again each time and never leave its place.
        const began = now - dt;
        span[k] = still ? 0 : clamp(began - since[k], 0, 160);
        since[k] = began;
        fromX[k] = x[k];
        fromY[k] = y[k];
        toX[k] = tx;
        toY[k] = ty;
      }
      const t = still || span[k] <= 0 ? 1 : Math.min(1, (now - since[k]) / span[k]);
      const nx = fromX[k] + (toX[k] - fromX[k]) * t, ny = fromY[k] + (toY[k] - fromY[k]) * t;
      walked[k] += Math.min(0.5, Math.hypot(nx - x[k], ny - y[k]) / (ANT_CELLS * 0.55));
      x[k] = nx;
      y[k] = ny;
      let turn = angle - heading[k];
      turn -= TAU * Math.round(turn / TAU);
      heading[k] += still ? turn : turn * Math.min(1, dt / 90);
      return k;
    },
  };
}

// --- The rooms: food, brood and the queen. The engine counts them but gives them no place in the soil, so they
// are drawn in from the counts, in a strip below the slab, or beside it where the frame is wide. ---
/** How a frame of `width` by `height` CSS pixels is shared between the slab and the rooms. */
export function farmLayout(width, height) {
  if (width / height > 1.3) {
    const side = Math.round(clamp(width * 0.27, 104, 190));
    return { slab: { w: width - side, h: height }, rooms: { x: width - side, y: 0, w: side, h: height, upright: true } };
  }
  const band = Math.round(clamp(height * 0.23, 76, 118));
  return { slab: { w: width, h: height - band }, rooms: { x: 0, y: height - band, w: width, h: band, upright: false } };
}

const count = (n) => Math.max(0, Math.round(n || 0));

export function roomLabels(colony) {
  return [`Food ${count(colony.stored)}`, `Brood ${count(colony.eggs) + count(colony.larvae) + count(colony.pupae)}`,
    colony.queenless ? "No queen" : "Queen"];
}

// Place `i` of `of` in a room, spread evenly, the same every time.
function spot(i, of, cx, cy, rx, ry) {
  const r = Math.sqrt((i + 0.5) / of), a = i * 2.39996;
  return [cx + r * rx * 0.8 * Math.cos(a), cy + r * ry * 0.72 * Math.sin(a), a];
}

function oval(ctx, x, y, rx, ry, angle, fill, edge) {
  ctx.fillStyle = fill;
  ctx.strokeStyle = edge;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, TAU);
  ctx.fill();
  ctx.stroke();
}

// The room labels are cards of the page: its panel, ink and border colours, read from the style sheet.
function cardColours(doc, T) {
  const root = doc.documentElement;
  const css = root && typeof getComputedStyle === "function" ? getComputedStyle(root) : null;
  const read = (name, without) => css?.getPropertyValue(name).trim() || without;
  return { fill: read("--panel", T.ring), text: read("--ink", T.ringEdge), edge: read("--border", T.ringEdge) };
}

export function drawRooms(ctx, doc, colony, rooms, theme, dpr) {
  const T = THEMES[theme], b = colony.index;
  const x0 = rooms.x * dpr, y0 = rooms.y * dpr, w = rooms.w * dpr, h = rooms.h * dpr;
  ctx.fillStyle = `rgb(${T.soil[1]})`;
  ctx.fillRect(x0, y0, w, h);
  // A bar, as in a toy farm, parts the rooms from the soil the ants dig.
  ctx.fillStyle = T.line;
  ctx.fillRect(x0, y0, rooms.upright ? 4 * dpr : w, rooms.upright ? h : 4 * dpr);
  let font = (rooms.upright ? rooms.w < 130 : rooms.w < 420) ? 16 : 14;
  const labels = roomLabels(colony);

  const card = cardColours(doc, T);
  const cw = rooms.upright ? w : w / 3, ch = rooms.upright ? h / 3 : h;
  const unit = dpr * Math.min(1.5, Math.max(1, Math.min(cw, ch) / (dpr * 80)));
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const face = (size) => `600 ${size * dpr}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  // With food in the nest's cells the store is a number here: the seeds themselves lie in the tunnels.
  const counted = Boolean(colony.nest?.food);
  // In a row the number takes only its own width, up to four digits, and the two rooms left share the rest.
  const slimAt = () => {
    if (!counted || rooms.upright) return 0;
    return Math.min(cw, ctx.measureText("Food 8888")?.width + 24 * dpr || cw);
  };
  // A name that does not fit its room gets a smaller font, down to 10 px, so that it stays inside its card
  const fits = () => {
    const slimmed = slimAt();
    return labels.every((text, room) => {
      const wide = !slimmed ? cw : room === 0 && counted ? slimmed : (w - slimmed) / 2;
      return !(ctx.measureText(text)?.width + 12 * dpr > wide - 4 * dpr);
    });
  };
  ctx.font = face(font);
  while (font > 10 && !fits()) ctx.font = face(--font);
  const slim = slimAt();
  for (let room = 0; room < 3; room++) {
    const label = (font + 6) * dpr;
    const plain = room === 0 && counted;
    // In a column of rooms a number needs only its own line, and the two rooms left share the rest.
    const stacked = rooms.upright && counted;
    const tall = !stacked ? ch : plain ? label + 6 * dpr : (h - label - 6 * dpr) / 2;
    const wide = !slim ? cw : plain ? slim : (w - slim) / 2;
    const left = x0 + (rooms.upright || room === 0 ? 0 : slim ? slim + (room - 1) * wide : room * cw);
    const top = y0 + (!rooms.upright || room === 0 ? 0 : stacked ? label + 6 * dpr + (room - 1) * tall : room * ch);
    const cx = left + wide / 2, cy = top + label + (tall - label) / 2;
    const rx = Math.max(8, wide / 2 - 6 * dpr), ry = Math.max(8, (tall - label) / 2 - 3 * dpr);
    ctx.lineWidth = 5 * dpr;
    if (!plain) oval(ctx, cx, cy, rx, ry, 0, T.open, T.wall);
    ctx.lineWidth = dpr * 0.8;
    const capacity = Math.max(6, Math.floor((rx * ry) / (14 * unit * unit)));
    if (room === 0 && !plain) {
      const n = Math.min(count(colony.stored), capacity);
      for (let i = 0; i < n; i++) {
        const [x, y, a] = spot(i, capacity, cx, cy, rx, ry);
        oval(ctx, x, y, 3.4 * unit, 2.3 * unit, a, "#dcc04c", "#6b5e12");
      }
    } else if (room === 1) {
      const eggs = count(colony.eggs), larvae = count(colony.larvae), all = eggs + larvae + count(colony.pupae);
      const n = Math.min(all, capacity);
      for (let i = 0; i < n; i++) {
        // Each stage has its share of the marks.
        const at = ((i + 0.5) * all) / n;
        const [x, y, a] = spot(i, capacity, cx, cy, rx, ry);
        if (at < eggs) oval(ctx, x, y, 2.2 * unit, 1.5 * unit, a, "#fcf9f2", "#8a8172");
        else if (at < eggs + larvae) oval(ctx, x, y, 4.2 * unit, 2.2 * unit, a, "#f2e5cb", "#8a7a55");
        else oval(ctx, x, y, 4 * unit, 2.6 * unit, a, "#cdb187", "#6c5d47");
      }
    } else if (room === 2 && !colony.queenless) {
      const length = Math.min(rx * 1.45, ry * 2.1);
      const sheet = antSheet(doc, T.tunnelAnt[b][0], T.tunnelAnt[b][1], b === 1);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.12);
      if (sheet) {
        const box = (length * 16) / 12;
        ctx.drawImage(sheet.big, 0, 0, SPRITE, SPRITE, -box / 2, -box / 2, box, box);
      } else {
        plainAnt(ctx, T.tunnelAnt[b][0], length / 12);
      }
      ctx.restore();
    }
    // The label, on a card so that it reads on any soil
    const cardW = Math.min(wide - 4 * dpr, ctx.measureText(labels[room])?.width + 12 * dpr || wide - 8 * dpr);
    const cardH = (font + 4) * dpr, cardY = plain && slim ? y0 + (h - cardH) / 2 : top + 4 * dpr;
    ctx.fillStyle = card.fill;
    ctx.fillRect(cx - cardW / 2, cardY, cardW, cardH);
    ctx.strokeStyle = card.edge;
    ctx.lineWidth = dpr;
    ctx.strokeRect(cx - cardW / 2, cardY, cardW, cardH);
    ctx.fillStyle = card.text;
    ctx.fillText(labels[room], cx, cardY + cardH / 2 + dpr);
  }
}

// --- Following the inspected ant in the close view (camera.js has the view and the state) ---
/** The place of ant `id` among the nest's ants, in cells, or null if it is not in the slab. */
export function findNestAnt({ ants, antCount }, id) {
  if (!(id > 0)) return null;
  for (let o = 0; o < antCount * NEST_ANT_STRIDE; o += NEST_ANT_STRIDE) {
    if (ants[o] === id) return { x: ants[o + 1] + 0.5, y: ants[o + 2] + 0.5 };
  }
  return null;
}

// --- One farm per canvas: the crop, the close view, the soil picture and the ants' motion ---
const farms = new WeakMap();

export function farmOf(canvas) {
  let farm = farms.get(canvas);
  if (!farm) {
    farm = {
      camera: createCamera(1, 1, MAX_ZOOM),
      motion: createNestMotion(),
      heights: new Uint8Array(NEST_COLS),
      crowd: new Uint8Array(NEST_CELLS), // ants drawn in each cell in this frame
      slab: null, // the part of the frame that shows the soil, in CSS pixels
      nest: null, // the last one drawn
      follow: createFollow(), // the page's own, shared with the field (nest.js)
      cursor: { x: 0, y: 0, shown: false }, // the keyboard's pointer, in cells
      holds: false, // the close view shows the inspected ant
      grown: { x0: 95, x1: 97, bottom: SURFACE + 4, heapHalf: 0, heapHigh: 0 },
      size: null, // the last measure of the nest
      key: null, // which world and colony
      soilVersion: -1,
      target: { x: 0, y: 0, w: 0, h: 0 },
      base: { x: 0, y: 0, w: 0, h: 0 }, // the whole view, zoom 1
      view: { x: 0, y: 0, w: 0, h: 0 }, // what is on screen
      cache: null,
      cached: { x: 0, y: 0, w: 0, h: 0, ppc: 0, soil: -1, theme: "", at: -Infinity },
      last: 0,
    };
    farms.set(canvas, farm);
  }
  return farm;
}

function ease(farm, aspect, dt, reduced, fresh, following) {
  const { target, base, grown } = farm;
  planCrop(grown, aspect, target);
  // Another frame shape never stretches a cell: the crop takes the new shape at once.
  const reshaped = base.h > 0 && Math.abs(base.w / base.h - aspect) > 0.001;
  if (fresh || reshaped || base.w <= 0) Object.assign(base, target);
  else if (farm.camera.zoom > 1 && !following) return; // close up, the picture stays where the reader put it
  else if (reduced) {
    if (Math.abs(target.w - base.w) > base.w * 0.12) Object.assign(base, target);
  } else {
    const k = 1 - Math.exp(-dt / 900);
    base.x += (target.x - base.x) * k;
    base.y += (target.y - base.y) * k;
    base.w += (target.w - base.w) * k;
    base.h = base.w / aspect;
  }
}

function paintCache(farm, doc, nest, theme, pxWide, now) {
  const { view, cached } = farm;
  const x = view.x - view.w * CACHE_MARGIN, y = view.y - view.h * CACHE_MARGIN;
  const w = view.w * (1 + 2 * CACHE_MARGIN), h = view.h * (1 + 2 * CACHE_MARGIN);
  const ppc = pxWide / view.w;
  farm.cache ??= doc.createElement("canvas");
  const cw = Math.ceil(w * ppc), ch = Math.ceil(h * ppc);
  if (farm.cache.width !== cw || farm.cache.height !== ch) {
    farm.cache.width = cw;
    farm.cache.height = ch;
  }
  const ctx = farm.cache.getContext("2d", { alpha: false });
  if (!ctx) return false;
  ctx.setTransform(ppc, 0, 0, ppc, -x * ppc, -y * ppc);
  drawSoil(ctx, doc, nest.soil, farm.heights, theme, x, y, w, h, ppc);
  cached.x = x;
  cached.y = y;
  cached.w = w;
  cached.h = h;
  cached.ppc = ppc;
  cached.soil = farm.soilVersion;
  cached.theme = theme;
  cached.at = now;
  return true;
}

// The picture is painted again when it shows old soil, does not cover the view, or is too coarse or fine.
function stale(farm, theme, ppc, now) {
  const { view, cached } = farm;
  if (cached.theme !== theme || cached.soil !== farm.soilVersion) return true;
  const out = view.x < cached.x - 0.01 || view.y < cached.y - 0.01 || view.x + view.w > cached.x + cached.w + 0.01 || view.y + view.h > cached.y + cached.h + 0.01;
  const scale = ppc / cached.ppc;
  // Blank soil shows at once; only a repaint for sharpness waits its turn.
  if (out) return true;
  return now - cached.at >= 120 && (scale > 1.04 || scale < 0.96);
}

/**
 * Draw the farm. `colony` is what drawCutaway gets, with `nest`: { key, soil, soilVersion, ants, antCount, now,
 * reducedMotion, selectedId }. Nothing is allocated per ant. Returns true while the picture still has to change
 * by itself: the crop is growing, the soil is waiting to be painted sharp, or the sprites are loading.
 */
export function drawFarm(canvas, { width, height, dpr }, colony) {
  const { nest, index, dark } = colony;
  const farm = farmOf(canvas);
  const doc = canvas.ownerDocument;
  const theme = dark ? "dark" : "light";
  const pw = Math.round(width * dpr), ph = Math.round(height * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  loadCloseSheet(doc);

  const fresh = farm.key !== nest.key;
  if (fresh) {
    farm.key = nest.key;
    farm.soilVersion = -1;
    farm.camera.reset();
    farm.onReset?.(); // the buttons and touch scrolling follow the camera
    farm.motion.reset();
    Object.assign(farm.grown, { x0: 95, x1: 97, bottom: SURFACE + 4, heapHalf: 0, heapHigh: 0 });
    farm.holds = false;
    farm.cursor.shown = false;
    farm.cached.theme = "";
    farm.last = nest.now;
  }
  const dt = clamp(nest.now - farm.last, 0, 200);
  farm.last = nest.now;
  if (farm.soilVersion !== nest.soilVersion) {
    farm.soilVersion = nest.soilVersion;
    farm.size = measureNest(nest.soil, farm.heights);
    const g = farm.grown, s = farm.size;
    // The crop only ever grows, so that it does not breathe as heaps shift.
    g.x0 = Math.min(g.x0, s.x0);
    g.x1 = Math.max(g.x1, s.x1);
    g.bottom = Math.max(g.bottom, s.bottom);
    g.heapHalf = Math.max(g.heapHalf, s.heapHalf);
    g.heapHigh = Math.max(g.heapHigh, s.heapHigh);
  }

  const layout = farmLayout(width, height);
  farm.slab = layout.slab;
  farm.onLayout?.(layout);
  const sw = Math.round(layout.slab.w * dpr), sh = Math.round(layout.slab.h * dpr);

  farm.nest = nest;
  // Where each ant is drawn in this picture, worked out before the camera: it follows that place, not the cell.
  for (let o = 0; o < nest.antCount * NEST_ANT_STRIDE; o += NEST_ANT_STRIDE) farm.motion.place(nest.ants, o, nest.now, dt, nest.reducedMotion);
  const slot = findNestAnt(nest, nest.selectedId) === null ? -1 : nest.selectedId & (SLOTS - 1);
  const ant = slot < 0 ? null : { x: farm.motion.x[slot], y: farm.motion.y[slot] };
  farm.holds = ant !== null && farm.camera.zoom > 1;
  const following = farm.holds && farm.follow.wanted;

  // While it follows, the whole view goes on growing with the nest, so that the ant stays inside it.
  ease(farm, sw / sh, dt, nest.reducedMotion, fresh, following);
  const { base, view, camera, cached } = farm;
  let gliding = false;
  if (following) {
    // An ant with soil walks past the dug part and the heaps. The whole view slides to take it in, at once.
    const room = Math.min(2, (camera.view.w * base.w) / 4, (camera.view.h * base.h) / 4);
    base.x = clamp(base.x, ant.x + room - base.w, ant.x - room);
    base.y = clamp(base.y, ant.y + room - base.h, ant.y - room);
    const now = { x: base.x + camera.view.x * base.w, y: base.y + camera.view.y * base.h, w: camera.view.w * base.w, h: camera.view.h * base.h };
    // The rule is in cells from the whole view's corner, as the field's is from the field's corner.
    const to = followView({ x: ant.x - base.x, y: ant.y - base.y }, { x: now.x - base.x, y: now.y - base.y, w: now.w, h: now.h }, camera.zoom, base, nest.reducedMotion);
    const next = { x: to.x + base.x, y: to.y + base.y };
    camera.pan((now.x - next.x) / now.w, (now.y - next.y) / now.h);
    gliding = Math.abs(next.x - now.x) + Math.abs(next.y - now.y) > 0.02;
  }
  farm.onAway?.(ant === null && Boolean(nest.selectedHere));
  view.x = base.x + camera.view.x * base.w;
  view.y = base.y + camera.view.y * base.h;
  view.w = camera.view.w * base.w;
  view.h = camera.view.h * base.h;
  const ppc = sw / view.w;
  // Before the 3D view too: the queen's room beside it shows an ant. The soil picture of this view is kept off
  // screen like the others, so it may have gone with them.
  if (keepSheets(doc, nest.now)) cached.theme = "";
  const rendered3d = farm.render3d ? farm.render3d(farm, colony, layout.slab, dpr, dt) : null;
  if (rendered3d && rendered3d.ok) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, sw, sh);
    const rainMoving = drawSurface3D(ctx, nest.surface, {
      surfaceAt: rendered3d.surfaceAt,
      surfaceClip: rendered3d.surfaceClip,
      ppc: sw / view.w,
      sw,
      sh,
      dpr,
      theme,
      nowSec: nest.surfaceTimeSec ?? nest.now * 0.001,
      reduced: Boolean(nest.reducedMotion),
      paused: Boolean(nest.paused),
    });
    drawTroubles(ctx, farm, nest, theme, sw / view.w, dpr, (x, y, onTop) => {
      const at = rendered3d.at?.(x, y, onTop);
      return at && [at.fx * sw, at.fy * sh];
    });
    drawRooms(ctx, doc, colony, layout.rooms, theme, dpr);
    const growing = camera.zoom === 1 && !nest.reducedMotion && Math.abs(farm.target.w - base.w) + Math.abs(farm.target.y - base.y) > 0.05;
    return growing || gliding || Boolean(rendered3d.moving) || rainMoving;
  }
  if (stale(farm, theme, ppc, nest.now) && !paintCache(farm, doc, nest, theme, sw, nest.now)) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = `rgb(${THEMES[theme].soil[1]})`;
  ctx.fillRect(0, 0, sw, sh);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(farm.cache, (view.x - cached.x) * cached.ppc, (view.y - cached.y) * cached.ppc, view.w * cached.ppc, view.h * cached.ppc, 0, 0, sw, sh);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, sw, sh);
  ctx.clip();
  const rainMoving = drawSurfaceFlat(ctx, nest.surface, {
    view,
    ppc,
    sw,
    sh,
    dpr,
    theme,
    nowSec: nest.surfaceTimeSec ?? nest.now * 0.001,
    reduced: Boolean(nest.reducedMotion),
    paused: Boolean(nest.paused),
  });
  if (nest.water) drawWater(ctx, nest.water, view, ppc, theme, holeX, holeY); // under food and ants
  if (nest.food) drawFood(ctx, nest.food, view, ppc, dpr, holeX, holeY);
  drawAnts(ctx, doc, farm, nest, index, theme, ppc, dpr);
  drawTroubles(ctx, farm, nest, theme, ppc, dpr, (x, y) => [(x - view.x) * ppc, (y - view.y) * ppc]);
  ctx.restore();
  drawRooms(ctx, doc, colony, layout.rooms, theme, dpr);
  const growing = camera.zoom === 1 && !nest.reducedMotion && Math.abs(farm.target.w - base.w) + Math.abs(farm.target.y - base.y) > 0.05;
  return growing || gliding || closeDue || rainMoving || Math.abs(ppc / cached.ppc - 1) > 0.04;
}

function drawAnts(ctx, doc, farm, nest, index, theme, ppc, dpr) {
  const T = THEMES[theme], { motion, view } = farm, { ants, antCount } = nest;
  const b = index;
  const under = antSheet(doc, T.tunnelAnt[b][0], T.tunnelAnt[b][1], b === 1);
  const over = antSheet(doc, T.surfaceAnt[b][0], T.surfaceAnt[b][1], b === 1);
  const length = Math.max(ANT_CELLS * ppc, ANT_MIN_PX * dpr); // device pixels
  const box = (length * 16) / 12; // a sprite cell is 16 units, the ant 12
  const unit = length / 12;
  let chosen = -1;
  ctx.imageSmoothingEnabled = true;
  farm.crowd.fill(0);
  const most = farm.camera.zoom > 1.8 ? PER_CELL_CLOSE : PER_CELL;
  for (let i = 0; i < antCount; i++) {
    const o = i * NEST_ANT_STRIDE;
    const k = ants[o] & (SLOTS - 1); // placed by drawFarm
    const x = (motion.x[k] - view.x) * ppc, y = (motion.y[k] - view.y) * ppc;
    if (ants[o] === nest.selectedId) chosen = k;
    if (x < -box || y < -box || x > farm.slab.w * dpr + box || y > farm.slab.h * dpr + box) continue;
    // Many ants may stand in one cell near the entrance.
    const cell = ants[o + 2] * NEST_COLS + ants[o + 1];
    if (farm.crowd[cell] >= most && ants[o] !== nest.selectedId && !nest.hurt?.has(ants[o])) continue;
    farm.crowd[cell]++;
    const flags = ants[o + 4], onTop = (flags & ON_HEAP) !== 0;
    const step = nest.reducedMotion ? 2 : Math.floor(motion.walked[k] * 16) & 15;
    const cos = Math.cos(motion.heading[k]), sin = Math.sin(motion.heading[k]);
    const mirror = step >= 8 ? -1 : 1;
    ctx.setTransform(cos, sin, -sin * mirror, cos * mirror, x, y);
    const sheet = onTop ? over : under;
    if (sheet) {
      const big = box > SPRITE_SMALL * 1.3;
      const picture = big ? sheet.big : sheet.small, s = big ? SPRITE : SPRITE_SMALL;
      ctx.drawImage(picture, (step & 7) * s, 0, s, s, -box / 2, -box / 2, box, box);
    } else {
      plainAnt(ctx, (onTop ? T.surfaceAnt : T.tunnelAnt)[b][0], unit);
    }
    // A load of food, held in the jaws.
    const second = flags & SECOND_KIND ? SECOND_FOOD[theme] : null;
    if (flags & HAS_FOOD) drawSeed(ctx, 6.6 * unit, 0, Math.max(1.8 * dpr, 2.3 * unit), 0.5, second);
    if (flags & 1) {
      ctx.fillStyle = T.grain;
      ctx.strokeStyle = T.grainDark;
      ctx.lineWidth = Math.max(1, unit * 0.45);
      ctx.beginPath();
      ctx.arc(6.3 * unit, 0, Math.max(1.6 * dpr, 2 * unit), 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const { cursor } = farm;
  if (cursor.shown) {
    const x = (cursor.x - view.x) * ppc, y = (cursor.y - view.y) * ppc;
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? T.ring : T.ringEdge;
      ctx.lineWidth = (pass ? 2 : 4) * dpr;
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(x + dx * 4 * dpr, y + dy * 4 * dpr);
        ctx.lineTo(x + dx * 12 * dpr, y + dy * 12 * dpr);
      }
      ctx.stroke();
    }
  }
  if (chosen < 0) return;
  const x = (motion.x[chosen] - view.x) * ppc, y = (motion.y[chosen] - view.y) * ppc;
  const r = Math.max(9 * dpr, length * 0.85);
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = pass ? T.ring : T.ringEdge;
    ctx.lineWidth = (pass ? 2 : 4) * dpr;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.stroke();
  }
}

// A beetle standing at the entrance, and a ring round each injured ant: shapes, not colours. `at` gives a
// place of the soil on screen.
function drawTroubles(ctx, farm, nest, theme, ppc, dpr, at) {
  const T = THEMES[theme], { motion } = farm, { ants, antCount, hurt } = nest;
  const r = Math.max(ANT_CELLS * ppc, ANT_MIN_PX * dpr) * 0.62;
  if (hurt?.size) {
    ctx.beginPath();
    for (let o = 0; o < antCount * NEST_ANT_STRIDE; o += NEST_ANT_STRIDE) {
      if (!hurt.has(ants[o])) continue;
      const k = ants[o] & (SLOTS - 1), p = at(motion.x[k], motion.y[k], (ants[o + 4] & ON_HEAP) !== 0);
      if (!p) continue;
      ctx.moveTo(p[0] + r, p[1]);
      ctx.arc(p[0], p[1], r, 0, TAU);
    }
    for (const [colour, width] of [[T.ringEdge, 3.5], [T.ring, 1.5]]) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width * dpr;
      ctx.stroke();
    }
  }
  // When the surface strip is active it draws the side-view beetle in place; keep fallback without it.
  const mouth = nest.beetle && !nest.surface && at(ENTRANCE, SURFACE - 2.4, true);
  if (!mouth) return;
  const size = Math.max(2.8 * ppc, 16 * dpr);
  drawBeetle(ctx, mouth[0], mouth[1], 0, size, T.ringEdge, T.ring, T.loose);
}

/**
 * Choose what a single-pointer drag on the nest picture does:
 * "pan" (move zoomed view), "orbit" (turn and tilt in 3D), "scroll" (leave a vertical touch swipe at zoom 1
 * to scroll the page), or "wait" (touch at zoom 1 in 3D has not moved far enough to tell direction yet).
 */
export function decideFarmDrag({ in3d, zoom, pointerType = "mouse", button = 0, shiftKey = false, dx = 0, dy = 0 }) {
  if (!in3d) return "pan";
  if (pointerType === "touch") {
    if (zoom > 1) return "pan";
    if (Math.hypot(dx, dy) < 6) return "wait";
    return Math.abs(dx) >= Math.abs(dy) ? "orbit" : "scroll";
  }
  return button === 2 || shiftKey || zoom === 1 ? "orbit" : "pan";
}

/**
 * The close view, as on the field: buttons, wheel, pinch, drag and keys. `changed` runs when the view moved.
 * Returns { set(on) } to show and arm it only while the farm is drawn.
 */
export function attachFarmControls(doc, canvas, frame, changed) {
  const farm = farmOf(canvas);
  const { camera, cursor } = farm;
  let on = false;
  const group = doc.createElement("div");
  group.className = "nest-zoom";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Zoom the nest");
  const button = (text, label, act) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.setAttribute("aria-label", label);
    b.addEventListener("click", () => {
      const held = doc.activeElement === b;
      act();
      moved();
      // A button that turns itself off would drop the keyboard to the top of the page.
      if (held && b.disabled) canvas.focus?.({ preventScroll: true });
    });
    group.append(b);
    return b;
  };
  const out = button("−", "Zoom out of the nest", () => camera.zoomAt(0.5, 0.5, 1 / 1.5));
  const closer = button("+", "Zoom into the nest", () => camera.zoomAt(0.5, 0.5, 1.5));
  const whole = button("Fit", "Fit whole nest", () => camera.reset());
  const reset3d = button("Reset", "Reset the 3D view to the start", () => {
    camera.reset();
    farm.reset3d?.();
  });
  reset3d.hidden = true;
  group.hidden = true;
  frame.append(group);
  // One line under the picture: the inspected ant is not in the part of the nest that is shown.
  const line = doc.createElement("p");
  line.className = "nest-follow";
  line.setAttribute("role", "status");
  farm.onAway = (away) => {
    const text = on && away ? "The ant is outside or deeper in the nest." : "";
    if (line.textContent !== text) line.textContent = text;
  };
  // A move of the picture by hand lets go of the ant it holds.
  const letGo = () => {
    if (farm.holds && camera.zoom > 1) farm.follow.letGo();
  };

  // The ant nearest to a point of the soil, within `reach` CSS pixels, is the one to inspect.
  function pickCell(x, y, reach) {
    const { nest, view, motion } = farm;
    const scale = farm.slab.w / view.w; // CSS pixels per cell
    let best = reach, found = -1;
    for (let o = 0; o < nest.antCount * NEST_ANT_STRIDE; o += NEST_ANT_STRIDE) {
      const k = nest.ants[o] & (SLOTS - 1);
      const d = Math.hypot(motion.x[k] - x, motion.y[k] - y) * scale;
      if (d < best) {
        best = d;
        found = nest.ants[o];
      }
    }
    return found;
  }
  function pickAt(clientX, clientY) {
    if (!farm.nest || !farm.slab) return;
    const p = at(clientX, clientY);
    if (p.fy >= 1 || p.fx >= 1) return; // the rooms
    if (farm.is3d?.()) {
      const found3d = farm.pick3d?.(p.fx, p.fy) ?? -1;
      if (found3d > 0) farm.onPick?.(found3d);
      return;
    }
    const found = pickCell(farm.view.x + p.fx * farm.view.w, farm.view.y + p.fy * farm.view.h, 14);
    if (found > 0) farm.onPick?.(found);
  }

  // The keyboard, as on the field: arrows move a pointer, the view comes along at its edge, Enter inspects.
  function pointTo(dx, dy) {
    const { base, view } = farm;
    if (!cursor.shown || cursor.x < view.x || cursor.x > view.x + view.w || cursor.y < view.y || cursor.y > view.y + view.h) {
      cursor.x = view.x + view.w / 2;
      cursor.y = view.y + view.h / 2;
      cursor.shown = true;
    }
    if (!dx && !dy) return;
    cursor.x = clamp(cursor.x + dx, base.x, base.x + base.w);
    cursor.y = clamp(cursor.y + dy, base.y, base.y + base.h);
    const edge = (p, from, size) => (p < from + size * 0.1 ? p - size * 0.1 - from : p > from + size * 0.9 ? p - size * 0.9 - from : 0);
    const x = camera.view.x, y = camera.view.y;
    camera.pan(-edge(cursor.x, view.x, view.w) / view.w, -edge(cursor.y, view.y, view.h) / view.h);
    if (camera.view.x !== x || camera.view.y !== y) letGo();
  }

  function show() {
    const in3d = Boolean(farm.is3d?.());
    out.disabled = whole.disabled = camera.zoom === 1;
    closer.disabled = camera.zoom >= MAX_ZOOM;
    whole.hidden = in3d;
    reset3d.hidden = !in3d;
    reset3d.disabled = camera.zoom === 1 && Boolean(farm.is3dAtStart?.());
    // One finger scrolls the page at zoom 1 (in 3D, a sideways drag turns the slab); above zoom 1 it moves the view.
    if (canvas.style) canvas.style.touchAction = !on ? "" : camera.zoom > 1 ? "none" : "pan-y";
  }

  farm.onReset = show;

  function moved() {
    show();
    changed();
  }

  // The soil is one part of the frame; positions are shares of that part.
  const slabSize = () => {
    const r = canvas.getBoundingClientRect();
    return { left: r.left, top: r.top, width: farm.slab?.w ?? r.width, height: farm.slab?.h ?? r.height };
  };
  const at = (clientX, clientY) => {
    const r = slabSize();
    return { fx: clamp((clientX - r.left) / r.width, 0, 1), fy: clamp((clientY - r.top) / r.height, 0, 1) };
  };
  // The buttons stay over the soil and wrap cleanly if the slab is narrow.
  farm.onLayout = (layout) => {
    if (group.style) {
      group.style.right = `${(layout.rooms.upright ? layout.rooms.w : 0) + 6}px`;
      group.style.maxWidth = `${Math.max(80, layout.slab.w - 12)}px`;
    }
  };

  canvas.addEventListener("keydown", (ev) => {
    if (!on || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const arrow = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[ev.key];
    const in3d = Boolean(farm.is3d?.());
    const keyLower = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    if (arrow && farm.slab) {
      const step = (farm.view.w / 24) * (ev.shiftKey ? 4 : 1);
      pointTo(-arrow[0] * step, -arrow[1] * step);
    } else if (ev.key === "Enter" && farm.nest && farm.slab) {
      pointTo(0, 0);
      farm.onPick?.(pickCell(cursor.x, cursor.y, 18));
    } else if (in3d && (keyLower === "a" || keyLower === "j")) farm.turn3d?.(-0.12, 0);
    else if (in3d && (keyLower === "d" || keyLower === "l")) farm.turn3d?.(0.12, 0);
    else if (in3d && (keyLower === "w" || keyLower === "i")) farm.turn3d?.(0, 0.1);
    else if (in3d && (keyLower === "s" || keyLower === "k")) farm.turn3d?.(0, -0.1);
    else if (in3d && ev.key === "Home") {
      camera.reset();
      farm.reset3d?.();
    }
    else if (ev.key === "+" || ev.key === "=") camera.zoomAt(0.5, 0.5, 1.5);
    else if (ev.key === "-" || ev.key === "_") camera.zoomAt(0.5, 0.5, 1 / 1.5);
    else if (ev.key === "0") camera.reset();
    else return;
    ev.preventDefault();
    ev.stopPropagation(); // the field keeps its own zoom
    moved();
  });

  // As on the field: Ctrl or ⌘ with the wheel always zooms. A plain wheel zooms only when the page is at
  // its top and there is zoom left that way, so that nobody is held while scrolling.
  canvas.addEventListener("wheel", (ev) => {
    if (!on || !ev.deltaY) return;
    const modified = ev.ctrlKey || ev.metaKey;
    if (!modified) {
      const spent = ev.deltaY > 0 ? camera.zoom === 1 : camera.zoom >= MAX_ZOOM;
      if ((typeof window !== "undefined" && window.scrollY > 0) || spent) return;
    }
    ev.preventDefault();
    const pixels = ev.deltaY * (ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1);
    let p = at(ev.clientX, ev.clientY);
    if (farm.is3d?.()) p = farm.unproject3d?.(p.fx, p.fy) ?? p;
    camera.zoomAt(p.fx, p.fy, Math.exp(-clamp(pixels, -120, 120) * (modified ? 0.01 : 0.002)));
    moved();
  }, { passive: false });

  canvas.addEventListener("blur", () => {
    if (!cursor.shown) return;
    cursor.shown = false;
    moved();
  });

  const pointers = new Map();
  let press = null; // where one finger or button went down, until it has moved
  let dragFrom = null; // where two fingers began
  let dragMode = "pan"; // "pan" or "orbit" (in 3D)
  const spread = () => {
    const [a, b] = [...pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y) };
  };
  canvas.addEventListener("contextmenu", (ev) => {
    if (on && farm.is3d?.()) ev.preventDefault();
  });
  canvas.addEventListener("pointerdown", (ev) => {
    const in3d = Boolean(farm.is3d?.());
    if (!on || (ev.pointerType === "mouse" && ev.button !== 0 && ev.button !== 1 && !(in3d && ev.button === 2))) return;
    cursor.shown = false;
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    dragMode = decideFarmDrag({ in3d, zoom: camera.zoom, pointerType: ev.pointerType, button: ev.button, shiftKey: ev.shiftKey });
    if (dragMode !== "wait") canvas.setPointerCapture?.(ev.pointerId);
    press = pointers.size === 1 && ev.button !== 2 ? { id: ev.pointerId, x: ev.clientX, y: ev.clientY, travel: 0 } : null;
    if (pointers.size === 2) {
      dragFrom = spread();
      dragMode = "pan";
      canvas.setPointerCapture?.(ev.pointerId);
    }
  });
  canvas.addEventListener("pointermove", (ev) => {
    const last = pointers.get(ev.pointerId);
    if (!last) return;
    const rect = slabSize();
    if (pointers.size === 2) {
      const before = spread();
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      const after = spread();
      if (dragFrom && isTwoFingerDrag(dragFrom, after)) letGo(); // a pinch in place only zooms
      camera.pan((after.x - before.x) / rect.width, (after.y - before.y) / rect.height);
      let p = at(after.x, after.y);
      if (farm.is3d?.()) p = farm.unproject3d?.(p.fx, p.fy) ?? p;
      if (before.gap > 0) camera.zoomAt(p.fx, p.fy, after.gap / before.gap);
    } else {
      if (dragMode === "wait" && press && press.id === ev.pointerId) {
        dragMode = decideFarmDrag({
          in3d: Boolean(farm.is3d?.()), zoom: camera.zoom, pointerType: ev.pointerType,
          dx: ev.clientX - press.x, dy: ev.clientY - press.y,
        });
        if (dragMode === "orbit") canvas.setPointerCapture?.(ev.pointerId);
      }
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (press && press.id === ev.pointerId) {
        press.travel = Math.max(press.travel, Math.hypot(ev.clientX - press.x, ev.clientY - press.y));
        if (dragMode === "pan" && press.travel > 6) letGo();
      }
      if (dragMode === "wait" || dragMode === "scroll") return;
      if (dragMode === "orbit" && farm.is3d?.()) {
        farm.turn3d?.(-((ev.clientX - last.x) / Math.max(1, rect.width)) * 2.2, ((ev.clientY - last.y) / Math.max(1, rect.height)) * 1.8);
      } else {
        camera.pan((ev.clientX - last.x) / rect.width, (ev.clientY - last.y) / rect.height);
      }
    }
    moved();
  });
  canvas.addEventListener("pointerup", (ev) => {
    if (on && press && press.id === ev.pointerId && press.travel <= 6) pickAt(ev.clientX, ev.clientY);
    press = null;
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(type, (ev) => {
      pointers.delete(ev.pointerId);
      if (pointers.size === 0) dragMode = "pan";
    });
  }
  for (const type of ["touchstart", "touchmove"]) {
    canvas.addEventListener(type, (ev) => {
      if (on && (ev.touches.length > 1 || (type === "touchmove" && dragMode === "orbit" && ev.touches.length === 1)) && ev.cancelable) {
        ev.preventDefault();
      }
    }, { passive: false });
  }

  return {
    group,
    lines: [line],
    sync: show,
    set(next) {
      on = next;
      group.hidden = !next;
      if (!next) {
        pointers.clear();
        line.textContent = ""; // nothing is followed here any more
        cursor.shown = false;
      }
      show();
    },
  };
}
