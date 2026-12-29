// The 11 options a setup answer may name. One table: the rules text, the converter, the page and the tests read it.
// `group` is the part of the answer the name goes in. `gene` or `setting` is where the number lands in an entry.
// Ranges are those of arena/index.js, and `def` is the engine's default. arena/test/ai-setup.test.mjs checks both.
export const OPTIONS = Object.freeze([
  { name: "speed", group: "body", gene: 0, min: 0, max: 1, def: 0.6, text: "Top walking speed, from 0.55 to 2.3 units per tick." },
  { name: "sense_distance", group: "body", gene: 1, min: 0, max: 1, def: 0.55, text: "How far ahead an ant smells scent (8 to 30 units); it also sees food all round, at 24 to 57 units." },
  { name: "sense_angle", group: "body", gene: 2, min: 0, max: 1, def: 0.5, text: "Angle between straight ahead and each side feeler, from 20 to 70 degrees." },
  { name: "turn", group: "body", gene: 3, min: 0, max: 1, def: 0.55, text: "Sharpest turn in one tick, from 3 to 17 degrees." },
  { name: "wander", group: "body", gene: 4, min: 0, max: 1, def: 0.25, text: "Random turning in each tick, from 2 to 14 degrees to either side." },
  { name: "scent_laid", group: "body", gene: 5, min: 0, max: 1, def: 0.65, text: "Strength of the scent an ant lays; 0 lays none." },
  { name: "scent_pull", group: "body", gene: 6, min: 0, max: 1, def: 0.7, text: "How hard an ant turns toward the side that smells stronger." },
  { name: "trail", group: "body", gene: 7, min: 0, max: 1, def: 0.75, text: "How much scent an ant chooses to lay; 0 lays none." },
  { name: "foragers", group: "start", setting: "5", min: 0, max: 1, def: 0.35, text: "Share of the adults the colony tries to keep outside, looking for food." },
  { name: "scent", group: "start", setting: "6", min: 0, max: 2, def: 1, text: "Colony-wide multiplier for scent laid." },
  { name: "brood", group: "start", setting: "7", min: 0, max: 1, def: 0.5, text: "How fast the young are fed; 0.5 or more is full speed, 0 starves them all." },
].map(Object.freeze));
