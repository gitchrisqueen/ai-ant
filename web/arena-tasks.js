// The five tasks of the Arena: one colony alone on the left, and the seconds it needs to reach a goal.
// Each task is ranked on its own. The times are never added up, and no match result depends on them.
// Why these five: docs/research/thesis.md.
import { createRound } from "./arena-rounds.js";
import { PER_SECOND, WORLDS, WORLD_TICKS, routes } from "./arena-worlds.js";

export const SECONDS = WORLD_TICKS / PER_SECOND;
// Stats 1 and 10 of core: adults alive, and loads brought home so far
const STATS = 23;
const ADULTS = 1;
const FOOD = 10;

const task = (id, name, world, goal, text) => Object.freeze({ id, name, world, goal, text });

export const TASKS = Object.freeze([
  task("haul", "Haul", "far-side", 300, "Seconds until 300 loads are home, in the world Far side."),
  task("gather", "Gather", "meadow", 1100, "Seconds until 1,100 loads are home, in the world Meadow."),
  task("grow", "Grow", "meadow", 210, "Seconds until 210 ants are alive, in the world Meadow."),
  task("new-way", "New way", "two-routes", 100,
    "In Two routes, seconds from the near gap closing until 100 loads came through the far gap."),
  task("lean-times", "Lean times", "feast", 690, "Seconds until 690 loads are home, in the world Feast and famine."),
]);

/**
 * Seconds from second `from` until the counts of each second add up to `target`. If they never do, the time
 * is all that was left of the match.
 */
export function until(counts, target, from = 0) {
  let sum = 0;
  for (let i = from; i < counts.length; i++) {
    sum += counts[i];
    if (sum >= target) return { time: i + 1 - from, reached: true };
  }
  return { time: counts.length - from, reached: false };
}

/** The same for a level, such as the adults alive at the end of each second. */
export function level(values, target) {
  const at = values.findIndex((value) => value >= target);
  return at < 0 ? { time: values.length, reached: false } : { time: at + 1, reached: true };
}

/** The first whole second with the near gap of Two routes closed. */
export const closes = (seed) => Math.ceil(routes(seed).closes / PER_SECOND);

/** The time of one task, from what `playSolo` kept of the task's world. */
export function timeOf(id, run, seed) {
  const { goal } = TASKS.find((one) => one.id === id);
  if (id === "grow") return level(run.adults, goal);
  if (id === "new-way") return until(run.far, goal, closes(seed));
  return until(run.food, goal);
}

/**
 * One whole solo round with rules 2, as the Arena page plays it. Keeps, for each second, the loads brought home
 * and the adults alive, and in Two routes the loads that came through the far gap.
 */
export function playSolo(arena, engine, entry, { seed, world }) {
  let inner = null;
  const watched = { ...engine, create: (options) => (inner = engine.create(options)) };
  const round = createRound(arena, watched, [entry, null], { seed, world, rules: 2 });
  const stats = new Float32Array(STATS);
  const food = [];
  const adults = [];
  let brought = 0;
  try {
    for (let done = false; !done; ) {
      done = round.step(PER_SECOND).done;
      let total;
      let alive;
      if (done) {
        // The last step frees the world, so its numbers come from the result
        ({ food: total, ants: alive } = round.result().sides[0]);
      } else {
        inner.readStats(0, stats);
        total = stats[FOOD];
        alive = stats[ADULTS];
      }
      food.push(total - brought);
      adults.push(alive);
      brought = total;
    }
  } finally {
    round.cancel();
  }
  const run = { food, adults };
  const { route } = round.result();
  if (route) {
    run.far = new Array(SECONDS).fill(0);
    for (const load of route.loads) if (load.gap === "far") run.far[Math.ceil(load.tick / PER_SECOND) - 1]++;
  }
  return run;
}

/** The times of the tasks of one world, as `{ id: { time, reached } }`. */
export function worldTimes(arena, engine, entry, { seed, world }) {
  const run = playSolo(arena, engine, entry, { seed, world: WORLDS.find((w) => w.id === world) });
  const here = TASKS.filter((one) => one.world === world);
  return Object.fromEntries(here.map((one) => [one.id, timeOf(one.id, run, seed)]));
}

// Student's t, two-sided 95%, from 1 degree of freedom. Beyond the list the last one is used, which is a bit wide.
const T95 = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131,
  2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042,
];
const mean = (list) => list.reduce((sum, n) => sum + n, 0) / list.length;

/** Is `a` slower than `b` by more than the noise between seeds? The two lists are paired by seed. */
export function clearlySlower(a, b) {
  const n = a.length;
  if (n < 2) return false;
  const differences = a.map((x, i) => x - b[i]);
  const middle = mean(differences);
  const spread = differences.reduce((sum, d) => sum + (d - middle) ** 2, 0) / (n - 1);
  return middle > T95[Math.min(n - 1, T95.length) - 1] * Math.sqrt(spread / n);
}

/**
 * The ranking of one task. `list` holds `{ entry, times: [{ time, reached }] }`, one time for each seed.
 * Fastest first. A setup shares the place of the leader of its group unless it is clearly slower than
 * that leader. The next place is then its position in the list.
 */
export function ranking(list) {
  const sorted = list
    .map(({ entry, times }) => ({ entry, seconds: times.map((t) => t.time), times }))
    .map((row) => ({ ...row, average: mean(row.seconds) }))
    .sort((a, b) => a.average - b.average || (a.entry < b.entry ? -1 : a.entry > b.entry ? 1 : 0));
  let leader = sorted[0];
  let place = 1;
  return sorted.map((row, i) => {
    if (clearlySlower(row.seconds, leader.seconds)) {
      leader = row;
      place = i + 1;
    }
    const reached = row.times.filter((t) => t.reached).length;
    return { entry: row.entry, place, seconds: Math.round(row.average * 10) / 10, reached };
  });
}
