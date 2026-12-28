import test from "node:test";
import assert from "node:assert/strict";
import { strokePoints } from "./stroke.js";

const gap = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

test("a fast drag leaves no step longer than half the brush", () => {
  for (const brush of [8, 24, 80]) {
    // one long jump, then short and uneven ones, as pointer events arrive
    const events = [{ x: 0, y: 0 }, { x: 700, y: 430 }, { x: 703, y: 431 }, { x: 40, y: 600 }, { x: 41, y: 600 }];
    let last = events[0];
    for (const event of events.slice(1)) {
      for (const point of strokePoints(last, event, brush / 2)) {
        assert.ok(gap(last, point) <= brush / 2 + 1e-9, `brush ${brush}: step of ${gap(last, point)}`);
        last = point;
      }
      // what is left over is shorter than a step, and the next event starts from the last point
      assert.ok(gap(last, event) < brush / 2, `brush ${brush}: ${gap(last, event)} left unplaced`);
    }
  }
});

test("a move shorter than a step places nothing", () => {
  assert.deepEqual(strokePoints({ x: 5, y: 5 }, { x: 9, y: 5 }, 12), []);
  assert.deepEqual(strokePoints({ x: 5, y: 5 }, { x: 5, y: 5 }, 12), []);
});
