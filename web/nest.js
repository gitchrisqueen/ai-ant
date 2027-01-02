// The frame beside the field that shows one colony's nest at a time. When the ants dig, it shows the ant
// farm (farm.js): the slab the engine holds. Without digging (the stand-in, an Arena match, an old recording)
// it shows a side-view illustration, drawn from numbers the engine counts: stored food, eggs, larvae, pupae
// and ants at home.

import { drawFarm, attachFarmControls, farmOf, measureNest, NEST_CELLS, NEST_ANTS_MAX, NEST_ANT_STRIDE, STARTER_CELLS } from "./farm.js";
import {
  createFarm3DState,
  createFarm3DRenderer,
  pickAnt3D,
  projectPoint,
  projectSurface,
  surfaceClip3D,
  unprojectToPlane,
  NOTE_3D,
  FALLBACK_NO_WEBGL,
  FALLBACK_LOST,
  FALLBACK_STANDIN,
  FALLBACK_NO_DIG,
} from "./farm3d.js";

import { isDead } from "./colony-end.js";
import { CELL_LOADS, createFoodWatch, HAS_FOOD, NO_ROOM_TEXT, ROOM_CELLS } from "./nest-food.js";
import { ANT_STRIDE, COLONY_SLOTS, STATS_LEN } from "./engine.js";
import { COLONY_COLORS } from "./founding.js";
import { createNestPicker, endedText, nestToShow } from "./nest-picker.js";
import { drawBeetle, nestTroubles } from "./fights.js";
import { usage } from "./usage.js";
import { SECOND_KIND } from "./harvest.js";
import { collectSurface, findNestPosition } from "./surface.js";

export const MAX_MARKS = 40;
export const REDRAW_INTERVAL_MS = 250; // at most 4 redraws per second
export const STORAGE_KEY = "ai-ant:nest-view-open";
// What stands under the picture is true for the picture shown.
export const STARTING_NOTE = "Ants dig from a starter shaft. The rooms are drawn from real counts. Above is the field.";
export const TUNNEL_CELLS_DUG = 20; // dug beyond the shaft before the picture speaks of tunnels
export const NOTE = "A picture drawn from the live counts. The ants do not dig in this run. Above is the field.";
export const OFFER_NOTE = "This run has no digging, so the picture is drawn from the live counts. Above is the field.";
export const FARM_NOTE = "Ants dug these tunnels from a starter shaft. "
  + "The rooms are drawn from real counts. Above is the field.";
// The same two, for a nest whose food lies in cells.
export const FOOD_STARTING_NOTE = "The shaft and first room were there at the start. "
  + "Seeds are real. Brood and Queen are drawn. Above is the field.";
export const FOOD_NOTE = "Tunnels, ants and food seeds are real. "
  + "Brood and Queen are drawn rooms showing real counts. Above is the field.";
export const GONE_NOTE = "This colony has died out. The queen in the picture is only a drawing.";
export const DIG_ON = "Restart and let the ants dig";
export const DIG_OFF = "Restart without digging";
// Said before the press, under the button.
export const DIG_HINT = "This starts the colony again from the beginning. With digging, ants walk their food into the nest, so the field changes too.";
export const SOIL_INTERVAL_MS = 250; // the soil is read at most 4 times a second
const CELLS_INTERVAL_MS = 50; // falling food and water, at most 20 times a second
export const SPOKEN_INTERVAL_MS = 4000;
const SETTLE_MS = 300; // the longest an ant takes to reach its cell and turn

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

export const SLOTS = {
  atHome: gridSlots(10, 4, 0.28),
  food: gridSlots(10, 4, 0.45),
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
  out.fill(0);
  if (!antsBuf || !antCount) return out;
  const limit = Math.min(antCount, Math.floor(antsBuf.length / ANT_STRIDE));
  for (let i = 0, o = 0; i < limit; i++, o += ANT_STRIDE) {
    if (Math.round(antsBuf[o + 3]) === 2) {
      const col = Math.round(antsBuf[o + 4]);
      if (col < out.length) out[col]++;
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
  return { alive, eggs, larvae, pupae, stored, atHome };
}

export function planChamberMarks(count) {
  const total = Math.max(0, Math.round(count || 0));
  return { total, shown: Math.min(total, MAX_MARKS), overflow: total > MAX_MARKS };
}

function plural(n, one, many) {
  return n === 1 ? one : many;
}

export function formatFarmSize(size, room = false) {
  const dug = Math.max(0, size.cells - STARTER_CELLS - (room ? ROOM_CELLS : 0));
  const start = room ? "the starter shaft and first room" : "the starter shaft";
  return `Dug: ${dug} ${plural(dug, "cell", "cells")}. With ${start} the nest is ${size.wide} wide and ${size.deep} deep.`;
}

const troubleWords = ({ beetle, hurt }) => `${beetle ? " A beetle is at the entrance." : ""}${hurt ? ` ${hurt} injured.` : ""}`;

export function formatNestSummary(label, colony) {
  const counts =
    `${colony.stored} stored food, ` +
    `${colony.eggs} ${plural(colony.eggs, "egg", "eggs")}, ` +
    `${colony.larvae} ${plural(colony.larvae, "larva", "larvae")}, ` +
    `${colony.pupae} ${plural(colony.pupae, "pupa", "pupae")}, ` +
    `${colony.atHome} ${plural(colony.atHome, "ant", "ants")} in the nest.${troubleWords(colony)}`;
  const nest = label.startsWith("Nest") ? label : `${label} nest`;
  if (colony.alive === 0) {
    const prefix = colony.eggs + colony.larvae + colony.pupae === 0 ? "empty (no adults or brood)" : "no living adults";
    return `${nest}: ${prefix}; ${counts}`;
  }
  return `${nest}: ${counts}`;
}

// By nest place. The first two are colonies A and B, in the colours of this picture.
function colonyColor(index, pal) {
  if (index < 2) return index === 1 ? pal.colB : pal.colA;
  return COLONY_COLORS[pal === PALETTES.dark ? "dark" : "light"][index];
}

function boxPx(box, w, h) {
  return { x: box.x * w, y: box.y * h, w: box.w * w, h: box.h * h };
}

function chamberBoxes(w, h) {
  return {
    atHome: boxPx(CHAMBERS.atHome, w, h),
    food: boxPx(CHAMBERS.food, w, h),
    queen: boxPx(CHAMBERS.queen, w, h),
    eggs: boxPx(CHAMBERS.eggs, w, h),
    larvae: boxPx(CHAMBERS.larvae, w, h),
    pupae: boxPx(CHAMBERS.pupae, w, h),
  };
}

function innerBox(box, padX = 4) {
  return { x: box.x + padX, y: box.y + TOP_PAD, w: Math.max(8, box.w - padX * 2), h: Math.max(4, box.h - TOP_PAD - 3) };
}

// Browsers older than 2023 have no roundRect; they get square corners.
function chamberPath(ctx, b) {
  if (typeof ctx.roundRect === "function") ctx.roundRect(b.x, b.y, b.w, b.h, 7);
  else ctx.rect(b.x, b.y, b.w, b.h);
}

function drawBackdrop(ctx, w, h, boxes, colonyIndex, pal) {
  const colColor = colonyColor(colonyIndex, pal);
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

  const { atHome: home, food, queen, eggs, larvae, pupae } = boxes;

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
    [home, "Ants in the nest"],
    [food, "Food"],
    [queen, "Queen"],
    [eggs, "Eggs"],
    [larvae, "Larvae"],
    [pupae, "Pupae"],
  ];
  ctx.lineWidth = 1;
  for (const [b] of chambers) {
    ctx.beginPath();
    chamberPath(ctx, b);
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
  ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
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

function drawQueen(ctx, box, colonyIndex, pal) {
  const cx = box.x + box.w * 0.5;
  const cy = box.y + box.h * 0.63;
  const colColor = colonyColor(colonyIndex, pal);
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

function drawChamberCount(ctx, box, markPlan, pal) {
  ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.fillStyle = markPlan.overflow ? pal.ink : pal.label;
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText(String(markPlan.total), box.x + box.w - 4, box.y + 3);
}

export function drawNestCrossSection(ctx, w, h, colonyIndex, colony, isDark) {
  const pal = isDark ? PALETTES.dark : PALETTES.light;
  const colColor = colonyColor(colonyIndex, pal);
  const plan = {
    atHome: planChamberMarks(colony.atHome),
    food: planChamberMarks(colony.stored),
    eggs: planChamberMarks(colony.eggs),
    larvae: planChamberMarks(colony.larvae),
    pupae: planChamberMarks(colony.pupae),
  };
  const boxes = chamberBoxes(w, h);

  drawBackdrop(ctx, w, h, boxes, colonyIndex, pal);

  drawRestingAnts(ctx, boxes.atHome, plan.atHome.shown, colColor, pal.ovalB, colonyIndex === 1);
  drawChamberCount(ctx, boxes.atHome, plan.atHome, pal);
  const inn = innerBox(boxes.atHome, 5);
  ctx.beginPath();
  for (let i = 0; i < Math.min(colony.hurt ?? 0, plan.atHome.shown); i++) {
    const x = inn.x + SLOTS.atHome[i].x * inn.w, y = inn.y + SLOTS.atHome[i].y * inn.h;
    ctx.moveTo(x + 5.5, y);
    ctx.arc(x, y, 5.5, 0, TAU);
  }
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1;
  ctx.stroke();
  if (colony.beetle) drawBeetle(ctx, w * 0.5, h * 0.11 - 6, 0, 18, pal.ink, pal.surface, pal.chamberEdge);

  drawOvals(ctx, boxes.food, SLOTS.food, plan.food.shown, 2.6, 1.7, pal.foodFill, pal.foodEdge, 0.8);
  drawChamberCount(ctx, boxes.food, plan.food, pal);

  if (!colony.queenless) drawQueen(ctx, boxes.queen, colonyIndex, pal);

  drawOvals(ctx, boxes.eggs, SLOTS.eggs, plan.eggs.shown, 1.9, 1.15, pal.eggFill, pal.eggEdge, 0.7);
  drawChamberCount(ctx, boxes.eggs, plan.eggs, pal);

  drawLarvae(ctx, boxes.larvae, plan.larvae.shown, pal);
  drawChamberCount(ctx, boxes.larvae, plan.larvae, pal);

  drawOvals(ctx, boxes.pupae, SLOTS.pupae, plan.pupae.shown, 2.35, 1.3, pal.pupaFill, pal.pupaEdge, 0.7, pal.pupaEnd);
  drawChamberCount(ctx, boxes.pupae, plan.pupae, pal);

  return plan;
}

function el(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Today's drawing. The frame hands a drawing function a canvas, its size on screen ({ width, height, dpr })
 * and one colony ({ index, dark, alive, eggs, larvae, pupae, stored, atHome }), and nothing else, so another
 * picture can take its place here. A bigger box gets bigger marks, upright or wide.
 * A colony whose ants dig also has `nest`, the slab to draw (farm.js).
 */
export function drawCutaway(canvas, size, colony) {
  if (colony.nest) return drawFarm(canvas, size, colony);
  const { width, height, dpr } = size;
  const pw = Math.round(width * dpr);
  const ph = Math.round(height * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const scale = Math.max(1, Math.min(1.8, width / 280, height / 210));
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
  drawNestCrossSection(ctx, width / scale, height / scale, colony.index, colony, colony.dark);
}

// A panel is off the screen when less than half of what could show of it shows.
export function mostlyOffScreen(rect, viewHeight) {
  const seen = Math.min(rect.bottom, viewHeight) - Math.max(rect.top, 0);
  return seen < Math.min(rect.height, viewHeight) / 2;
}

// Said where 3D is offered to a visitor who asks for less motion, and where 3D graphics were lost.
export const CALM_NOTE = "You asked for less motion, so the view starts flat. 3D is one press away.";
export const RETRY_3D = "Try 3D again";
export const RESTORED_3D = "Show the 3D view again";

export function createNestView({ panel, toggleBtn, stageCol, storage, onToggle, onDig, onPick, follow, draw = drawCutaway }) {
  // An old cached page without the panel still runs; it only has no nest view.
  if (!panel) return { isOpen: () => false, toggle() {}, show() {}, invalidate() {}, halt() {}, followZoom: () => 1, followSlot: () => null, onScreen: () => false, update: () => false };
  const doc = panel.ownerDocument;
  let store = storage;
  if (store === undefined) {
    try { store = window.localStorage; } catch { store = null; }
  }

  panel.textContent = "";
  let open = readSavedOpen(store);
  let broken = false;
  let canvas = null;
  let canvas3d = null;
  let frame = null;
  let picks = null;
  let pickGroup = null; // the two buttons for colonies A and B
  // With new nests (key 45): the row that picks one, its nest by number, and the line that says it has ended.
  let nestPicker = null;
  let byNest = false;
  let number = 0;
  let asked = null; // the nest place pressed on the field, until the next picture
  let nestRows = null;
  let anyOpen = false; // some nest has an inside
  let nestWorld = null;
  let ended = null;
  let modeBtns = null;
  let selected = 0;
  let mode = "flat"; // Flat stays the default
  let state3d = createFarm3DState();
  let renderer3d = null;
  let webglFailed = false;
  let contextLost = false;
  let lastStandin = false;
  let lastReduced = false;
  let inViewport = true;
  let modeStatus = null;
  let note3d = null;
  let calmNote = null; // why the view starts flat
  let retryButton = null; // the way back after the graphics were lost
  let modeChosen = false; // the visitor has pressed Flat or 3D
  let lastDrawMs = -Infinity;
  let dirty = true;
  let lastHasColony1 = null;
  let lastStateKey = "";
  let lastSeen = "";
  let lastSummary = "";
  const homeCounts = new Array(COLONY_SLOTS).fill(0);
  let stats = null; // the counts of the nest shown
  const ownStats = new Float32Array(STATS_LEN);
  // The farm. Every buffer is made once, when a world first digs.
  let farm = false; // the last frame drew the farm
  let controls = null;
  let note = null;
  let digButton = null;
  let digHint = null;
  let digging = false; // the visitor's choice, as the page says it
  let dug = 0; // cells the ants have dug in the nest shown
  let gone = false; // the colony shown has died out
  let offered = false; // whether this run could dig
  let soil = null;
  let soilRead = null;
  let nest = null;
  let soilWorld = null;
  let soilColony = -1;
  let soilNumber = 0;
  let soilKey = 0;
  let soilMs = -Infinity;
  let foodRead = null;
  let waterRead = null;
  let cellsMs = -Infinity;
  let cellsVersion = -1;
  let hungry = null; // the line under the picture when there is no room for food
  const foodWatch = createFoodWatch();
  let said = -1; // the world and colony the line has been spoken for
  let spokenMs = -Infinity;
  let lastFrame = null;
  let halted = false; // the engine faulted: nothing more is read
  // What the last farm picture was drawn from, to leave a colony that stands still alone.
  const seen = {
    version: undefined, soil: -1, selected: -1, dark: false, reduced: false, mode: "flat",
    yaw: 0, pitch: 0, moving: false, changedMs: -Infinity, surfaceVersion: undefined, surfaceColony: -1,
  };
  const surfaceData = { items: [], rain: null };
  let surfaceTimeSec = 0;
  const size = { width: 0, height: 0, dpr: 1 };
  const shown = {
    index: 0, dark: false, alive: 0, eggs: 0, larvae: 0, pupae: 0, stored: 0, atHome: 0, queenless: false, nest: null,
  };

  function setModeStatus(text) {
    if (modeStatus && modeStatus.textContent !== text) modeStatus.textContent = text;
  }

  function syncModeUI() {
    const active3d = mode === "3d" && farm && !halted && Boolean(renderer3d) && !contextLost;
    if (modeBtns) {
      modeBtns[0].setAttribute("aria-pressed", String(!active3d));
      modeBtns[1].setAttribute("aria-pressed", String(active3d));
    }
    if (canvas3d) canvas3d.hidden = !active3d;
    if (note3d) note3d.hidden = !active3d;
    if (canvas && farm) {
      canvas.setAttribute(
        "aria-description",
        active3d
          ? "A 3D cut through the soil. Drag, or use W, A, S, D or I, J, K, L to turn and tilt, and Home to reset. Arrow keys move a pointer and Enter inspects the ant under it. Plus and minus zoom, 0 shows the whole nest."
          : "A cut through the soil. Arrow keys move a pointer and Enter inspects the ant under it. Plus and minus zoom, 0 shows the whole nest.",
      );
    }
    controls?.sync?.();
  }

  function redrawNow() {
    dirty = true;
    if (lastFrame && open && !halted) update({ ...lastFrame, now: performance.now(), force: true });
  }

  // Opening the panel brings it into view.
  function reveal() {
    if (typeof window === "undefined" || !panel.scrollIntoView) return;
    const show = () => {
      if (!open || !mostlyOffScreen(panel.getBoundingClientRect(), window.innerHeight)) return;
      const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      panel.scrollIntoView({ block: "nearest", behavior: calm ? "instant" : "smooth" });
    };
    // After the first picture, when the panel has its height.
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(show);
    else show();
  }

  function offerRetry(label) {
    if (!retryButton) return;
    retryButton.textContent = label;
    retryButton.hidden = false;
  }

  // After a loss that the browser did not undo, a new canvas gets a new renderer.
  function retry3d() {
    if (contextLost) {
      canvas3d?.remove?.();
      canvas3d = renderer3d = null;
      contextLost = false;
    }
    webglFailed = false;
    selectMode("3d");
    // The button goes away, so the keyboard goes on at the view it brought back.
    modeBtns[mode === "3d" ? 1 : 0].focus?.();
  }

  function selectMode(next) {
    if (halted) return;
    modeChosen = true;
    if (calmNote) calmNote.textContent = "";
    if (retryButton) retryButton.hidden = true;
    if (next === "flat") {
      mode = "flat";
      setModeStatus("");
      syncModeUI();
      redrawNow();
      return;
    }
    if (lastStandin) {
      mode = "flat";
      setModeStatus(FALLBACK_STANDIN);
      syncModeUI();
      return;
    }
    if (!farm) {
      mode = "flat";
      setModeStatus(FALLBACK_NO_DIG);
      syncModeUI();
      return;
    }
    if (contextLost) {
      mode = "flat";
      setModeStatus(FALLBACK_LOST);
      syncModeUI();
      return;
    }
    if (!renderer3d && !webglFailed) {
      if (!canvas3d) {
        canvas3d = el(doc, "canvas", "nest-canvas-3d");
        canvas3d.setAttribute("aria-hidden", "true");
        canvas3d.hidden = true;
        frame.append(canvas3d);
      }
      const own = canvas3d; // a canvas that was replaced has nothing more to say
      renderer3d = createFarm3DRenderer(own, {
        onReady: () => {
          dirty = true;
          if (lastFrame && open && !halted && mode === "3d") update({ ...lastFrame, now: performance.now(), force: true });
        },
        onLost: () => {
          if (own !== canvas3d) return;
          contextLost = true;
          mode = "flat";
          setModeStatus(FALLBACK_LOST);
          offerRetry(RETRY_3D);
          syncModeUI();
          redrawNow();
        },
        onRestored: () => {
          if (own !== canvas3d) return;
          contextLost = false;
          setModeStatus("");
          if (retryButton && !retryButton.hidden) offerRetry(RESTORED_3D);
          syncModeUI();
          redrawNow();
        },
      });
      if (!renderer3d) webglFailed = true;
    }
    if (!renderer3d) {
      mode = "flat";
      setModeStatus(FALLBACK_NO_WEBGL);
      syncModeUI();
      return;
    }
    mode = "3d";
    usage.nest("3d");
    setModeStatus("");
    syncModeUI();
    redrawNow();
  }

  function pick(index) {
    selected = index;
    picks.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
    frame.className = `nest-frame ${index === 1 ? "col-b" : "col-a"}${farm ? " is-farm" : ""}`;
    dirty = true;
  }

  const shownName = () => (byNest ? `Nest ${number}` : selected ? "Colony B" : "Colony A");

  // A polite status for a visitor's choice, not for one of the running world. The pressed button shows it already.
  function saysPicked(nest) {
    ended.textContent = nest ? `Showing nest ${nest}.` : "";
    ended.className = "nest-mode-status visually-hidden";
  }

  function pickNest(next) {
    number = next;
    nestRows = null; // look again
    saysPicked(next);
    redrawNow();
  }

  // The row for the nests stands in the place of the two buttons, and is made when the first world has it.
  function showNestRow(on) {
    byNest = on;
    pickGroup.hidden = on;
    if (on && !nestPicker) {
      nestPicker = createNestPicker(doc, pickNest);
      pickGroup.before(nestPicker.element);
      ended = el(doc, "p", "nest-mode-status", "");
      ended.setAttribute("role", "status");
      frame.after(ended);
    }
    nestPicker.element.hidden = !on;
    if (on) return;
    number = 0;
    nestRows = lastHasColony1 = null;
    ended.textContent = "";
    frame.style.borderLeftColor = "";
    shown.queenless = false;
    pick(selected === 1 ? 1 : 0);
  }

  // Keeps to one nest by its number: a later nest can take over the place of one that ended. Says whether there
  // is a nest to draw.
  function chooseNest({ nests, world, isDark }) {
    if (!byNest) showNestRow(true);
    if (nests === nestRows && asked === null && isDark === shown.dark) return anyOpen;
    const next = nestToShow(nests, number, asked ?? (number ? null : selected));
    if (world !== nestWorld) ended.textContent = ""; // a new world has ended nothing yet
    const gone = number && world === nestWorld && !nests.some((nest) => nest.number === number);
    if (gone) {
      ended.textContent = endedText(number, next?.number);
      ended.className = "nest-mode-status";
    } else if (asked !== null) saysPicked(next?.number);
    asked = null;
    nestRows = nests;
    nestWorld = world;
    shown.dark = isDark;
    nestPicker.update(nests, next?.number ?? 0, isDark);
    anyOpen = next !== null;
    if (!anyOpen) return false;
    shown.queenless = next.queenless;
    if (next.number !== number || next.slot !== selected) {
      number = next.number;
      pick(next.slot);
    }
    frame.style.borderLeftColor = COLONY_COLORS[isDark ? "dark" : "light"][selected];
    return true;
  }

  function ensureBuilt() {
    if (canvas) return;
    const header = el(doc, "div", "nest-head");
    const group = el(doc, "div", "speed-group nest-switch");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Which colony’s nest");
    picks = ["Colony A", "Colony B"].map((label, i) => {
      const button = el(doc, "button", `nest-pick ${i === 0 ? "col-a" : "col-b"}`, label);
      button.type = "button";
      button.addEventListener("click", () => pick(i));
      return button;
    });
    group.append(...picks);
    pickGroup = group;
    const modeGroup = el(doc, "div", "speed-group nest-mode-switch");
    modeGroup.setAttribute("role", "group");
    modeGroup.setAttribute("aria-label", "Nest view style");
    modeBtns = [["Flat", "flat"], ["3D", "3d"]].map(([label, val]) => {
      const button = el(doc, "button", "nest-mode-btn", label);
      button.type = "button";
      button.setAttribute("aria-pressed", String(val === "flat"));
      button.addEventListener("click", () => selectMode(val));
      return button;
    });
    modeGroup.append(...modeBtns);
    const closeBtn = el(doc, "button", "nest-close", "Close");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Close nest view");
    closeBtn.addEventListener("click", () => {
      setOpen(false);
      toggleBtn?.focus?.();
    });
    const topRow = el(doc, "div", "nest-head-top");
    topRow.append(el(doc, "h2", "nest-title", "Inside the nest"), closeBtn);
    const ctrlRow = el(doc, "div", "nest-head-controls");
    ctrlRow.append(group, modeGroup);
    header.append(topRow, ctrlRow);

    frame = el(doc, "div", "nest-frame");
    canvas = el(doc, "canvas", "nest-canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "Colony A nest illustration");
    frame.append(canvas);
    note = el(doc, "p", "nest-note", NOTE);
    note3d = el(doc, "p", "nest-3d-note", NOTE_3D);
    note3d.hidden = true;
    modeStatus = el(doc, "p", "nest-mode-status", "");
    modeStatus.setAttribute("role", "status");
    calmNote = el(doc, "p", "nest-mode-status nest-calm-note", "");
    calmNote.setAttribute("role", "status");
    retryButton = el(doc, "button", "nest-retry", RETRY_3D);
    retryButton.type = "button";
    retryButton.hidden = true;
    retryButton.addEventListener("click", retry3d);
    digButton = el(doc, "button", "nest-dig", DIG_ON);
    digButton.type = "button";
    digButton.hidden = true;
    digButton.addEventListener("click", () => onDig?.(!digging));
    panel.append(header, frame);
    controls = attachFarmControls(doc, canvas, frame, () => {
      // A move of the view shows at once, also while the simulation is paused.
      dirty = true;
      if (lastFrame) update({ ...lastFrame, now: performance.now() });
    });
    const fObj = farmOf(canvas);
    fObj.onPick = (id) => onPick?.(id);
    if (follow) fObj.follow = follow;
    fObj.is3d = () => mode === "3d" && farm && !halted && Boolean(renderer3d) && !contextLost;
    fObj.is3dAtStart = () => state3d.isAtStart();
    fObj.turn3d = (dyaw, dpitch) => {
      state3d.turn(dyaw, dpitch, lastReduced);
    };
    fObj.reset3d = () => {
      state3d.reset(lastReduced);
    };
    fObj.pick3d = (fx, fy) => {
      const v3 = renderer3d?.lastView;
      if (!v3 || !fObj.slab) return -1;
      return pickAnt3D(fObj, v3, fObj.slab.w, fObj.slab.h, fx, fy, 16);
    };
    fObj.unproject3d = (fx, fy) => {
      const v3 = renderer3d?.lastView;
      if (!v3) return { fx, fy };
      const hit = unprojectToPlane(v3, fx, fy, v3.halfD);
      if (!hit) return { fx, fy };
      const u = (hit.x - fObj.view.x) / Math.max(1e-4, fObj.view.w);
      const v = (-hit.y - fObj.view.y) / Math.max(1e-4, fObj.view.h);
      return { fx: Math.max(0, Math.min(1, u)), fy: Math.max(0, Math.min(1, v)) };
    };
    fObj.render3d = (f, col, slab, dpr, dt) => {
      if (!fObj.is3d()) return null;
      if (canvas3d.style) {
        canvas3d.style.width = `${slab.w}px`;
        canvas3d.style.height = `${slab.h}px`;
      }
      const easing = state3d.step(dt, Boolean(col.nest.reducedMotion));
      const res = renderer3d.render(f, col, slab.w, slab.h, dpr, state3d);
      if (!res || !res.ok) {
        contextLost = true;
        mode = "flat";
        setModeStatus(FALLBACK_LOST);
        offerRetry(RETRY_3D);
        syncModeUI();
        return null;
      }
      const at = (x, y, onTop) => {
        const v3 = renderer3d.lastView;
        return v3 && projectPoint(v3.mvp, x, -y, onTop ? v3.antSurfaceZ : v3.antTunnelZ);
      };
      const sw = Math.max(1, Math.round(slab.w * dpr));
      const sh = Math.max(1, Math.round(slab.h * dpr));
      const surfaceAt = (cellX, depth) => projectSurface(renderer3d.lastView, cellX, depth, sw, sh);
      const surfaceClip = () => surfaceClip3D(renderer3d.lastView, sw, sh);
      return { ok: true, moving: easing || Boolean(res.moving), at, surfaceAt, surfaceClip };
    };
    if (typeof IntersectionObserver === "function") {
      try {
        const obs = new IntersectionObserver((entries) => {
          const hit = entries[entries.length - 1];
          const nextVis = Boolean(hit?.isIntersecting);
          if (nextVis !== inViewport) {
            inViewport = nextVis;
            if (inViewport) redrawNow();
          }
        });
        obs.observe(frame);
      } catch {}
    }
    digHint = el(doc, "p", "nest-hint", DIG_HINT);
    digHint.hidden = true;
    hungry = el(doc, "p", "nest-hungry", "");
    hungry.setAttribute("role", "status"); // empty until there is something to say
    panel.append(hungry, ...controls.lines, modeStatus, calmNote, retryButton, note3d, digButton, digHint, note);
    pick(selected);
    syncModeUI();
  }

  function syncOpenUI() {
    if (open) ensureBuilt();
    panel.hidden = !open;
    if (stageCol) stageCol.classList.toggle("has-nest", open);
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", String(open));
      toggleBtn.setAttribute("aria-pressed", String(open));
    }
  }

  function setOpen(next) {
    const val = Boolean(next);
    if (broken || val === open) return;
    const focusInside = !val && doc.activeElement && panel.contains?.(doc.activeElement);
    open = val;
    writeSavedOpen(store, open);
    syncOpenUI();
    if (focusInside) toggleBtn?.focus?.();
    if (open) dirty = true;
    if (open) usage.nest(mode);
    onToggle?.(open);
    if (open) reveal();
  }

  // The panel is an extra: a fault here is reported once, then the panel stays off
  // until the page is loaded again, and the simulation goes on. The saved choice is kept.
  function stopAfterFault(err) {
    broken = true;
    open = false;
    console.error("Nest view stopped after an error:", err);
    usage.error(err);
    syncOpenUI();
    if (toggleBtn) {
      toggleBtn.disabled = true;
      toggleBtn.title = "Nest view stopped after an error. Reload the page to try again.";
    }
    onToggle?.(false);
  }

  toggleBtn?.addEventListener("click", () => setOpen(!open));
  panel.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    ev.preventDefault();
    ev.stopPropagation();
    if (!ev.repeat) setOpen(false);
  });

  syncOpenUI();

  function showNote() {
    const early = dug < TUNNEL_CELLS_DUG;
    const dugNote = nest?.food ? (early ? FOOD_STARTING_NOTE : FOOD_NOTE) : early ? STARTING_NOTE : FARM_NOTE;
    const text = gone ? GONE_NOTE : farm ? dugNote : offered && !digging ? OFFER_NOTE : NOTE;
    if (note.textContent !== text) note.textContent = text;
  }

  // The one control for digging. It shows where the run could dig, and says what a press does.
  function showDig(canDig, on) {
    offered = Boolean(canDig);
    digging = Boolean(on);
    if (digButton.hidden === offered) {
      digButton.hidden = !offered;
      digHint.hidden = !offered;
    }
    const text = digging ? DIG_OFF : DIG_ON;
    if (digButton.textContent !== text) digButton.textContent = text;
    showNote();
  }

  // Spoken the first time a colony has no room; if it comes back for the same colony it is only shown.
  function showHungry(full) {
    const text = full ? NO_ROOM_TEXT : "";
    if (!hungry || hungry.textContent === text) return;
    if (full) {
      hungry.setAttribute("aria-live", said === nest.key ? "off" : "polite");
      said = nest.key;
    }
    hungry.textContent = text;
  }

  function setFarm(next) {
    if (next === farm) return;
    farm = next;
    if (!next) showHungry(false);
    if (!next && mode === "3d") {
      mode = "flat";
      setModeStatus(lastStandin ? FALLBACK_STANDIN : FALLBACK_NO_DIG);
    } else if (next && modeStatus?.textContent === FALLBACK_NO_DIG) {
      setModeStatus("");
    }
    showNote();
    if (next && lastReduced && !modeChosen) calmNote.textContent = CALM_NOTE;
    else if (!next) calmNote.textContent = "";
    frame.classList?.toggle("is-farm", next);
    canvas.setAttribute("role", next ? "application" : "img");
    canvas.setAttribute("tabindex", next ? "0" : "-1");
    canvas.setAttribute("aria-description", next ? "A cut through the soil. Arrow keys move a pointer and Enter inspects the ant under it. Plus and minus zoom, 0 shows the whole nest." : "");
    controls.set(next);
    syncModeUI();
    lastSummary = lastStateKey = "";
    spokenMs = -Infinity;
    dirty = true;
  }

  // Reads the soil when it is due, and says whether this world's ants dig. An engine without the reads, the
  // stand-in and a world with key 21 at 0 all give nothing.
  // Falling food and water move faster than the digging: they are read again whenever the world has moved on
  function readCells(world, now) {
    const hasFood = world.readNestFood?.(selected, foodRead) === NEST_CELLS;
    let fed = hasFood !== Boolean(nest.food);
    for (let i = 0; hasFood && i < NEST_CELLS && !fed; i++) fed = nest.food[i] !== foodRead[i];
    if (fed) {
      nest.food = hasFood ? (nest.food ?? new Uint8Array(NEST_CELLS)) : null;
      nest.food?.set(foodRead);
      nest.foodVersion++;
      dirty = true;
    }
    let full = 0;
    if (world.readNestWater) {
      waterRead ??= new Uint8Array(NEST_CELLS);
      full = world.readNestWater(selected, waterRead);
    }
    let moved = Boolean(full) !== Boolean(nest.water);
    for (let i = 0; full && i < NEST_CELLS && !moved; i++) moved = nest.water[i] !== waterRead[i];
    if (moved) {
      nest.water = full ? (nest.water ?? new Uint8Array(NEST_CELLS)) : null;
      nest.water?.set(waterRead);
      nest.waterVersion++;
      dirty = true;
    }
    cellsMs = now;
    return hasFood;
  }

  function readSoil(world, now, liquid, version) {
    if (typeof world?.readNest !== "function") return false;
    const other = world !== soilWorld || selected !== soilColony || number !== soilNumber;
    if (!other && now - soilMs < SOIL_INTERVAL_MS) {
      if (nest && (liquid || nest.water) && version !== cellsVersion && now - cellsMs >= CELLS_INTERVAL_MS) {
        cellsVersion = version;
        readCells(world, now);
      }
      return nest !== null;
    }
    soil ??= new Uint8Array(NEST_CELLS);
    soilRead ??= new Uint8Array(NEST_CELLS);
    soilWorld = world;
    soilColony = selected;
    soilNumber = number;
    soilMs = now;
    if (world.readNest(selected, soilRead) !== NEST_CELLS) {
      nest = null;
      return false;
    }
    foodRead ??= new Uint8Array(NEST_CELLS);
    let changed = other || nest === null;
    for (let i = 0; i < NEST_CELLS && !changed; i++) changed = soil[i] !== soilRead[i];
    nest ??= {
      key: 0, soil, soilVersion: 0, digVersion: 0, foodVersion: 0, water: null, waterVersion: 0,
      ants: new Float32Array(NEST_ANTS_MAX * NEST_ANT_STRIDE), antCount: 0, now: 0,
      reducedMotion: false, selectedId: -1,
    };
    const hasFood = readCells(world, now);
    if (other) {
      foodWatch.reset();
      showHungry(false);
      nest.key = ++soilKey;
      // Counts and words are the new colony's at once, never the last one's.
      spokenMs = -Infinity;
      dirty = true;
    }
    if (changed) {
      soil.set(soilRead);
      nest.soilVersion++;
      nest.digVersion++;
      dug = measureNest(soil).cells - STARTER_CELLS - (hasFood ? ROOM_CELLS : 0);
      if (farm) showNote();
    }
    return true;
  }

  function drawFarmFrame({ now, world, antsBuf, antCount, isDark,
    reducedMotion, selectedId, selectedColony, version,
    maxDpr = 2, force, secondLoads }) {
    const due = force || dirty || now - lastDrawMs >= REDRAW_INTERVAL_MS;
    if (due) {
      // Layout, counts and words: a few times a second is enough.
      lastDrawMs = now;
      const rect = canvas.getBoundingClientRect();
      size.width = Math.max(120, Math.round(rect.width));
      size.height = Math.max(72, Math.round(rect.height));
      size.dpr = Math.min((typeof window !== "undefined" && window.devicePixelRatio) || 1, maxDpr);
      countAntsAtHome(antsBuf, antCount, homeCounts);
      Object.assign(shown, readColonyNest(stats, homeCounts[selected]), troubleCounts(lastFrame));
    }
    const reduced = Boolean(reducedMotion);
    lastReduced = reduced;
    const chosen = selectedId > 0 ? selectedId : -1;
    // `version` counts the page's copies of the world. A caller without one is drawn every time.
    nest.selectedHere = chosen > 0 && selectedColony === selected; // it is alive and of this colony
    const wanted = follow ? follow.wanted : true;
    const changed = force || dirty || wanted !== seen.wanted || version === undefined || version !== seen.version || nest.soilVersion !== seen.soil
      || nest.foodVersion !== seen.food || nest.waterVersion !== seen.water
      || chosen !== seen.selected || isDark !== seen.dark || reduced !== seen.reduced
      || mode !== seen.mode || state3d.targetYaw !== seen.yaw || state3d.targetPitch !== seen.pitch;
    dirty = false;
    if (changed) seen.changedMs = now;
    shown.index = selected;
    shown.dark = isDark;
    shown.nest = nest;
    if (now - spokenMs >= SPOKEN_INTERVAL_MS) {
      spokenMs = now;
      const dugText = formatFarmSize(measureNest(soil), Boolean(nest.food));
      const summary = `${formatNestSummary(shownName(), shown)} ${dugText}${shown.queenless ? " No queen." : ""}`;
      if (summary !== lastSummary) {
        lastSummary = summary;
        canvas.setAttribute("aria-label", summary);
      }
    }
    // Paused or frozen, once the ants have arrived and the crop has grown: keep the picture as it is.
    if (!changed && !seen.moving && now - seen.changedMs >= SETTLE_MS) return false;
    seen.version = version;
    seen.wanted = wanted;
    seen.soil = nest.soilVersion;
    seen.food = nest.foodVersion;
    seen.water = nest.waterVersion;
    seen.selected = chosen;
    seen.dark = isDark;
    seen.reduced = reduced;
    seen.mode = mode;
    seen.yaw = state3d.targetYaw;
    seen.pitch = state3d.targetPitch;
    nest.antCount = Math.min(NEST_ANTS_MAX, world.readNestAnts(selected, nest.ants));
    // Two harvests: mark the ants whose load is the second food, for the pictures
    if (secondLoads?.size) {
      for (let o = 0; o < nest.antCount * NEST_ANT_STRIDE; o += NEST_ANT_STRIDE) {
        if (secondLoads.has(nest.ants[o])) nest.ants[o + 4] |= SECOND_KIND;
      }
    }
    if (!lastFrame.paused) surfaceTimeSec = now * 0.001;
    // Collect the surface strip only while the nest view is open, reusing the page's buffers.
    const surfaceStale = force || version === undefined
      || version !== seen.surfaceVersion || selected !== seen.surfaceColony;
    if (surfaceStale) {
      seen.surfaceVersion = version;
      seen.surfaceColony = selected;
      const nestPos = findNestPosition(lastFrame.things, lastFrame.thingCount, selected);
      nest.surface = nestPos ? collectSurface({
        nestPos,
        things: lastFrame.things,
        thingCount: lastFrame.thingCount,
        thingKinds: lastFrame.thingKinds,
        ants: antsBuf,
        antCount,
        antKinds: lastFrame.antKinds,
        inside: lastFrame.inside,
        spiders: lastFrame.spiders,
        fights: lastFrame.fights,
        caterpillars: lastFrame.caterpillars,
        rain: lastFrame.rain,
      }, surfaceData) : null;
    }
    nest.surfaceTimeSec = surfaceTimeSec;
    nest.paused = Boolean(lastFrame.paused);
    const troubles = troublesOf(lastFrame);
    nest.beetle = troubles.beetle;
    nest.hurt = troubles.hurt;
    nest.now = now;
    nest.reducedMotion = reduced;
    nest.selectedId = chosen;
    if (nest.food) {
      let carriers = 0;
      for (let o = 0; o < nest.antCount * NEST_ANT_STRIDE; o += NEST_ANT_STRIDE) if (nest.ants[o + 4] & HAS_FOOD) carriers++;
      let loads = 0;
      for (let i = 0; i < NEST_CELLS; i++) loads += nest.food[i];
      // Places are in every open cell beyond the starter shaft: `dug` and the first room.
      const full = loads >= (CELL_LOADS / 2) * (dug + ROOM_CELLS);
      showHungry(foodWatch.look(stats[0], stats[10], carriers, full));
    }
    seen.moving = draw(canvas, size, shown) === true;
    return true;
  }

  const troublesOf = (state) => nestTroubles(state.fights, {
    things: state.things, thingCount: state.thingCount, ants: state.antsBuf, antCount: state.antCount,
  }, selected);

  // For the counts in words: how many of this colony's ants in the nest are injured
  function troubleCounts(state) {
    const { beetle, hurt } = troublesOf(state);
    let home = 0;
    for (let i = 0; hurt.size && i < state.antCount; i++) {
      const o = i * ANT_STRIDE;
      if (state.antsBuf[o + 3] === 2 && hurt.has(state.antsBuf[o + 7])) home++;
    }
    return { beetle, hurt: home };
  }

  function drawFrame(state) {
    const { now, world, stats0, stats1, antsBuf, antCount, hasColony1, isDark, version, force = false } = state;
    lastFrame = state;
    if (state.nests) {
      if (!chooseNest(state)) return false;
      world.readStats(selected, ownStats);
      stats = ownStats;
    } else {
      if (byNest) showNestRow(false);
      asked = null;
      stats = selected ? stats1 : stats0;
    }
    gone = stats[0] > 0 && isDead(stats); // at tick 0 the first ants may still be to come
    lastStandin = Boolean(state.isStandin);
    lastReduced = Boolean(state.reducedMotion);
    showDig(state.canDig, state.digging);
    if (!byNest && hasColony1 !== lastHasColony1) {
      lastHasColony1 = hasColony1;
      picks[1].hidden = !hasColony1;
      if (!hasColony1) pick(0);
    }
    setFarm(readSoil(world, now, state.liquid, version));
    if (farm) return drawFarmFrame(state);
    const mustDraw = force || dirty;
    if (!mustDraw && now - lastDrawMs < REDRAW_INTERVAL_MS) return false;
    // `version` counts the copies of the world: the same one in the same theme has nothing new to show
    const copy = `${version} ${hasColony1} ${isDark}`;
    if (!mustDraw && version !== undefined && copy === lastSeen) return false;
    lastSeen = copy;
    lastDrawMs = now;
    dirty = false;

    countAntsAtHome(antsBuf, antCount, homeCounts);
    const colony = {
      index: selected, dark: isDark, queenless: shown.queenless,
      ...readColonyNest(stats, homeCounts[selected]), ...troubleCounts(state),
    };
    // The counts in words, for those who do not see the picture
    const summary = formatNestSummary(shownName(), colony);
    if (summary !== lastSummary) {
      lastSummary = summary;
      canvas.setAttribute("aria-label", summary);
    }

    const rect = canvas.getBoundingClientRect();
    const box = {
      width: Math.max(120, Math.round(rect.width)),
      height: Math.max(72, Math.round(rect.height)),
      dpr: Math.min((typeof window !== "undefined" && window.devicePixelRatio) || 1, state.maxDpr ?? 2),
    };
    const stateKey = [box.width, box.height, box.dpr, selected, isDark, colony.stored, colony.eggs, colony.larvae, colony.pupae, colony.atHome, colony.beetle, colony.hurt].join();
    if (!mustDraw && stateKey === lastStateKey) return false;
    lastStateKey = stateKey;
    draw(canvas, box, colony);
    return true;
  }
  function update(state) {
    if (!open || halted || !inViewport || doc.hidden) return false;
    try {
      return drawFrame(state);
    } catch (err) {
      stopAfterFault(err);
      return false;
    }
  }

  return {
    isOpen: () => open,
    is3d: () => open && mode === "3d",
    toggle: () => setOpen(!open),
    /** Open the panel on one nest, as a click on it does. `index` is its place, 0 to 7. */
    show(index) {
      const already = open;
      setOpen(true);
      asked = index; // for a world with new nests, at the next picture
      if (open && !byNest) pick(index === 1 && lastHasColony1 !== false ? 1 : 0);
      if (already) reveal(); // a press on a nest, with the open panel out of sight
    },
    invalidate: () => { dirty = true; },
    /** The nest picture's zoom while it shows the inspected ant, else 1. */
    followZoom: () => (open && !halted && farm && farmOf(canvas).holds ? farmOf(canvas).camera.zoom : 1),
    /** Where "Stop following" stands while the nest picture shows the ant. */
    followSlot: () => controls?.group ?? null,
    /** Whether the middle of the nest picture is in the window, with nothing such as the inspector over it. */
    onScreen() {
      if (!canvas || typeof document === "undefined") return false;
      const r = canvas.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return Boolean(top) && frame.contains(top);
    },
    /** After an engine fault: read nothing more from the world, and turn the close view off. */
    halt() {
      halted = true;
      lastFrame = null;
      mode = "flat";
      controls?.set(false);
      syncModeUI();
      if (modeBtns) modeBtns.forEach((b) => { b.disabled = true; });
      if (digButton) digButton.disabled = true;
    },
    update,
  };
}
