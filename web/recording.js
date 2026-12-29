// Reading a saved recording, and the one way the page builds a world from start settings.

import { createReplay, runCommand } from "./runlog.js";

export const MAX_SEED = 4294967295;
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_COMMANDS = 100000;
const MAX_TICKS = 30 * 60 * 60 * 10; // ten simulated hours
const KEY_RANGES = { 1: [0, 1], 2: [0, 1], 3: [0, 1], 4: [0, 1], 5: [0, 1], 6: [0, 2], 7: [0, 1], 9: [0, 2] };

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
  if (Object.keys(start.keys).length !== keys.length || !keys.every((k) => keyValue(k, start.keys[k]))) {
    return "its world settings are not valid";
  }
  return start.keys[9] === 2 ? null : WORKERS_BRED;
}

function commandError(c, start, size) {
  if (!object(c)) return "is not a command";
  if (c.type === "set") {
    return whole(c.colony, 0, start.colonies - 1) && whole(c.key, 1, 9) && keyValue(c.key, c.value) ? null : "has a setting out of range";
  }
  if (c.type === "input") {
    const ok = whole(c.kind, 1, 5) && within(c.x, 0, size.width) && within(c.y, 0, size.height) && within(c.value, 0, 1000);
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

// A colony link is a saved file after `#`, without the strategist's log. Both functions hang on
// readRecording because build-site.mjs lists this module's exports by name.
const LINK_PREFIX = "#colony=";
const MAX_LINK_CHARS = 8000;
const MAX_LINK_TICKS = 30 * 60 * 60; // one simulated hour: a link is replayed as soon as it is opened

/** The part of an address that replays this run, or null if the run is too long for one. */
readRecording.toLink = ({ strategists: _log, ...saved }) => {
  if (saved.endTick > MAX_LINK_TICKS) return null;
  const base64 = btoa(JSON.stringify(saved)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const link = LINK_PREFIX + base64;
  return link.length <= MAX_LINK_CHARS ? link : null;
};

/** Read a link from a stranger. Returns { saved } or { error }, and touches nothing. */
readRecording.fromLink = (hash, size) => {
  const refused = { error: "This colony link cannot be used: it is damaged, too long or from another version. Nothing was changed." };
  if (!hash.startsWith(LINK_PREFIX) || hash.length > MAX_LINK_CHARS) return refused;
  let read;
  try {
    read = readRecording(atob(hash.slice(LINK_PREFIX.length).replace(/-/g, "+").replace(/_/g, "/")), size);
  } catch {
    return refused;
  }
  if (!read.saved || read.saved.endTick > MAX_LINK_TICKS) return refused;
  return { saved: { ...read.saved, strategists: [] } };
};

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
