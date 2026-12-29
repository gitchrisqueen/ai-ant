// Lightweight Canvas 2D scientific instrument charts (no external libraries).
// Draws population & food over time, plus generation & mean trait genes (0..7) over time.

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

const GENE_COLORS_LIGHT = [
  "#7a2508",
  "#0a3a5e",
  "#3b7a38",
  "#7a5a1e",
  "#6e4369",
  "#2f6f5e",
  "#8c3b3b",
  "#4c5f7a",
];

const GENE_COLORS_DARK = [
  "#ffb27a",
  "#8fd3ff",
  "#73cc6e",
  "#d9b25f",
  "#c48ebf",
  "#5cc4a9",
  "#e07b7b",
  "#89a9d6",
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

export function drawGenesChart(canvas, history, colonyIndex, isDark) {
  if (!canvas) return;
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.clearRect(0, 0, w, h);

  const pad = { left: 28, right: 8, top: 8, bottom: 16 };
  drawGrid(ctx, w, h, pad, isDark);

  const palette = isDark ? GENE_COLORS_DARK : GENE_COLORS_LIGHT;
  const key = colonyIndex === 1 ? "genes1" : "genes0";

  for (let g = 0; g < 8; g++) {
    drawLine(ctx, history, (s) => (s[key] ? s[key][g] : 0), 1.0, w, h, pad, palette[g], false);
  }

  // Axis labels (0.0 .. 1.0)
  ctx.fillStyle = isDark ? "#9da297" : "#625c51";
  ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText("1.0", pad.left - 4, pad.top - 2);
  ctx.textBaseline = "middle";
  ctx.fillText("0.5", pad.left - 4, pad.top + (h - pad.top - pad.bottom) / 2);
  ctx.textBaseline = "bottom";
  ctx.fillText("0.0", pad.left - 4, h - pad.bottom + 2);

  if (history.length > 0) {
    const last = history[history.length - 1];
    const gen = colonyIndex === 1 ? last.gen1 : last.gen0;
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    // 0 with a queen, so it is left out.
    if (gen > 0) ctx.fillText(`mean gen ${gen.toFixed(1)}`, w - pad.right, h - 2);
  }
}

export function getGeneColor(index, isDark) {
  const pal = isDark ? GENE_COLORS_DARK : GENE_COLORS_LIGHT;
  return pal[index % pal.length];
}

/** The food rate around a cut: `series` is [seconds since the cut, rate], `before` the rate it had. */
export function drawRecoveryChart(canvas, series, before, share, back, isDark) {
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.clearRect(0, 0, w, h);
  if (series.length === 0) return;
  const pad = { left: 34, right: 10, top: 16, bottom: 18 };
  const from = series[0][0];
  const to = Math.max(60, series[series.length - 1][0]);
  const top = Math.ceil(Math.max(before * 1.25, ...series.map(([, rate]) => rate)) / 10) * 10;
  const x = (s) => pad.left + ((s - from) / (to - from)) * (w - pad.left - pad.right);
  const y = (rate) => h - pad.bottom - (rate / top) * (h - pad.top - pad.bottom);
  drawGrid(ctx, w, h, pad, isDark);
  const ink = isDark ? "#e8e4d8" : "#24211b";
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
  stroke(muted, 1, [4, 3], [[pad.left, y(before * share)], [w - pad.right, y(before * share)]]);
  stroke(isDark ? "#ff7db4" : "#a3195b", 1.5, [], [[x(0), pad.top], [x(0), h - pad.bottom]]);
  if (back !== null) stroke(ink, 1, [2, 2], [[x(back), pad.top], [x(back), h - pad.bottom]]);
  // Food is gold, as on the field
  stroke(isDark ? "#d8c65a" : "#6b5e12", 2, [], series.map(([s, rate]) => [x(s), y(rate)]));

  ctx.fillStyle = muted;
  ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillText(String(top), pad.left - 4, pad.top);
  ctx.fillText("0", pad.left - 4, h - pad.bottom);
  const label = `${Math.round(share * 100)}% of before`;
  const width = ctx.measureText(label).width;
  // On its own patch of ground, so that the food line does not run through the words
  ctx.fillStyle = isDark ? "#151815" : "#efe7d8";
  ctx.fillRect(w - pad.right - width - 3, y(before * share) + 3, width + 6, 12);
  ctx.fillStyle = muted;
  ctx.fillText(label, w - pad.right, y(before * share) + 9);
  ctx.textBaseline = "bottom";
  ctx.fillText(`${to} s`, w - pad.right, h - 3);
  ctx.textAlign = "left";
  ctx.fillText(`${from} s`, pad.left, h - 3);
  ctx.textAlign = "center";
  ctx.fillText("cut", x(0), h - 3);
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.fillText("food per 10 s", pad.left + 4, 2);
}
