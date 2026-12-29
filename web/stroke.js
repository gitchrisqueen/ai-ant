// The points a drag passes through, so that a fast one leaves no holes.

/** Points every `step` along the way from `from` to `to`, not including `from`. None if the way is shorter. */
export function strokePoints(from, to, step) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const points = [];
  for (let i = 1; i * step <= length; i++) {
    const t = (i * step) / length;
    points.push({ x: from.x + dx * t, y: from.y + dy * t });
  }
  return points;
}
