// What waits for a restart, the top bar beside an open Settings sheet, and nest ants that walk at every speed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RESTART_CHOICES, waitingLine } from "./recording.js";
import { createNestMotion } from "./farm.js";

const source = (name) => readFileSync(new URL(name, import.meta.url), "utf8");

test("a changed choice waits for a restart, and a choice put back does not", () => {
  const touched = new Set(["check-war"]);
  assert.equal(waitingLine(touched, {}, { 40: 1 }), "Waits for a restart: War on.");
  assert.equal(waitingLine(touched, { 40: 1 }, {}), "Waits for a restart: War off.");
  assert.equal(waitingLine(touched, { 40: 1 }, { 40: 1 }), "");
});

test("only what the visitor touched is named, each part once", () => {
  const wanted = { 38: 1, 40: 1, 35: 60, 36: 120 };
  assert.equal(waitingLine(new Set(), {}, wanted), "");
  assert.equal(
    waitingLine(new Set(["check-harvest", "slider-key-35", "slider-key-36"]), {}, wanted),
    "Waits for a restart: Two harvests on, Spiders.",
  );
});

test("Two harvests is on with either food harmful", () => {
  assert.equal(waitingLine(new Set(["check-harvest"]), { 38: 2 }, { 38: 1 }), "");
});

test("every control that waits for a restart is on the page, and its line says so", () => {
  const page = source("index.html");
  for (const id of Object.keys(RESTART_CHOICES)) {
    const tag = page.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))?.[0];
    const line = tag?.match(/aria-describedby="([a-z]+-when)/)?.[1];
    assert.ok(line, `${id} names its line`);
    assert.match(page, new RegExp(`id="${line}">A change here needs a restart\\.`), id);
  }
});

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

test("a choice that waits is also said aloud, in the region that Settings always has", () => {
  const app = source("app.js");
  assert.match(app, /const said = restartNeededText\.textContent \|\| "No choice waits for a restart\.";/);
  assert.match(source("index.html"), /<p id="sheet-status" class="visually-hidden" role="status"><\/p>/);
});
