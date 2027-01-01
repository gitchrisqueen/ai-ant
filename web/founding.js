// A nest that splits (docs/contract.md, key 45): the key, the colours of the 8 nests, what the drawing needs to
// know of each, and the line of counters for every colony that exists. Colour is never the only sign: every nest,
// walking queen and line carries its colony number.

import { NEST_RECORD_LEN, COLONY_SLOTS, STATS_LEN, FAMILY_RECORD_LEN, FAMILY_MAX } from "./engine.js";
import { FED_WORDS, fedState } from "./hunger.js";
import { familyRoot } from "./nest-kinds.js";

export const FOUNDING_KEY = 45;
const WITH_WORKERS = 2;

/** By slot. The first two are colonies A and B of the rest of the page. None is yellow: that is food. */
export const COLONY_COLORS = Object.freeze({
  light: Object.freeze(["#7A2508", "#0A3A5E", "#1E5B2A", "#5B2176", "#00575A", "#2E2A9E", "#8A1148", "#3D3D3D"]),
  dark: Object.freeze(["#FFB27A", "#8FD3FF", "#9BE29B", "#DDB0F5", "#7FE3DD", "#A5A8FF", "#FFA3C8", "#E6E6E6"]),
});

export function foundingKeys(on) {
  return on ? { [FOUNDING_KEY]: WITH_WORKERS } : {};
}

export function foundingOf(keys) {
  return keys[FOUNDING_KEY] === WITH_WORKERS;
}

/** By nest place: the shape in its scent and beside its line in the list of nests. */
export const NEST_SHAPES = Object.freeze(["", "", "○", "△", "□", "◇", "=", "‖"]);

const nestsBuf = new Float32Array(COLONY_SLOTS * NEST_RECORD_LEN);
const statsBuf = new Float32Array(STATS_LEN);
const familyBuf = new Float32Array(FAMILY_MAX * FAMILY_RECORD_LEN);

// Each colony's mother, by number, from the record of every colony there has been
function readMothers(world) {
  const count = Math.min(world.readFamily?.(familyBuf) ?? 0, FAMILY_MAX);
  const mothers = new Map();
  for (let o = 0; o < count * FAMILY_RECORD_LEN; o += FAMILY_RECORD_LEN) mothers.set(familyBuf[o], familyBuf[o + 1]);
  return mothers;
}

/** The colonies that exist, or null for a world without the key (and in the stand-in). */
export function readColonies(world) {
  const count = world.readNests?.(nestsBuf) ?? 0;
  if (!count) return null;
  const mothers = readMothers(world);
  return Array.from({ length: count }, (_, i) => {
    const at = i * NEST_RECORD_LEN;
    const slot = nestsBuf[at];
    const read = world.readStats(slot, statsBuf);
    return {
      slot,
      number: nestsBuf[at + 1],
      mother: nestsBuf[at + 2],
      family: familyRoot(nestsBuf[at + 1], mothers),
      walking: nestsBuf[at + 5] === 2,
      queenless: nestsBuf[at + 5] === 0,
      raising: nestsBuf[at + 9] > 0,
      x: nestsBuf[at + 6],
      y: nestsBuf[at + 7],
      ants: read ? statsBuf[1] : 0,
      stored: read ? statsBuf[5] : 0,
      delivered: read ? statsBuf[10] : 0,
    };
  });
}

/** What a line says about a colony, besides its counts. */
export function colonyNote({ walking, queenless, raising, mother }) {
  if (walking) return `queen walking from nest ${mother}`;
  if (queenless) return "no queen: it fades";
  return raising ? "raising a queen" : "";
}

/**
 * The list under the field: one line for each colony that exists. With hunger on, `world` is given, and each line
 * also says how fed its colony is. With war on, `war` is the world, and each line counts its fight deaths.
 */
export function createColonyList(list) {
  let shown = "";
  const fed = new Map(); // by colony number, so that a new nest in an old place starts afresh
  const part = (document, value, words) => {
    const span = document.createElement("span");
    const bold = document.createElement("b");
    bold.textContent = String(Math.round(value));
    span.append(bold, ` ${words}`);
    return span;
  };
  return {
    update(colonies, theme, world = null, war = null) {
      const rows = colonies ? [...colonies].sort((a, b) => a.number - b.number) : [];
      const fedWords = rows.map(({ number, slot }) => {
        if (!world?.readShare) return "";
        fed.set(number, fedState(world.readShare(slot), fed.get(number)));
        return FED_WORDS[fed.get(number)];
      });
      const lost = war ? rows.map(({ slot }) => war.readFightDeaths?.(slot) ?? 0) : [];
      const key = `${theme} ${fedWords} ${lost} ${JSON.stringify(rows.map((c) => [c.number, c.slot, Math.round(c.ants), Math.round(c.delivered), Math.round(c.stored), colonyNote(c)]))}`;
      if (key === shown) return;
      shown = key;
      list.hidden = !rows.length;
      const document = list.ownerDocument;
      list.replaceChildren(...rows.map((colony, i) => {
        const item = document.createElement("li");
        item.className = "colony-line";
        const color = COLONY_COLORS[theme === "dark" ? "dark" : "light"][colony.slot];
        item.style.borderLeftColor = color;
        const name = document.createElement("span");
        name.className = "colony-name";
        const shape = NEST_SHAPES[colony.slot]; // the same shape as in its scent
        name.textContent = shape ? `Nest ${colony.number} ${shape}` : `Nest ${colony.number}`;
        const note = document.createElement("span");
        // Which nest it came from, and which nests are one family: those never fight
        const kin = colony.family ? [colony.mother ? `from nest ${colony.mother}` : "", `family ${colony.family}`] : [];
        note.textContent = [...kin, fedWords[i], colonyNote(colony)].filter(Boolean).join(", ");
        item.append(name, part(document, colony.ants, "ants"), part(document, colony.delivered, "food brought home"),
          part(document, colony.stored, "stored"), ...(war ? [part(document, lost[i], "fight deaths")] : []), note);
        return item;
      }));
    },
  };
}
