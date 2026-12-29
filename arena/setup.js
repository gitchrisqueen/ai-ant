// Turns the rules of the simulation into text for any AI assistant, and the assistant's answer into an Arena entry.
// Runs in Node and browsers. It takes `checkEntry` from its caller, so the single-file build holds one copy of it.
import { OPTIONS } from "./options.js";

export const MAX_ANSWER_BYTES = 16 * 1024;
export const ANSWER_AUTHOR = "ai-assistant";
export const ANSWER_NAME = "ai-setup";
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
Two colonies share one field and its food. If only one colony is still alive at the end, it wins. Otherwise the colony that brought more food home wins.

WORLD
- The field is 1024 by 640 units, with two nests 512 units apart. There are 30 ticks a second. A match usually lasts 2 to 3 simulated minutes.
- Each colony starts with 100 adult ants and 200 food in its nest.
- Food lies in heaps. New heaps appear during the match. An ant carries 1 food.
- Ants that find food carry it home and lay a scent trail. Searching ants follow their own colony's trail to food.
- An ant outside can last about 60 seconds without eating. It eats only in the nest. Searching ants do not head home to eat.
- The queen lays eggs faster when the nest holds more food. An egg takes about 40 seconds to become an adult. Adults live 90 to 150 seconds.

YOUR CHOICES
All ants of your colony have almost the same genes: yours, with a very small random change.

body
${lines("body")}

start
${lines("start")}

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
const NOT_JSON = "The answer is not valid JSON. Send one JSON object only, with straight quotes and no comments or trailing commas.";

/** The JSON inside an answer: text and code marks around it are left out. */
function unwrap(text) {
  const fenced = [...text.matchAll(/```[\w-]*[ \t]*\r?\n?([\s\S]*?)```/g)].map((m) => m[1]).filter((s) => s.includes("{"));
  const inner = fenced.length === 1 ? fenced[0] : text;
  const from = inner.indexOf("{");
  const to = inner.lastIndexOf("}");
  return from >= 0 && to > from ? inner.slice(from, to + 1) : null;
}

const refuse = (...errors) => ({ ok: false, entry: null, defaulted: [], errors });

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
  const json = unwrap(text);
  if (json === null) return refuse(NOT_JSON);
  let answer;
  try {
    answer = JSON.parse(json);
  } catch {
    return refuse(NOT_JSON);
  }
  if (!isObject(answer)) return refuse(NOT_JSON);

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
  for (const key of ["name", "why"]) {
    if (has(answer, key) && typeof answer[key] !== "string") errors.push(`"${key}" must be text in quotes.`);
  }
  if (errors.length) return refuse(...errors.slice(0, 8));

  const entry = { format: 1, name: answer.name?.trim() || ANSWER_NAME, author: ANSWER_AUTHOR, brain: 0, genes: new Array(72).fill(0), settings: {} };
  const defaulted = [];
  for (const option of OPTIONS) {
    if (!values.has(option.name)) defaulted.push(option.name);
    const value = values.get(option.name) ?? option.def;
    if (option.gene !== undefined) entry.genes[option.gene] = value;
    else entry.settings[option.setting] = value;
  }
  if (answer.why) entry.notes = answer.why;

  // The Arena's own check decides, as for every entry.
  const checked = checkEntry(JSON.stringify(entry));
  if (!checked.ok) {
    const say = {
      name: '"name" must be at most 64 characters of plain text on one line.',
      notes: '"why" must be at most 500 characters of plain text.',
    };
    return refuse(...new Set(checked.issues.map((i) => say[i.field] ?? "The setup is too large. Use shorter text.")));
  }
  return { ok: true, entry: checked.entry, defaulted, errors: [] };
}

/** The 11 numbers of an entry made by convertAnswer, as "name value" in the table's order. */
export function numbersOf(entry) {
  return OPTIONS.map((o) => `${o.name} ${o.gene !== undefined ? entry.genes[o.gene] : entry.settings[o.setting]}`);
}
