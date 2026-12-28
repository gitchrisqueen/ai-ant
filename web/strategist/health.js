// Asks the loaded model questions with known answers. A graphics card that computes
// wrong numbers answers with noise, and its decisions must not be used.
// The short questions alone are not enough: one card passed them with q4f16 and still
// answered noise to decision-length prompts. So real decision prompts are asked too.

import { buildChoiceMessages, LETTERS } from "./choices.js";

const chat = (content) => Object.freeze([Object.freeze({ role: "user", content })]);

export const HEALTH_CASES = Object.freeze(
  [
    { name: "capital, plain text", text: "The capital of France is", expect: "paris" },
    {
      name: "capital, chat",
      messages: chat("What is the capital of France? Reply with only the city name."),
      expect: "paris",
    },
    { name: "opposite, plain text", text: "The opposite of hot is", expect: "cold" },
    {
      name: "opposite, chat",
      messages: chat("What is the opposite of hot? Reply with only one word."),
      expect: "cold",
    },
    { name: "rhyme, plain text", text: "Roses are red, violets are", expect: "blue" },
    { name: "rhyme, chat", messages: chat("Complete with only one word: Roses are red, violets are"), expect: "blue" },
  ].map((c) => Object.freeze(c))
);

const colony = (head, carrying) => {
  const s = new Float32Array(20);
  s.set(head);
  s[19] = carrying;
  return s;
};

// Built by the same function the strategist uses, so length and form match a real decision.
// Before any restriction the model's first token must already be an offered letter.
export const DECISION_CASES = Object.freeze(
  [
    ["decision prompt, starving colony", colony([600, 80, 4, 20, 5, 8, 35, 45, 1.7, 3, 24], 2)],
    ["decision prompt, rich colony", colony([1800, 140, 25, 35, 18, 260, 120, 60, 2.8, 5, 420], 32)],
  ].map(([name, stats]) => Object.freeze({ name, messages: buildChoiceMessages(stats), allowed: LETTERS }))
);

// A small healthy model need not put every short answer first, so it only has to be in
// the top five, in at least this many short cases. Noise from a broken card matches none.
export const MIN_PASSES = 4;

const word = (token) => String(token).trim().toLowerCase();

/**
 * results: [{ name, expect | allowed, top: [{ token, score }], nonFinite: { nan, inf }, prompt, readIndex }]
 * A case with `expect` is a short question; one with `allowed` is a decision prompt.
 */
export function judgeHealth(results) {
  const cases = results.map((r) => {
    const rank = (r.top ?? []).findIndex((t) =>
      r.allowed ? r.allowed.includes(String(t.token).trim()) : word(t.token) === r.expect
    );
    const bad = (r.nonFinite?.nan ?? 0) + (r.nonFinite?.inf ?? 0);
    return { ...r, first: rank === 0, inTop: rank >= 0, bad };
  });
  const short = cases.filter((c) => !c.allowed);
  const decisions = cases.filter((c) => c.allowed);
  const passes = short.filter((c) => c.inTop).length;
  const decisionPasses = decisions.filter((c) => c.first).length;
  const nonFinite = cases.reduce((sum, c) => sum + c.bad, 0);
  return {
    healthy: nonFinite === 0 && passes >= MIN_PASSES && decisions.length > 0 && decisionPasses === decisions.length,
    passes,
    total: short.length,
    decisionPasses,
    decisionTotal: decisions.length,
    nonFinite,
    cases,
  };
}

export function unhealthyError(health) {
  const why =
    health.nonFinite > 0
      ? "it produced numbers that are not finite"
      : health.decisionPasses < health.decisionTotal
        ? "it answers noise to the kind of question it would be asked"
        : `it got ${health.passes} of ${health.total} simple questions right`;
  const err = new Error(
    `The AI model does not work correctly on this graphics card (${why}), so it is turned off. Choose Scripted instead.`
  );
  err.code = "MODEL_UNHEALTHY";
  return err;
}
