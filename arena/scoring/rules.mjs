// Entry format 2 (prototype): checker and nest-rule interpreter. Entries are data; nothing in them is evaluated.
// The engine has no per-ant rules yet, so "ant" rules are checked but not run. Nest rules run as commands between ticks.

export const LIMITS = { bytes: 16384, nestRules: 12, antRules: 16, conditions: 3, memories: 4, seconds: 120 };
export const NEST_SENSES = ["store_per_ant", "income_per_ant", "income_trend", "brood_per_ant", "loss", "ants"];
export const ANT_SENSES = ["food_scent", "home_scent", "nest_distance", "food_seen", "wall_ahead", "carrying",
  "energy", "crowding", "met_loaded", "rival_near"];
export const BODY = ["speed", "sense_distance", "sense_angle", "turn", "wander", "scent_laid", "scent_pull", "trail"];
const BODY_DEFAULT = [0.6, 0.55, 0.5, 0.55, 0.25, 0.65, 0.7, 0.75];
const MOVES = ["search", "follow_food_scent", "follow_home_scent", "go_home", "go_to_food", "stay"];
const NEST_DO = { foragers: 1, scent: 2, brood: 1 }; // name: largest value
const ANT_DO = { speed: 1, wander: 1, lay_food: 1, lay_home: 1 };
const KEY = { foragers: 5, scent: 6, brood: 7 };
const NAME = /^[a-z][a-z_]{0,15}$/;
const CONDITION = /^([a-z][a-z_]{0,15}) ([<>]) (\d{1,5}(?:\.\d{1,4})?)$/;
const TOP = ["format", "name", "author", "notes", "body", "start", "nest", "ant"];
export const DECIDE_TICKS = 150; // nest rules are read every 5 simulated seconds

const inRange = (v, hi) => typeof v === "number" && v >= 0 && v <= hi;
const has = (o, k) => Object.hasOwn(o, k);
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function checkRules(list, { where, max, senses, outputs, moves }, fail) {
  if (!Array.isArray(list) || list.length > max) { fail(`${where}: needs a list of at most ${max} rules`); return []; }
  if (!list.every((r) => isObject(r) && isObject(r.do) && isObject(r.remember ?? {}))) {
    fail(`${where}: every rule needs "if" and "do"`); return [];
  }
  const memories = new Set(list.flatMap((r) => Object.keys(r.remember ?? {})));
  if (memories.size > LIMITS.memories) fail(`${where}: at most ${LIMITS.memories} memories`);
  return list.map((rule, i) => {
    const at = `${where}[${i}]`;
    for (const k of Object.keys(rule)) {
      if (!["if", "do", "for", "remember", "why"].includes(k)) fail(`${at}: unknown field`);
    }
    const texts = Array.isArray(rule.if) ? rule.if : [];
    if (texts.length < 1 || texts.length > LIMITS.conditions) fail(`${at}: needs 1 to ${LIMITS.conditions} conditions`);
    const when = texts.map((text, c) => {
      const m = typeof text === "string" ? CONDITION.exec(text) : null;
      if (!m) { fail(`${at}: cannot read condition ${c}`); return ["", "<", 0]; }
      if (!senses.includes(m[1]) && !memories.has(m[1])) fail(`${at}: unknown sense in condition ${c}`);
      return [m[1], m[2], Number(m[3])];
    });
    const act = rule.do;
    if (Object.keys(act).length === 0) fail(`${at}: does nothing`);
    for (const k of Object.keys(act)) {
      const ok = k === "move" && moves ? MOVES.includes(act[k]) : has(outputs, k) && inRange(act[k], outputs[k]);
      if (!ok) fail(`${at}: bad output`);
    }
    if (rule.for !== undefined && !inRange(rule.for, LIMITS.seconds)) fail(`${at}: "for" is 0 to ${LIMITS.seconds}`);
    for (const k of Object.keys(rule.remember ?? {})) {
      if (!NAME.test(k) || senses.includes(k) || !inRange(rule.remember[k], LIMITS.seconds)) fail(`${at}: bad memory`);
    }
    return { when, act, hold: rule.for ?? 0, remember: rule.remember ?? {} };
  });
}

/** Checks one entry given as text. Returns { ok, errors, brain, genes, settings, nest, ant }. */
export function readEntry(text) {
  const errors = [], fail = (m) => errors.push(m);
  if (Buffer.byteLength(text) > LIMITS.bytes) return { ok: false, errors: ["file is over 16 KiB"] };
  let e; try { e = JSON.parse(text); } catch { return { ok: false, errors: ["not JSON"] }; }
  if (!isObject(e)) return { ok: false, errors: ["not a JSON object"] };
  if (!isObject(e.body ?? {}) || !isObject(e.start ?? {})) return { ok: false, errors: ["body and start are objects"] };
  if (e.format !== 2) fail("format must be 2");
  if (Object.keys(e).some((k) => !TOP.includes(k))) fail("unknown field");
  for (const k of Object.keys(e.body ?? {})) if (!BODY.includes(k) || !inRange(e.body[k], 1)) fail("bad body value");
  for (const k of Object.keys(e.start ?? {})) {
    if (!has(NEST_DO, k) || !inRange(e.start[k], NEST_DO[k])) fail("bad start value");
  }
  const nest = checkRules(e.nest ?? [], { where: "nest", max: LIMITS.nestRules, senses: NEST_SENSES, outputs: NEST_DO },
    fail);
  const ant = checkRules(e.ant ?? [], { where: "ant", max: LIMITS.antRules, senses: ANT_SENSES, outputs: ANT_DO,
    moves: true }, fail);
  if (errors.length) return { ok: false, errors };
  const genes = new Array(72).fill(0);
  BODY.forEach((k, i) => { genes[i] = e.body?.[k] ?? BODY_DEFAULT[i]; });
  const start = { foragers: 0.35, scent: 1, brood: 0.5, ...e.start };
  return { ok: true, errors, brain: 0, genes, settings: { 5: start.foragers, 6: start.scent, 7: start.brood }, start,
    nest, ant };
}

/**
 * Nest-rule interpreter for one colony. Call decide(stats) every DECIDE_TICKS with the 20 stats of that colony.
 * Per output, the first rule from the top that is true, or still held by "for", wins; else the start value.
 * Rules read memory as the last decision left it, so their order never changes what they sense.
 */
export function nestRules({ nest, start }) {
  const step = DECIDE_TICKS / 30, memory = Object.create(null), held = nest.map(() => 0);
  let delivered = 0, fast = null, slow = null, ants = 0, births = 0;
  return function decide(st) {
    const alive = st[1], income = alive > 0 ? (st[10] - delivered) / alive * (60 / step) : 0;
    fast = fast === null ? income : 0.5 * fast + 0.5 * income;
    slow = slow === null ? income : 0.9 * slow + 0.1 * income;
    const sense = {
      store_per_ant: alive > 0 ? st[5] / alive : 0,
      income_per_ant: fast, // loads per ant and minute, smoothed
      income_trend: slow > 0.01 ? fast / slow : 1, // 1 means as usual
      brood_per_ant: alive > 0 ? (st[2] + st[3] + st[4]) / alive : 0,
      loss: ants > 0 ? Math.max(0, (ants + st[6] - births - alive) / ants) : 0, // share that died in the last 5 s
      ants: alive,
    };
    [delivered, ants, births] = [st[10], alive, st[6]];
    const out = {}, noted = {};
    nest.forEach((rule, i) => {
      const yes = rule.when.every(([name, op, v]) => {
        const x = has(sense, name) ? sense[name] : memory[name] ?? 0;
        return op === "<" ? x < v : x > v;
      });
      if (yes) { held[i] = rule.hold; Object.assign(noted, rule.remember); }
      if (yes || held[i] > 0) for (const k in rule.act) out[k] ??= rule.act[k];
      if (!yes && held[i] > 0) held[i] -= step;
    });
    for (const k in memory) memory[k] = Math.max(0, memory[k] - step);
    Object.assign(memory, noted);
    return Object.keys(KEY).map((k) => [KEY[k], out[k] ?? start[k]]);
  };
}
