// Side-view cutaway illustration of each colony's nest beside the field.
// Draws a diagram from numbers the engine already counts (stored food, eggs, larvae,
// pupae and ants at home). The engine models each nest as one point with no tunnels.

import { ANT_STRIDE } from "./engine.js";
import { setupCanvas } from "./charts.js";

export const MAX_MARKS = 40;
export const REDRAW_INTERVAL_MS = 250; // at most 4 redraws per second
export const STORAGE_KEY = "ai-ant:nest-view-open";
export const ILLUSTRATION_NOTE =
  "Illustration from engine counts — the engine models each nest as one point, with no tunnels. Up to 40 marks shown per chamber.";

const TAU = Math.PI * 2;
const TOP_PAD = 16;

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

// Precompute 40 deterministic normalized slots per chamber (no Math.random).
function gridSlots(cols, rows, angleScale = 0) {
  const slots = [];
  for (let i = 0; i < MAX_MARKS; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const stagger = r % 2 === 1 ? 0.22 / cols : -0.12 / cols;
    const x = Math.min(0.94, Math.max(0.06, (c + 0.5) / cols + stagger));
    const y = Math.min(0.92, Math.max(0.1, (r + 0.5) / rows + Math.sin(i * 2.13) * 0.035));
    slots.push({ x, y, angle: angleScale ? Math.sin(i * 1.67) * angleScale : 0 });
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
      const x = left + (c / (n - 1)) * rowWidth;
      slots.push({ x, y: y + Math.cos(idx * 2.3) * 0.025, angle: Math.sin(idx * 1.9) * 0.45 });
      idx++;
    }
  }
  return slots;
}

export const SLOTS = {
  atHome: gridSlots(10, 4, 0.28),
  food: pileSlots(),
  eggs: gridSlots(8, 5, 0.35),
  larvae: gridSlots(8, 5),
  pupae: gridSlots(8, 5, 0.2),
};

export function readSavedOpen(storage) {
  try {
    const v = storage?.getItem(STORAGE_KEY);
    if (v === "0") return false;
    if (v === "1") return true;
  } catch {}
  return true;
}

export function writeSavedOpen(storage, open) {
  try {
    storage?.setItem(STORAGE_KEY, open ? "1" : "0");
  } catch {}
}

export function countAntsAtHome(antsBuf, antCount, out = [0, 0]) {
  out[0] = 0;
  out[1] = 0;
  if (!antsBuf || !antCount) return out;
  const limit = Math.min(antCount, Math.floor(antsBuf.length / ANT_STRIDE));
  for (let i = 0, o = 0; i < limit; i++, o += ANT_STRIDE) {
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
  // Matches the colony card's Math.round(stats[5]) rounding for stored food.
  const stored = stats ? Math.max(0, Math.round(stats[5] || 0)) : 0;
  const atHome = Math.max(0, Math.round(antsAtHome || 0));
  return { alive, eggs, larvae, pupae, stored, atHome, queen: alive > 0 };
}

export function planChamberMarks(count) {
  const total = Math.max(0, Math.round(count || 0));
  return { total, shown: Math.min(total, MAX_MARKS), overflow: total > MAX_MARKS };
}

function plural(n, one, many) {
  return n === 1 ? one : many;
}

export function formatNestSummary(label, colony) {
  const counts =
    `${colony.stored} stored food, ` +
    `${colony.eggs} ${plural(colony.eggs, "egg", "eggs")}, ` +
    `${colony.larvae} ${plural(colony.larvae, "larva", "larvae")}, ` +
    `${colony.pupae} ${plural(colony.pupae, "pupa", "pupae")}, ` +
    `${colony.atHome} ${plural(colony.atHome, "ant", "ants")} at home.`;
  if (colony.alive === 0) {
    const prefix = colony.eggs + colony.larvae + colony.pupae === 0 ? "empty (no adults or brood)" : "no living adults";
    return `${label} nest: ${prefix}; ${counts}`;
  }
  return `${label} nest: ${counts}`;
}

function boxPx(box, w, h) {
  return { x: box.x * w, y: box.y * h, w: box.w * w, h: box.h * h };
}

function innerBox(box, padX = 4) {
  return { x: box.x + padX, y: box.y + TOP_PAD, w: Math.max(8, box.w - padX * 2), h: Math.max(4, box.h - TOP_PAD - 3) };
}

function drawBackdrop(ctx, w, h, colonyIndex, isDark) {
  const pal = isDark ? PALETTES.dark : PALETTES.light;
  const colColor = colonyIndex === 1 ? pal.colB : pal.colA;
  const surfY = Math.round(h * 0.11);

  ctx.fillStyle = pal.surface;
  ctx.fillRect(0, 0, w, surfY);
  ctx.fillStyle = pal.topsoil;
  ctx.fillRect(0, surfY, w, h * 0.34);
  ctx.fillStyle = pal.subsoil;
  ctx.fillRect(0, surfY + h * 0.34, w, h - surfY - h * 0.34);

  // Ground horizon and mound (solid for Colony A, dashed for Colony B)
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

  const tw = Math.max(5, Math.min(8, w * 0.024));
  const tunnels = [
    [cx, surfY - 2, cx, home.y + 4, tw],
    [food.x + food.w * 0.65, home.y + home.h - 2, food.x + food.w * 0.65, food.y + 4, tw],
    [queen.x + queen.w * 0.35, home.y + home.h - 2, queen.x + queen.w * 0.35, queen.y + 4, tw],
    [food.x + food.w - 2, food.y + food.h * 0.5, queen.x + 2, queen.y + queen.h * 0.5, tw * 0.85],
    [eggs.x + eggs.w * 0.5, food.y + food.h - 2, eggs.x + eggs.w * 0.5, eggs.y + 4, tw * 0.85],
    [pupae.x + pupae.w * 0.5, queen.y + queen.h - 2, pupae.x + pupae.w * 0.5, pupae.y + 4, tw * 0.85],
    [eggs.x + eggs.w - 2, eggs.y + eggs.h * 0.5, larvae.x + 2, larvae.y + larvae.h * 0.5, tw * 0.85],
    [larvae.x + larvae.w - 2, larvae.y + larvae.h * 0.5, pupae.x + 2, pupae.y + pupae.h * 0.5, tw * 0.85],
  ];
  ctx.save();
  ctx.lineCap = "round";
  for (const [color, extra] of [[pal.chamberEdge, 2], [pal.chamber, 0]]) {
    ctx.strokeStyle = color;
    for (const [x1, y1, x2, y2, w0] of tunnels) {
      ctx.lineWidth = w0 + extra;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }
  ctx.restore();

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
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 7);
    ctx.fillStyle = pal.chamber;
    ctx.fill();
    ctx.strokeStyle = pal.chamberEdge;
    ctx.stroke();
  }

  // Re-open tunnel mouths inside the chamber borders
  ctx.fillStyle = pal.chamber;
  ctx.fillRect(cx - tw / 2, home.y - 1.5, tw, 3.5);
  ctx.fillRect(food.x + food.w * 0.65 - tw / 2, home.y + home.h - 1.5, tw, 3.5);
  ctx.fillRect(food.x + food.w * 0.65 - tw / 2, food.y - 1.5, tw, 3.5);
  ctx.fillRect(queen.x + queen.w * 0.35 - tw / 2, home.y + home.h - 1.5, tw, 3.5);
  ctx.fillRect(queen.x + queen.w * 0.35 - tw / 2, queen.y - 1.5, tw, 3.5);

  ctx.fillStyle = pal.label;
  ctx.font = '600 9.5px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  for (const [b, title] of chambers) {
    ctx.fillText(title, b.x + 5, b.y + 3);
  }
}

function addEllipse(ctx, cx, cy, rx, ry, rot) {
  ctx.moveTo(cx + rx * Math.cos(rot), cy + rx * Math.sin(rot));
  ctx.ellipse(cx, cy, rx, ry, rot, 0, TAU);
}

function drawRestingAnts(ctx, box, shown, color, ovalColor, isColonyB) {
  if (shown <= 0) return;
  const inn = innerBox(box, 5);

  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < shown; i++) {
    const s = SLOTS.atHome[i];
    const x = inn.x + s.x * inn.w;
    const y = inn.y + s.y * inn.h;
    const ca = Math.cos(s.angle);
    const sa = Math.sin(s.angle);
    addEllipse(ctx, x - 2.4 * ca, y - 2.4 * sa, 2.1, 1.3, s.angle);
    addEllipse(ctx, x + 0.3 * ca, y + 0.3 * sa, 1.25, 0.85, s.angle);
    addEllipse(ctx, x + 2.3 * ca, y + 2.3 * sa, 1.0, 0.95, s.angle);
  }
  ctx.fill();

  if (isColonyB) {
    ctx.fillStyle = ovalColor;
    ctx.beginPath();
    for (let i = 0; i < shown; i++) {
      const s = SLOTS.atHome[i];
      addEllipse(ctx, inn.x + s.x * inn.w - 2.5 * Math.cos(s.angle), inn.y + s.y * inn.h - 2.5 * Math.sin(s.angle), 1.0, 0.5, s.angle);
    }
    ctx.fill();
  }

  ctx.strokeStyle = color;
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  for (let i = 0; i < shown; i++) {
    const s = SLOTS.atHome[i];
    const x = inn.x + s.x * inn.w;
    const y = inn.y + s.y * inn.h;
    const ca = Math.cos(s.angle);
    const sa = Math.sin(s.angle);
    ctx.moveTo(x - 0.5 * ca - 0.7 * sa, y - 0.5 * sa + 0.7 * ca);
    ctx.lineTo(x - 1.3 * ca - 2.0 * sa, y - 1.3 * sa + 2.0 * ca);
    ctx.moveTo(x + 0.4 * ca - 0.7 * sa, y + 0.4 * sa + 0.7 * ca);
    ctx.lineTo(x + 0.5 * ca - 2.0 * sa, y + 0.5 * sa + 2.0 * ca);
    ctx.moveTo(x + 1.2 * ca - 0.6 * sa, y + 1.2 * sa + 0.6 * ca);
    ctx.lineTo(x + 2.0 * ca - 1.9 * sa, y + 2.0 * sa + 1.9 * ca);
  }
  ctx.stroke();
}

function drawQueen(ctx, box, colonyIndex, hasQueen, pal) {
  const cx = box.x + box.w * 0.5;
  const cy = box.y + box.h * 0.63;
  if (!hasQueen) {
    ctx.fillStyle = pal.label;
    ctx.font = '10px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("no adults", cx, cy);
    return;
  }

  const colColor = colonyIndex === 1 ? pal.colB : pal.colA;
  const scale = Math.min(1.15, Math.max(0.75, box.w / 112));
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  ctx.strokeStyle = colColor;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (const [x0, y0, x1, y1, x2, y2] of [[-2, 2, -6, 7, -10, 8.5], [2, 2, 2, 7.5, 0, 9], [6, 1.5, 10, 6.5, 13, 8], [13.5, -2.5, 17, -6, 20, -4.5]]) {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
  ctx.stroke();

  ctx.fillStyle = colColor;
  ctx.beginPath();
  addEllipse(ctx, -9, 0.2, 8.2, 4.9, -0.08);
  addEllipse(ctx, -0.4, 0.6, 1.6, 1.2, 0);
  addEllipse(ctx, 4.2, -0.4, 4.4, 3.0, -0.1);
  addEllipse(ctx, 11.4, -0.8, 3.1, 2.6, 0.15);
  ctx.fill();
  if (colonyIndex === 1) {
    ctx.fillStyle = pal.ovalB;
    ctx.beginPath();
    ctx.ellipse(-9.4, 0, 3.8, 1.9, -0.08, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawOvals(ctx, box, slots, shown, rx, ry, fill, edge, lineWidth, dotColor) {
  if (shown <= 0) return;
  const inn = innerBox(box);
  ctx.fillStyle = fill;
  ctx.strokeStyle = edge;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  for (let i = 0; i < shown; i++) {
    const s = slots[i];
    addEllipse(ctx, inn.x + s.x * inn.w, inn.y + s.y * inn.h, rx, ry, s.angle);
  }
  ctx.fill();
  ctx.stroke();
  if (dotColor) {
    ctx.fillStyle = dotColor;
    ctx.beginPath();
    for (let i = 0; i < shown; i++) {
      const s = slots[i];
      const x = inn.x + s.x * inn.w + 1.1 * Math.cos(s.angle);
      const y = inn.y + s.y * inn.h + 1.1 * Math.sin(s.angle);
      ctx.moveTo(x + 0.55, y);
      ctx.arc(x, y, 0.55, 0, TAU);
    }
    ctx.fill();
  }
}

function drawLarvae(ctx, box, shown, pal) {
  if (shown <= 0) return;
  const inn = innerBox(box);
  const r = 1.85;
  const a0 = Math.PI * 1.05;
  const a1 = Math.PI * 2.05;
  const dx = r * Math.cos(a0);
  const dy = r * Math.sin(a0);
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i < shown; i++) {
    const s = SLOTS.larvae[i];
    const x = inn.x + s.x * inn.w;
    const y = inn.y + s.y * inn.h + 0.4;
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
  // Above 40: show a numeric badge with the count.
  const metrics = ctx.measureText(text);
  const bw = Math.max(16, Math.ceil((metrics?.width ?? text.length * 5.5) + 7));
  const bh = 12;
  const bx = box.x + box.w - bw - 2.5;
  const by = box.y + 2;

  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 3);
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

export function drawNestCrossSection(ctx, w, h, colonyIndex, colony, isDark) {
  const pal = isDark ? PALETTES.dark : PALETTES.light;
  const colColor = colonyIndex === 1 ? pal.colB : pal.colA;
  const plan = {
    queen: colony.alive > 0,
    atHome: planChamberMarks(colony.atHome),
    food: planChamberMarks(colony.stored),
    eggs: planChamberMarks(colony.eggs),
    larvae: planChamberMarks(colony.larvae),
    pupae: planChamberMarks(colony.pupae),
  };

  drawBackdrop(ctx, w, h, colonyIndex, isDark);

  const homeBox = boxPx(CHAMBERS.atHome, w, h);
  drawRestingAnts(ctx, homeBox, plan.atHome.shown, colColor, pal.ovalB, colonyIndex === 1);
  drawChamberCount(ctx, homeBox, plan.atHome, colColor, pal);

  const foodBox = boxPx(CHAMBERS.food, w, h);
  drawOvals(ctx, foodBox, SLOTS.food, plan.food.shown, 2.6, 1.7, pal.foodFill, pal.foodEdge, 0.8);
  drawChamberCount(ctx, foodBox, plan.food, pal.foodEdge, pal);

  drawQueen(ctx, boxPx(CHAMBERS.queen, w, h), colonyIndex, plan.queen, pal);

  const eggsBox = boxPx(CHAMBERS.eggs, w, h);
  drawOvals(ctx, eggsBox, SLOTS.eggs, plan.eggs.shown, 1.9, 1.15, pal.eggFill, pal.eggEdge, 0.7);
  drawChamberCount(ctx, eggsBox, plan.eggs, colColor, pal);

  const larvaeBox = boxPx(CHAMBERS.larvae, w, h);
  drawLarvae(ctx, larvaeBox, plan.larvae.shown, pal);
  drawChamberCount(ctx, larvaeBox, plan.larvae, colColor, pal);

  const pupaeBox = boxPx(CHAMBERS.pupae, w, h);
  drawOvals(ctx, pupaeBox, SLOTS.pupae, plan.pupae.shown, 2.35, 1.3, pal.pupaFill, pal.pupaEdge, 0.7, pal.pupaEnd);
  drawChamberCount(ctx, pupaeBox, plan.pupae, colColor, pal);

  return plan;
}

function el(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function buildColonyCard(doc, colonyIndex, label) {
  const card = el(doc, "figure", `nest-card ${colonyIndex === 0 ? "col-a" : "col-b"}`);
  const head = el(doc, "figcaption", "nest-card-head");
  const name = el(doc, "span", "colony-name");
  name.append(el(doc, "span", `swatch ${colonyIndex === 0 ? "a" : "b"}`), doc.createTextNode(label));
  head.append(name);

  const canvas = el(doc, "canvas", "nest-canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", `${label} nest illustration`);

  const summary = el(doc, "p", "nest-summary", `${label} nest: loading…`);
  card.append(head, canvas, summary);
  return { colonyIndex, label, card, canvas, summary, lastSummary: "", lastStateKey: "" };
}

export function createNestView({ panel, toggleBtn, stageCol, storage, onToggle }) {
  const doc = panel.ownerDocument;
  let store = storage;
  if (store === undefined) {
    try { store = window.localStorage; } catch { store = null; }
  }

  panel.textContent = "";
  const header = el(doc, "div", "nest-head");
  const closeBtn = el(doc, "button", "nest-close", "Close");
  closeBtn.type = "button";
  closeBtn.setAttribute("aria-label", "Close nest view");
  header.append(el(doc, "h2", "nest-title", "Inside the nest"), closeBtn);

  const note = el(doc, "p", "nest-note", ILLUSTRATION_NOTE);
  const grid = el(doc, "div", "nest-grid");
  const cards = [buildColonyCard(doc, 0, "Colony A"), buildColonyCard(doc, 1, "Colony B")];
  grid.append(cards[0].card, cards[1].card);
  panel.append(header, note, grid);

  let open = readSavedOpen(store);
  let lastDrawMs = -Infinity;
  let dirty = true;
  let lastHasColony1 = null;
  const homeCounts = [0, 0];

  function syncOpenUI() {
    panel.hidden = !open;
    if (stageCol) stageCol.classList.toggle("has-nest", open);
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", String(open));
      toggleBtn.setAttribute("aria-pressed", String(open));
    }
  }

  function setOpen(next) {
    const val = Boolean(next);
    if (val === open) return;
    const focusInside = !val && doc.activeElement && panel.contains?.(doc.activeElement);
    open = val;
    writeSavedOpen(store, open);
    syncOpenUI();
    if (focusInside) toggleBtn?.focus?.();
    if (open) dirty = true;
    onToggle?.(open);
  }

  toggleBtn?.addEventListener("click", () => setOpen(!open));
  closeBtn.addEventListener("click", () => {
    setOpen(false);
    toggleBtn?.focus?.();
  });
  panel.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    ev.preventDefault();
    ev.stopPropagation();
    if (!ev.repeat) setOpen(false);
  });

  syncOpenUI();

  function drawCard(cardObj, colony, isDark, force) {
    const { ctx, w, h, dpr } = setupCanvas(cardObj.canvas);
    const text = formatNestSummary(cardObj.label, colony);
    if (text !== cardObj.lastSummary) {
      cardObj.lastSummary = text;
      cardObj.summary.textContent = text;
      cardObj.canvas.setAttribute("aria-label", text);
    }
    if (!ctx) return false;

    const stateKey = `${w}x${h}@${dpr}:${isDark ? 1 : 0}:${colony.alive}:${colony.stored}:${colony.eggs}:${colony.larvae}:${colony.pupae}:${colony.atHome}`;
    if (!force && stateKey === cardObj.lastStateKey) return false;
    cardObj.lastStateKey = stateKey;

    drawNestCrossSection(ctx, w, h, cardObj.colonyIndex, colony, isDark);
    return true;
  }

  return {
    isOpen: () => open,
    toggle: () => setOpen(!open),
    invalidate: () => { dirty = true; },
    update({ now, stats0, stats1, antsBuf, antCount, hasColony1, isDark, force = false }) {
      if (!open) return false;
      const mustDraw = force || dirty;
      if (!mustDraw && now - lastDrawMs < REDRAW_INTERVAL_MS) return false;
      lastDrawMs = now;
      dirty = false;

      if (hasColony1 !== lastHasColony1) {
        lastHasColony1 = hasColony1;
        cards[1].card.hidden = !hasColony1;
        grid.classList.toggle("is-single", !hasColony1);
      }

      countAntsAtHome(antsBuf, antCount, homeCounts);
      let drew = drawCard(cards[0], readColonyNest(stats0, homeCounts[0]), isDark, mustDraw);
      if (hasColony1) {
        drew = drawCard(cards[1], readColonyNest(stats1, homeCounts[1]), isDark, mustDraw) || drew;
      }
      return drew;
    },
  };
}
