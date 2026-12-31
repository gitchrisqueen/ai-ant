// "A" and "B" beside the nests, so colour is never the only sign of a colony. In a world whose nests split
// (key 45) each nest carries its colony number instead, and so does a queen on her way. They are HTML over the
// canvas, placed as percentages of it, so nothing is measured while drawing.

import { THING_STRIDE, COLONY_SLOTS } from "./engine.js";

const NAMES = ["A", "B"];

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
    update({ things, thingCount, colonies, view, theme }) {
      const pal = colors[theme === "dark" ? "dark" : "light"];
      const marks = new Array(COLONY_SLOTS).fill(null);
      const place = (slot, text, wx, wy) => {
        const x = (wx - view.x) / view.w;
        const y = (wy - view.y) / view.h;
        if (x > 0 && x < 1 && y > 0 && y < 1.02) marks[slot] = [x, y, text];
      };
      for (let o = 0; o < thingCount * THING_STRIDE; o += THING_STRIDE) {
        if (things[o] !== 3) continue;
        const slot = Math.round(things[o + 4]);
        const colony = colonies?.find((c) => c.slot === slot);
        // Just above the nest's ring
        place(slot, colony ? String(colony.number) : NAMES[slot], things[o + 1], things[o + 2] - things[o + 3] - 2);
      }
      // A walking queen has no nest yet: her label goes with her, and a filled ring marks the place
      for (const colony of colonies ?? []) {
        if (colony.walking) place(colony.slot, `\u265B ${colony.number}`, colony.x, colony.y - 4);
      }
      const key = `${theme} ${marks.join(" ")}`;
      if (key === shown) return;
      shown = key;
      labels.forEach((el, i) => {
        el.hidden = !marks[i];
        if (!marks[i]) return;
        el.textContent = marks[i][2];
        el.style.left = `${marks[i][0] * 100}%`;
        el.style.top = `${marks[i][1] * 100}%`;
        el.style.color = pal[i];
        el.style.background = pal[COLONY_SLOTS];
      });
    },
  };
}
