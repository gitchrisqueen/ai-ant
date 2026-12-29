// The 11 options a setup answer may name, in the order of the rules text. web/settings.mjs holds their facts.
// `group` is the part of the answer the name goes in. `gene` or `setting` is where the number lands in an entry.
// Ranges are those of arena/index.js, and `def` is the engine's default. arena/test/ai-setup.test.mjs checks both.
import { SETTINGS } from "../web/settings.mjs";

const ORDER = ["speed", "sense_distance", "sense_angle", "turn", "wander", "scent_laid", "scent_pull", "trail", "foragers", "scent", "brood"];

function option(name) {
  const s = SETTINGS.find((entry) => entry.ai?.name === name);
  const where = s.gene !== undefined ? { gene: s.gene } : { setting: String(s.key) };
  return Object.freeze({ name, group: s.ai.group, ...where, min: s.range[0], max: s.range[1], def: s.start, text: s.ai.text });
}

export const OPTIONS = Object.freeze(ORDER.map(option));
