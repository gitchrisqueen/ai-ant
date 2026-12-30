// A watched Arena match, a results file and a match link. No DOM here, so Node tests it.
// Files and links come from strangers: sizes are limited and every setup goes through checkEntry.
// `arena` is the module in arena/index.js.

export const MATCH_WIDTH = 1024;
export const MATCH_HEIGHT = 640;
export const MATCH_MAX_ANTS = 5000;
export const MAX_WATCH_TICKS = 108000; // one simulated hour
export const MAX_RESULTS_BYTES = 8 * 1024 * 1024;
export const MAX_ROWS = 5000;
export const MAX_LINK_CHARS = 8000;
const MAX_FILE_ENTRIES = 200;
const LINK_PREFIX = "#match=";
const STATS = 20;
const WORKERS_BRED = "it was made when workers still bred, and this version has one queen per colony";

const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// The rules number of a match of these setups: a strategy with rules (entry format 2) is played with rules 2.
const rulesOf = (...entries) => (entries.some((entry) => entry.format === 2) ? 2 : 1);
const BAD_RULES = "its rules number does not fit its setups";

// The words of a condition, for each sense when it is above and when it is below the limit.
const CONDITION_WORDS = Object.freeze({
  hungry_larvae: { ">": "too many larvae wait", "<": "few larvae wait" },
  store_per_ant: { ">": "much food is stored", "<": "little food is stored" },
  income_per_ant: { ">": "much food comes in", "<": "little food comes in" },
  losses: { ">": "many ants die young", "<": "few ants die young" },
});

/** What the page can say of a strategy's rules: "No rule is on" first, then one line for each rule. */
export function ruleTexts({ nest }) {
  const words = (condition) => {
    const [sense, op] = condition.split(" ");
    return CONDITION_WORDS[sense][op];
  };
  return ["No rule is on", ...nest.map((rule, i) => `Rule ${i + 1} is on: ${rule.if.map(words).join(" and ")}`)];
}
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

/** The options that all matches of a file share, taken field by field, or an error. */
function readShared(raw) {
  const spec = {
    maxAnts: raw.maxAnts ?? MATCH_MAX_ANTS,
    startingAdults: raw.startingAdults ?? null,
    worldSettings: raw.worldSettings ?? {},
  };
  if (!whole(spec.maxAnts, 2, 20000)) return { error: "its ant limit is not valid" };
  if (spec.startingAdults !== null && !whole(spec.startingAdults, 1, 10000)) {
    return { error: "its starting number of ants is not valid" };
  }
  const settings = spec.worldSettings;
  const valid = ([key, v]) => ["1", "2", "3", "4", "9"].includes(key) && (key === "9" ? v === 0 || v === 1 || v === 2 : typeof v === "number" && v >= 0 && v <= 1);
  if (!object(settings) || !Object.entries(settings).every(valid)) return { error: "its world settings are not valid" };
  if (Object.hasOwn(settings, "9") && settings["9"] !== 2) return { error: WORKERS_BRED };
  return { spec };
}

/** Why this seed and length cannot be watched, or "". */
function runError(seed, ticks) {
  if (!whole(seed, 0, 0xffffffff)) return "its seed is not valid";
  if (!whole(ticks, 1, MAX_WATCH_TICKS)) return `its length is not 1 to ${MAX_WATCH_TICKS} ticks`;
  return "";
}

const SETUP_REFUSED = "a setup in it is refused";

// A hostile setup can make checkEntry throw, and its errors quote the input, so only yes or no is kept.
function checkSetup(arena, raw) {
  try {
    const checked = arena.checkEntry(raw);
    return checked.ok ? checked : null;
  } catch {
    return null;
  }
}

/**
 * A match that is stepped from outside. `world` has what the page reads from a world, and refuses
 * every change, so that watching cannot alter the result. `onStep` gets { tick, stats, result }.
 */
export function createWatch(arena, engine, a, b, spec, onStep = () => {}) {
  const match = arena.createMatch(engine, a, b, { width: MATCH_WIDTH, height: MATCH_HEIGHT, ...spec, keepWorld: true });
  const stats = [new Float32Array(STATS), new Float32Array(STATS)];
  let tick = 0;
  let result = null;
  function report() {
    match.world.readStats(0, stats[0]);
    match.world.readStats(1, stats[1]);
    onStep({ tick, stats, result, ruleOn: [match.ruleOn(0), match.ruleOn(1)] });
  }
  const world = {
    ...match.world,
    step(ticks) {
      if (!result && ticks > 0) {
        const progress = match.step(ticks);
        tick = progress.ticksDone;
        if (progress.done) result = match.result();
        report();
      }
      return tick;
    },
    set: () => false,
    input: () => false,
  };
  return { world, report, result: () => result, cancel: () => match.cancel() };
}

const side = (winner, names) => `colony ${winner.toUpperCase()} (${names[winner === "a" ? 0 : 1]})`;

/** Who is ahead now. `score` comes from scoreColonies in arena/index.js. */
export function standing({ winner }, names) {
  return winner === "draw" ? "Level." : `Ahead: ${side(winner, names)}.`;
}

/** Who won and why, by the same rule that scored it. */
export function outcome({ winner, reason, foodA, foodB }, names) {
  const [a, b] = [Math.round(foodA), Math.round(foodB)];
  if (reason === "both_died") return "Finished: a draw. Both colonies died out.";
  if (winner === "draw") return `Finished: a draw. Both colonies brought home ${a} food.`;
  const why = reason === "both_alive_food" ? `with ${Math.max(a, b)} food brought home to ${Math.min(a, b)}` : "because the other colony died out";
  return `Finished: ${side(winner, names)} wins, ${why}.`;
}

/** Whether a finished match is the recorded one: the hash decides, and the recorded scores must agree. */
export function compareResult(result, recorded) {
  if (result.ant_hash !== recorded.hash) return { same: false, why: "the final world differs" };
  const scores = [result.a.score, result.b.score, result.a.foodDelivered, result.b.foodDelivered];
  const same = [recorded.scoreA, recorded.scoreB, recorded.foodA, recorded.foodB].every((v, i) => v === scores[i]);
  if (!same) return { same, why: "the world is the same, but the file's score is different" };
  if (result.winner !== recorded.winner) return { same: false, why: "the world is the same, but the file's winner is different" };
  return { same, why: "" };
}

/** Why a recording cannot be checked against the loaded engine, or "" when both are the same build. */
export function engineProblem(recorded, loaded) {
  if (!recorded) return "the file does not say which engine build recorded it";
  return recorded === loaded ? "" : "the file was recorded with a different engine build";
}

/** What the page says at the end of a replay. `same` is "true", "false" or "unknown". */
export function replayVerdict(result, recorded, loaded) {
  const { same, why } = compareResult(result, recorded);
  const problem = engineProblem(recorded.moduleSha256, loaded);
  if (problem) {
    const here = same ? "The final world, score and winner here are the same as the file's." : `Here ${why}.`;
    return { same: "unknown", text: `? Could not check: ${problem}. ${here}` };
  }
  return { same: String(same), text: same ? "✓ Same as the recording." : `✗ Different from the recording: ${why}. Recorded hash ${recorded.hash}.` };
}

/** Read the text of an Arena results file. Returns { rows, moduleSha256 } or { error }. */
export function readResults(arena, text) {
  const refuse = (why) => ({ error: `This file cannot be used: ${why}.` });
  if (text.length > MAX_RESULTS_BYTES) return refuse("it is larger than 8 MB");
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return refuse("it is not JSON");
  }
  if (!object(data) || data.format !== 1 || !object(data.matchSettings)) return refuse("it is not an Arena results file");
  const { matchSettings, entries, matches } = data;
  if (!Array.isArray(entries) || entries.length > MAX_FILE_ENTRIES) return refuse("its list of setups is missing or too long");
  if (!Array.isArray(matches) || matches.length === 0 || matches.length > MAX_ROWS) {
    return refuse(`it must hold 1 to ${MAX_ROWS} matches`);
  }
  if (matchSettings.width !== MATCH_WIDTH || matchSettings.height !== MATCH_HEIGHT) {
    return refuse(`the page can only draw a ${MATCH_WIDTH}×${MATCH_HEIGHT} world; check this file with node arena/cli.mjs verify`);
  }
  const setups = new Map();
  const rules = matchSettings.rules ?? 1;
  for (const item of entries) {
    const checked = checkSetup(arena, object(item) ? item.entry : null);
    if (!checked) return refuse(SETUP_REFUSED);
    setups.set(checked.hash, checked.entry);
  }
  // Read once: the file may pad these settings, and copying that for every row would freeze the page.
  const shared = readShared(matchSettings);
  if (shared.error) return refuse(shared.error);
  const rows = [];
  for (const [i, m] of matches.entries()) {
    const bad = (why) => refuse(`match ${i + 1}: ${why}`);
    if (!object(m)) return bad("it is not a match");
    const a = setups.get(m.aHash);
    const b = setups.get(m.bHash);
    if (!a || !b) return bad("its setups are not the ones in the file");
    if (typeof m.ant_hash !== "string" || !/^[0-9a-f]{16}$/.test(m.ant_hash)) return bad("it has no final hash");
    if (![m.scoreA, m.scoreB, m.foodA, m.foodB].every(Number.isFinite)) return bad("it has no score");
    if (!["a", "b", "draw"].includes(m.winner)) return bad("it has no winner");
    // One file has one rules number.
    if ((rules !== 1 && rules !== 2) || rulesOf(a, b) > rules) return bad(BAD_RULES);
    const why = runError(m.seed, m.ticks);
    if (why) return bad(why);
    const recorded = { hash: m.ant_hash, winner: m.winner, scoreA: m.scoreA, scoreB: m.scoreB, foodA: m.foodA, foodB: m.foodB };
    const spec = { seed: m.seed, ticks: m.ticks, ...shared.spec, ...(rules === 2 ? { rules } : {}) };
    rows.push({ a, b, spec, recorded });
  }
  const moduleSha256 = typeof data.moduleSha256 === "string" ? data.moduleSha256 : null;
  return { rows, moduleSha256 };
}

const toBase64Url = (text) =>
  btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(""))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const fromBase64Url = (text) => {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
};

/** Take a match link out of the address. Any other fragment, such as a colony link, is left alone. */
export function dropMatchAddress(location, history) {
  if (location.hash.startsWith(LINK_PREFIX)) history.replaceState(null, "", location.pathname + location.search);
}

/** The part of an address that opens this match, or null if it would not be small. Notes are left out. */
export function encodeLink(a, b, spec) {
  const bare = ({ notes: _notes, why: _why, ...entry }) =>
    entry.format === 2 ? { ...entry, nest: entry.nest.map(({ why: _reason, ...rule }) => rule) } : entry;
  const link = LINK_PREFIX + toBase64Url(JSON.stringify({ ...spec, rules: rulesOf(a, b), a: bare(a), b: bare(b) }));
  return link.length <= MAX_LINK_CHARS ? link : null;
}

/**
 * Null if the address names no match, else { a, b, spec } or { error }. A link that names an engine build also
 * gives `build`: a stranger's text, only ever to be compared.
 */
export function decodeLink(arena, hash) {
  if (!hash.startsWith(LINK_PREFIX)) return null;
  const refuse = (why) => ({ error: `This match link cannot be used: ${why}.` });
  if (hash.length > MAX_LINK_CHARS) return refuse("it is too long");
  let data;
  try {
    data = JSON.parse(fromBase64Url(hash.slice(LINK_PREFIX.length)));
  } catch {
    return refuse("it is damaged or cut short");
  }
  if (!object(data)) return refuse("it holds no match");
  const why = runError(data.seed, data.ticks);
  if (why) return refuse(why);
  const shared = readShared(data);
  if (shared.error) return refuse(shared.error);
  const a = checkSetup(arena, data.a);
  const b = checkSetup(arena, data.b);
  if (!a || !b) return refuse(SETUP_REFUSED);
  // A link without a number is from before there were two.
  if ((data.rules ?? 1) !== rulesOf(a.entry, b.entry)) return refuse(BAD_RULES);
  const named = typeof data.build === "string" ? { build: data.build } : {};
  return { a: a.entry, b: b.entry, spec: { seed: data.seed, ticks: data.ticks, ...shared.spec }, ...named };
}
