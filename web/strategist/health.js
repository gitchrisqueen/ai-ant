// Asks the loaded model three questions with known answers. A graphics card that
// computes wrong numbers answers with noise, and its decisions must not be used.

const chat = (content) => Object.freeze([Object.freeze({ role: "user", content })]);

export const HEALTH_CASES = Object.freeze(
  [
    { name: "capital, plain text", text: "The capital of France is", expect: "paris" },
    { name: "capital, chat", messages: chat("What is the capital of France? Reply with only the city name."), expect: "paris" },
    { name: "opposite, plain text", text: "The opposite of hot is", expect: "cold" },
    { name: "opposite, chat", messages: chat("What is the opposite of hot? Reply with only one word."), expect: "cold" },
    { name: "rhyme, plain text", text: "Roses are red, violets are", expect: "blue" },
    { name: "rhyme, chat", messages: chat("Complete with only one word: Roses are red, violets are"), expect: "blue" },
  ].map((c) => Object.freeze(c))
);

// A small healthy model need not put every answer first, so the answer only has to be in
// the top five, in at least this many cases. Noise from a broken card matches none.
export const MIN_PASSES = 4;

const word = (token) => String(token).trim().toLowerCase();

/** results: [{ name, expect, top: [{ token, score }], nonFinite: { nan, inf }, prompt, readIndex }] */
export function judgeHealth(results) {
  const cases = results.map((r) => {
    const rank = (r.top ?? []).findIndex((t) => word(t.token) === r.expect);
    const bad = (r.nonFinite?.nan ?? 0) + (r.nonFinite?.inf ?? 0);
    return { ...r, first: rank === 0, inTop: rank >= 0, bad };
  });
  const passes = cases.filter((c) => c.inTop).length;
  const nonFinite = cases.reduce((sum, c) => sum + c.bad, 0);
  return {
    healthy: cases.length > 0 && nonFinite === 0 && passes >= MIN_PASSES,
    passes,
    total: cases.length,
    nonFinite,
    cases,
  };
}

export function unhealthyError(health) {
  const why = health.nonFinite > 0 ? "it produced numbers that are not finite" : `it got ${health.passes} of ${health.total} simple questions right`;
  const err = new Error(
    `The AI model does not work correctly on this graphics card (${why}), so it is turned off. Choose Scripted instead.`
  );
  err.code = "MODEL_UNHEALTHY";
  return err;
}
