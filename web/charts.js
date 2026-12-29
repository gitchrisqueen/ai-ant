// Lightweight Canvas 2D scientific instrument charts (no external libraries).
// Draws population & food over time, and the numbers behind the trait bars.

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

export function drawPopulationChart(canvas, history, hasColony1, isDark) {
  if (!canvas) return;
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.clearRect(0, 0, w, h);

  // The top padding holds the food label, clear of a dashed line that reaches the maximum.
  const pad = { left: 34, right: 8, top: 18, bottom: 16 };
  drawGrid(ctx, w, h, pad, isDark);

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
  const food1Col = isDark ? "#9f9242" : "#a8901c";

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
  ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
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

/** 5th and 95th percentile of one trait, so the range holds 9 in 10 of the ants. Null without ants. */
export function traitSpread(samples, scratch = new Float32Array(samples.length)) {
  const n = samples.length;
  if (n === 0) return null;
  scratch.set(samples);
  const sorted = scratch.subarray(0, n).sort();
  return [sorted[Math.round(0.05 * (n - 1))], sorted[Math.round(0.95 * (n - 1))]];
}

/**
 * Trait k as the queen and her mate pass it on, on average: an egg takes set A or set B, then averages
 * that with the mate's set M (core/world.blood, queen_child). `queen` is ant_read_queen's A, B, M.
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
