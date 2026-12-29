// Side-view cutaway illustration of each colony's nest beside the field.
// Draws a diagram from numbers the engine already counts (stored food, eggs, larvae,
// pupae and ants at home). The engine models each nest as one point with no tunnels.

import { ANT_STRIDE } from "./engine.js";

export const MAX_MARKS = 40;
export const REDRAW_INTERVAL_MS = 250; // at most 4 redraws per second
export const STORAGE_KEY = "ai-ant:nest-view-open";
export const ILLUSTRATION_NOTE =
  "Illustration from engine counts — the engine models each nest as one point, with no tunnels. Up to 40 marks shown per chamber.";

// Colours match docs/graphics.md, web/renderer.js and web/styles.css.
const PALETTES = {
  light: {
    surface: "#efe7d8",
    topsoil: "#ddd4c3",
    subsoil: "#cfc4b0",
    earthLine: "#b4ab98",
    chamber: "#efe7d8",
    chamberEdge: "#a69b86",
    label: "#5d574c",
    ink: "#24211b",
    badgeBg: "#f6f3ec",
    colA: "#7a2508",
    colB: "#0a3a5e",
    ovalB: "#cfe6f5",
    foodFill: "#c9b24a",
    foodEdge: "#6b5e12",
    eggFill: "#fcf9f2",
    eggEdge: "#8a8172",
    larvaFill: "#f2e5cb",
    larvaEdge: "#7a6e5b",
    pupaFill: "#dcc7a1",
    pupaEdge: "#6c5d47",
    pupaEnd: "#4d4131",
  },
  dark: {
    surface: "#151815",
    topsoil: "#212621",
    subsoil: "#1a1f1a",
    earthLine: "#3b443b",
    chamber: "#121512",
    chamberEdge: "#3e483e",
    label: "#9da297",
    ink: "#e8e4d8",
    badgeBg: "#191d19",
    colA: "#ffb27a",
    colB: "#8fd3ff",
    ovalB: "#0a3a5e",
    foodFill: "#d8c65a",
    foodEdge: "#4a4210",
    eggFill: "#e8e3d5",
    eggEdge: "#767c72",
    larvaFill: "#d4c7a9",
    larvaEdge: "#746e5f",
    pupaFill: "#b7a27e",
    pupaEdge: "#5c5343",
    pupaEnd: "#312b22",
  },
};

// Fixed normalized chamber boxes inside the canvas (0..1 in width and height).
const CHAMBERS = {
  atHome: { x: 0.04, y: 0.16, w: 0.92, h: 0.24 },
  food: { x: 0.04, y: 0.44, w: 0.44, h: 0.24 },
  queen: { x: 0.52, y: 0.44, w: 0.44, h: 0.24 },
  eggs: { x: 0.04, y: 0.72, w: 0.285, h: 0.24 },
  larvae: { x: 0.3575, y: 0.72, w: 0.285, h: 0.24 },
  pupae: { x: 0.675, y: 0.72, w: 0.285, h: 0.24 },
};

// Precompute 40 deterministic normalized slots per chamber (zero per-frame allocations, no Math.random).
function gridSlots(cols, rows, count = MAX_MARKS, angleScale = 0) {
  const slots = [];
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const stagger = r % 2 === 1 ? 0.22 / cols : -0.12 / cols;
    const jitterY = Math.sin(i * 2.13) * 0.035;
    const x = Math.min(0.94, Math.max(0.06, (c + 0.5) / cols + stagger));
    const y = Math.min(0.92, Math.max(0.1, (r + 0.5) / rows + jitterY));
    const angle = angleScale ? Math.sin(i * 1.67) * angleScale : 0;
    slots.push({ x, y, angle });
  }
  return slots;
}

// Food grains pile up from the chamber floor in 5 staggered rows: 10 + 9 + 8 + 7 + 6 = 40.
function pileSlots() {
  const rowCounts = [10, 9, 8, 7, 6];
  const slots = [];
  let idx = 0;
  for (let r = 0; r < rowCounts.length; r++) {
    const n = rowCounts[r];
    const rowWidth = (n / 10) * 0.84;
    const left = 0.5 - rowWidth / 2;
    const y = 0.88 - r * 0.17;
    for (let c = 0; c < n; c++) {
      const x = n === 1 ? 0.5 : left + (c / (n - 1)) * rowWidth;
      const angle = Math.sin(idx * 1.9) * 0.45;
      slots.push({ x, y: y + Math.cos(idx * 2.3) * 0.025, angle });
      idx++;
    }
  }
  return slots;
}

export const SLOTS = {
  atHome: gridSlots(10, 4, MAX_MARKS, 0.28),
  food: pileSlots(),
  eggs: gridSlots(8, 5, MAX_MARKS, 0.35),
  larvae: gridSlots(8, 5, MAX_MARKS, 0.4),
  pupae: gridSlots(8, 5, MAX_MARKS, 0.2),
};

export function readSavedOpen(storage, fallback = true) {
  try {
    if (!storage || typeof storage.getItem !== "function") return fallback;
    const v = storage.getItem(STORAGE_KEY);
    if (v === "0" || v === "false") return false;
    if (v === "1" || v === "true") return true;
  } catch {
    // Storage blocked or unavailable
  }
  return fallback;
}

export function writeSavedOpen(storage, open) {
  try {
    if (!storage || typeof storage.setItem !== "function") return false;
    storage.setItem(STORAGE_KEY, open ? "1" : "0");
    return true;
  } catch {
    return false;
  }
}

function getBrowserStorage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function countAntsAtHome(antsBuf, antCount, antStride = ANT_STRIDE, out = [0, 0]) {
  out[0] = 0;
  out[1] = 0;
  if (!antsBuf || !antCount) return out;
  const limit = Math.min(antCount, Math.floor(antsBuf.length / antStride));
  for (let i = 0, o = 0; i < limit; i++, o += antStride) {
    if (Math.round(antsBuf[o + 3]) === 2) {
      const col = Math.round(antsBuf[o + 4]);
      if (col === 0) out[0]++;
      else if (col === 1) out[1]++;
    }
  }
  return out;
}

export function readColonyNest(stats, antsAtHome) {
  const alive = stats ? Math.max(0, Math.round(stats[1] || 0)) : 0;
  const eggs = stats ? Math.max(0, Math.round(stats[2] || 0)) : 0;
  const larvae = stats ? Math.max(0, Math.round(stats[3] || 0)) : 0;
  const pupae = stats ? Math.max(0, Math.round(stats[4] || 0)) : 0;
  const rawStored = stats ? Math.max(0, stats[5] || 0) : 0;
  const stored = Math.round(rawStored);
  const atHome = Math.max(0, Math.round(antsAtHome || 0));
  // Matches core/step.blood & docs/contract.md: queen lays while store >= 10 and an adult lives.
  const queen = alive === 0 ? "absent" : rawStored >= 10 ? "laying" : "resting";
  return { alive, eggs, larvae, pupae, stored, atHome, queen };
}

export function planChamberMarks(count, cap = MAX_MARKS) {
  const total = Math.max(0, Math.round(count || 0));
  const shown = Math.min(total, cap);
  return { total, shown, overflow: total > cap };
}

export function planNest(colony, cap = MAX_MARKS) {
  return {
    queen: colony.queen,
    atHome: planChamberMarks(colony.atHome, cap),
    food: planChamberMarks(colony.stored, cap),
    eggs: planChamberMarks(colony.eggs, cap),
    larvae: planChamberMarks(colony.larvae, cap),
    pupae: planChamberMarks(colony.pupae, cap),
  };
}

function plural(n, one, many) {
  return n === 1 ? one : many;
}

export function formatNestSummary(label, colony) {
  if (colony.alive === 0 && colony.eggs + colony.larvae + colony.pupae === 0) {
    return `${label} nest: empty (no adults or brood); ${colony.stored} stored food, 0 eggs, 0 larvae, 0 pupae, 0 ants at home.`;
  }
  const queenText =
    colony.queen === "laying"
      ? "queen laying"
      : colony.queen === "resting"
        ? "queen resting (low food)"
        : "no living adults";
  return (
    `${label} nest: ${queenText}; ` +
    `${colony.stored} stored food, ` +
    `${colony.eggs} ${plural(colony.eggs, "egg", "eggs")}, ` +
    `${colony.larvae} ${plural(colony.larvae, "larva", "larvae")}, ` +
    `${colony.pupae} ${plural(colony.pupae, "pupa", "pupae")}, ` +
    `${colony.atHome} ${plural(colony.atHome, "ant", "ants")} at home.`
  );
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function boxPx(box, w, h) {
  return { x: box.x * w, y: box.y * h, w: box.w * w, h: box.h * h };
}

function drawTunnel(ctx, x1, y1, x2, y2, width, fill, edge) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = edge;
  ctx.lineWidth = width + 2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.strokeStyle = fill;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function drawBackdrop(ctx, w, h, colonyIndex, isDark) {
  const pal = isDark ? PALETTES.dark : PALETTES.light;
  const colColor = colonyIndex === 1 ? pal.colB : pal.colA;
  const surfY = Math.round(h * 0.11);

  // Surface strip and earth layers
  ctx.fillStyle = pal.surface;
  ctx.fillRect(0, 0, w, surfY);
  ctx.fillStyle = pal.topsoil;
  ctx.fillRect(0, surfY, w, h * 0.34);
  ctx.fillStyle = pal.subsoil;
  ctx.fillRect(0, surfY + h * 0.34, w, h - surfY - h * 0.34);

  // Ground horizon and mound (solid ring for A, dashed for B, matching docs/graphics.md)
  ctx.strokeStyle = pal.earthLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, surfY + 0.5);
  ctx.lineTo(w, surfY + 0.5);
  ctx.stroke();

  const cx = w * 0.5;
  ctx.save();
  ctx.fillStyle = pal.topsoil;
  ctx.beginPath();
  ctx.moveTo(cx - 22, surfY + 1);
  ctx.quadraticCurveTo(cx, surfY - 12, cx + 22, surfY + 1);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = colColor;
  ctx.lineWidth = 1.5;
  if (colonyIndex === 1) ctx.setLineDash([3, 2.5]);
  ctx.beginPath();
  ctx.moveTo(cx - 22, surfY + 0.5);
  ctx.quadraticCurveTo(cx, surfY - 12, cx + 22, surfY + 0.5);
  ctx.stroke();
  ctx.restore();

  const home = boxPx(CHAMBERS.atHome, w, h);
  const food = boxPx(CHAMBERS.food, w, h);
  const queen = boxPx(CHAMBERS.queen, w, h);
  const eggs = boxPx(CHAMBERS.eggs, w, h);
  const larvae = boxPx(CHAMBERS.larvae, w, h);
  const pupae = boxPx(CHAMBERS.pupae, w, h);

  // Connecting tunnels (drawn before chamber fills so joints merge cleanly)
  const tw = Math.max(5, Math.min(8, w * 0.024));
  drawTunnel(ctx, cx, surfY - 2, cx, home.y + 4, tw, pal.chamber, pal.chamberEdge);
  drawTunnel(ctx, food.x + food.w * 0.65, home.y + home.h - 2, food.x + food.w * 0.65, food.y + 4, tw, pal.chamber, pal.chamberEdge);
  drawTunnel(ctx, queen.x + queen.w * 0.35, home.y + home.h - 2, queen.x + queen.w * 0.35, queen.y + 4, tw, pal.chamber, pal.chamberEdge);
  drawTunnel(ctx, food.x + food.w - 2, food.y + food.h * 0.5, queen.x + 2, queen.y + queen.h * 0.5, tw * 0.85, pal.chamber, pal.chamberEdge);
  drawTunnel(ctx, eggs.x + eggs.w * 0.5, food.y + food.h - 2, eggs.x + eggs.w * 0.5, eggs.y + 4, tw * 0.85, pal.chamber, pal.chamberEdge);
  drawTunnel(ctx, pupae.x + pupae.w * 0.5, queen.y + queen.h - 2, pupae.x + pupae.w * 0.5, pupae.y + 4, tw * 0.85, pal.chamber, pal.chamberEdge);
  drawTunnel(ctx, eggs.x + eggs.w - 2, eggs.y + eggs.h * 0.5, larvae.x + 2, larvae.y + larvae.h * 0.5, tw * 0.85, pal.chamber, pal.chamberEdge);
  drawTunnel(ctx, larvae.x + larvae.w - 2, larvae.y + larvae.h * 0.5, pupae.x + 2, pupae.y + pupae.h * 0.5, tw * 0.85, pal.chamber, pal.chamberEdge);

  // Excavated chamber interiors
  const chambers = [
    [home, "At home"],
    [food, "Food"],
    [queen, "Queen"],
    [eggs, "Eggs"],
    [larvae, "Larvae"],
    [pupae, "Pupae"],
  ];
  ctx.lineWidth = 1;
  for (const [b] of chambers) {
    roundedRectPath(ctx, b.x, b.y, b.w, b.h, 7);
    ctx.fillStyle = pal.chamber;
    ctx.fill();
    ctx.strokeStyle = pal.chamberEdge;
    ctx.stroke();
  }

  // Re-open tunnel mouths inside the chamber border so paths flow continuously
  ctx.fillStyle = pal.chamber;
  ctx.fillRect(cx - tw / 2, home.y - 1.5, tw, 3.5);
  ctx.fillRect(food.x + food.w * 0.65 - tw / 2, home.y + home.h - 1.5, tw, 3.5);
  ctx.fillRect(food.x + food.w * 0.65 - tw / 2, food.y - 1.5, tw, 3.5);
  ctx.fillRect(queen.x + queen.w * 0.35 - tw / 2, home.y + home.h - 1.5, tw, 3.5);
  ctx.fillRect(queen.x + queen.w * 0.35 - tw / 2, queen.y - 1.5, tw, 3.5);

  // Static chamber micro-labels
  ctx.fillStyle = pal.label;
  ctx.font = '600 9.5px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  for (const [b, title] of chambers) {
    ctx.fillText(title, b.x + 5, b.y + 3);
  }
}

const TAU = Math.PI * 2;

function addEllipse(ctx, cx, cy, rx, ry, rot) {
  ctx.moveTo(cx + rx * Math.cos(rot), cy + rx * Math.sin(rot));
  ctx.ellipse(cx, cy, rx, ry, rot, 0, TAU);
}

function drawRestingAntsBatch(ctx, box, shown, topPad, color, ovalColor, isColonyB) {
  if (shown <= 0) return;
  const innerY = box.y + topPad;
  const innerH = Math.max(4, box.h - topPad - 3);
  const innerX = box.x + 5;
  const innerW = Math.max(8, box.w - 10);

  // Batch all ant bodies into one fill
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < shown; i++) {
    const slot = SLOTS.atHome[i];
    const x = innerX + slot.x * innerW;
    const y = innerY + slot.y * innerH;
    const a = slot.angle;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    addEllipse(ctx, x - 2.4 * ca, y - 2.4 * sa, 2.1, 1.3, a);
    addEllipse(ctx, x + 0.3 * ca, y + 0.3 * sa, 1.25, 0.85, a);
    addEllipse(ctx, x + 2.3 * ca, y + 2.3 * sa, 1.0, 0.95, a);
  }
  ctx.fill();

  // Colony B distinguishing oval on abdomen (docs/graphics.md)
  if (isColonyB) {
    ctx.fillStyle = ovalColor;
    ctx.beginPath();
    for (let i = 0; i < shown; i++) {
      const slot = SLOTS.atHome[i];
      const x = innerX + slot.x * innerW;
      const y = innerY + slot.y * innerH;
      const a = slot.angle;
      addEllipse(ctx, x - 2.5 * Math.cos(a), y - 2.5 * Math.sin(a), 1.0, 0.5, a);
    }
    ctx.fill();
  }

  // Batch all folded legs into one stroke
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  for (let i = 0; i < shown; i++) {
    const slot = SLOTS.atHome[i];
    const x = innerX + slot.x * innerW;
    const y = innerY + slot.y * innerH;
    const a = slot.angle;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    ctx.moveTo(x - 0.5 * ca - 0.7 * sa, y - 0.5 * sa + 0.7 * ca);
    ctx.lineTo(x - 1.3 * ca - 2.0 * sa, y - 1.3 * sa + 2.0 * ca);
    ctx.moveTo(x + 0.4 * ca - 0.7 * sa, y + 0.4 * sa + 0.7 * ca);
    ctx.lineTo(x + 0.5 * ca - 2.0 * sa, y + 0.5 * sa + 2.0 * ca);
    ctx.moveTo(x + 1.2 * ca - 0.6 * sa, y + 1.2 * sa + 0.6 * ca);
    ctx.lineTo(x + 2.0 * ca - 1.9 * sa, y + 2.0 * sa + 1.9 * ca);
  }
  ctx.stroke();
}

function drawQueen(ctx, box, colonyIndex, queenState, pal, reducedMotion, timeSec) {
  const cx = box.x + box.w * 0.5;
  const cy = box.y + box.h * 0.63;

  if (queenState === "absent") {
    ctx.fillStyle = pal.label;
    ctx.font = '10px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("no adults", cx, cy);
    return;
  }

  const colColor = colonyIndex === 1 ? pal.colB : pal.colA;
  const scale = Math.min(1.15, Math.max(0.75, box.w / 112));
  const pulse = queenState === "laying" && !reducedMotion ? 1 + 0.055 * Math.sin(timeSec * 2.4) : 1;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Legs
  ctx.strokeStyle = colColor;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-2, 2);
  ctx.lineTo(-6, 7);
  ctx.lineTo(-10, 8.5);
  ctx.moveTo(2, 2);
  ctx.lineTo(2, 7.5);
  ctx.lineTo(0, 9);
  ctx.moveTo(6, 1.5);
  ctx.lineTo(10, 6.5);
  ctx.lineTo(13, 8);
  // Antennae
  ctx.moveTo(13.5, -2.5);
  ctx.lineTo(17, -6);
  ctx.lineTo(20, -4.5);
  ctx.stroke();

  // Large queen abdomen (gaster) with slow laying pulse
  ctx.fillStyle = colColor;
  ctx.beginPath();
  ctx.ellipse(-9, 0.2, 8.2 * pulse, 4.9 * pulse, -0.08, 0, Math.PI * 2);
  ctx.fill();

  // Colony B oval mark on abdomen (docs/graphics.md)
  if (colonyIndex === 1) {
    ctx.fillStyle = pal.ovalB;
    ctx.beginPath();
    ctx.ellipse(-9.4, 0, 3.8 * pulse, 1.9 * pulse, -0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  // Waist, arched thorax, head
  ctx.fillStyle = colColor;
  ctx.beginPath();
  ctx.ellipse(-0.4, 0.6, 1.6, 1.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(4.2, -0.4, 4.4, 3.0, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(11.4, -0.8, 3.1, 2.6, 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (queenState === "resting") {
    ctx.fillStyle = pal.label;
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillText("low food", box.x + box.w - 5, box.y + 3);
  }
}

function drawFoodBatch(ctx, box, shown, topPad, pal) {
  if (shown <= 0) return;
  const innerY = box.y + topPad;
  const innerH = Math.max(4, box.h - topPad - 3);
  const innerX = box.x + 4;
  const innerW = Math.max(8, box.w - 8);
  ctx.fillStyle = pal.foodFill;
  ctx.strokeStyle = pal.foodEdge;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let i = 0; i < shown; i++) {
    const slot = SLOTS.food[i];
    addEllipse(ctx, innerX + slot.x * innerW, innerY + slot.y * innerH, 2.6, 1.7, slot.angle);
  }
  ctx.fill();
  ctx.stroke();
}

function drawEggsBatch(ctx, box, shown, topPad, pal) {
  if (shown <= 0) return;
  const innerY = box.y + topPad;
  const innerH = Math.max(4, box.h - topPad - 3);
  const innerX = box.x + 4;
  const innerW = Math.max(8, box.w - 8);
  ctx.fillStyle = pal.eggFill;
  ctx.strokeStyle = pal.eggEdge;
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  for (let i = 0; i < shown; i++) {
    const slot = SLOTS.eggs[i];
    addEllipse(ctx, innerX + slot.x * innerW, innerY + slot.y * innerH, 1.9, 1.15, slot.angle);
  }
  ctx.fill();
  ctx.stroke();
}

function drawLarvaeBatch(ctx, box, shown, topPad, pal) {
  if (shown <= 0) return;
  const innerY = box.y + topPad;
  const innerH = Math.max(4, box.h - topPad - 3);
  const innerX = box.x + 4;
  const innerW = Math.max(8, box.w - 8);
  const r = 1.85;
  const a0 = Math.PI * 1.05;
  const a1 = Math.PI * 2.05;
  const dx = r * Math.cos(a0);
  const dy = r * Math.sin(a0);
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i < shown; i++) {
    const slot = SLOTS.larvae[i];
    const x = innerX + slot.x * innerW;
    const y = innerY + slot.y * innerH + 0.4;
    ctx.moveTo(x + dx, y + dy);
    ctx.arc(x, y, r, a0, a1);
  }
  ctx.strokeStyle = pal.larvaEdge;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.strokeStyle = pal.larvaFill;
  ctx.lineWidth = 1.35;
  ctx.stroke();
}

function drawPupaeBatch(ctx, box, shown, topPad, pal) {
  if (shown <= 0) return;
  const innerY = box.y + topPad;
  const innerH = Math.max(4, box.h - topPad - 3);
  const innerX = box.x + 4;
  const innerW = Math.max(8, box.w - 8);
  ctx.fillStyle = pal.pupaFill;
  ctx.strokeStyle = pal.pupaEdge;
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  for (let i = 0; i < shown; i++) {
    const slot = SLOTS.pupae[i];
    addEllipse(ctx, innerX + slot.x * innerW, innerY + slot.y * innerH, 2.35, 1.3, slot.angle);
  }
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = pal.pupaEnd;
  ctx.beginPath();
  for (let i = 0; i < shown; i++) {
    const slot = SLOTS.pupae[i];
    const x = innerX + slot.x * innerW + 1.1 * Math.cos(slot.angle);
    const y = innerY + slot.y * innerH + 1.1 * Math.sin(slot.angle);
    ctx.moveTo(x + 0.55, y);
    ctx.arc(x, y, 0.55, 0, TAU);
  }
  ctx.fill();
}

function drawChamberCount(ctx, box, markPlan, accentColor, pal) {
  const text = String(markPlan.total);
  ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  if (!markPlan.overflow) {
    ctx.fillStyle = pal.label;
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillText(text, box.x + box.w - 4, box.y + 3);
    return;
  }
  // Above 40: a crisp numeric badge takes over so the exact engine count is unmistakable.
  const padX = 3.5;
  const metrics = ctx.measureText(text);
  const bw = Math.max(16, Math.ceil((metrics?.width ?? text.length * 5.5) + padX * 2));
  const bh = 12;
  const bx = box.x + box.w - bw - 2.5;
  const by = box.y + 2;

  roundedRectPath(ctx, bx, by, bw, bh, 3);
  ctx.fillStyle = pal.badgeBg;
  ctx.fill();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = pal.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, bx + bw / 2, by + bh / 2 + 0.5);
}

/**
 * Draw one colony's nest cutaway onto `ctx` at logical size `w x h`.
 * Returns the mark plan used, so tests can verify drawn counts directly.
 */
export function drawNestCrossSection(ctx, w, h, colonyIndex, colony, isDark, options = {}) {
  const pal = isDark ? PALETTES.dark : PALETTES.light;
  const colColor = colonyIndex === 1 ? pal.colB : pal.colA;
  const reducedMotion = Boolean(options.reducedMotion);
  const timeSec = Number(options.timeSec) || 0;
  const plan = planNest(colony);

  if (options.backdrop) {
    ctx.drawImage(options.backdrop, 0, 0, w, h);
  } else {
    drawBackdrop(ctx, w, h, colonyIndex, isDark);
  }

  const topPad = 16;

  // 1. Ants at home (up to 40 resting ant marks)
  const homeBox = boxPx(CHAMBERS.atHome, w, h);
  drawRestingAntsBatch(ctx, homeBox, plan.atHome.shown, topPad, colColor, pal.ovalB, colonyIndex === 1);
  drawChamberCount(ctx, homeBox, plan.atHome, colColor, pal);

  // 2. Food store (up to 40 golden grains)
  const foodBox = boxPx(CHAMBERS.food, w, h);
  drawFoodBatch(ctx, foodBox, plan.food.shown, topPad, pal);
  drawChamberCount(ctx, foodBox, plan.food, pal.foodEdge, pal);

  // 3. Queen chamber
  const queenBox = boxPx(CHAMBERS.queen, w, h);
  drawQueen(ctx, queenBox, colonyIndex, plan.queen, pal, reducedMotion, timeSec);

  // 4. Brood nursery: eggs, larvae, pupae (each up to 40 marks)
  const eggsBox = boxPx(CHAMBERS.eggs, w, h);
  drawEggsBatch(ctx, eggsBox, plan.eggs.shown, topPad, pal);
  drawChamberCount(ctx, eggsBox, plan.eggs, colColor, pal);

  const larvaeBox = boxPx(CHAMBERS.larvae, w, h);
  drawLarvaeBatch(ctx, larvaeBox, plan.larvae.shown, topPad, pal);
  drawChamberCount(ctx, larvaeBox, plan.larvae, colColor, pal);

  const pupaeBox = boxPx(CHAMBERS.pupae, w, h);
  drawPupaeBatch(ctx, pupaeBox, plan.pupae.shown, topPad, pal);
  drawChamberCount(ctx, pupaeBox, plan.pupae, colColor, pal);

  return plan;
}

function makeBackdropCache(doc, colonyIndex) {
  let canvas = null;
  let key = "";
  return {
    get(w, h, dpr, isDark) {
      const nextKey = `${w}x${h}@${dpr}:${isDark ? 1 : 0}`;
      if (canvas && key === nextKey) return canvas;
      if (!canvas) canvas = doc.createElement("canvas");
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      canvas.width = pw;
      canvas.height = ph;
      const bctx = canvas.getContext("2d");
      if (!bctx) return null;
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawBackdrop(bctx, w, h, colonyIndex, isDark);
      key = nextKey;
      return canvas;
    },
  };
}

function buildColonyCard(doc, colonyIndex, label) {
  const card = doc.createElement("figure");
  card.className = `nest-card ${colonyIndex === 0 ? "col-a" : "col-b"}`;

  const head = doc.createElement("figcaption");
  head.className = "nest-card-head";
  const name = doc.createElement("span");
  name.className = "colony-name";
  const swatch = doc.createElement("span");
  swatch.className = `swatch ${colonyIndex === 0 ? "a" : "b"}`;
  name.append(swatch, doc.createTextNode(label));
  head.append(name);

  const canvas = doc.createElement("canvas");
  canvas.className = "nest-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", `${label} nest illustration`);

  const summary = doc.createElement("p");
  summary.className = "nest-summary";
  summary.textContent = `${label} nest: loading…`;

  card.append(head, canvas, summary);
  return {
    colonyIndex,
    label,
    card,
    canvas,
    summary,
    backdropCache: makeBackdropCache(doc, colonyIndex),
    lastSummary: "",
    lastStateKey: "",
    cachedW: 0,
    cachedH: 0,
  };
}

/**
 * Mount the nest cutaway panel, wire open/close controls and safe storage,
 * and return an updater throttled to REDRAW_INTERVAL_MS.
 */
export function createNestView({ panel, toggleBtn, stageCol, storage, onToggle } = {}) {
  if (!panel) {
    return {
      isOpen: () => false,
      setOpen: () => {},
      toggle: () => {},
      invalidate: () => {},
      update: () => false,
      getPerf: () => ({ avgFrameMs: 0, avgDrawMs: 0, frames: 0, draws: 0 }),
    };
  }

  const doc = panel.ownerDocument;
  const store = storage === undefined ? getBrowserStorage() : storage;

  // Build panel structure using textContent only (no innerHTML).
  panel.textContent = "";
  const header = doc.createElement("div");
  header.className = "nest-head";
  const heading = doc.createElement("h2");
  heading.className = "nest-title";
  heading.textContent = "Inside the nest";
  const closeBtn = doc.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "nest-close";
  closeBtn.textContent = "Close";
  closeBtn.setAttribute("aria-label", "Close nest view");
  header.append(heading, closeBtn);

  const note = doc.createElement("p");
  note.className = "nest-note";
  note.textContent = ILLUSTRATION_NOTE;

  const grid = doc.createElement("div");
  grid.className = "nest-grid";

  const cards = [buildColonyCard(doc, 0, "Colony A"), buildColonyCard(doc, 1, "Colony B")];
  grid.append(cards[0].card, cards[1].card);
  panel.append(header, note, grid);

  let open = readSavedOpen(store, true);
  let lastDrawMs = -Infinity;
  let dirty = true;
  let sizeDirty = true;
  let lastHasColony1 = null;
  const homeCounts = [0, 0];

  // Lightweight rolling performance tracking (per-frame average includes skipped 0 ms frames)
  const frameSamples = [];
  const drawSamples = [];
  const SAMPLE_LIMIT = 180;
  let totalDraws = 0;
  let totalFrames = 0;

  function recordFrame(ms, drew) {
    totalFrames++;
    frameSamples.push(ms);
    if (frameSamples.length > SAMPLE_LIMIT) frameSamples.shift();
    if (drew) {
      totalDraws++;
      drawSamples.push(ms);
      if (drawSamples.length > SAMPLE_LIMIT) drawSamples.shift();
    }
  }

  function syncOpenUI() {
    panel.hidden = !open;
    if (stageCol) stageCol.classList.toggle("has-nest", open);
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", String(open));
      toggleBtn.setAttribute("aria-pressed", String(open));
    }
  }

  function setOpen(next, persist = true) {
    const val = Boolean(next);
    if (val === open) return;
    open = val;
    if (persist) writeSavedOpen(store, open);
    syncOpenUI();
    if (open) {
      dirty = true;
      sizeDirty = true;
    }
    if (typeof onToggle === "function") onToggle(open);
  }

  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => setOpen(!open, true));
  }
  closeBtn.addEventListener("click", () => {
    setOpen(false, true);
    if (toggleBtn && typeof toggleBtn.focus === "function") toggleBtn.focus();
  });
  panel.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      setOpen(false, true);
      if (toggleBtn && typeof toggleBtn.focus === "function") toggleBtn.focus();
    }
  });

  syncOpenUI();

  function drawCard(cardObj, colony, isDark, reducedMotion, timeSec, force) {
    // Measure before mutating textContent so we never trigger a forced layout reflow.
    if (sizeDirty || !cardObj.cachedW || !cardObj.cachedH) {
      const rect = cardObj.canvas.getBoundingClientRect();
      cardObj.cachedW = Math.max(200, Math.round(rect.width || 264));
      cardObj.cachedH = Math.max(150, Math.round(rect.height || 172));
    }
    const w = cardObj.cachedW;
    const h = cardObj.cachedH;

    const text = formatNestSummary(cardObj.label, colony);
    if (text !== cardObj.lastSummary) {
      cardObj.lastSummary = text;
      cardObj.summary.textContent = text;
      cardObj.canvas.setAttribute("aria-label", text);
    }

    const dpr = Math.min((typeof window !== "undefined" && window.devicePixelRatio) || 1, 2);

    const stateKey = `${w}x${h}@${dpr}:${isDark ? 1 : 0}:${colony.alive}:${colony.stored}:${colony.eggs}:${colony.larvae}:${colony.pupae}:${colony.atHome}:${colony.queen}`;
    const animated = !reducedMotion && colony.queen === "laying";
    if (!force && !animated && stateKey === cardObj.lastStateKey) return false;
    cardObj.lastStateKey = stateKey;

    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (cardObj.canvas.width !== pw || cardObj.canvas.height !== ph) {
      cardObj.canvas.width = pw;
      cardObj.canvas.height = ph;
    }
    const ctx = cardObj.canvas.getContext("2d");
    if (!ctx) return false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const backdrop = cardObj.backdropCache.get(w, h, dpr, isDark);
    drawNestCrossSection(ctx, w, h, cardObj.colonyIndex, colony, isDark, {
      backdrop,
      reducedMotion,
      timeSec,
    });
    return true;
  }

  return {
    isOpen: () => open,
    setOpen,
    toggle: () => setOpen(!open, true),
    invalidate: () => {
      dirty = true;
      sizeDirty = true;
    },
    update({ now, stats0, stats1, antsBuf, antCount, hasColony1, isDark, reducedMotion, timeSec, force = false }) {
      if (!open) {
        recordFrame(0, false);
        return false;
      }
      const mustDraw = force || dirty;
      if (!mustDraw && now - lastDrawMs < REDRAW_INTERVAL_MS) {
        recordFrame(0, false);
        return false;
      }

      const t0 = typeof performance !== "undefined" ? performance.now() : 0;
      lastDrawMs = now;
      dirty = false;

      if (hasColony1 !== lastHasColony1) {
        lastHasColony1 = hasColony1;
        cards[1].card.hidden = !hasColony1;
        grid.classList.toggle("is-single", !hasColony1);
        sizeDirty = true;
      }

      countAntsAtHome(antsBuf, antCount, ANT_STRIDE, homeCounts);
      const colA = readColonyNest(stats0, homeCounts[0]);
      let drew = drawCard(cards[0], colA, isDark, reducedMotion, timeSec, mustDraw);
      if (hasColony1) {
        const colB = readColonyNest(stats1, homeCounts[1]);
        drew = drawCard(cards[1], colB, isDark, reducedMotion, timeSec, mustDraw) || drew;
      }
      sizeDirty = false;

      const elapsed = typeof performance !== "undefined" ? performance.now() - t0 : 0;
      recordFrame(elapsed, drew);
      return drew;
    },
    getPerf() {
      const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
      return {
        avgFrameMs: Number(avg(frameSamples).toFixed(4)),
        avgDrawMs: Number(avg(drawSamples).toFixed(4)),
        frames: totalFrames,
        draws: totalDraws,
      };
    },
  };
}
