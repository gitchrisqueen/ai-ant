// The model picks one lettered choice. It never writes JSON or numbers: each letter
// maps to a fixed command that goes through the same checker as any other action.

import { parseStats, summarizeHistory } from "./prompt.js";
import { validateActions } from "./schema.js";

export const CHOICES = Object.freeze(
  [
    ["A", "send more ants out to find food", "set_foragers", 0.9],
    ["B", "keep more ants inside the nest", "set_foragers", 0.45],
    ["C", "feed the young less to save food", "set_brood_feed", 0.2],
    ["D", "feed the young more so the colony grows", "set_brood_feed", 0.85],
    ["E", "lay stronger trails to the food", "set_scent", 1.6],
    ["F", "lay weaker trails so ants explore", "set_scent", 0.7],
  ].map(([letter, text, tool, value]) => Object.freeze({ letter, text, tool, value }))
);

export const LETTERS = Object.freeze(CHOICES.map((c) => c.letter));

const SYSTEM = "You advise an ant colony. Pick the one best action for the situation. Answer with one letter only.";

/** A few short sentences in words; a small model reads these better than a table of numbers. */
export function describeColony(stats, history = []) {
  const s = parseStats(stats);
  const trend = summarizeHistory(s, history);
  const food =
    s.food < 25 || s.foodPerAnt < 0.4
      ? "The nest is starving: there is almost no food."
      : s.food < 70
        ? "Food in the nest is low."
        : s.food > 180
          ? "The nest is rich: there is plenty of food."
          : "There is enough food in the nest.";
  const change = !trend
    ? null
    : trend.dFood < -15
      ? "The food store is shrinking."
      : trend.dFood > 20
        ? "The food store is growing."
        : "The food store is steady.";
  const carriers =
    s.carryingRatio < 0.05
      ? "Almost no ants are bringing food home."
      : s.carryingRatio > 0.18
        ? "Many ants are bringing food home."
        : "Some ants are bringing food home.";
  const someYoung = s.brood > s.ants * 0.3 ? "There are many young to feed." : "There are a few young.";
  const young = s.brood === 0 ? "There are no young." : someYoung;
  const size = s.ants < 20 ? "The colony is very small." : null;
  return [food, change, carriers, young, size].filter(Boolean).join(" ");
}

function messagesFor(situation) {
  const list = CHOICES.map((c) => `${c.letter}: ${c.text}`).join("\n");
  return [
    { role: "system", content: SYSTEM },
    { role: "user", content: `${situation}\n\n${list}\n\nAnswer with one letter.` },
  ];
}

export function buildChoiceMessages(stats, history = []) {
  return messagesFor(describeColony(stats, history));
}

/** Same question with no information: what the model favours before it knows anything. */
export const BASELINE_MESSAGES = Object.freeze(messagesFor("Nothing is known about the colony."));

function best(scores) {
  let letter = null;
  for (const l of LETTERS) {
    if (Number.isFinite(scores?.[l]) && (letter === null || scores[l] > scores[letter])) letter = l;
  }
  return letter;
}

/**
 * Picks a letter from the model output. With letter scores, `baseline` (the scores for
 * BASELINE_MESSAGES) is subtracted so a favourite letter does not win every time.
 * Without scores, the text must be exactly one allowed letter.
 */
export function pickLetter({ scores, baseline, rawText } = {}) {
  if (scores) {
    const plainLetter = best(scores);
    const adjusted = baseline
      ? Object.fromEntries(LETTERS.map((l) => [l, scores[l] - baseline[l]]))
      : scores;
    return { letter: best(adjusted), plainLetter };
  }
  const text = typeof rawText === "string" ? rawText.trim().replace(/^"|"$/g, "") : "";
  const letter = LETTERS.includes(text) ? text : null;
  return { letter, plainLetter: letter };
}

/** Returns { choice, actions } for a letter, or null if the letter is not offered. */
export function choiceFor(letter) {
  const choice = CHOICES.find((c) => c.letter === letter);
  if (!choice) return null;
  const { tool, value, letter: chosen, text } = choice;
  const checked = validateActions([{ tool, value, reason: `${chosen}: ${text}` }]);
  return checked.ok ? { choice, actions: checked.actions } : null;
}
