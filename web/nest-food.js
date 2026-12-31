// Food in the nest (key 32, docs/contract.md, "Places for food"): the seeds that lie in the cells, the seed an
// ant holds, and when to say that there is no room.

const COLS = 192;
const ROWS = 128;
const TAU = Math.PI * 2;
export const SEED_FILL = "#dcc04c";
export const SEED_EDGE = "#6b5e12";

// Flags of ant_read_nest_ants: an ant on the heap, and an ant with a load of food.
export const ON_HEAP = 2;
export const HAS_FOOD = 4;
// The cells the first room adds to the starter shaft.
export const ROOM_CELLS = 75;

export const NO_ROOM_TEXT = "No room for food. The ants must dig.";
export const WINDOW_TICKS = 300;
export const SEARCH_LIMIT = 100; // ticks an ant with food searches for a place
export const CELL_LOADS = 8; // the loads a cell holds
const SAMPLE_TICKS = 30;

// Where the seeds of one cell lie, from its middle, in cells: the first is the only seed of a cell with one.
export const PILE = [[0, 0.1], [-0.36, 0.22], [0.36, 0.2], [-0.18, -0.16], [0.2, -0.2], [-0.42, -0.2], [0.44, -0.16], [0, -0.42]];

/** One seed, pointed and shaded, added to the path of `ctx` and painted. `second` (colours): a diamond instead. */
export function drawSeed(ctx, x, y, r, angle, second) {
  ctx.fillStyle = second ? second.fill : SEED_FILL;
  ctx.strokeStyle = second ? second.edge : SEED_EDGE;
  ctx.lineWidth = r * 0.3;
  ctx.beginPath();
  if (second) {
    ctx.moveTo(x - r, y);
    ctx.lineTo(x, y - r * 0.8);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r * 0.8);
    ctx.closePath();
  } else ctx.ellipse(x, y, r, r * 0.66, angle, 0, TAU);
  ctx.fill();
  ctx.stroke();
}

/**
 * The seeds of every cell in view, 0 to 8 a cell, as one path. `ctx` maps device pixels, `ppc` of them to a
 * cell; `atX` and `atY` say where the middle of a cell is drawn. Returns how many seeds it drew.
 */
export function drawFood(ctx, food, view, ppc, dpr, atX, atY) {
  const r = Math.max(0.23 * ppc, 0.9 * dpr);
  const x0 = Math.max(0, Math.floor(view.x) - 1), x1 = Math.min(COLS - 1, Math.ceil(view.x + view.w) + 1);
  const y0 = Math.max(0, Math.floor(view.y) - 1), y1 = Math.min(ROWS - 1, Math.ceil(view.y + view.h) + 1);
  const seeds = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const loads = food[y * COLS + x];
      if (!loads) continue;
      const cx = atX(x, y), cy = atY(x, y);
      for (let k = 0; k < Math.min(loads, PILE.length); k++) seeds.push((cx + PILE[k][0] - view.x) * ppc, (cy + PILE[k][1] - view.y) * ppc);
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // Two fills, the darker a little larger: an outline for a third of what a stroke of hundreds of seeds costs.
  const edge = Math.max(0.35 * dpr, r * 0.2);
  for (const [colour, rx, ry] of [[SEED_EDGE, r + edge, r * 0.66 + edge], [SEED_FILL, r, r * 0.66]]) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    for (let i = 0; i < seeds.length; i += 2) {
      ctx.moveTo(seeds[i] + rx, seeds[i + 1]);
      ctx.ellipse(seeds[i], seeds[i + 1], rx, ry, 0, 0, TAU);
    }
    ctx.fill();
  }
  return seeds.length / 2;
}

/**
 * The rule of docs/research/nest-room-build.md ("Reads"): the ants with food in the nest over the loads put down
 * a tick, over the last 300 ticks, is how long an ant searches. Over 100 ticks, or nothing put down while ants
 * carry inside, there is no room; once true it stays true for 300 ticks. A long search alone can mean a crowd
 * or a long way, so it is only said while at least half of the places are taken (`full`, ours). `look` takes
 * the tick, the loads delivered so far, the carriers inside and `full`.
 */
export function createFoodWatch() {
  let seen = [];
  let until = -1; // said until this tick, so that the line does not come and go
  return {
    reset() {
      seen = [];
      until = -1;
    },
    look(tick, delivered, carriers, full = true) {
      const last = seen[seen.length - 1];
      // Another world, or a picture that was closed for a while: start again.
      if (last && (tick < last[0] || tick - last[0] > WINDOW_TICKS)) this.reset();
      if (!seen.length || tick - seen[seen.length - 1][0] >= SAMPLE_TICKS) seen.push([tick, delivered]);
      while (seen.length > 1 && tick - seen[1][0] >= WINDOW_TICKS) seen.shift();
      const [from, then] = seen[0];
      if (tick - from >= WINDOW_TICKS && carriers > 0) {
        const rate = (delivered - then) / (tick - from);
        if (rate <= 0 || carriers / rate > SEARCH_LIMIT) until = tick + WINDOW_TICKS;
      }
      if (!full) until = -1;
      return tick < until;
    },
  };
}
