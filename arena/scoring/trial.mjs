// One scoring trial on the real engine: worlds, measurements, goals and the formula. Used by refit.mjs.
import { MAX_THINGS, THING_STRIDE } from "../../scenarios/host.mjs";
import { DECIDE_TICKS, STATS_NEEDED, nestRules } from "./rules.mjs";

export const WIDTH = 640, HEIGHT = 400, CAP = 1500, SAMPLE = 30;
export const WEIGHTS = { food: 0.4, size: 0.4, lives: 0.2 }; // the season's shape; the refit never changes it
export const GOAL_CAP = 3; // food and size count up to 3 times the reference, so a score is 0 to 2,408

export function random(seed) { // mulberry32, as in arena/tune.mjs
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const things = new Float32Array(MAX_THINGS * THING_STRIDE);
function eachFood(world, f) {
  const n = world.readThings(things), list = [];
  for (let i = 0; i < n; i++) if (things[i * 5] === 1) list.push([...things.subarray(i * 5 + 1, i * 5 + 4)]);
  list.forEach(([x, y, amount]) => f(x, y, amount));
}
const eraseFood = (c) => eachFood(c.world, (x, y) => c.world.input(3, x, y, 1));
const heap = (distance, amount) => (c) => {
  const a = c.rand() * 6.2832, keep = (v, hi) => Math.min(hi - 40, Math.max(40, v));
  c.world.input(1, keep(c.nest[0] + Math.cos(a) * distance, c.width), keep(c.nest[1] + Math.sin(a) * distance, c.height),
    amount);
};
const wall = (c) => { for (let k = -7; k <= 7; k++) c.world.input(2, c.nest[0] + 95, c.nest[1] + k * 18, 12); };
const move = (c) => { eraseFood(c); heap(170, 1200)(c); };

// "at" is the share of the match that has passed. Every entry gets the same event from the same seed.
export const WORLDS = {
  calm: { set: { 2: 0.25 }, events: [] },
  moved: { set: { 2: 0.05 }, events: [{ at: 0, run: heap(130, 1200) }, { at: 1 / 3, run: move }, { at: 2 / 3, run: move }] },
  wall: { set: { 2: 0.05 }, events: [{ at: 0, run: (c) => c.world.input(1, c.nest[0] + 190, c.nest[1], 4000) },
    { at: 1 / 3, run: wall }] },
  cold: { set: { 2: 0.25 }, events: [{ at: 1 / 3, run: (c) => c.world.set(0, 4, 0.15) },
    { at: 5 / 8, run: (c) => c.world.set(0, 4, 0.65) }] },
  famine: { set: { 2: 0.35 }, events: [{ at: 1 / 3, run: (c) => { eraseFood(c); c.world.set(0, 2, 0); } },
    { at: 2 / 3, run: (c) => { c.world.set(0, 2, 0.35); heap(150, 300)(c); } }] },
  raid: { set: { 2: 0.25 }, events: [{ at: 3 / 8, kills: true, run: (c) => c.world.input(4, c.nest[0], c.nest[1], 60) }] },
  rival: { set: { 2: 0.25 }, events: [], rival: true }, // shares the map with the season's fixed house colony
};

function applySetup(world, colony, setup) {
  if (setup.genes) world.setFounder(colony, Float32Array.from(setup.genes));
  for (const k of [5, 6, 7]) if (setup.settings?.[k] !== undefined) world.set(colony, k, setup.settings[k]);
}

/** Plays `setups` (one or two colonies) and returns raw measurements per colony. */
export function play(engine, setups, name, seed, opt = {}) {
  const spec = WORLDS[name], two = setups.length === 2, ticks = opt.ticks;
  const width = opt.width ?? (two ? 1024 : WIDTH), height = opt.height ?? (two ? 640 : HEIGHT);
  const cap = opt.cap ?? CAP * setups.length;
  const world = engine.create({ seed, width, height, maxAnts: cap, colonies: setups.length,
    brain0: setups[0].brain, brain1: setups[1]?.brain ?? 0 });
  if (!world) throw new Error("engine.create failed");
  for (const k in spec.set) world.set(0, Number(k), spec.set[k]);
  setups.forEach((s, c) => applySetup(world, c, s));
  const deciders = setups.map((s) => (s.nest?.length ? nestRules(s) : null));
  const count = world.readThings(things), nests = [];
  for (let i = 0; i < count; i++) if (things[i * 5] === 3) nests[things[i * 5 + 4]] = [...things.subarray(i * 5 + 1, i * 5 + 3)];
  const rand = random(seed * 7919 + 13), events = spec.events.map((e) => ({ ...e, t: Math.round(e.at * ticks) }));
  const ants = new Float32Array(cap * 8), st = new Float32Array(STATS_NEEDED);
  const m = setups.map(() => ({ seen: new Map(), antSamples: 0, samples: 0, early: 0, old: 0, removed: 0, series: [] }));
  let crumbs = 0;

  // An ant that is gone since the last look died of age if its age was at the end of its span, else early.
  const look = (raid) => {
    const n = world.readAnts(ants), now = m.map(() => new Map());
    for (let i = 0; i < n; i++) now[ants[i * 8 + 4]].set(ants[i * 8 + 7], ants[i * 8 + 5]);
    m.forEach((x, c) => {
      for (const [id, age] of x.seen) {
        if (now[c].has(id)) continue;
        if (raid) x.removed++; else if (age >= 1 - SAMPLE / 2700) x.old++; else x.early++;
      }
      x.seen = now[c];
      if (!raid) { x.samples++; x.antSamples += now[c].size; }
    });
  };
  look(false); m.forEach((x) => { x.samples = 0; x.antSamples = 0; });
  for (let t = 0; t < ticks; t += SAMPLE) {
    while (events.length && events[0].t <= t) {
      const e = events.shift(); if (e.kills) look(true);
      for (const nest of nests) e.run({ world, rand, nest, width, height });
      if (e.kills) look(true);
    }
    if (t % DECIDE_TICKS === 0) deciders.forEach((decide, c) => {
      if (!decide) return; world.readStats(c, st); for (const [k, v] of decide(st, world.readWaiting(c))) world.set(c, k, v);
    });
    world.step(SAMPLE);
    // The contract removes heaps below 1. Engine 9169076 leaves them, and 16 crumbs stop all new food.
    eachFood(world, (x, y, amount) => { if (amount < 1) { crumbs++; world.input(3, x, y, 0.01); } });
    look(false);
    if ((t + SAMPLE) % 300 === 0) m.forEach((x, c) => { world.readStats(c, st); x.series.push(st[1]); });
  }
  const res = m.map((x, c) => {
    world.readStats(c, st);
    return { food: st[10], size: x.antSamples / x.samples, ants: st[1], brood: st[2] + st[3] + st[4], store: st[5],
      births: st[6], deaths: st[7], gen: st[9], early: x.early, old: x.old, removed: x.removed,
      lives: x.early + x.old > 0 ? x.old / (x.early + x.old) : 1, series: opt.series ? x.series : undefined };
  });
  const hash = world.hash().toString(16); world.free();
  return { res, hash, crumbs };
}

/** The formula for one world: 1000 x food^0.4 x size^0.4 x lives^0.2, food and size measured against the reference. */
export function score(goals, reference) {
  const share = (k) => Math.min(GOAL_CAP, goals[k] / reference[k]);
  return 1000 * share("food") ** WEIGHTS.food * share("size") ** WEIGHTS.size * goals.lives ** WEIGHTS.lives;
}
