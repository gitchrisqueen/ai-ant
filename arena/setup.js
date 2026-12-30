// Turns the rules of the simulation into text for any AI assistant, and the assistant's answer into an Arena entry.
// Runs in Node and browsers. It takes `checkEntry` from its caller, so the single-file build holds one copy of it.
import { OPTIONS } from "./options.js";

export const MAX_ANSWER_BYTES = 16 * 1024;
export const ANSWER_AUTHOR = "ai-assistant";
export const ANSWER_NAME = "ai-setup";
const GUIDE_URL = "https://gitchrisqueen.github.io/ai-ant/simulation/settings.json";
const GROUPS = Object.freeze(["body", "start"]);
const TOP = Object.freeze(["name", "why", ...GROUPS]);

const lines = (group) =>
  OPTIONS.filter((o) => o.group === group)
    .map((o) => `- ${o.name}: ${o.min} to ${o.max}, default ${o.def}. ${o.text}`)
    .join("\n");

const example = (group) => OPTIONS.filter((o) => o.group === group).map((o) => `"${o.name}": ${o.def}`).join(", ");

export function rulesText() {
  return `Set up an ant colony for one match in AI_ANT, an ant simulator. You answer once. The match then runs without you.

WIN
Two colonies share one field and its food. If only one colony is alive at the end, it wins. If both are alive, more food brought home wins; if both brought home the same food, it is a draw. If both have died out, it is a draw.

WORLD
- The field is 1024 by 640 units, with two nests 512 units apart. There are 30 ticks a second. A match usually lasts 2 to 3 simulated minutes.
- Each colony starts with 100 adult ants and 200 food in its nest.
- Food lies in heaps, and new heaps appear. An ant carries 1 food.
- Ants that find food carry it home and lay a scent trail. Searching ants follow their own colony's trail to food.
- An ant outside can last about 60 seconds without eating. It eats only in the nest. Searching ants do not head home to eat.
- The queen lays eggs faster when the nest holds more food. An egg takes about 40 seconds to become an adult. Adults live 90 to 150 seconds.

YOUR CHOICES
All ants of your colony have almost the same genes: yours, with a very small random change.

body
${lines("body")}

start
${lines("start")}

MORE
Every setting is explained in ${GUIDE_URL}

FACTS THAT MAY SURPRISE YOU
- scent_laid, trail and scent are multiplied together. They act as one choice.
- brood changes nothing above 0.5.
- Walking faster costs no energy.

ANSWER
Reply with one JSON object and nothing else. Use these names only. "name" is at most 64 characters on one line. "why" is your reason, at most 500 characters. A number you leave out gets its default.

{ "name": "my-colony",
  "body": { ${example("body")} },
  "start": { ${example("start")} },
  "why": "One or two plain sentences." }
`;
}

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
// A field name is the assistant's text: only a short plain one is repeated.
const label = (key) => (/^[\w .-]{1,40}$/.test(key) ? `"${key}"` : "with an unusual name");
const NOT_JSON = "The answer is not valid JSON. Send the JSON object alone, with straight quotes and no comments or trailing commas.";
const BAD_TEXT = Object.freeze({
  name: '"name" must be at most 64 characters of plain text on one line.',
  why: '"why" must be at most 500 characters of plain text.',
});
// Characters that are not seen, or that change how text reads. The Arena's check refuses some of the others.
const UNSEEN = /[\u0080-\u009f\u061c\u2028\u2029]/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u061c\u2028\u2029]/;
const NOT_OBJECT = "Send one JSON object, not a list or a single value.";

/**
 * The object of an answer, as { json, answer } or { error }. The whole text is tried first, then the text from the
 * first `{` to the last `}`, so that words and code marks around the object are left out.
 */
function unwrap(text) {
  const whole = text.trim();
  for (const json of [whole, whole.slice(whole.indexOf("{"), whole.lastIndexOf("}") + 1)]) {
    try {
      const answer = JSON.parse(json);
      return isObject(answer) ? { json, answer } : { error: NOT_OBJECT };
    } catch {
      // Not JSON as it stands.
    }
  }
  return { error: NOT_JSON };
}

/** A name written twice in one object of valid JSON, or null. JSON.parse would keep the last one without a word. */
function writtenTwice(json) {
  const open = [];
  for (const [token, string, colon] of json.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|[{}[\]]/g)) {
    if (token === "{" || token === "[") open.push(new Set());
    else if (token === "}" || token === "]") open.pop();
    else if (colon) {
      const key = JSON.parse(string);
      if (open.at(-1).has(key)) return key;
      open.at(-1).add(key);
    }
  }
  return null;
}

const refuse = (...errors) => ({ ok: false, entry: null, defaulted: [], errors });

// A strategy with rules (entry format 2). The format's checker decides; each of its faults is said as one sentence.
const STRATEGY_FIELDS = Object.freeze(["format", "name", "author", "why", "body", "start", "nest"]);
const BODY_NAMES = Object.freeze(["speed", "scent", "sense_distance"]);
const SENSE_NAMES = "hungry_larvae, store_per_ant, income_per_ant or losses";
const SHARE = '{"outside": a number from 0 to 1}';
const FAULTS = Object.freeze([
  [/^format must be 2$/, () => 'Set "format" to the number 2.'],
  [/^name is /, () => 'Write "name" as 1 to 64 plain characters on one line.'],
  [/^why is /, () => 'Make "why" at most 500 characters.'],
  [/^body: unknown/, () => 'Write "body" with only "speed", "scent" and "sense_distance".'],
  [/^body: (\w+) is 0 to (\d)$/, (name, max) => `Set body "${name}" to a number from 0 to ${max}.`],
  [/^start needs/, () => `Write "start" as ${SHARE}.`],
  [/^nest: a list/, () => 'Write "nest" as a list of at most 4 rules.'],
  [/^nest\[(\d)\]: unknown field/, (n) => `In rule ${+n + 1}, use only "if", "do", "for" and "why".`],
  [/^nest\[(\d)\]: needs/, (n) => `Give rule ${+n + 1} one or two conditions in "if".`],
  [/^nest\[(\d)\]: cannot read/, (n) =>
    `In rule ${+n + 1}, write each condition like "store_per_ant < 0.5": ${SENSE_NAMES}, then < or >, then a number.`],
  [/^nest\[(\d)\]: "do"/, (n) => `In rule ${+n + 1}, write "do" as ${SHARE}.`],
  [/^nest\[(\d)\]: "for"/, (n) => `In rule ${+n + 1}, set "for" to a number of seconds from 0 to 60.`],
  [/^nest\[(\d)\]: "why"/, (n) => `In rule ${+n + 1}, make "why" at most 200 characters.`],
]);

function sentence(fault) {
  for (const [pattern, say] of FAULTS) {
    const found = pattern.exec(fault);
    if (found) return say(...found.slice(1));
  }
  return "The setup is too large. Use shorter text.";
}

function convertStrategy(json, answer, checkEntry) {
  if (answer.format !== 2) return refuse('Set "format" to the number 2.');
  const unknown = Object.keys(answer).find((key) => !STRATEGY_FIELDS.includes(key));
  if (unknown !== undefined) {
    return refuse(`Remove the unknown field ${label(unknown)}; the fields are ${STRATEGY_FIELDS.join(", ")}.`);
  }
  for (const [key, unwanted] of [["name", CONTROL], ["why", UNSEEN]]) {
    if (typeof answer[key] === "string" && unwanted.test(answer[key])) return refuse(BAD_TEXT[key]);
  }
  const checked = checkEntry(json);
  if (!checked.ok) return refuse(sentence(checked.errors[0]));
  const defaulted = BODY_NAMES.filter((name) => !has(checked.entry.body, name));
  return { ok: true, entry: { ...checked.entry, author: ANSWER_AUTHOR }, defaulted, errors: [] };
}

/**
 * Converts an assistant's answer. Returns { ok: true, entry, defaulted, errors: [] }, where `defaulted` names the
 * numbers that were left out, or { ok: false, entry: null, defaulted: [], errors } with what to change.
 */
export function convertAnswer(text, checkEntry) {
  if (typeof text !== "string" || !text.trim()) return refuse("There is no answer yet. Paste the whole reply of your AI.");
  // Before any parsing. A UTF-16 unit is at least 1 byte, so a huge string is not encoded first.
  if (text.length > MAX_ANSWER_BYTES || new TextEncoder().encode(text).length > MAX_ANSWER_BYTES) {
    return refuse("The answer is longer than 16 KiB. Send only the JSON object.");
  }
  const { json, answer, error } = unwrap(text);
  if (error) return refuse(error);
  const repeated = writtenTwice(json);
  if (repeated !== null) return refuse(`The name ${label(repeated)} is written twice. Write each name once.`);
  if (answer.format === 2 || has(answer, "nest")) return convertStrategy(json, answer, checkEntry);

  const errors = [];
  for (const key of Object.keys(answer)) {
    if (!TOP.includes(key)) errors.push(`There is an unknown field ${label(key)}. Remove it. The fields are ${TOP.join(", ")}.`);
  }
  const values = new Map();
  for (const group of GROUPS) {
    if (!has(answer, group)) continue;
    if (!isObject(answer[group])) {
      errors.push(`"${group}" must be an object of names and numbers.`);
      continue;
    }
    for (const [key, value] of Object.entries(answer[group])) {
      const option = OPTIONS.find((o) => o.group === group && o.name === key);
      if (!option) {
        const names = OPTIONS.filter((o) => o.group === group).map((o) => o.name).join(", ");
        errors.push(`"${group}" has an unknown name ${label(key)}. Remove it. The names are ${names}.`);
      } else if (typeof value !== "number" || !Number.isFinite(value)) {
        errors.push(`${key} must be a number from ${option.min} to ${option.max}.`);
      } else if (value < option.min || value > option.max) {
        errors.push(`${key} is ${value}. It must be from ${option.min} to ${option.max}.`);
      } else {
        values.set(key, value);
      }
    }
  }
  // Checked as sent: trimming would take some of these away without a word.
  for (const [key, unwanted] of [["name", CONTROL], ["why", UNSEEN]]) {
    if (!has(answer, key)) continue;
    if (typeof answer[key] !== "string") errors.push(`"${key}" must be text in quotes.`);
    else if (unwanted.test(answer[key])) errors.push(BAD_TEXT[key]);
  }
  if (errors.length) return refuse(...errors.slice(0, 8));

  const entry = { format: 1, name: answer.name?.trim() || ANSWER_NAME, author: ANSWER_AUTHOR, brain: 0, settings: {} };
  // As with the sliders: genes are fixed only when a body number is given. Else the seed draws the founders.
  if (OPTIONS.some((o) => o.gene !== undefined && values.has(o.name))) entry.genes = new Array(72).fill(0);
  const defaulted = [];
  for (const option of OPTIONS) {
    if (!values.has(option.name)) defaulted.push(option.name);
    const value = values.get(option.name) ?? option.def;
    if (option.setting !== undefined) entry.settings[option.setting] = value;
    else if (entry.genes) entry.genes[option.gene] = value;
  }
  if (answer.why) entry.notes = answer.why;

  // The Arena's own check decides, as for every entry.
  const checked = checkEntry(JSON.stringify(entry));
  if (!checked.ok) {
    const say = (field) => BAD_TEXT[field === "notes" ? "why" : field] ?? "The setup is too large. Use shorter text.";
    return refuse(...new Set(checked.issues.map((i) => say(i.field))));
  }
  return { ok: true, entry: checked.entry, defaulted, errors: [] };
}

/** The numbers of an entry made by convertAnswer, as "name value": 11, or a strategy's body, share and rules. */
export function numbersOf(entry) {
  if (entry.format === 2) {
    const body = BODY_NAMES.map((name) => `${name} ${entry.body[name] ?? OPTIONS.find((o) => o.name === name).def}`);
    return [...body, `outside ${entry.start.outside}`, `rules ${entry.nest.length}`];
  }
  return OPTIONS.map((o) => `${o.name} ${o.gene !== undefined ? (entry.genes?.[o.gene] ?? o.def) : entry.settings[o.setting]}`);
}
