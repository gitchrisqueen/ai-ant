// Lightweight Canvas 2D scientific instrument charts (no external libraries).
// Draws population & food over time, and the numbers behind the trait bars.

import { COLONY_COLORS } from "./founding.js";
import { ANT_STRIDE, GENES_LEN } from "./engine.js";

export const GENE_LABELS = [
  "Speed",
  "Sensing distance",
  "Sensing angle",
  "Turn rate",
  "Wander",
  "Scent laid",
  "Pull toward scent",
  "Trail amount",
];

export function setupCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min((typeof window !== "undefined" && window.devicePixelRatio) || 1, 2);
  const w = Math.max(120, Math.round(rect.width));
  const h = Math.max(72, Math.round(rect.height));
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const ctx = canvas.getContext("2d");
  if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h, dpr };
}

// 12px where the page is used on a phone (the same query as styles.css), 10px elsewhere.
export function labelFont(win = globalThis.window) {
  const phone = win?.matchMedia?.("(max-width: 640px), (pointer: coarse) and (max-height: 500px)").matches;
  return `${phone ? 12 : 10}px ui-monospace, SFMono-Regular, Menlo, monospace`;
}

function drawGrid(ctx, w, h, pad, isDark) {
  ctx.strokeStyle = isDark ? "rgba(255,255,255,0.08)" : "rgba(36,33,27,0.09)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i <= 2; i++) {
    const y = pad.top + ((h - pad.top - pad.bottom) * i) / 2;
    ctx.moveTo(pad.left, Math.round(y) + 0.5);
    ctx.lineTo(w - pad.right, Math.round(y) + 0.5);
  }
  ctx.stroke();
}

function drawLine(ctx, series, getter, maxVal, w, h, pad, color, dashed = false) {
  if (series.length < 2) return;
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const denom = Math.max(1, series.length - 1);
  const scaleY = maxVal > 0 ? plotH / maxVal : 0;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = dashed ? 1.3 : 1.75;
  if (dashed) ctx.setLineDash([4, 3]);
  ctx.beginPath();
  for (let i = 0; i < series.length; i++) {
    const x = pad.left + (i / denom) * plotW;
    const v = Math.max(0, Math.min(maxVal, getter(series[i])));
    const y = pad.top + plotH - v * scaleY;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

const POP_LABEL = "Population and stored food over time";
const POP_LABEL_NESTS = "Ants alive over time, one line for each nest";

export function drawPopulationChart(canvas, history, hasColony1, isDark) {
  if (!canvas) return;
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.clearRect(0, 0, w, h);

  // The top padding holds the food label, clear of a dashed line that reaches the maximum.
  const pad = { left: 34, right: 8, top: 18, bottom: 18 };
  drawGrid(ctx, w, h, pad, isDark);
  const byNest = history.some((s) => s.nests);
  canvas.closest?.("details")?.classList.toggle("by-nest", byNest);
  // The picture says what it shows: with new nests it is the ants of each nest, and no food
  canvas.setAttribute?.("aria-label", byNest ? POP_LABEL_NESTS : POP_LABEL);
  if (byNest) return drawNestLines(ctx, history, w, h, pad, isDark);

  let maxPop = 50;
  let maxFood = 100;
  for (let i = 0; i < history.length; i++) {
    const s = history[i];
    if (s.pop0 > maxPop) maxPop = s.pop0;
    if (hasColony1 && s.pop1 > maxPop) maxPop = s.pop1;
    if (s.food0 > maxFood) maxFood = s.food0;
    if (hasColony1 && s.food1 > maxFood) maxFood = s.food1;
  }
  maxPop = Math.ceil(maxPop / 50) * 50;
  maxFood = Math.ceil(maxFood / 50) * 50;

  const col0 = isDark ? "#ffb27a" : "#7a2508";
  const col1 = isDark ? "#8fd3ff" : "#0a3a5e";
  // Food is gold, as on the field: darker for colony A, lighter for B
  const food0Col = isDark ? "#d8c65a" : "#6b5e12";
  const food1Col = isDark ? "#9f9242" : "#8f7a14";

  // Food stored (dashed)
  drawLine(ctx, history, (s) => s.food0, maxFood, w, h, pad, food0Col, true);
  if (hasColony1) {
    drawLine(ctx, history, (s) => s.food1, maxFood, w, h, pad, food1Col, true);
  }

  // Ants alive (solid)
  drawLine(ctx, history, (s) => s.pop0, maxPop, w, h, pad, col0, false);
  if (hasColony1) {
    drawLine(ctx, history, (s) => s.pop1, maxPop, w, h, pad, col1, false);
  }

  // Axis labels (left = ants, top-right = stored food scale)
  ctx.fillStyle = isDark ? "#9da297" : "#625c51";
  ctx.font = labelFont();
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText(String(maxPop), pad.left - 4, pad.top - 2);
  ctx.textBaseline = "bottom";
  ctx.fillText("0", pad.left - 4, h - pad.bottom + 2);

  ctx.fillStyle = food0Col;
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText(`${maxFood} food`, w - pad.right, 2);
  ctx.fillStyle = isDark ? "#9da297" : "#625c51";

  if (history.length > 0) {
    const firstSec = Math.round(history[0].tick / 30);
    const lastSec = Math.round(history[history.length - 1].tick / 30);
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText(`${firstSec}s`, pad.left, h - 2);
    ctx.textAlign = "right";
    ctx.fillText(`${lastSec}s`, w - pad.right, h - 2);
  }
}

/** Moves the numbers at the line ends up until none covers another. `floor` is the lowest place for one. */
export function spreadLabels(ends, floor, gap = 11) {
  const placed = [];
  for (const end of [...ends].sort((a, b) => b.y - a.y || b.number - a.number)) {
    let y = Math.min(end.y, floor);
    for (const other of placed) if (Math.abs(other.x - end.x) < gap && y > other.y - gap) y = other.y - gap;
    placed.push({ ...end, y });
  }
  return placed;
}

// With new nests: ants over time, one line for each nest in its colour, with its number at the end of the line
function drawNestLines(ctx, history, w, h, pad, isDark) {
  const colors = COLONY_COLORS[isDark ? "dark" : "light"];
  const lines = new Map();
  let most = 50;
  history.forEach((sample, i) => {
    for (const { number, slot, ants } of sample.nests ?? []) {
      if (!lines.has(number)) lines.set(number, { slot, points: [] });
      lines.get(number).points.push([i, ants]);
      most = Math.max(most, ants);
    }
  });
  most = Math.ceil(most / 50) * 50;
  const x = (i) => pad.left + (i / Math.max(1, history.length - 1)) * (w - pad.left - pad.right - 14);
  const y = (ants) => h - pad.bottom - (ants / most) * (h - pad.top - pad.bottom);
  ctx.font = labelFont();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.lineWidth = 2;
  const ends = [];
  for (const [number, { slot, points }] of lines) {
    ctx.strokeStyle = colors[slot];
    ctx.beginPath();
    for (const [i, ants] of points) ctx.lineTo(x(i), y(ants));
    ctx.stroke();
    const [i, ants] = points[points.length - 1];
    ends.push({ number, slot, x: x(i) + 3, y: y(ants) });
  }
  for (const end of spreadLabels(ends, h - pad.bottom)) {
    ctx.fillStyle = colors[end.slot];
    ctx.fillText(String(end.number), end.x, end.y);
  }
  ctx.fillStyle = isDark ? "#9da297" : "#625c51";
  ctx.textAlign = "right";
  ctx.fillText(String(most), pad.left - 4, pad.top);
  ctx.fillText("0", pad.left - 4, h - pad.bottom - 4);
  ctx.textBaseline = "bottom";
  ctx.fillText(`${Math.round(history[history.length - 1].tick / 30)}s`, w - pad.right, h - 2);
  ctx.textAlign = "left";
  ctx.fillText(`${Math.round(history[0].tick / 30)}s`, pad.left, h - 2);
}

/** 5th and 95th percentile of one trait, so the range holds about 9 in 10 of the ants. Null without ants. */
export function traitSpread(samples, scratch = new Float32Array(samples.length)) {
  const n = samples.length;
  if (n === 0) return null;
  scratch.set(samples);
  const sorted = scratch.subarray(0, n).sort();
  return [sorted[Math.round(0.05 * (n - 1))], sorted[Math.round(0.95 * (n - 1))]];
}

/**
 * Trait k as the queen and her mate pass it on, before mutation: an egg takes set A or set B, then
 * averages that with the mate's set M (core/world.blood, queen_child). `queen` is ant_read_queen's
 * A, B, M. Near 0 and 1 the engine cuts mutations off, so the average ant can differ from this.
 */
export function queenMark(queen, k) {
  if (!queen) return null;
  const set = queen.length / 3;
  return ((queen[k] + queen[set + k]) / 2 + queen[2 * set + k]) / 2;
}

/** A network decides for itself how to follow and leave scent, so it ignores traits 6 and 7. */
export function traitUsed(k, brain) {
  return brain !== 1 || k < 6;
}

const KIND_SAMPLE = 200;

/**
 * What kind of ants each colony has: one row per trait in `list`, one bar per colony. Returns
 * `update`, which reads up to 200 ants spread evenly over each colony and draws them: at most once a
 * second unless forced, and only while the section is open.
 */
export function createKinds(list, maxAnts) {
  const ids = new Float32Array(maxAnts);
  const genes = new Float32Array(GENES_LEN);
  const queenGenes = new Float32Array(3 * GENES_LEN);
  const samples = GENE_LABELS.map(() => new Float32Array(KIND_SAMPLE));
  const scratch = new Float32Array(KIND_SAMPLE);
  let last = -Infinity;

  function add(parent, tag, className, text = "") {
    const node = list.ownerDocument.createElement(tag);
    node.className = className;
    node.textContent = text;
    parent.append(node);
    return node;
  }
  const rows = GENE_LABELS.map((label) => {
    const row = add(list, "li", "kind-row");
    add(row, "span", "kind-name", label);
    const track = add(row, "span", "kind-track");
    track.setAttribute("aria-hidden", "true");
    const colonies = ["a", "b"].map((x) => ({
      bar: add(track, "span", `kind-bar ${x}`),
      mark: add(track, "span", `kind-mark ${x}`),
      off: add(track, "span", `kind-off ${x}`, `not used by ${x.toUpperCase()}`),
    }));
    return { colonies, text: add(row, "span", "visually-hidden") };
  });

  /**
   * `brains` holds one brain kind per colony in the world; `ants` is what readAnts filled. With `pair` (nest-kinds.js)
   * the two bars are those nests instead of colonies A and B.
   */
  function update({ world, ants, count, brains, pair }, { open = true, force = false, now = performance.now() } = {}) {
    if (!open || (!force && now - last < 1000)) return;
    last = now;
    const said = rows.map(() => []);
    for (let c = 0; c < 2; c++) {
      const start = c < brains.length ? { slot: c, name: `colony ${"AB"[c]}`, brain: brains[c] } : null;
      const shown = pair ? pair[c] : start;
      const present = Boolean(shown);
      let found = 0;
      for (let i = 0; present && i < count; i++) {
        const o = i * ANT_STRIDE;
        if (ants[o + 4] === shown.slot) ids[found++] = ants[o + 7];
      }
      const wanted = Math.min(KIND_SAMPLE, found);
      let got = 0;
      for (let j = 0; j < wanted; j++) {
        if (!world.readGenes(ids[Math.floor((j * found) / wanted)], genes)) continue;
        for (let k = 0; k < samples.length; k++) samples[k][got] = genes[k];
        got++;
      }
      const queen = present && world.readQueen?.(shown.slot, queenGenes) ? queenGenes : null;
      rows.forEach(({ colonies }, k) => {
        const used = present && traitUsed(k, shown.brain);
        const spread = present && used ? traitSpread(samples[k].subarray(0, got), scratch) : null;
        const passed = present && used ? queenMark(queen, k) : null;
        const { bar, mark, off } = colonies[c];
        bar.classList.toggle("hidden", !spread);
        mark.classList.toggle("hidden", passed === null);
        off.classList.toggle("hidden", !present || used);
        bar.style.background = mark.style.background = shown?.color ?? "";
        const unused = `not used by ${pair && shown ? shown.name : "AB"[c]}`;
        if (off.textContent !== unused) off.textContent = unused;
        if (spread) {
          bar.style.left = `${spread[0] * 100}%`;
          bar.style.width = `${(spread[1] - spread[0]) * 100}%`;
        }
        if (passed !== null) mark.style.left = `${passed * 100}%`;
        const name = shown?.name;
        if (present && !used) said[k].push(`not used by ${name}`);
        else if (spread) {
          const from = passed === null ? "" : ` (queen and mate ${passed.toFixed(2)})`;
          said[k].push(`${name} ${spread[0].toFixed(2)} to ${spread[1].toFixed(2)}${from}`);
        } else if (passed !== null) said[k].push(`${name} has no ants (queen and mate ${passed.toFixed(2)})`);
      });
    }
    // The text is rewritten only when it changes, so a screen reader is not told the same twice
    rows.forEach(({ text }, k) => {
      const sentence = said[k].length ? `: ${said[k].join(", ")}.` : "";
      if (text.textContent !== sentence) text.textContent = sentence;
    });
  }
  return { update };
}

/** Food around a cut: `series` is [seconds since it, this colony's, the untouched one's], per 30 seconds. */
export function drawRecoveryChart(canvas, series, isDark) {
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  if (series.length === 0) return;
  const pad = { left: 34, right: 10, top: 16, bottom: 18 };
  const from = series[0][0];
  const to = Math.max(60, series[series.length - 1][0]);
  const top = Math.ceil(Math.max(10, ...series.map(([, mine, left]) => Math.max(mine, left))) * 1.1 / 10) * 10;
  const x = (s) => pad.left + ((s - from) / (to - from)) * (w - pad.left - pad.right);
  const y = (food) => h - pad.bottom - (food / top) * (h - pad.top - pad.bottom);
  drawGrid(ctx, w, h, pad, isDark);
  const muted = isDark ? "#9da297" : "#625c51";
  const stroke = (color, width, dash, points) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.stroke();
    ctx.restore();
  };
  stroke(isDark ? "#e8e4d8" : "#24211b", 1.5, [], [[x(0), pad.top], [x(0), h - pad.bottom]]);
  stroke(muted, 1.5, [5, 3], series.map(([s, , left]) => [x(s), y(left)]));
  // Food is gold, as on the field
  stroke(isDark ? "#d8c65a" : "#6b5e12", 2, [], series.map(([s, mine]) => [x(s), y(mine)]));

  ctx.fillStyle = muted;
  ctx.font = labelFont();
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillText(String(top), pad.left - 4, pad.top);
  ctx.fillText("0", pad.left - 4, h - pad.bottom);
  ctx.textBaseline = "bottom";
  ctx.fillText(`${to} s`, w - pad.right, h - 3);
  ctx.textAlign = "left";
  ctx.fillText("ants removed", x(0) + 4, h - 3);
  // On a narrow chart the first time would touch that label, so it is left out
  const first = `${from} s`;
  if (pad.left + ctx.measureText(first).width + 8 <= x(0) + 4) ctx.fillText(first, pad.left, h - 3);
  ctx.textBaseline = "top";
  ctx.fillText("food per 30 s", pad.left + 4, 2);
}
