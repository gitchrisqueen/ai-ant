// Four rounds of one match (issue 80): both sides, then each setup alone. Two scores and no overall winner.
// Names come from a stranger's setup, so they only ever go in as text.
import { MATCH_WIDTH, MATCH_HEIGHT, MATCH_MAX_ANTS, outcome } from "./arena-match.js";

// The setup on the left and on the right; null is nobody. Both solo rounds are on the left, as in rounds 1 and 2.
export const ROUNDS = Object.freeze([["a", "b"], ["b", "a"], ["a", null], ["b", null]].map(Object.freeze));
const STATS = 23; // with the three extra ones: deaths of old age, and adults summed over the ticks
const CAP = 3; // food and size count up to 3 times the reference (docs/arena-scoring.md, section 2)
const LEVEL = 0.02; // closer than this against each other is level
// Stands on the empty side, which loses its ants before the first step. The default colony alone is the 1,000.
const NOBODY = Object.freeze({ format: 1, name: "nobody", author: "ai-ant", brain: 0 });
const DEFAULT_COLONY = Object.freeze({ format: 1, name: "default-rules", author: "ai-ant", brain: 0 });

/** The engine, with one colony of every new world emptied: key 8 at 1, then "remove ants" on its nest. */
function emptied(engine, colony) {
  return {
    ...engine,
    create(options) {
      const world = engine.create(options);
      if (!world) return world;
      const things = new Float32Array(256 * 5);
      const count = world.readThings(things);
      for (let i = 0; i < count; i++) {
        const [kind, x, y, , owner] = things.subarray(i * 5, i * 5 + 5);
        if (kind !== 3 || owner !== colony) continue;
        world.set(colony, 8, 1);
        world.input(4, x, y, 60);
      }
      return world;
    },
  };
}

/**
 * One round, stepped from outside: `pair` is [left entry, right entry or null]. `engine`, `entries` and `spec`
 * are what a watched match of the same round needs.
 */
export function createRound(arena, engine, [left, right], { seed, ticks }) {
  const spec = { seed, ticks, maxAnts: MATCH_MAX_ANTS, startingAdults: null, worldSettings: {} };
  if (!right) spec.empty = 1;
  const used = right ? engine : emptied(engine, 1);
  const entries = [left, right ?? NOBODY];
  const match = arena.createMatch(used, ...entries, { ...spec, width: MATCH_WIDTH, height: MATCH_HEIGHT, keepWorld: true });
  let result = null;
  return {
    engine: used,
    entries,
    spec,
    step(count) {
      const progress = match.step(count);
      if (progress.done && !result) {
        const stats = [0, 1].map((colony) => {
          const out = new Float32Array(STATS);
          match.world.readStats(colony, out);
          return out;
        });
        const sides = stats.map((s) => {
          const deaths = s[7];
          return {
            ants: s[1],
            births: s[6], // counts the starting ants too
            brood: s[2] + s[3] + s[4],
            food: s[10],
            size: (s[21] * 16_777_216 + s[22]) / ticks,
            lives: deaths ? s[20] / deaths : 1,
          };
        });
        result = { hash: match.result().ant_hash, sides, score: arena.scoreColonies(stats[0], stats[1]) };
        match.cancel();
      }
      return progress;
    },
    result: () => result,
    cancel: () => match.cancel(),
  };
}

/** food^0.4 × size^0.4 × lives^0.2 */
export const roundValue = ({ food, size, lives }) => food ** 0.4 * size ** 0.4 * lives ** 0.2;

/**
 * The two scores of four round results. `reference` is the result of the default colony alone on the left.
 * `alone` and `against` are on one scale: 1000 x (food / reference)^0.4 x (size / reference)^0.4 x lives^0.2.
 */
export function tally([first, second, soloA, soloB], reference) {
  const base = reference.sides[0];
  const scored = (side, cap) =>
    base.food && base.size
      ? 1000 * Math.min(cap, side.food / base.food) ** 0.4 * Math.min(cap, side.size / base.size) ** 0.4 * side.lives ** 0.2
      : null;
  // Where each setup stood: A on the left of round 1 and on the right of round 2, B the other way round.
  const shared = { a: [first.sides[0], second.sides[1]], b: [first.sides[1], second.sides[0]] };
  const product = (key) => shared[key].reduce((p, side) => p * roundValue(side), 1);
  const [a, b] = [product("a"), product("b")];
  const ratio = Math.sqrt(Math.max(a, b) / Math.min(a, b)); // Infinity if one has nothing, NaN if both
  const lead = { side: ratio > 1 + LEVEL ? (a > b ? "a" : "b") : null, by: Number.isFinite(ratio) ? ratio - 1 : null };
  const both = (key) => {
    const [one, two] = shared[key].map((side) => scored(side, Infinity));
    return one === null ? null : Math.sqrt(one * two);
  };
  // Against itself alone on the same side: A with the rival is round 1, B with the rival is round 2.
  const cost = (withRival, solo) => (roundValue(solo.sides[0]) ? 1 - roundValue(withRival) / roundValue(solo.sides[0]) : null);
  return {
    alone: { a: scored(soloA.sides[0], CAP), b: scored(soloB.sides[0], CAP) },
    against: { a: both("a"), b: both("b") },
    lead,
    cost: { a: cost(first.sides[0], soloA), b: cost(second.sides[0], soloB) },
  };
}

const whole = (n) => (n === null ? "—" : Math.round(n).toLocaleString("en-US"));
const percent = (share) => `${Math.round(Math.abs(share) * 100)}%`;
// How the score with the rival differs from the score alone: "−2%" is what the rival cost.
const change = (cost) => {
  if (cost === null) return "—";
  const share = Math.round(-cost * 100);
  return `${share > 0 ? "+" : share < 0 ? "−" : ""}${Math.abs(share)}%`;
};

const node = (tag, className, ...children) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
};

/** The two scores side by side, then one card for each round. `watch(i)` shows a round on the field. */
export function renderRounds(box, { names, seed, ticks, results, reference, watch }) {
  const scores = tally(results, reference);
  const who = (key, slot = key === "a" ? 0 : 1) =>
    node("span", "rounds-who", node("span", `swatch ${slot ? "b" : "a"}`), node("strong", "", `${key.toUpperCase()}: ${names[key]}`));
  const head = node("tr", "", node("th", ""), node("th", "", who("a")), node("th", "", who("b")));
  const line = (title, hint, cells) => {
    const label = node("th", "", title, node("span", "rounds-hint", hint));
    label.scope = "row";
    return node("tr", "", label, ...cells.map((cell) => node("td", "", cell)));
  };
  const { side, by } = scores.lead;
  const lead = side === null ? "Level" : by === null ? "Ahead" : `Ahead by ${percent(by)}`;
  const against = ["a", "b"].map((key) =>
    node("span", "", node("b", "", whole(scores.against[key])),
      side === key || side === null ? node("span", "rounds-hint", lead) : ""),
  );
  const table = node("table", "rounds-scores",
    node("thead", "", head),
    node("tbody", "",
      line("Alone", "rounds 3 and 4", ["a", "b"].map((key) => node("b", "", whole(scores.alone[key])))),
      line("Against each other", "rounds 1 and 2", against),
      line("With a rival", "against alone, same side", ["a", "b"].map((key) => node("b", "", change(scores.cost[key])))),
    ),
  );
  const cards = results.map((result, i) => {
    const [left, right] = ROUNDS[i];
    const sides = [left, right].map((key, slot) =>
      node("div", "rounds-side",
        key ? who(key, slot) : node("span", "rounds-who rounds-hint", "No rival"),
        key ? node("span", "watch-score", node("b", "", whole(result.sides[slot].food)), ` food · ${whole(result.sides[slot].ants)} ants`) : "",
      ),
    );
    const text = right
      ? outcome(result.score, [names[left], names[right]], [left, right].map((key) => key.toUpperCase()))
      : `${left.toUpperCase()} alone brought home ${whole(result.sides[0].food)} food.`;
    const button = node("button", "", `Watch round ${i + 1}`);
    button.type = "button";
    button.addEventListener("click", () => watch(i));
    return node("li", "rounds-card",
      node("h4", "", `Round ${i + 1}: ${right ? `${left.toUpperCase()} on the left` : `${left.toUpperCase()} alone`}`),
      ...sides,
      node("p", "watch-text", text),
      button,
    );
  });
  box.replaceChildren(
    node("h3", "", "Four rounds"),
    node("p", "status-line", `Seed ${seed}, ${whole(ticks)} ticks. All four rounds have the same world.`),
    table,
    node("p", "status-line", `1,000 is what the default colony scores alone here if none of its ants dies early. ` +
      "Scores count food, colony size and the share of ants that reach old age. " +
      "Within 2% against each other is level. There is no overall winner: the rule for one is not decided."),
    node("p", "rounds-sides-note", "The side of the field can change a result by this much, " +
      "so look at both sides before you pick a winner."),
    node("ol", "rounds-list", ...cards),
  );
}

/**
 * The button "Play four rounds". `page` gives what app.js has: engine, isStandin, loadArena(), readSetup(),
 * watch(match) and busy(boolean). Returns `{ reset() }`, for when a setup changes.
 */
export function mountRounds(page) {
  const button = document.getElementById("btn-arena-rounds");
  const box = document.getElementById("arena-rounds");
  const status = document.getElementById("arena-rounds-status");
  const solos = new Map(); // a round with an empty side, kept while setup, seed and length are the same
  let run = 0; // the number of the run whose result is wanted
  let running = false;
  const say = (text) => {
    if (status.textContent !== text) status.textContent = text;
  };
  const idle = () => {
    running = false;
    button.textContent = "Play four rounds";
    page.busy(false);
  };
  function reset() {
    run++;
    if (running) idle();
    box.hidden = true;
    box.replaceChildren();
    say("");
  }

  async function play(arena, engine, pair, spec, progress) {
    const [left, right] = pair;
    const key = right ? null : JSON.stringify([arena.checkEntry(left).hash, spec.seed, spec.ticks]);
    if (solos.has(key)) return solos.get(key);
    const round = createRound(arena, engine, pair, spec);
    const mine = run;
    for (let done = false; !done; ) {
      // Small chunks and a turn for the browser between them, so that the page stays usable
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (mine !== run) {
        round.cancel();
        return null;
      }
      const start = performance.now();
      let step;
      do step = round.step(4);
      while (!step.done && performance.now() - start < 12);
      progress(step.ticksDone / step.ticksTotal);
      done = step.done;
    }
    const [a, b] = round.entries;
    const result = { ...round.result(), match: { a, b, spec: round.spec, engine: round.engine } };
    if (key) solos.set(key, result);
    return result;
  }

  button.addEventListener("click", async () => {
    if (running) {
      reset();
      say("Stopped.");
      return;
    }
    if (page.isStandin) return;
    const setup = page.readSetup();
    if (!setup) return;
    reset();
    const mine = run;
    running = true;
    button.textContent = "Stop the rounds";
    page.busy(true);
    try {
      const arena = await page.loadArena();
      const { a, b, seed, ticks } = setup;
      const entries = { a, b };
      const wanted = [...ROUNDS.map(([left, right]) => [entries[left], right ? entries[right] : null]), [DEFAULT_COLONY, null]];
      const results = [];
      for (const [i, pair] of wanted.entries()) {
        const label = i < ROUNDS.length ? `Round ${i + 1} of 4` : "The default colony alone, to compare";
        const result = await play(arena, page.engine, pair, { seed, ticks }, (share) =>
          // Read aloud, so it speaks only at each half
          say(`${label}: ${share < 0.5 ? "started" : "half way"}`),
        );
        if (mine !== run) return;
        results.push(result);
      }
      const reference = results.pop();
      renderRounds(box, {
        names: { a: a.name, b: b.name },
        seed,
        ticks,
        results,
        reference,
        watch: (i) => {
          const [left, right] = ROUNDS[i];
          const { match } = results[i];
          const letters = [left.toUpperCase(), right ? right.toUpperCase() : ""];
          page.watch({ ...match, spec: { ...match.spec, letters } });
        },
      });
      box.hidden = false;
      say("The four rounds are done.");
      idle();
    } catch (err) {
      if (mine !== run) return;
      idle();
      say(`The rounds failed: ${err.message}`);
    }
  });
  return { reset };
}
