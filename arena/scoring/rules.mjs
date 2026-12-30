// Entry format 2: checker and nest-rule interpreter. Entries are data; nothing in them is evaluated.
// Rules run as normal "set" commands between ticks, so the engine needs no change.
// strategy.schema.json beside this file describes the same format.

export const LIMITS = { bytes: 16384, rules: 4, conditions: 2, seconds: 60 };
export const SENSES = ["hungry_larvae", "store_per_ant", "income_per_ant", "losses"];
export const BODY = {
  speed: { max: 1, value: 0.6 },
  scent: { max: 2, value: 1 },
  sense_distance: { max: 1, value: 0.55 },
};
export const DECIDE_TICKS = 150; // rules are read every 5 simulated seconds
export const STATS_NEEDED = 23; // ant_read_stats with the three extra stats; a rule also reads readWaiting

// The founder genes a strategy does not set: speed, sense distance, sense angle, turn, wander, scent laid,
// scent pull and trail. The rest of the 72 genes are 0.
const GENES = [0.6, 0.55, 0.5, 0.55, 0.25, 0.65, 0.7, 0.75];
const TOP = ["format", "name", "author", "why", "body", "start", "nest"];
const RULE = ["if", "do", "for", "why"];
const CONDITION = /^(hungry_larvae|store_per_ant|income_per_ant|losses) ([<>]) (\d{1,5}(?:\.\d{1,4})?)$/;
const HIDDEN = /[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

const inRange = (v, hi) => typeof v === "number" && v >= 0 && v <= hi;
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const only = (o, names) => Object.keys(o).every((k) => names.includes(k));
const text = (v, lo, hi) => typeof v === "string" && [...v].length >= lo && [...v].length <= hi;
const share = (o) => isObject(o) && only(o, ["outside"]) && inRange(o.outside, 1);

/** True if one object of this JSON text has a name twice. JSON.parse would keep the last one without a word. */
function repeats(json) {
  const open = [];
  for (const [token, string, colon] of json.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|[{}[\]]/g)) {
    if (token === "{" || token === "[") open.push(new Set());
    else if (token === "}" || token === "]") open.pop();
    else if (colon) {
      const name = JSON.parse(string);
      if (open.at(-1).has(name)) return true;
      open.at(-1).add(name);
    }
  }
  return false;
}

/** Checks one entry given as text. Returns { ok, errors } and, if ok, brain, genes, settings, start and nest. */
export function readEntry(source) {
  const errors = [], fail = (m) => errors.push(m), no = (m) => ({ ok: false, errors: [m] });
  if (new TextEncoder().encode(source).length > LIMITS.bytes) return no("file is over 16 KiB");
  let e; try { e = JSON.parse(source); } catch { return no("not JSON"); }
  if (!isObject(e)) return no("not a JSON object");
  if (repeats(source)) return no("a name is there twice");
  if (e.format !== 2) fail("format must be 2");
  if (!only(e, TOP)) fail("unknown field");
  if (!text(e.name, 1, 64) || HIDDEN.test(e.name)) fail("name is 1 to 64 plain characters");
  if (e.author !== undefined && (!text(e.author, 1, 64) || HIDDEN.test(e.author))) {
    fail("author is 1 to 64 plain characters");
  }
  if (e.why !== undefined && !text(e.why, 0, 500)) fail("why is at most 500 characters");
  if (!isObject(e.body) || !only(e.body, Object.keys(BODY))) fail("body: unknown name or not an object");
  else for (const k in e.body) if (!inRange(e.body[k], BODY[k].max)) fail(`body: ${k} is 0 to ${BODY[k].max}`);
  if (!share(e.start)) fail('start needs "outside", 0 to 1, and nothing else');
  const nest = [];
  if (!Array.isArray(e.nest) || e.nest.length > LIMITS.rules) fail(`nest: a list of at most ${LIMITS.rules} rules`);
  else e.nest.forEach((rule, i) => {
    const at = `nest[${i}]`;
    if (!isObject(rule) || !only(rule, RULE)) return fail(`${at}: unknown field or not a rule`);
    const list = Array.isArray(rule.if) ? rule.if : [];
    if (list.length < 1 || list.length > LIMITS.conditions) fail(`${at}: needs 1 to ${LIMITS.conditions} conditions`);
    const when = list.map((c) => (typeof c === "string" ? CONDITION.exec(c) : null));
    if (when.includes(null)) fail(`${at}: cannot read a condition`);
    if (!share(rule.do)) fail(`${at}: "do" sets "outside", 0 to 1, and nothing else`);
    if (rule.for !== undefined && !inRange(rule.for, LIMITS.seconds)) fail(`${at}: "for" is 0 to ${LIMITS.seconds}`);
    if (rule.why !== undefined && !text(rule.why, 0, 200)) fail(`${at}: "why" is at most 200 characters`);
    if (!errors.length) {
      nest.push({ when: when.map((m) => [m[1], m[2], Number(m[3])]), outside: rule.do.outside, hold: rule.for ?? 10 });
    }
  });
  if (errors.length) return { ok: false, errors };
  const genes = new Array(72).fill(0);
  GENES.forEach((v, i) => { genes[i] = v; });
  genes[0] = e.body.speed ?? BODY.speed.value;
  genes[1] = e.body.sense_distance ?? BODY.sense_distance.value;
  const settings = { 5: e.start.outside, 6: e.body.scent ?? BODY.scent.value };
  return { ok: true, errors, brain: 0, genes, settings, start: { outside: e.start.outside }, nest };
}

/**
 * Rule interpreter for one colony. Every DECIDE_TICKS, the first time before the first step, call
 * decide(stats, waiting) with STATS_NEEDED stats and readWaiting of that colony. Returns the commands [key, value].
 * The first rule from the top that is true, or still held by "for", wins; else the start value.
 *
 *   hungry_larvae   stat 24 (readWaiting) / stat 3 (larvae that found no nurse in the last tick / all larvae)
 *   store_per_ant   stat 5 / stat 1
 *   income_per_ant  rise of stat 10 since the last decision, per adult and minute, half new and half old value
 *   losses          rise of (stat 7 - stat 20) over the last two decisions (10 s), per 100 adults of stat 1.
 *                   Stat 7 counts every adult that died, stat 20 those that reached old age.
 */
export function nestRules({ nest, start }) {
  const step = DECIDE_TICKS / 30, held = nest.map(() => 0);
  let delivered = 0, income = null, early = [];
  return function decide(st, waiting) {
    if (!(st.length >= STATS_NEEDED)) throw new RangeError(`rules need ${STATS_NEEDED} stats`);
    const alive = st[1], now = alive > 0 ? (st[10] - delivered) / alive * (60 / step) : 0;
    income = income === null ? now : 0.5 * income + 0.5 * now;
    delivered = st[10];
    early = [...early, st[7] - st[20]].slice(-3);
    const sense = {
      hungry_larvae: st[3] > 0 ? waiting / st[3] : 0,
      store_per_ant: alive > 0 ? st[5] / alive : 0,
      income_per_ant: income,
      losses: alive > 0 ? (early.at(-1) - early[0]) / alive * 100 : 0,
    };
    let outside = null;
    nest.forEach((rule, i) => {
      const yes = rule.when.every(([name, op, v]) => (op === "<" ? sense[name] < v : sense[name] > v));
      if (yes) held[i] = rule.hold;
      if (yes || held[i] > 0) outside ??= rule.outside;
      if (!yes && held[i] > 0) held[i] -= step;
    });
    return [[5, outside ?? start.outside]];
  };
}
