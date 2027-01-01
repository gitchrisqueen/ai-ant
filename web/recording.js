// Reading a saved recording, and the one way the page builds a world from start settings.

import { LIVING_KEYS } from "./hunger.js";
import { createReplay, runCommand } from "./runlog.js";

export const MAX_SEED = 4294967295;
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_COMMANDS = 100000;
const MAX_TICKS = 30 * 60 * 60 * 10; // ten simulated hours
// Every setting a run may hold, for its start and for its commands. `start`: what a new world has. `slider`:
// the page has a slider for it. `whole`: whole numbers only. `first`: set only before the first step.
// `missing`: the value of a file without the key, which is the engine's own. `startOnly`: never a command.
export const SETTINGS = {
  1: { lo: 0, hi: 1, start: 0.04, slider: true },
  2: { lo: 0, hi: 1, start: 0.4, slider: true },
  3: { lo: 0, hi: 1, start: 0.1, slider: true },
  4: { lo: 0, hi: 1, start: 0.65, slider: true },
  5: { lo: 0, hi: 1, start: 0.35, slider: true },
  6: { lo: 0, hi: 2, start: 1, slider: true },
  7: { lo: 0, hi: 1, start: 0.5, slider: true },
  9: { lo: 0, hi: 2, start: 2, whole: true, first: true },
  // The nest's keys, in the order the engine takes them: digging, ants on foot, food in cells.
  21: { lo: 0, hi: 1, whole: true, first: true, missing: 0, startOnly: true },
  31: { lo: 0, hi: 1, whole: true, first: true, missing: 0, startOnly: true },
  32: { lo: 0, hi: 1, whole: true, first: true, missing: 0, startOnly: true },
  // Hunger (web/hunger.js): the meal price and the rule that slows hungry ants.
  25: { lo: 0.25, hi: 1, first: true, missing: 0.25, startOnly: true },
  37: { lo: 0, hi: 1, whole: true, first: true, missing: 0, startOnly: true },
  // The spiders: sensing range, then the seconds to the first visit and between visits (visits.js).
  34: { lo: 10, hi: 300, first: true, missing: 70, startOnly: true },
  35: { lo: 0, hi: 3600, whole: true, first: true, missing: 0, startOnly: true },
  36: { lo: 0, hi: 3600, whole: true, first: true, missing: 0, startOnly: true },
  // Two harvests (harvest.js). A command may swap the food that harms.
  38: { lo: 0, hi: 3, whole: true, missing: 0 },
  // The colonies at war (fights.js).
  40: { lo: 0, hi: 1, whole: true, first: true, missing: 0, startOnly: true },
  // A nest splits (founding.js). The engine takes 0 and 2.
  45: { lo: 0, hi: 2, whole: true, first: true, missing: 0, startOnly: true },
};

/** The settings a new world starts with. Digging is not among them: it is the visitor's choice, added below. */
export function startKeys() {
  return Object.fromEntries(Object.entries(SETTINGS).flatMap(([k, s]) => (s.start === undefined ? [] : [[k, s.start]])));
}

// Each is off unless a run holds it as 1, and each needs the one before it. A file made without one does not name it.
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

/** A new colony's hunger settings. A recording, `saved`, gives only the ones it holds. */
export function withLiving(keys, saved) {
  const out = { ...keys };
  for (const key in LIVING_KEYS) {
    const value = saved ? saved[key] : LIVING_KEYS[key];
    if (value !== undefined) out[key] = value;
  }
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
  for (const [key, { missing }] of Object.entries(SETTINGS)) {
    const value = start.keys[key] ?? missing;
    // Left alone when it is the engine's own, so that an engine without the setting still builds the world
    if (value !== missing) ok = world.set(0, Number(key), value) && ok;
  }
  if (ok) return world;
  world.free();
  return null;
}

const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const within = (v, lo, hi) => typeof v === "number" && v >= lo && v <= hi;
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// Key 9 says who breeds: 2 is one queen. 0 and 1 meant the workers, so they get a message of their own.
function settingValue(key, value) {
  if (!Object.hasOwn(SETTINGS, key)) return false;
  const { lo, hi, whole: integer } = SETTINGS[key];
  return (integer ? whole : within)(value, lo, hi);
}

function startError(start) {
  if (!object(start) || !object(start.keys)) return "it has no start settings";
  if (!whole(start.seed, 1, MAX_SEED)) return "its seed is not valid";
  if (!whole(start.colonies, 1, 2) || !whole(start.brain0, 0, 1) || !whole(start.brain1, 0, 1)) {
    return "its colonies or brains are not valid";
  }
  if (!whole(start.adults, 1, 10000)) return "its starting number of ants is not valid";
  const keys = Object.keys(start.keys);
  const complete = Object.entries(SETTINGS).every(([k, s]) => s.missing !== undefined || keys.includes(k));
  if (!complete || !keys.every((k) => settingValue(k, start.keys[k]))) return "its world settings are not valid";
  if (NEST_KEYS.some((k, i) => i > 0 && start.keys[k] === 1 && start.keys[NEST_KEYS[i - 1]] !== 1)) {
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
      : Number.isInteger(c.key) && !SETTINGS[c.key]?.startOnly && settingValue(c.key, c.value);
    return whole(c.colony, 0, start.colonies - 1) && ok ? null : "has a setting out of range";
  }
  if (c.type === "input") {
    // A spider or a beetle (input 10) takes any value the engine takes: above 0 and finite as a 32-bit float.
    const animal = c.kind === 6 || c.kind === 10;
    const value = animal
      ? typeof c.value === "number" && Math.fround(c.value) > 0 && Number.isFinite(Math.fround(c.value))
      : within(c.value, 0, 1000);
    const ok = (whole(c.kind, 1, 8) || c.kind === 10) && within(c.x, 0, size.width) && within(c.y, 0, size.height) && value;
    return ok ? null : "has a value out of range";
  }
  return "is of an unknown kind";
}

// Only the known fields go on, so that nothing else in a file reaches a link or a saved run.
const knownStart = ({ seed, colonies, brain0, brain1, adults, keys }) => {
  const settings = Object.keys(SETTINGS).flatMap((k) => (k in keys ? [[k, keys[k]]] : []));
  return { seed, colonies, brain0, brain1, adults, keys: Object.fromEntries(settings) };
};
const knownCommand = ({ type, colony, key, kind, x, y, value, tick }) =>
  type === "set" ? { type, colony, key, value, tick } : { type, kind, x, y, value, tick };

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
    if (commands[i].type === "set" && SETTINGS[commands[i].key]?.first && last > 0) {
      return refuse(`command ${i + 1} sets something that can only be set before the first step`);
    }
  }
  const saved = { format: 1, start: knownStart(start), commands: commands.map(knownCommand), endTick, hash, strategists };
  return { saved };
}

// A colony link is a saved file after `#`, without the strategist's log, and with `build`, the short digest
// of the engine that made it.
const LINK_PREFIX = "#colony=";
const MAX_LINK_CHARS = 8000;
const MAX_LINK_TICKS = 30 * 60 * 60; // one simulated hour: a link is replayed as soon as it is opened

/** The part of an address that replays this run, or null if the run is too long for one. */
export function encodeColonyLink({ strategists: _log, ...saved }) {
  if (saved.endTick > MAX_LINK_TICKS) return null;
  const base64 = btoa(JSON.stringify(saved)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const link = LINK_PREFIX + base64;
  return link.length <= MAX_LINK_CHARS ? link : null;
}

/**
 * Read a link from a stranger. Returns { saved } or { error }, and touches nothing. `build` is added when the
 * link names an engine: a stranger's text, only ever to be compared.
 */
export function decodeColonyLink(hash, size) {
  const refused = { error: "This colony link cannot be used: it is damaged, too long or not one this page reads. Nothing was changed." };
  if (!hash.startsWith(LINK_PREFIX) || hash.length > MAX_LINK_CHARS) return refused;
  let read;
  let named = {};
  try {
    const text = atob(hash.slice(LINK_PREFIX.length).replace(/-/g, "+").replace(/_/g, "/"));
    // Read before the rest is judged: a link another version made may hold what this one cannot read
    const build = JSON.parse(text)?.build;
    if (typeof build === "string") named = { build };
    read = readRecording(text, size);
  } catch {
    return { ...refused, ...named };
  }
  if (!read.saved || read.saved.endTick > MAX_LINK_TICKS) return { ...refused, ...named };
  return { saved: { ...read.saved, strategists: [] }, ...named };
}

/**
 * Replay a recording in a world of its own, a slice at a time, to see that it still ends on its hash.
 * step(maxTicks, expired) returns { done, ok, tick, why }. It asks `expired()` after every command and
 * every tick, and stops once it is true, so that a slice is at most one of them over its time. `why` names a setting this engine refuses. cancel() frees the world.
 */
export function createCheck(engine, saved, size) {
  let world = buildWorld(engine, saved.start, size);
  const replay = createReplay(saved.commands, saved.endTick);
  const noDigging = "it turns on digging, which this version of the simulation does not do";
  const unbuilt = world ? "" : saved.start.keys[21] ? noDigging : "this version of the simulation refuses its start settings";
  let tick = 0;
  const finish = (ok, why = unbuilt) => {
    world?.free();
    world = null;
    return { done: true, ok, tick, why };
  };
  return {
    step(maxTicks, expired = () => false) {
      if (!world) return finish(false);
      const stop = tick + maxTicks;
      for (;;) {
        while (replay.waiting(tick)) {
          const [command] = replay.due(tick, 1);
          // Every command in the file was accepted once, so a refusal means it was altered.
          if (!runCommand(world, command)) return finish(false, command.key === 21 ? noDigging : "");
          if (expired()) return { done: false, ok: false, tick };
        }
        if (tick >= saved.endTick) return finish(String(world.hash()) === saved.hash);
        if (tick >= stop) return { done: false, ok: false, tick };
        // One tick at a time: in a large world four of them can take many times the slice
        world.step(1);
        tick += 1;
        if (expired()) return { done: false, ok: false, tick };
      }
    },
    cancel() {
      finish(false);
    },
  };
}

// The choices in Settings that only a restart brings in, by control: the name shown and the engine keys it sets
const SPIDERS = { name: "Spiders", keys: [34, 35, 36] };
export const RESTART_CHOICES = {
  "check-harvest": { name: "Two harvests", keys: [38], onOff: true },
  "check-war": { name: "War", keys: [40], onOff: true },
  "check-founding": { name: "New nests", keys: [45], onOff: true },
  "check-visits": SPIDERS, "slider-key-34": SPIDERS, "slider-key-35": SPIDERS, "slider-key-36": SPIDERS,
};

/**
 * What to say about the touched controls: those whose choice the running colony does not have yet, or "".
 * `running` holds the keys the colony started with, `wanted` those a restart would give it.
 */
export function waitingLine(touched, running, wanted) {
  const names = new Set();
  for (const id of touched) {
    const { name, keys, onOff } = RESTART_CHOICES[id];
    if (!onOff) {
      if (keys.some((key) => running[key] !== wanted[key])) names.add(name);
      continue;
    }
    // Key 38 is 1 or 2 when it is on, so only whether it is there counts
    const on = Boolean(wanted[keys[0]]);
    if (on !== Boolean(running[keys[0]])) names.add(`${name} ${on ? "on" : "off"}`);
  }
  return names.size ? `Waits for a restart: ${[...names].join(", ")}.` : "";
}
