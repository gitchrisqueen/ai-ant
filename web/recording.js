// Reading a saved recording, and the one way the page builds a world from start settings.

import { createReplay, runCommand } from "./runlog.js";

export const MAX_SEED = 4294967295;
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_COMMANDS = 100000;
const MAX_TICKS = 30 * 60 * 60 * 10; // ten simulated hours
const KEY_RANGES = { 1: [0, 1], 2: [0, 1], 3: [0, 1], 4: [0, 1], 5: [0, 1], 6: [0, 2], 7: [0, 1], 9: [0, 2] };
// The nest's keys, in the order the engine takes them: 21 digging, 31 ants on foot, 32 food in cells. Each is
// off unless a run holds it as 1, and each needs the one before it. A file made without one does not name it.
export const NEST_KEYS = [21, 31, 32];

/** The page's controls with key 21 alone, if `dig`: digging that moves no ant on the field. */
export const withDigging = (keys, dig) => (dig ? { ...keys, 21: 1 } : { ...keys });

/**
 * A new world's settings on the page. `dig` is the visitor's choice: true takes all the nest's keys, false
 * none. A recording's own settings give the keys it holds, so an old file replays as it was made.
 */
export function withNest(keys, dig) {
  const out = { ...keys };
  for (const key of NEST_KEYS) if (dig === true || dig?.[key] === 1) out[key] = 1;
  return out;
}

/** A seed as typed, or null if it is not a whole number the engine can hold. */
export function parseSeed(text) {
  const seed = Number(text);
  return Number.isInteger(seed) && seed >= 1 && seed <= MAX_SEED ? seed : null;
}

export const SEED_MESSAGE = `Seed must be a whole number from 1 to ${MAX_SEED}.`;
const WORKERS_BRED = "it was made when workers still bred, and this version has one queen per colony";

/** A world with a recording's start settings, or null if the engine refuses one. `size` is { width, height, maxAnts }. */
export function buildWorld(engine, start, size) {
  const { seed, colonies, brain0, brain1 } = start;
  const world = engine.create({ ...size, seed, colonies, brain0, brain1 });
  if (!world) return null;
  let ok = true;
  if (start.adults !== 100) {
    for (let colony = 0; colony < colonies; colony++) ok = world.set(colony, 8, start.adults) && ok;
  }
  for (const key of Object.keys(KEY_RANGES)) ok = world.set(0, Number(key), start.keys[key]) && ok;
  for (const key of NEST_KEYS) if (start.keys[key] === 1) ok = world.set(0, key, 1) && ok;
  if (ok) return world;
  world.free();
  return null;
}

const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const within = (v, lo, hi) => typeof v === "number" && v >= lo && v <= hi;
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// Key 9 says who breeds: 2 is one queen. 0 and 1 meant the workers, so they get a message of their own.
const keyValue = (key, value) =>
  Object.hasOwn(KEY_RANGES, key) && (Number(key) === 9 ? whole : within)(value, ...KEY_RANGES[key]);

function startError(start) {
  if (!object(start) || !object(start.keys)) return "it has no start settings";
  if (!whole(start.seed, 1, MAX_SEED)) return "its seed is not valid";
  if (!whole(start.colonies, 1, 2) || !whole(start.brain0, 0, 1) || !whole(start.brain1, 0, 1)) {
    return "its colonies or brains are not valid";
  }
  if (!whole(start.adults, 1, 10000)) return "its starting number of ants is not valid";
  const keys = Object.keys(KEY_RANGES);
  const nest = NEST_KEYS.map((k) => start.keys[k]);
  const named = keys.length + nest.filter((v) => v !== undefined).length;
  const nestOk = nest.every((v, i) => [undefined, 0, 1].includes(v) && (v !== 1 || i === 0 || nest[i - 1] === 1));
  if (Object.keys(start.keys).length !== named || !keys.every((k) => keyValue(k, start.keys[k])) || !nestOk) {
    return "its world settings are not valid";
  }
  return start.keys[9] === 2 ? null : WORKERS_BRED;
}

function commandError(c, start, size) {
  if (!object(c)) return "is not a command";
  if (c.type === "set") {
    // Key 13 (ants may fight) is not a start field: it is a command at tick 0.
    const ok = c.key === 13
      ? c.tick === 0 && typeof c.value === "number" && whole(Math.fround(c.value), 0, 1)
      : whole(c.key, 1, 9) && keyValue(c.key, c.value);
    return whole(c.colony, 0, start.colonies - 1) && ok ? null : "has a setting out of range";
  }
  if (c.type === "input") {
    // A spider takes any value the engine takes: above 0 and finite as a 32-bit float.
    const value = c.kind === 6
      ? typeof c.value === "number" && Math.fround(c.value) > 0 && Number.isFinite(Math.fround(c.value))
      : within(c.value, 0, 1000);
    const ok = whole(c.kind, 1, 6) && within(c.x, 0, size.width) && within(c.y, 0, size.height) && value;
    return ok ? null : "has a value out of range";
  }
  return "is of an unknown kind";
}

/** Check a saved file's text. Returns { saved } or { error }, and touches nothing. */
export function readRecording(text, size) {
  const refuse = (why) => ({ error: `This recording cannot be loaded: ${why}. Nothing was changed.` });
  if (text.length > MAX_FILE_BYTES) return refuse("the file is larger than 8 MB");
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return refuse("the file is not JSON");
  }
  if (!object(data) || data.format !== 1) return refuse("it is not an AI_ANT recording");
  const { start, commands, endTick, hash, strategists = [] } = data;
  const why = startError(start);
  if (why) return refuse(why);
  if (!whole(endTick, 0, MAX_TICKS)) return refuse("its last tick is not valid");
  if (typeof hash !== "string" || !/^\d{1,20}$/.test(hash)) return refuse("its world hash is missing or not valid");
  if (!Array.isArray(commands) || commands.length > MAX_COMMANDS) return refuse("its list of commands is missing or too long");
  if (!Array.isArray(strategists)) return refuse("its strategist log is not a list");
  let last = 0;
  for (let i = 0; i < commands.length; i++) {
    const error = commandError(commands[i], start, size);
    if (error) return refuse(`command ${i + 1} ${error}`);
    if (commands[i].type === "set" && commands[i].key === 9 && commands[i].value !== 2) return refuse(WORKERS_BRED);
    if (!whole(commands[i].tick, last, endTick)) return refuse(`command ${i + 1} is out of order or past the end`);
    last = commands[i].tick;
  }
  return { saved: { format: 1, start, commands, endTick, hash, strategists } };
}

/**
 * Replay a recording in a world of its own, a slice at a time, to see that it still ends on its hash.
 * step(maxTicks) returns { done, ok, tick }. cancel() frees the world.
 */
export function createCheck(engine, saved, size) {
  let world = buildWorld(engine, saved.start, size);
  const replay = createReplay(saved.commands, saved.endTick);
  let tick = 0;
  const finish = (ok) => {
    world?.free();
    world = null;
    return { done: true, ok, tick };
  };
  return {
    step(maxTicks) {
      if (!world) return { done: true, ok: false, tick };
      const stop = tick + maxTicks;
      for (;;) {
        // Every command in the file was accepted once, so a refusal means it was altered.
        if (!replay.due(tick).every((command) => runCommand(world, command))) return finish(false);
        if (tick >= saved.endTick) return finish(String(world.hash()) === saved.hash);
        if (tick >= stop) return { done: false, ok: false, tick };
        const run = Math.min(replay.room(tick), stop - tick);
        world.step(run);
        tick += run;
      }
    },
    cancel() {
      finish(false);
    },
  };
}
