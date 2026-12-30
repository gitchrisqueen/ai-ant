// The four worlds of the Arena (issue 80). A world is a list of events: food, wall and clear. It is made from
// the seed alone and put into a match through the engine's normal inputs, so the engine does not change.

export const WORLD_WIDTH = 640;
export const WORLD_HEIGHT = 400;
export const WORLD_TICKS = 7200; // 4 minutes
export const PER_SECOND = 30;
// Key 2 is new food: off, so that a world holds only what its events put there.
export const WORLD_KEYS = Object.freeze({ 2: 0 });
export const NESTS = Object.freeze([Object.freeze({ x: 160, y: 200 }), Object.freeze({ x: 480, y: 200 })]);
// Two routes: the two walls, their circles, and the width of a gap
export const WALL_X = Object.freeze([240, 400]);
export const WALL_RADIUS = 9;
const WALL_STEP = 14;
export const GAP = 50;

// The engine's input kinds, and the field of an event that goes in as the input's value
const INPUTS = Object.freeze({ food: [1, "amount"], wall: [2, "radius"], clear: [3, "radius"] });

/** The events in the order they happen. An event of an unknown kind, or with a missing number, is refused. */
export function checkEvents(events) {
  const list = events.map((event) => {
    const input = Object.hasOwn(INPUTS, event.kind) ? INPUTS[event.kind] : null;
    if (!input) throw new Error(`unknown world event: ${String(event.kind)}`);
    const numbers = [event.at, event.x, event.y, event[input[1]]];
    if (!numbers.every(Number.isFinite) || !Number.isInteger(event.at) || event.at < 0) {
      throw new Error(`a ${event.kind} event needs a tick, a place and a size`);
    }
    return event;
  });
  return list.sort((a, b) => a.at - b.at); // events of one tick keep their order
}

/** The engine, with a world's events put into every new world at their ticks. */
export function withEvents(engine, events) {
  const list = checkEvents(events);
  return {
    ...engine,
    create(options) {
      const world = engine.create(options);
      if (!world) return world;
      let tick = 0;
      let next = 0;
      const happen = () => {
        for (; next < list.length && list[next].at <= tick; next++) {
          const event = list[next];
          const [kind, value] = INPUTS[event.kind];
          // A refused wall would leave a gap open, so it is never passed over.
          if (!world.input(kind, event.x, event.y, event[value])) throw new Error(`the engine refused a ${event.kind}`);
        }
      };
      happen();
      return {
        ...world,
        step(ticks) {
          for (let left = ticks; left > 0; ) {
            const run = next < list.length ? Math.min(left, list[next].at - tick) : left;
            tick = Number(world.step(run));
            left -= run;
            happen();
          }
          return tick;
        },
      };
    },
  };
}

/**
 * A world of this size as the page's drawing expects it: a scent map of the page's own size, with this world's
 * map in its upper left corner.
 */
export function padScent(world, width, height, pageColumns) {
  const columns = width >> 2;
  const own = new Uint8Array(columns * (height >> 2));
  return {
    ...world,
    readField(colony, channel, out) {
      const read = world.readField(colony, channel, own);
      out.fill(0);
      for (let row = 0; row < height >> 2; row++) out.set(own.subarray(row * columns, (row + 1) * columns), row * pageColumns);
      return read;
    },
  };
}

// The same numbers for the same seed and world, everywhere: mulberry32
function dice(seed, salt) {
  let state = (seed ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (random, from, to) => from + random() * (to - from);
const seconds = (s) => Math.round(s * PER_SECOND);
const food = (at, x, y, amount) => ({ at, kind: "food", x, y, amount });
const wall = (at, x, y) => ({ at, kind: "wall", x, y, radius: WALL_RADIUS });
// The engine puts its own first heaps into every new world, so each world starts by taking them away.
const clear = (at) => ({ at, kind: "clear", x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, radius: 1000 });
const mirrored = (at, x, y, amount) => [food(at, x, y, amount), food(at, WORLD_WIDTH - x, y, amount)];
/** A heap at a random angle and distance around the left nest, and its mirror image on the right. */
function ring(random, at, amount, near = 70, far = 135) {
  const angle = between(random, 0, 2 * Math.PI);
  const distance = between(random, near, far);
  return mirrored(at, NESTS[0].x + distance * Math.cos(angle), NESTS[0].y + distance * Math.sin(angle), amount);
}

/** `[from, to]` of one wall column, as circles that overlap. */
function column(at, x, from, to) {
  const out = [];
  for (let y = from + WALL_RADIUS; y < to - WALL_RADIUS; y += WALL_STEP) out.push(wall(at, x, y));
  out.push(wall(at, x, to - WALL_RADIUS));
  return out;
}

function meadow(random) {
  const out = [clear(0)];
  for (let i = 0; i < 6; i++) out.push(...ring(random, 0, 40));
  for (let at = seconds(8); at < WORLD_TICKS; at += seconds(8)) out.push(...ring(random, at, 40));
  return out;
}

function farSide(random) {
  const left = random() < 0.5;
  const out = [clear(0)];
  for (let i = 0; i < 4; i++) {
    const in_ = between(random, 25, 70);
    out.push(food(0, left ? in_ : WORLD_WIDTH - in_, between(random, 25, 75) + i * 100, 1200));
  }
  return out;
}

/** What Two routes draws from the seed: where the near and far gap are, and when the near one closes. */
export function routes(seed) {
  const random = dice(seed, 3);
  const up = random() < 0.5; // which end the near gap is measured from
  const middle = between(random, 130, 170);
  const closes = seconds(between(random, 80, 120));
  const y = (from) => (up ? from : WORLD_HEIGHT - from);
  return { up, middle, closes, near: y(middle), far: y(WORLD_HEIGHT - GAP / 2), random };
}

function twoRoutes(_, seed) {
  const { up, middle, closes, near, random } = routes(seed);
  const flip = (event) => (up ? event : { ...event, y: WORLD_HEIGHT - event.y });
  const out = [clear(0)];
  for (const x of WALL_X) {
    out.push(...[...column(0, x, 0, middle - GAP / 2), ...column(0, x, middle + GAP / 2, WORLD_HEIGHT - GAP)].map(flip));
    // A little longer than the gap, so that it overlaps the wall on both sides
    out.push(...column(closes, x, middle - GAP / 2 - 4, middle + GAP / 2 + 4).map(flip));
  }
  out.push(food(0, WORLD_WIDTH / 2, near, 8000));
  for (let at = 0; at < WORLD_TICKS; at += seconds(15)) out.push(...ring(random, at, 12, 35, 60));
  return out;
}

function feast(random) {
  const out = [clear(0)];
  for (let start = 0; start < WORLD_TICKS; ) {
    for (let i = 0; i < 9; i++) out.push(...ring(random, start, 60));
    const gone = start + seconds(25);
    if (gone < WORLD_TICKS) out.push(clear(gone));
    start = gone + seconds(between(random, 50, 80));
  }
  // After the feasts in the list, so that a crumb of the same tick as a clear stays
  for (let at = 0; at < WORLD_TICKS; at += seconds(15)) out.push(...ring(random, at, 5));
  return out;
}

const made = (id, salt, name, about, build) =>
  Object.freeze({ id, name, about, events: (seed) => checkEvents(build(dice(seed, salt), seed)) });

export const WORLDS = Object.freeze([
  made("meadow", 1, "Meadow", "Many small heaps around each nest, and one more every 8 seconds.", meadow),
  made("far-side", 2, "Far side", "Big heaps along one edge, so one nest is much closer to them.", farSide),
  made("two-routes", 3, "Two routes", "Walls between the nests and one big heap in the middle. The near gap closes part way.", twoRoutes),
  made("feast", 4, "Feast and famine", "Plenty of food for 25 seconds, then only crumbs until the next feast.", feast),
]);

/**
 * The heaps that a nest has no way to, on a grid of 4 units, as `{ nest, tick, x, y }`: checked with the walls
 * as they stand before and after each event that changes them. An empty list means every heap can be reached.
 */
export function unreachable(events, width = WORLD_WIDTH, height = WORLD_HEIGHT) {
  const list = checkEvents(events);
  const columns = Math.ceil(width / 4);
  const rows = Math.ceil(height / 4);
  const heaps = list.filter((event) => event.kind === "food");
  const states = [{ tick: 0, walls: [] }];
  let walls = [];
  for (const [i, event] of list.entries()) {
    if (event.kind === "food") continue;
    walls = event.kind === "wall" ? [...walls, event] : walls.filter((w) => Math.hypot(w.x - event.x, w.y - event.y) > event.radius + w.radius);
    if (list[i + 1]?.at !== event.at || list[i + 1].kind === "food") states.push({ tick: event.at, walls });
  }
  const cell = (x, y) => Math.min(rows - 1, Math.floor(y / 4)) * columns + Math.min(columns - 1, Math.floor(x / 4));
  const out = [];
  for (const state of states) {
    const blocked = new Uint8Array(columns * rows);
    for (const w of state.walls) {
      for (let i = 0; i < blocked.length; i++) {
        const dx = (i % columns) * 4 + 2 - w.x;
        const dy = Math.floor(i / columns) * 4 + 2 - w.y;
        if (dx * dx + dy * dy <= w.radius * w.radius) blocked[i] = 1;
      }
    }
    for (const [nest, { x, y }] of NESTS.entries()) {
      const seen = new Uint8Array(blocked.length);
      const open = [cell(x, y)];
      seen[open[0]] = 1;
      while (open.length) {
        const at = open.pop();
        const column_ = at % columns;
        for (const to of [column_ > 0 ? at - 1 : -1, column_ < columns - 1 ? at + 1 : -1, at - columns, at + columns]) {
          if (to >= 0 && to < blocked.length && !seen[to] && !blocked[to]) {
            seen[to] = 1;
            open.push(to);
          }
        }
      }
      for (const heap of heaps) {
        if (!seen[cell(heap.x, heap.y)]) out.push({ nest, tick: state.tick, x: heap.x, y: heap.y });
      }
    }
  }
  return out;
}
