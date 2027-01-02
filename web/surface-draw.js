// Side-view drawing of the field strip around a nest entrance, for both the flat farm view and the 3D overlay.
// Uses the same colours and style as web/farm.js, web/spider.js, web/fights.js, web/caterpillar.js,
// web/walls.js, web/food.js and web/rain.js. Every shape rests on the ground line and never covers the tunnels.

import { caterpillarPalette } from "./caterpillar.js";
import { SECOND_FOOD } from "./harvest.js";
import { COLONY_COLORS } from "./founding.js";
import { frac, NEST_COLS, SURFACE_ROW } from "./surface.js";

const TAU = Math.PI * 2;
const ANT_CELLS = 1.65;
const ANT_MIN_PX = 8.5;

// Palette for stones, food, spiders, beetles and rain matching the field in both themes.
const STYLE = {
  light: {
    wall: "#6e6a66",
    wallLight: "#8a857e",
    wallDark: "#4f4b47",
    wallEdge: "#3e3b38",
    food: "#c9b24a",
    foodHi: "#e0cb6a",
    foodEdge: "#6b5e12",
    spiderInk: "#24211b",
    spiderBody: "#4a4339",
    spiderHalo: "rgba(244, 236, 219, 0.72)",
    beetleBack: "#54493b",
    beetleHi: "#7a6c5a",
    beetleInk: "#24211b",
    shadow: "rgba(36, 33, 27, 0.22)",
    rain: "52, 86, 122",
    ring: "#fffaf0",
    ringEdge: "#24211b",
    ovalB: "#cfe6f5",
    surfaceAnt: ["#5e1b05", "#082f4d", ...COLONY_COLORS.light.slice(2)],
  },
  dark: {
    wall: "#85827c",
    wallLight: "#a19e96",
    wallDark: "#5f5c57",
    wallEdge: "#3c3a36",
    food: "#d8c65a",
    foodHi: "#ebdd86",
    foodEdge: "#4a4210",
    spiderInk: "#e8e4d8",
    spiderBody: "#a8a296",
    spiderHalo: "rgba(21, 24, 21, 0.75)",
    beetleBack: "#9d9380",
    beetleHi: "#bfb49f",
    beetleInk: "#e8e4d8",
    shadow: "rgba(0, 0, 0, 0.36)",
    rain: "168, 196, 224",
    ring: "#e8e4d8",
    ringEdge: "#000000",
    ovalB: "#0a3a5e",
    surfaceAnt: ["#ffb27a", "#8fd3ff", ...COLONY_COLORS.dark.slice(2)],
  },
};

function hash01(seed, salt) {
  let h = Math.imul(seed | 0, 374761393) ^ Math.imul(salt | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function drawShadow(ctx, x, y, rx, ry, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.fill();
}

// Pre-baked side-view ant sprites (4 walk phases x 2 facings) so 1,000-ant colonies draw with one drawImage.
const SIDE_SPRITE_W = 64;
const SIDE_SPRITE_H = 40;
const SIDE_FRAMES = 4;
const sideAntSheets = new Map();

function drawSideAntShape(ctx, u, item, theme, S, swing, dpr) {
  const col = S.surfaceAnt[item.colony] ?? S.surfaceAnt[0];
  const lift = 2.4 * u;
  drawShadow(ctx, 0, -0.15 * u, 4.4 * u, 0.85 * u, S.shadow);

  // Six legs resting on y = 0.
  ctx.strokeStyle = col;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(0.75 * dpr, 0.65 * u);
  ctx.beginPath();
  const legs = [
    [-1.6, -3.2, -4.4, 1],
    [0.2, 0.4, 0.2, -1],
    [1.8, 3.1, 4.3, 1],
  ];
  for (const [hx, kx, fx, sign] of legs) {
    const step = sign * swing;
    ctx.moveTo(hx * u, -lift);
    ctx.lineTo(kx * u + step * 0.4, -lift * 1.25);
    ctx.lineTo(fx * u + step, 0);
  }
  ctx.stroke();

  // Body segments: gaster (back, tilted up), thorax (middle), head (front).
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.ellipse(-3.3 * u, -lift - 0.55 * u, 2.55 * u, 1.55 * u, -0.22, 0, TAU);
  ctx.ellipse(0.35 * u, -lift - 0.25 * u, 1.55 * u, 0.95 * u, 0.08, 0, TAU);
  ctx.ellipse(3.3 * u, -lift - 0.65 * u, 1.55 * u, 1.25 * u, 0.25, 0, TAU);
  ctx.fill();

  // Colony B carries a pale oval spot on its gaster, matching farm.js.
  if (item.colony === 1) {
    ctx.fillStyle = S.ovalB;
    ctx.beginPath();
    ctx.ellipse(-3.4 * u, -lift - 0.65 * u, 1.15 * u, 0.6 * u, -0.22, 0, TAU);
    ctx.fill();
  }

  // Bent antenna forward from the head.
  ctx.strokeStyle = col;
  ctx.lineWidth = Math.max(0.6 * dpr, 0.45 * u);
  ctx.beginPath();
  ctx.moveTo(4.2 * u, -lift - 1.35 * u);
  ctx.lineTo(5.6 * u, -lift - 2.35 * u);
  ctx.lineTo(6.7 * u, -lift - 1.55 * u);
  ctx.stroke();

  // Carried food in the jaws.
  if (item.carrying) {
    const sx = 5.4 * u;
    const sy = -lift - 0.15 * u;
    const r = Math.max(1.6 * dpr, 1.85 * u);
    const second = item.secondFood ? SECOND_FOOD[theme] : null;
    ctx.fillStyle = second ? second.fill : S.food;
    ctx.strokeStyle = second ? second.edge : S.foodEdge;
    ctx.lineWidth = Math.max(0.6 * dpr, 0.45 * u);
    ctx.beginPath();
    if (second) {
      ctx.moveTo(sx - r * 1.1, sy);
      ctx.lineTo(sx, sy - r * 0.85);
      ctx.lineTo(sx + r * 1.1, sy);
      ctx.lineTo(sx, sy + r * 0.85);
      ctx.closePath();
    } else {
      ctx.ellipse(sx, sy, r, r * 0.68, -0.25, 0, TAU);
    }
    ctx.fill();
    ctx.stroke();
  }
}

function getSideAntSheet(ctx, theme, colony, carryKind, S) {
  const doc = ctx.canvas?.ownerDocument;
  if (!doc || typeof doc.createElement !== "function") return null;
  const key = `${theme}:${colony}:${carryKind}`;
  let sheet = sideAntSheets.get(key);
  if (sheet !== undefined) return sheet;
  const c = doc.createElement("canvas");
  c.width = SIDE_SPRITE_W * SIDE_FRAMES;
  c.height = SIDE_SPRITE_H * 2; // row 0: facing right (+1), row 1: facing left (-1)
  const g = c.getContext?.("2d");
  if (!g) {
    sideAntSheets.set(key, null);
    return null;
  }
  const u = 3.6;
  const item = { colony, carrying: carryKind > 0, secondFood: carryKind === 2 };
  for (let row = 0; row < 2; row++) {
    const facing = row === 0 ? 1 : -1;
    for (let f = 0; f < SIDE_FRAMES; f++) {
      const swing = Math.sin((f / SIDE_FRAMES) * TAU) * 1.1 * u;
      g.save();
      g.translate(f * SIDE_SPRITE_W + SIDE_SPRITE_W * 0.5, row * SIDE_SPRITE_H + SIDE_SPRITE_H - 4);
      g.scale(facing, 1);
      drawSideAntShape(g, u, item, theme, S, swing, 1.5);
      g.restore();
    }
  }
  sideAntSheets.set(key, c);
  return c;
}

// Side-view ant matching farm.js's three-part body, Colony B gaster spot, and carried seed/diamond.
function drawSideAnt(ctx, x, y, ppc, dpr, item, theme, S, nowSec, reduced) {
  const len = Math.max(ANT_CELLS * ppc, ANT_MIN_PX * dpr * item.scale);
  const u = len / 12;
  const lift = 2.4 * u;
  const carryKind = item.carrying ? (item.secondFood ? 2 : 1) : 0;
  const sheet = getSideAntSheet(ctx, theme, item.colony, carryKind, S);

  if (sheet) {
    const frame = reduced ? 0 : Math.floor(((nowSec * 3.2 + item.phase) % 1 + 1) * SIDE_FRAMES) & (SIDE_FRAMES - 1);
    const row = item.facing >= 0 ? 0 : 1;
    const scale = u / 3.6;
    const dw = SIDE_SPRITE_W * scale;
    const dh = SIDE_SPRITE_H * scale;
    ctx.drawImage(
      sheet,
      frame * SIDE_SPRITE_W, row * SIDE_SPRITE_H, SIDE_SPRITE_W, SIDE_SPRITE_H,
      x - dw * 0.5, y - (SIDE_SPRITE_H - 4) * scale, dw, dh,
    );
  } else {
    const swing = reduced ? 0 : Math.sin(nowSec * 12 + item.phase * TAU) * 1.1 * u;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(item.facing, 1);
    drawSideAntShape(ctx, u, item, theme, S, swing, dpr);
    ctx.restore();
  }

  if (item.injured) {
    const ir = Math.max(5.5 * dpr, len * 0.58);
    for (const [colour, width] of [[S.ringEdge, 2.8], [S.ring, 1.3]]) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width * dpr;
      ctx.beginPath();
      ctx.arc(x, y - lift, ir, 0, TAU);
      ctx.stroke();
    }
  }
}

// Side-view food heap: dome of grains (or purple diamonds for Two harvests) resting firmly on groundY.
function drawSideHeap(ctx, x, y, ppc, dpr, item, theme, S) {
  const halfW = Math.max(2.6 * dpr, item.radiusCells * ppc);
  const tall = item.dropped
    ? Math.max(2.2 * dpr, ppc * 0.9)
    : Math.max(3.2 * dpr, Math.min(item.radiusCells * 0.62, 6.2) * ppc);
  const second = item.secondFood ? SECOND_FOOD[theme] : null;
  const fill = second ? second.fill : S.food;
  const edge = second ? second.edge : S.foodEdge;

  drawShadow(ctx, x, y - 0.1 * dpr, halfW * 1.04, Math.max(1.2 * dpr, tall * 0.16), S.shadow);

  if (item.dropped) {
    const r = Math.max(2 * dpr, halfW * 0.65);
    ctx.fillStyle = fill;
    ctx.strokeStyle = edge;
    ctx.lineWidth = Math.max(0.75 * dpr, 0.12 * ppc);
    ctx.beginPath();
    if (second) {
      ctx.moveTo(x - r, y - r * 0.65);
      ctx.lineTo(x, y - r * 1.35);
      ctx.lineTo(x + r, y - r * 0.65);
      ctx.lineTo(x, y);
      ctx.closePath();
    } else {
      ctx.ellipse(x, y - r * 0.55, r, r * 0.6, 0, 0, TAU);
    }
    ctx.fill();
    ctx.stroke();
    return;
  }

  // Mound base profile.
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x - halfW, y);
  ctx.quadraticCurveTo(x - halfW * 0.55, y - tall * 1.05, x, y - tall);
  ctx.quadraticCurveTo(x + halfW * 0.55, y - tall * 1.05, x + halfW, y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = Math.max(0.9 * dpr, 0.16 * ppc);
  ctx.stroke();

  // Individual grains/diamonds packed on top of the dome so it reads like the field heap.
  const grains = Math.min(28, Math.max(4, Math.round(Math.sqrt(item.amount) * 1.6)));
  const gr = Math.max(1.5 * dpr, Math.min(halfW * 0.22, ppc * 0.72));
  ctx.lineWidth = Math.max(0.65 * dpr, 0.1 * ppc);
  for (let i = 0; i < grains; i++) {
    const t = (hash01(item.seed, i * 3 + 1) - 0.5) * 1.65;
    const arch = Math.max(0, 1 - t * t * 0.9);
    const gx = x + t * halfW * 0.85;
    const gy = y - gr * 0.65 - hash01(item.seed, i * 3 + 2) * Math.max(0, tall * arch - gr * 0.85);
    const rot = (hash01(item.seed, i * 3 + 3) - 0.5) * 0.8;
    ctx.fillStyle = i % 3 === 0 && !second ? S.foodHi : fill;
    ctx.beginPath();
    if (second) {
      ctx.moveTo(gx - gr, gy);
      ctx.lineTo(gx, gy - gr * 0.75);
      ctx.lineTo(gx + gr, gy);
      ctx.lineTo(gx, gy + gr * 0.75);
      ctx.closePath();
    } else {
      ctx.ellipse(gx, gy, gr, gr * 0.64, rot, 0, TAU);
    }
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

// Side-view fitted stone boulder matching walls.js colours and angular facets.
function drawSideStone(ctx, x, y, ppc, dpr, item, S) {
  const halfW = Math.max(3.5 * dpr, item.radiusCells * ppc);
  const tall = Math.max(3.2 * dpr, Math.min(item.radiusCells * 0.76, 10.5) * ppc);

  drawShadow(ctx, x, y - 0.1 * dpr, halfW * 1.05, Math.max(1.2 * dpr, tall * 0.14), S.shadow);

  // Build 2 or 3 fitted rock blocks resting flat on y.
  const blocks = item.radiusCells > 9 ? 3 : 2;
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(1.0 * dpr, 0.2 * ppc);
  for (let b = 0; b < blocks; b++) {
    const f0 = b / blocks;
    const f1 = (b + 1) / blocks;
    const bx0 = x - halfW + f0 * halfW * 2;
    const bx1 = x - halfW + f1 * halfW * 2;
    const bw = bx1 - bx0;
    const mid = (f0 + f1) * 0.5 - 0.5;
    const hFactor = (1 - mid * mid * 1.45) * (0.82 + hash01(item.seed, b * 7 + 1) * 0.28);
    const bh = tall * hFactor;
    const topL = bx0 + bw * (0.14 + hash01(item.seed, b * 7 + 2) * 0.14);
    const topR = bx1 - bw * (0.14 + hash01(item.seed, b * 7 + 3) * 0.14);
    const ridgeY = y - bh;
    const shoulderY = y - bh * (0.58 + hash01(item.seed, b * 7 + 4) * 0.16);

    ctx.beginPath();
    ctx.moveTo(bx0, y);
    ctx.lineTo(bx0 + bw * 0.05, shoulderY);
    ctx.lineTo(topL, ridgeY);
    ctx.lineTo(topR, ridgeY + (hash01(item.seed, b * 7 + 5) - 0.5) * bh * 0.16);
    ctx.lineTo(bx1 - bw * 0.05, shoulderY);
    ctx.lineTo(bx1, y);
    ctx.closePath();

    const grad = ctx.createLinearGradient(bx0, ridgeY, bx1, y);
    grad.addColorStop(0, S.wallLight);
    grad.addColorStop(0.55, S.wall);
    grad.addColorStop(1, S.wallDark);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = S.wallEdge;
    ctx.stroke();
  }
}

// Side-view spider: arched jointed legs reaching above the body, bulbous abdomen, compact head.
function drawSideSpider(ctx, x, y, ppc, dpr, item, S, reduced) {
  const size = Math.max(4.8 * ppc, 18 * dpr * item.scale);
  const u = size / 14;
  const lift = 3.2 * u;
  const phase = reduced ? 0 : item.walked * 0.55;

  drawShadow(ctx, x, y - 0.15 * u, 6.2 * u, 1.1 * u, S.shadow);

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(item.facing, 1);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Four arched legs on the side, drawn halo-first then ink to match spider.js.
  const legs = [
    [-1.4, -4.6, -6.5, 0],
    [-0.4, -2.1, -3.2, 1.5],
    [0.8, 2.3, 3.6, 3.1],
    [1.8, 4.7, 6.4, 4.7],
  ];
  for (const [colour, width] of [[S.spiderHalo, 1.45 * u], [S.spiderInk, 0.72 * u]]) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(0.8 * dpr, width);
    ctx.beginPath();
    for (const [hx, kx, fx, off] of legs) {
      const bob = reduced ? 0 : Math.sin(phase + off) * 0.65 * u;
      ctx.moveTo(hx * u, -lift);
      ctx.lineTo(kx * u, -lift * 1.95 - bob * 0.4);
      ctx.lineTo(fx * u + bob * 0.5, 0);
    }
    ctx.stroke();
  }

  // Abdomen (rear) and cephalothorax (front) with halo rim.
  for (const [cx, cy, rx, ry, fill] of [
    [-2.4 * u, -lift - 1.0 * u, 2.8 * u, 2.1 * u, S.spiderBody],
    [1.4 * u, -lift - 0.35 * u, 1.75 * u, 1.35 * u, S.spiderInk],
  ]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, -0.1, 0, TAU);
    ctx.strokeStyle = S.spiderHalo;
    ctx.lineWidth = Math.max(0.9 * dpr, 0.7 * u);
    ctx.stroke();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  ctx.restore();
}

// Side-view beetle: hefty domed shell, low sturdy legs, clubbed feelers, matching fights.js.
function drawSideBeetle(ctx, x, y, ppc, dpr, item, S) {
  const size = Math.max(4.4 * ppc, 17 * dpr * item.scale);
  const u = size / 14;
  const lift = 1.9 * u;

  drawShadow(ctx, x, y - 0.15 * u, 5.8 * u, 1.05 * u, S.shadow);

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(item.facing, 1);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Sturdy legs and clubbed feeler.
  for (const [colour, width] of [[S.spiderHalo, 1.5 * u], [S.beetleInk, 0.78 * u]]) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(0.8 * dpr, width);
    ctx.beginPath();
    for (const [hx, kx, fx] of [[-2.6, -3.7, -4.6], [-0.2, -0.1, 0.3], [2.2, 3.2, 4.1]]) {
      ctx.moveTo(hx * u, -lift);
      ctx.lineTo(kx * u, -lift * 1.15);
      ctx.lineTo(fx * u, 0);
    }
    ctx.moveTo(4.2 * u, -lift - 0.8 * u);
    ctx.lineTo(5.8 * u, -lift - 2.1 * u);
    ctx.lineTo(6.6 * u, -lift - 1.7 * u);
    ctx.stroke();
  }

  // Head.
  ctx.beginPath();
  ctx.ellipse(3.6 * u, -lift - 0.7 * u, 1.7 * u, 1.35 * u, 0.15, 0, TAU);
  ctx.fillStyle = S.beetleInk;
  ctx.fill();

  // Domed carapace sitting over the thorax/abdomen.
  ctx.beginPath();
  ctx.moveTo(-5.2 * u, -lift + 0.2 * u);
  ctx.quadraticCurveTo(-4.8 * u, -lift - 4.4 * u, -0.2 * u, -lift - 4.3 * u);
  ctx.quadraticCurveTo(3.4 * u, -lift - 4.1 * u, 3.3 * u, -lift + 0.2 * u);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, -lift - 4.4 * u, 0, -lift);
  grad.addColorStop(0, S.beetleHi);
  grad.addColorStop(1, S.beetleBack);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = S.beetleInk;
  ctx.lineWidth = Math.max(0.8 * dpr, 0.55 * u);
  ctx.stroke();

  ctx.restore();
}

// Side-view caterpillar: chain of rounded green segments (alive) or flat grey-brown body (dead).
function drawSideCaterpillar(ctx, project, ppcBase, dpr, item, theme, S, reduced) {
  const pal = caterpillarPalette(theme);
  const parts = item.parts;
  if (!parts.length) return;

  // Draw from tail toward head so the head overlaps cleanly in front.
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i];
    const pos = project(part.cellX, part.depth, part.groundY, part.scale);
    if (!pos) continue;
    const { x, y, ppc } = pos;
    const isHead = part.index === 0;
    const foodScale = item.alive ? 1 : Math.max(0.45, Math.sqrt(Math.max(0.1, part.food / part.peak)));
    const r = Math.max(2.2 * dpr, part.radiusCells * ppc * foodScale);

    if (item.alive) {
      const wave = reduced || isHead ? 0 : Math.max(0, Math.sin(item.walked * 0.45 - part.index * 0.9)) * r * 0.35;
      const cy = y - r * 0.92 - wave;
      drawShadow(ctx, x, y - 0.1 * dpr, r * 1.02, Math.max(1 * dpr, r * 0.24), pal.shadow);

      // Tiny prolegs reaching down to ground y.
      if (!isHead) {
        ctx.strokeStyle = pal.leg;
        ctx.lineWidth = Math.max(0.8 * dpr, r * 0.24);
        ctx.beginPath();
        ctx.moveTo(x - r * 0.25, cy + r * 0.55);
        ctx.lineTo(x - r * 0.32, y);
        ctx.moveTo(x + r * 0.25, cy + r * 0.55);
        ctx.lineTo(x + r * 0.32, y);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.ellipse(x, cy, r * 1.08, r * 0.92, 0, 0, TAU);
      ctx.fillStyle = isHead ? pal.head : pal.body;
      ctx.fill();
      ctx.strokeStyle = pal.outline;
      ctx.lineWidth = Math.max(0.75 * dpr, r * 0.16);
      ctx.stroke();

      // Soft dorsal highlight band.
      ctx.beginPath();
      ctx.ellipse(x, cy - r * 0.32, r * 0.62, r * 0.28, 0, 0, TAU);
      ctx.fillStyle = isHead ? pal.headHi : pal.stripe;
      ctx.fill();

      if (isHead) {
        const ex = x + item.facing * r * 0.42;
        const ey = cy - r * 0.18;
        ctx.fillStyle = pal.eye;
        ctx.beginPath();
        ctx.arc(ex, ey, Math.max(0.9 * dpr, r * 0.24), 0, TAU);
        ctx.fill();
        ctx.fillStyle = pal.glint;
        ctx.beginPath();
        ctx.arc(ex + item.facing * r * 0.08, ey - r * 0.08, Math.max(0.45 * dpr, r * 0.1), 0, TAU);
        ctx.fill();
      }
    } else {
      // Dead caterpillar: flat, still, grey-brown segment lying on the ground.
      const ry = r * 0.52;
      const cy = y - ry * 0.92;
      drawShadow(ctx, x, y - 0.1 * dpr, r * 1.05, Math.max(0.9 * dpr, ry * 0.28), pal.shadow);
      ctx.beginPath();
      ctx.ellipse(x, cy, r * 1.06, ry, 0, 0, TAU);
      ctx.fillStyle = isHead ? pal.deadHead : pal.deadBody;
      ctx.fill();
      ctx.strokeStyle = pal.deadRim;
      ctx.lineWidth = Math.max(0.75 * dpr, r * 0.16);
      ctx.stroke();
    }
  }
}

// Side-view raindrops over [rain.x0, rain.x1], falling onto the surface. Still under reducedMotion.
function drawSideRain(ctx, rain, x0Px, x1Px, topPx, groundPx, dpr, S, nowSec, reduced) {
  const span = x1Px - x0Px;
  const height = groundPx - topPx;
  if (!(span > 2) || !(height > 4)) return;

  // Soft overcast veil over the wet strip.
  const grad = ctx.createLinearGradient(0, topPx, 0, groundPx);
  grad.addColorStop(0, `rgba(${S.rain}, ${0.14 * rain.strength})`);
  grad.addColorStop(1, `rgba(${S.rain}, ${0.04 * rain.strength})`);
  ctx.fillStyle = grad;
  ctx.fillRect(x0Px, topPx, span, height);

  const count = Math.min(72, Math.max(10, Math.round(span / (11 * dpr))));
  const dropLen = Math.max(7 * dpr, Math.min(18 * dpr, height * 0.22));
  const slant = dropLen * 0.18;

  ctx.strokeStyle = `rgba(${S.rain}, ${(reduced ? 0.48 : 0.52) * rain.strength})`;
  ctx.lineWidth = Math.max(1.0 * dpr, 1.15 * dpr);
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const t = reduced
      ? frac(i * 0.618034 + 0.17)
      : frac(nowSec * 1.45 + frac(i * 0.618034));
    const u = frac(i * 0.754877 + (reduced ? 0 : Math.floor(nowSec * 1.45 + frac(i * 0.618034)) * 0.381));
    const dx = x0Px + u * span;
    const dy = topPx + t * (height + dropLen) - dropLen;
    const yEnd = Math.min(groundPx, dy + dropLen);
    const yStart = Math.max(topPx, dy);
    if (yEnd <= yStart) continue;
    const ratio = (yEnd - yStart) / dropLen;
    ctx.moveTo(dx + slant * (1 - ratio), yStart);
    ctx.lineTo(dx - slant * ratio, yEnd);
  }
  ctx.stroke();

  // Tiny splashes right on the ground line.
  const splashes = Math.min(16, Math.max(3, Math.round(span / (36 * dpr))));
  ctx.strokeStyle = `rgba(${S.rain}, ${0.42 * rain.strength})`;
  ctx.lineWidth = 0.9 * dpr;
  ctx.beginPath();
  for (let i = 0; i < splashes; i++) {
    const age = reduced ? 0.45 : frac(nowSec * 2.2 + frac(i * 0.414213));
    const sx = x0Px + frac(i * 0.318309 + (reduced ? 0 : Math.floor(nowSec * 2.2 + frac(i * 0.414213)) * 0.27)) * span;
    const r = (1.5 + age * 2.8) * dpr;
    ctx.moveTo(sx + r, groundPx - 0.5 * dpr);
    ctx.arc(sx, groundPx - 0.5 * dpr, r, Math.PI, TAU);
  }
  ctx.stroke();
}

function drawSurfaceItems(ctx, surface, project, ppcBase, dpr, theme, nowSec, reduced) {
  const S = STYLE[theme === "dark" ? "dark" : "light"];
  for (const item of surface.items) {
    if (item.kind === "caterpillar") {
      drawSideCaterpillar(ctx, project, ppcBase, dpr, item, theme, S, reduced);
      continue;
    }
    const pos = project(item.cellX, item.depth, item.groundY, item.scale);
    if (!pos) continue;
    const { x, y, ppc } = pos;
    if (item.kind === "wall") drawSideStone(ctx, x, y, ppc, dpr, item, S);
    else if (item.kind === "food") drawSideHeap(ctx, x, y, ppc, dpr, item, theme, S);
    else if (item.kind === "spider") drawSideSpider(ctx, x, y, ppc, dpr, item, S, reduced);
    else if (item.kind === "beetle") drawSideBeetle(ctx, x, y, ppc, dpr, item, S);
    else if (item.kind === "ant") drawSideAnt(ctx, x, y, ppc, dpr, item, theme, S, nowSec, reduced);
  }
}

/**
 * Draw the surface strip in the flat farm view, clipped strictly above y = SURFACE_ROW
 * and within the slab [0, NEST_COLS] so nothing ever covers the tunnels or glass frame.
 */
export function drawSurfaceFlat(
  ctx, surface, { view, ppc, sw, sh, dpr, theme, nowSec, reduced, paused = false },
) {
  if (!surface || (!surface.items.length && !surface.rain)) return false;
  const surfacePx = (SURFACE_ROW - view.y) * ppc;
  if (surfacePx <= 0) return false;
  const leftPx = Math.max(0, (0 - view.x) * ppc);
  const rightPx = Math.min(sw, (NEST_COLS - view.x) * ppc);
  if (rightPx <= leftPx) return false;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.rect(leftPx, 0, rightPx - leftPx, Math.min(sh, surfacePx));
  ctx.clip();

  const pad = 16;
  const project = (cellX, _depth, groundY, scale) => {
    if (cellX < view.x - pad || cellX > view.x + view.w + pad) return null;
    return { x: (cellX - view.x) * ppc, y: (groundY - view.y) * ppc, ppc: ppc * scale };
  };

  drawSurfaceItems(ctx, surface, project, ppc, dpr, theme, nowSec, reduced);

  if (surface.rain) {
    const S = STYLE[theme === "dark" ? "dark" : "light"];
    const rx0 = Math.max(leftPx, (surface.rain.x0 - view.x) * ppc);
    const rx1 = Math.min(rightPx, (surface.rain.x1 - view.x) * ppc);
    drawSideRain(ctx, surface.rain, rx0, rx1, 0, Math.min(sh, surfacePx), dpr, S, nowSec, reduced);
  }
  ctx.restore();
  return Boolean(surface.rain) && !reduced && !paused;
}

/**
 * Draw the surface strip standing on top of the 3D slab, clipped above the slab's front top rim
 * so nothing ever covers the carved 3D tunnels.
 */
export function drawSurface3D(
  ctx, surface, { surfaceAt, surfaceClip, ppc, sw, sh, dpr, theme, nowSec, reduced, paused = false },
) {
  if (!surface || (!surface.items.length && !surface.rain) || !surfaceAt) return false;
  const clip = surfaceClip?.();
  if (!clip) return false;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath();
  ctx.moveTo(clip.leftX, clip.topLeftY);
  ctx.lineTo(clip.rightX, clip.topRightY);
  ctx.lineTo(clip.rightX, clip.frontRightY);
  ctx.lineTo(clip.leftX, clip.frontLeftY);
  ctx.closePath();
  ctx.clip();

  const project = (cellX, depth) => {
    const p = surfaceAt(cellX, depth);
    if (!p || !p.inside) return null;
    return { x: p.x, y: p.y, ppc: p.ppc };
  };

  drawSurfaceItems(ctx, surface, project, ppc, dpr, theme, nowSec, reduced);

  if (surface.rain) {
    const S = STYLE[theme === "dark" ? "dark" : "light"];
    const p0 = surfaceAt(surface.rain.x0, 0);
    const p1 = surfaceAt(surface.rain.x1, 0);
    if (p0 && p1) {
      const rx0 = Math.max(clip.leftX, Math.min(p0.x, p1.x));
      const rx1 = Math.min(clip.rightX, Math.max(p0.x, p1.x));
      const groundPx = Math.min(p0.y, p1.y, (clip.frontLeftY + clip.frontRightY) * 0.5);
      const topPx = Math.min(clip.topLeftY, clip.topRightY);
      drawSideRain(ctx, surface.rain, rx0, rx1, topPx, groundPx, dpr, S, nowSec, reduced);
    }
  }
  ctx.restore();
  return Boolean(surface.rain) && !reduced && !paused;
}
