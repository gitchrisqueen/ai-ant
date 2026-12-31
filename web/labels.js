// "A" and "B" beside the nests, so colour is never the only sign of a colony. In a world whose nests split
// (key 45) each nest carries its colony number instead, and so does a queen on her way. They are HTML over the
// canvas, placed as percentages of it, so nothing is measured while drawing.

import { THING_STRIDE, COLONY_SLOTS } from "./engine.js";
import { beetleNear } from "./fights.js";

const NAMES = ["A", "B"];
// The room a label takes, in pixels, with a small gap
const HIGH = 21;
// Room for the beetle's picture, in CSS pixels
const ASIDE = 24;
const wide = (text) => 14 + 9 * text.length;

/**
 * Moves labels so that none lies over another or past a side. `marks` is by slot: [x, y, text] with x and y as
 * parts of the picture, or null. A label sits above its point. A later one moves up, or down at the top edge.
 */
export function spread(marks, width, height) {
  const placed = [];
  return marks.map((mark) => {
    if (!mark || !width || !height) return mark;
    const [x, y, text] = mark;
    const half = wide(text) / 2;
    const left = Math.min(Math.max(x * width, half), width - half);
    const over = (bottom) => placed.find((p) => Math.abs(p.left - left) < p.half + half && Math.abs(p.bottom - bottom) < HIGH);
    let bottom = y * height;
    for (let step = -HIGH, hit = over(bottom); hit; hit = over(bottom)) {
      if (hit.bottom + step < HIGH) step = HIGH;
      bottom = hit.bottom + step;
    }
    placed.push({ left, bottom, half });
    return [left / width, bottom / height, text, ...mark.slice(3)];
  });
}

export function createLabels(canvas, colors) {
  const labels = Array.from({ length: COLONY_SLOTS }, () => {
    const el = document.createElement("span");
    el.className = "nest-label";
    el.hidden = true;
    el.setAttribute("aria-hidden", "true");
    el.style.cssText =
      "position:absolute;transform:translate(-50%,-100%);pointer-events:none;white-space:nowrap;" +
      "padding:0 5px;border:2px solid currentColor;border-radius:4px;font:700 13px/15px system-ui,sans-serif";
    return el;
  });
  canvas.after(...labels);
  let shown = "";

  return {
    update({ things, thingCount, colonies, view, theme, fights }) {
      const pal = colors[theme === "dark" ? "dark" : "light"];
      const marks = new Array(COLONY_SLOTS).fill(null);
      const place = (slot, text, wx, wy, shift = "-100%") => {
        const x = (wx - view.x) / view.w;
        const y = (wy - view.y) / view.h;
        if (x > 0 && x < 1 && y > 0 && y < 1.02) marks[slot] = [x, y, text, shift];
      };
      for (let o = 0; o < thingCount * THING_STRIDE; o += THING_STRIDE) {
        if (things[o] !== 3) continue;
        const slot = Math.round(things[o + 4]);
        const colony = colonies?.find((c) => c.slot === slot);
        // Just above the nest's ring. With a beetle on the nest, clear of it: on the side away from it.
        const [nx, ny, radius] = [things[o + 1], things[o + 2], things[o + 3]];
        const beetle = beetleNear(fights, nx, ny, radius);
        const below = beetle && !beetleNear(fights, nx, ny + radius, radius);
        const shift = below ? `${ASIDE}px` : beetle ? `calc(-100% - ${ASIDE}px)` : "-100%";
        const text = colony ? String(colony.number) : NAMES[slot];
        place(slot, text, nx, ny + (below ? radius + 2 : -radius - 2), shift);
      }
      // A walking queen has no nest yet: her label goes with her, and a filled ring marks the place
      for (const colony of colonies ?? []) {
        if (colony.walking) place(colony.slot, `\u265B ${colony.number}`, colony.x, colony.y - 4);
      }
      const key = `${theme} ${canvas.clientWidth} ${marks.join(" ")}`;
      if (key === shown) return;
      shown = key;
      const at = spread(marks, canvas.clientWidth, canvas.clientHeight);
      labels.forEach((el, i) => {
        el.hidden = !marks[i];
        if (!marks[i]) return;
        el.textContent = at[i][2];
        el.style.left = `${at[i][0] * 100}%`;
        el.style.top = `${at[i][1] * 100}%`;
        el.style.transform = `translate(-50%,${at[i][3]})`;
        el.style.color = pal[i];
        el.style.background = pal[COLONY_SLOTS];
      });
    },
  };
}
