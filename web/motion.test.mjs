import test from "node:test";
import assert from "node:assert/strict";
import { createMotion, antLength, PACKED, STRIDE_SHARE, MAX_PHASE_STEP } from "./motion.js";

const view = { x: 0, y: 0, w: 1024, h: 640 };
// x, y, heading, state, colony, age, energy, id
const ant = (x, y, heading, id, state = 0, colony = 0) => [x, y, heading, state, colony, 0, 1, id];
const buffer = (...ants) => Float32Array.from(ants.flat());

function packed(motion, ants, count, { selected = -1, resting = true, within = view } = {}) {
  const out = new Float32Array(count * PACKED);
  const n = motion.pack(ants, count, within, 0, selected, resting, out);
  return Array.from({ length: n }, (_, i) => Array.from(out.subarray(i * PACKED, (i + 1) * PACKED)));
}

test("keeps the last tick's position and advances the legs with the distance walked", () => {
  const motion = createMotion();
  motion.update(buffer(ant(10, 20, 3, 7)), 1, 1, 0, 12);
  const [first] = packed(motion, buffer(ant(10, 20, 3, 7)), 1);
  assert.deepEqual(first.slice(0, 4), [10, 20, 10, 20]);

  const next = buffer(ant(11, 20, -3, 7));
  motion.update(next, 1, 2, 0, 12);
  const [second] = packed(motion, next, 1);
  assert.deepEqual(second.slice(0, 4), [10, 20, 11, 20]);
  assert.ok(Math.abs(second[5] - (Math.PI * 2 - 6)) < 1e-5, `turns the short way, got ${second[5]}`);
  const walked = (second[6] - first[6] + 1) % 1;
  assert.ok(Math.abs(walked - 1 / (STRIDE_SHARE * 12)) < 1e-5, `phase moved ${walked}`);
});

test("a new copy of the same tick moves nothing, and a long way is capped", () => {
  const motion = createMotion();
  motion.update(buffer(ant(10, 20, 0, 1)), 1, 1, 0, 12);
  motion.update(buffer(ant(30, 20, 0, 1)), 1, 2, 0, 12);
  const [walked] = packed(motion, buffer(ant(30, 20, 0, 1)), 1);
  motion.update(buffer(ant(30, 20, 0, 1)), 1, 2, 0, 12);
  assert.deepEqual(packed(motion, buffer(ant(30, 20, 0, 1)), 1)[0], walked);
  const start = (1 * 0.6180339887) % 1;
  assert.ok(Math.abs(walked[6] - ((start + MAX_PHASE_STEP) % 1)) < 1e-5);
});

test("another world, or a reused id far away, starts fresh", () => {
  const motion = createMotion();
  motion.update(buffer(ant(10, 20, 0, 1)), 1, 9, 0, 12);
  motion.update(buffer(ant(12, 20, 0, 1)), 1, 1, 1, 12);
  assert.deepEqual(packed(motion, buffer(ant(12, 20, 0, 1)), 1)[0].slice(0, 4), [12, 20, 12, 20]);
  motion.update(buffer(ant(500, 20, 0, 1)), 1, 2, 1, 12);
  assert.deepEqual(packed(motion, buffer(ant(500, 20, 0, 1)), 1)[0].slice(0, 4), [500, 20, 500, 20]);
});

test("leaves out ants off camera and resting ants, but never the selected one, and packs the flags", () => {
  const motion = createMotion();
  const ants = buffer(ant(10, 10, 0, 1, 1, 1), ant(900, 10, 0, 2), ant(20, 20, 0, 3, 2));
  motion.update(ants, 3, 1, 0, 12);
  const within = { x: 0, y: 0, w: 100, h: 100 };
  const seen = packed(motion, ants, 3, { resting: false, within });
  assert.equal(seen.length, 1);
  assert.equal(seen[0][7], 1 + 2 * 1 + 16 * 1); // colony B, carrying, variant 1
  const withSelected = packed(motion, ants, 3, { resting: false, selected: 3, within });
  assert.equal(withSelected.length, 2);
  assert.equal(withSelected[1][7], 2 * 2 + 8 + 16 * 3);
});

test("ant length shrinks with zoom and crowds, and never under 10 device pixels", () => {
  assert.equal(antLength(1, 100, 10), 12);
  assert.equal(antLength(8, 100, 10), 8);
  assert.equal(antLength(1, 6000, 10), 9);
  assert.equal(antLength(1, 100, 0.5), 20);
});
