// The top bar beside an open Settings sheet, and nest ants that walk at every speed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createNestMotion } from "./farm.js";

const source = (name) => readFileSync(new URL(name, import.meta.url), "utf8");

test("an open Settings sheet takes only the field out of use, not the top bar", () => {
  const app = source("app.js");
  const sync = app.slice(app.indexOf("function syncSheet()"), app.indexOf("function focusSheet()"));
  assert.match(sync, /inerted = modal \? \[document\.querySelector\("\.stage-col"\)\] : \[\];/);
  const header = source("index.html").split("</header>")[0];
  for (const id of ["btn-pause", "btn-menu", "btn-restart"]) assert.ok(header.includes(`id="${id}"`), id);
  assert.ok(!header.includes("stage-col"));
});

// At 4x on a 60 Hz screen an ant has a new cell in every frame. It once began its walk again each time and only turned.
for (const [hz, speed] of [[60, 1], [60, 4], [30, 1], [120, 16]]) {
  test(`a nest ant on a straight walk keeps up at ${speed}x and ${hz} frames a second`, () => {
    const motion = createNestMotion();
    const frame = 1000 / hz;
    const perFrame = (15 * speed) / hz; // cells: an ant takes a step in every second tick, and there are 30 a second
    const ant = new Float32Array([7, 100, 60, 4, 0]);
    const k = motion.place(ant, 0, 1000, frame, false);
    const x = motion.x[k];
    let stood = 0, behind = 0;
    for (let f = 1; f <= 60; f++) {
      const was = motion.x[k];
      ant[1] = 100 + Math.floor(f * perFrame);
      motion.place(ant, 0, 1000 + f * frame, frame, false);
      // The walk starts with the first new cell
      if (f * perFrame >= 2 && motion.x[k] === was) stood++;
      behind = Math.max(behind, ant[1] - 100 - (motion.x[k] - x));
    }
    assert.ok(stood <= 6, `stood still in ${stood} of 60 frames`);
    assert.ok(behind <= 2, `${behind.toFixed(2)} cells behind`);
  });
}
