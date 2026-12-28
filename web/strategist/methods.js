// Ways of getting one letter out of the model. Each has `jobs(stats, history)`, the prompts
// to score with the tokens allowed as answers, and `pick(results)`, which turns their scores
// into a letter. A job marked `once` asks the same thing every time and is scored only once.

import { CHOICES, LETTERS, BASELINE_MESSAGES, buildChoiceMessages, describeColony, pickLetter } from "./choices.js";

const SYSTEM = "You advise an ant colony.";
const ask = (content) => [
  { role: "system", content: SYSTEM },
  { role: "user", content },
];

const highest = (values) =>
  LETTERS.reduce((best, l) => (Number.isFinite(values[l]) && !(values[best] >= values[l]) ? l : best), null);

// The list of six, as before. `baseline` subtracts the scores for a question with no
// information; the pick without that is reported as plainLetter.
function sixLetters(baseline) {
  return {
    jobs(stats, history) {
      const jobs = [{ messages: buildChoiceMessages(stats, history), letters: LETTERS }];
      if (baseline) jobs.push({ messages: BASELINE_MESSAGES, letters: LETTERS, once: true });
      return jobs;
    },
    pick([first, second]) {
      const picked = pickLetter({ scores: first?.scores, baseline: second?.scores, rawText: first?.rawText });
      return { ...picked, values: first?.scores ?? null };
    },
  };
}

// One yes/no question per action. An action's value is how much more the model favours yes.
const yesNo = {
  jobs(stats, history) {
    const situation = describeColony(stats, history);
    return CHOICES.map((c) => ({
      messages: ask(`${situation}\n\nShould the colony ${c.text}? Answer yes or no.`),
      letters: ["Yes", "No"],
    }));
  },
  pick(results) {
    const margin = (scores) => scores?.Yes - scores?.No;
    const values = Object.fromEntries(CHOICES.map((c, i) => [c.letter, margin(results[i]?.scores)]));
    const letter = highest(values);
    return { letter, plainLetter: letter, values };
  },
};

// Every pair of actions, each in both orders, so favouring "A" or the first line cancels out.
const PAIRS = CHOICES.flatMap((first, i) =>
  CHOICES.slice(i + 1).flatMap((second) => [
    [first, second],
    [second, first],
  ])
);

const twoWay = {
  jobs(stats, history) {
    const situation = describeColony(stats, history);
    return PAIRS.map(([x, y]) => ({
      messages: ask(`${situation}\n\nWhich is better for the colony?\nA: ${x.text}\nB: ${y.text}\n\nAnswer A or B.`),
      letters: ["A", "B"],
    }));
  },
  pick(results) {
    const values = Object.fromEntries(LETTERS.map((l) => [l, 0]));
    PAIRS.forEach(([x, y], i) => {
      const { A, B } = results[i]?.scores ?? {};
      const p = 1 / (1 + Math.exp(B - A)); // chance of "A" between the two
      values[x.letter] += p;
      values[y.letter] += 1 - p;
    });
    const letter = highest(values);
    return { letter, plainLetter: letter, values };
  },
};

export const METHODS = Object.freeze({
  "six-letters-baseline": Object.freeze(sixLetters(true)),
  "six-letters": Object.freeze(sixLetters(false)),
  "yes-no": Object.freeze(yesNo),
  "two-way": Object.freeze(twoWay),
});
