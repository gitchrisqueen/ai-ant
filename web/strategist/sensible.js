// A fixed set of colony situations with the answers accepted as sensible.
//
// Written on 2026-12-28 from what the choices mean, before any model was run on these
// situations. (The author had seen q4 letter scores for the bench's earlier five states.)
// Do not edit an accepted answer to suit a model's output; add a new situation instead.
//
// Letters: A more ants out, B keep ants inside, C feed young less, D feed young more,
// E stronger trails, F weaker trails.

import { decideScripted } from "./scripted.js";

// tick, ants, eggs, larvae, pupae, food; the earlier food value gives the trend.
function situation(name, { ants, eggs, larvae, pupae, food, before, carrying }, accept, never) {
  const make = (tick, stored) => {
    const s = new Float32Array(20);
    s.set([tick, ants, eggs, larvae, pupae, stored, 60, 40, 2, 4, 200]);
    s.fill(0.5, 11, 19);
    s[19] = carrying;
    return s;
  };
  return Object.freeze({
    name,
    stats: make(900, food),
    history: Object.freeze([{ tick: 750, stats: make(750, before) }]),
    accept: Object.freeze(accept),
    never: Object.freeze(never),
  });
}

export const SITUATIONS = Object.freeze([
  situation(
    "starving",
    { ants: 80, eggs: 4, larvae: 20, pupae: 5, food: 8, before: 40, carrying: 2 },
    ["A", "C"],
    ["B", "D"]
  ),
  situation(
    "rich, many young",
    { ants: 140, eggs: 25, larvae: 35, pupae: 18, food: 260, before: 200, carrying: 32 },
    ["D", "B"],
    ["C"]
  ),
  situation(
    "rich, no young",
    { ants: 120, eggs: 0, larvae: 0, pupae: 0, food: 300, before: 260, carrying: 30 },
    ["B", "D"],
    ["C"]
  ),
  situation(
    "food low and shrinking, many young",
    { ants: 90, eggs: 8, larvae: 20, pupae: 6, food: 55, before: 110, carrying: 10 },
    ["A", "C"],
    ["B", "D"]
  ),
  situation(
    "good haul, food growing",
    { ants: 100, eggs: 6, larvae: 10, pupae: 4, food: 150, before: 100, carrying: 30 },
    ["E", "D"],
    ["F"]
  ),
  situation(
    "enough food, nothing coming in",
    { ants: 100, eggs: 4, larvae: 8, pupae: 3, food: 120, before: 118, carrying: 1 },
    ["A", "F"],
    ["B", "E"]
  ),
  situation(
    "food low, no young",
    { ants: 60, eggs: 0, larvae: 0, pupae: 0, food: 50, before: 52, carrying: 6 },
    ["A"],
    ["B", "D"]
  ),
  situation(
    "very small colony",
    { ants: 12, eggs: 1, larvae: 1, pupae: 0, food: 100, before: 100, carrying: 0 },
    ["A", "D"],
    ["B", "C"]
  ),
  situation(
    "rich, many young, little coming in",
    { ants: 130, eggs: 25, larvae: 30, pupae: 15, food: 280, before: 285, carrying: 4 },
    ["D"],
    ["C"]
  ),
  situation(
    "rich, no young, nothing coming in",
    { ants: 110, eggs: 0, larvae: 0, pupae: 0, food: 250, before: 252, carrying: 1 },
    ["B", "F"],
    ["C"]
  ),
]);

/**
 * `answers[i]` holds the letters given for SITUATIONS[i]. A situation counts only if at
 * least one letter is accepted and none is one that must never be given.
 */
export function scoreAnswers(answers) {
  let n = 0;
  let never = 0;
  SITUATIONS.forEach((s, i) => {
    const given = answers[i] ?? [];
    const bad = given.some((l) => s.never.includes(l));
    if (bad) never++;
    else if (given.some((l) => s.accept.includes(l))) n++;
  });
  return { n, of: SITUATIONS.length, never };
}

/**
 * The plain rule-based advisor in the same letters. It changes all three settings at once,
 * so it gives up to three letters; a setting at its neutral value gives none.
 */
export function advisorLetters(stats, history) {
  const sides = { set_foragers: [0.65, "A", "B"], set_scent: [1, "E", "F"], set_brood_feed: [0.55, "D", "C"] };
  return decideScripted(stats, history).flatMap(({ tool, value }) => {
    const [neutral, up, down] = sides[tool];
    return value > neutral ? [up] : value < neutral ? [down] : [];
  });
}
