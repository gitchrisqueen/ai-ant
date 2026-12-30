// Two routes (issue 80): the loads the left colony carries home, counted by the gap each came through.
// It only reads the world, so it cannot change a match.
import { ANT_STRIDE } from "./engine.js";
import { NESTS, PER_SECOND, WALL_X, WORLD_TICKS } from "./arena-worlds.js";

export const BUCKET = 10 * PER_SECOND;
// The ticks between two looks. An ant moves a few units in this time, far less than the reach at the nest.
export const LOOK = 4;
const CARRY = 1; // STATE_CARRY in core/world.blood
const AT_NEST = 40; // the nest's radius is 24

/** `gaps` comes from routes(seed). `look(world, tick)` after each step of at most LOOK ticks. */
export function createRouteCount({ near, far, closes }) {
  const ants = new Map(); // id -> { x, carry, gap }
  let buffer = new Float32Array(1024 * ANT_STRIDE);
  const loads = []; // { tick, gap: "near" | "far" }
  return {
    closes,
    loads,
    look(world, tick) {
      let count = world.readAnts(buffer);
      while (count * ANT_STRIDE > buffer.length) {
        buffer = new Float32Array(buffer.length * 2);
        count = world.readAnts(buffer);
      }
      for (let i = 0; i < count; i++) {
        const at = i * ANT_STRIDE;
        if (buffer[at + 4] !== 0) continue;
        const [x, y] = [buffer[at], buffer[at + 1]];
        const carry = buffer[at + 3] === CARRY;
        const id = buffer[at + 7];
        const ant = ants.get(id);
        if (!ant) {
          ants.set(id, { x, carry, gap: null });
          continue;
        }
        if (carry && ant.x >= WALL_X[0] && x < WALL_X[0]) ant.gap = Math.abs(y - near) < Math.abs(y - far) ? "near" : "far";
        if (ant.carry && !carry) {
          if (ant.gap && Math.hypot(x - NESTS[0].x, y - NESTS[0].y) < AT_NEST) loads.push({ tick, gap: ant.gap });
          ant.gap = null;
        }
        ant.x = x;
        ant.carry = carry;
      }
    },
  };
}

/** How many loads came through `gap` from tick `from` up to tick `to`. */
export const loadsBetween = (loads, gap, from, to) => loads.filter((l) => l.gap === gap && l.tick >= from && l.tick < to).length;

/** The loads of each 10 seconds, as `[near, far]`. A load of the very last tick counts in the last one. */
export function buckets(loads, ticks = WORLD_TICKS) {
  const out = Array.from({ length: Math.ceil(ticks / BUCKET) }, () => [0, 0]);
  for (const { tick, gap } of loads) out[Math.min(out.length - 1, Math.floor(tick / BUCKET))][gap === "near" ? 0 : 1]++;
  return out;
}
