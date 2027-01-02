// What the drawing remembers about each ant from one tick to the next, so it can move smoothly and
// walk without sliding. It packs 8 floats per ant for the GPU:
//   old x, old y, new x, new y, old heading, turn, walk phase, flags
// flags = (colony & 1) + 2 * state + 8 * selected + 16 * variant + 128 * (colony >> 1) 
// + 1024 * second food (Two harvests)

import { ANT_STRIDE, THING_STRIDE } from "./engine.js";

export const PACKED = 8;
// One full step cycle per this share of an ant's length
export const STRIDE_SHARE = 0.53;
export const MAX_PHASE_STEP = 0.35;

const SLOTS = 65536;
const TELEPORT = 40; // world units. Further than this in one update is a new ant, not a walk
const TAU = Math.PI * 2;

export function createMotion() {
  const id = new Uint32Array(SLOTS);
  const oldX = new Float32Array(SLOTS);
  const oldY = new Float32Array(SLOTS);
  const oldH = new Float32Array(SLOTS);
  const newX = new Float32Array(SLOTS);
  const newY = new Float32Array(SLOTS);
  const newH = new Float32Array(SLOTS);
  const phase = new Float32Array(SLOTS);
  const wasInside = new Uint8Array(SLOTS);
  const nestX = new Float32Array(8);
  const nestY = new Float32Array(8);
  const hasNest = new Uint8Array(8);
  let tick = -1;
  let epoch = -1;

  const isBeetleCalled = (moods, moodCount, i) =>
    Boolean(moods && i < moodCount && ((moods[i] & 7) === 1 || (moods[i] & 7) === 2));

  return {
    /** Take in a fresh copy of the ants. `length` is the drawn ant length in world units. */
    update(ants, count, nextTick, nextEpoch, length, moods, moodCount = 0, things, thingCount = 0) {
      if (nextEpoch !== epoch || nextTick < tick) {
        id.fill(0); // another world
        wasInside.fill(0);
      }
      const stepped = nextTick !== tick;
      tick = nextTick;
      epoch = nextEpoch;
      hasNest.fill(0);
      if (things && thingCount > 0) {
        for (let o = 0; o < thingCount * THING_STRIDE; o += THING_STRIDE) {
          if (things[o] !== 3) continue;
          const slot = Math.round(things[o + 4]);
          if (slot >= 0 && slot < 8) {
            nestX[slot] = things[o + 1];
            nestY[slot] = things[o + 2];
            hasNest[slot] = 1;
          }
        }
      }
      for (let i = 0; i < count; i++) {
        const o = i * ANT_STRIDE;
        const x = ants[o];
        const y = ants[o + 1];
        const h = ants[o + 2];
        const state = Math.round(ants[o + 3]);
        const col = Math.round(ants[o + 4]);
        const ant = ants[o + 7] >>> 0;
        const k = ant & (SLOTS - 1);
        const inside = state === 2 && !isBeetleCalled(moods, moodCount, i);
        if (inside) {
          id[k] = ant;
          wasInside[k] = 1;
          const ox = hasNest[col] ? nestX[col] : x;
          const oy = hasNest[col] ? nestY[col] : y;
          oldX[k] = newX[k] = ox;
          oldY[k] = newY[k] = oy;
          oldH[k] = newH[k] = h;
          continue;
        }
        const emerged = id[k] === ant && wasInside[k] === 1;
        wasInside[k] = 0;
        const jump = Math.abs(x - newX[k]) + Math.abs(y - newY[k]);
        if (emerged) {
          // Appear from the nest opening rather than from a stale interior position.
          const near = hasNest[col] && Math.hypot(x - nestX[col], y - nestY[col]) <= TELEPORT;
          oldX[k] = near ? nestX[col] : x;
          oldY[k] = near ? nestY[col] : y;
          oldH[k] = h;
          phase[k] = (ant * 0.6180339887) % 1;
        } else if (id[k] !== ant || jump > TELEPORT) {
          id[k] = ant;
          oldX[k] = x;
          oldY[k] = y;
          oldH[k] = h;
          phase[k] = (ant * 0.6180339887) % 1; // so neighbours are not in step
        } else if (stepped) {
          oldX[k] = newX[k];
          oldY[k] = newY[k];
          oldH[k] = newH[k];
          const moved = Math.hypot(x - oldX[k], y - oldY[k]);
          phase[k] = (phase[k] + Math.min(moved / (STRIDE_SHARE * length), MAX_PHASE_STEP)) % 1;
        }
        newX[k] = x;
        newY[k] = y;
        newH[k] = h;
      }
    },

    /**
     * Write the ants inside `view` (with `margin` around it) into `out` and return how many.
     * Resting ants are left out when `resting` is false, except the selected one or those called out by a beetle.
     */
    pack(ants, count, view, margin, selectedId, resting, out, kinds, moods, moodCount = 0) {
      const x0 = view.x - margin;
      const y0 = view.y - margin;
      const x1 = view.x + view.w + margin;
      const y1 = view.y + view.h + margin;
      let n = 0;
      for (let i = 0; i < count; i++) {
        const o = i * ANT_STRIDE;
        const x = ants[o];
        const y = ants[o + 1];
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        const state = Math.round(ants[o + 3]);
        const ant = ants[o + 7] >>> 0;
        const selected = ant === selectedId ? 1 : 0;
        const calledOut = state === 2 && isBeetleCalled(moods, moodCount, i);
        if (state === 2 && !calledOut && !resting && !selected) continue;
        const k = ant & (SLOTS - 1);
        let turn = newH[k] - oldH[k];
        turn -= TAU * Math.round(turn / TAU);
        const w = n * PACKED;
        out[w] = oldX[k];
        out[w + 1] = oldY[k];
        out[w + 2] = newX[k];
        out[w + 3] = newY[k];
        out[w + 4] = oldH[k];
        out[w + 5] = turn;
        out[w + 6] = phase[k];
        const colony = ants[o + 4];
        const second = kinds?.[i] === 2 ? 1024 : 0;
        const drawState = calledOut ? 0 : state;
        out[w + 7] = (colony & 1) + 2 * drawState + 8 * selected + 16 * (ant % 8) + 128 * (colony >> 1) + second;
        n++;
      }
      return n;
    },
  };
}

/** Ant length in world units: 12 at 1x, 8 at 8x, smaller in big colonies, 10 device pixels at least. */
export function antLength(zoom, count, pxPerUnit) {
  const byZoom = 12 - (4 * Math.log2(Math.max(1, zoom))) / 3;
  const crowd = 1 - 0.25 * Math.min(1, Math.max(0, (count - 2000) / 4000));
  return Math.max(byZoom * crowd, 10 / pxPerUnit);
}
