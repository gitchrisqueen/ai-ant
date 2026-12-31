// "A" and "B" beside the nests, so colour is never the only sign of a colony. They are HTML over the
// canvas, placed as percentages of it, so nothing is measured while drawing.

import { THING_STRIDE } from "./engine.js";
import { beetleNear } from "./fights.js";

const NAMES = ["A", "B"];
// Room for the beetle's picture, in CSS pixels
const ASIDE = 24;

export function createLabels(canvas, colors) {
  const labels = NAMES.map((name) => {
    const el = document.createElement("span");
    el.className = "nest-label";
    el.textContent = name;
    el.hidden = true;
    el.setAttribute("aria-hidden", "true");
    el.style.cssText =
      "position:absolute;transform:translate(-50%,-100%);pointer-events:none;" +
      "padding:0 5px;border:2px solid currentColor;border-radius:4px;font:700 13px/15px system-ui,sans-serif";
    return el;
  });
  canvas.after(...labels);
  let shown = "";

  return {
    update({ things, thingCount, view, theme, fights }) {
      const pal = colors[theme === "dark" ? "dark" : "light"];
      const nests = [null, null];
      for (let o = 0; o < thingCount * THING_STRIDE; o += THING_STRIDE) {
        if (things[o] !== 3) continue;
        // Just above the nest's ring. With a beetle on the nest, clear of it: on the side away from it.
        const [nx, ny, radius] = [things[o + 1], things[o + 2], things[o + 3]];
        const beetle = beetleNear(fights, nx, ny, radius);
        const below = beetle && !beetleNear(fights, nx, ny + radius, radius);
        const x = (nx - view.x) / view.w;
        const y = (ny + (below ? radius + 2 : -radius - 2) - view.y) / view.h;
        const shift = below ? `${ASIDE}px` : `calc(-100% - ${beetle ? ASIDE : 0}px)`;
        if (x > 0 && x < 1 && y > 0 && y < 1.02) nests[things[o + 4] < 0.5 ? 0 : 1] = [x, y, shift];
      }
      const key = `${theme} ${nests.join(" ")}`;
      if (key === shown) return;
      shown = key;
      labels.forEach((el, i) => {
        el.hidden = !nests[i];
        if (!nests[i]) return;
        el.style.left = `${nests[i][0] * 100}%`;
        el.style.top = `${nests[i][1] * 100}%`;
        el.style.transform = `translate(-50%,${nests[i][2]})`;
        el.style.color = pal[i];
        el.style.background = pal[2];
      });
    },
  };
}
