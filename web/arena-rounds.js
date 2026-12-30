// Four rounds of one match (issue 80): both sides, then each setup alone. The two rounds against each other
// decide the winner. The solo rounds are shown beside it and are never added to it.
// Names come from a stranger's setup, so they only ever go in as text.
import { MATCH_WIDTH, MATCH_HEIGHT, MATCH_MAX_ANTS } from "./arena-match.js";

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
// A small lead keeps one decimal, so that a win never reads as "2%", which is a draw.
const percent = (share) => `${share < 0.1 ? (share * 100).toFixed(1) : Math.round(share * 100)}%`;
/** What the rival cost, in words. A colony can also score more with a rival than alone. */
export function costText(cost) {
  if (cost === null) return "—";
  const share = Math.round(cost * 100);
  if (share === 0) return "none";
  return share > 0 ? `${share}%` : `none, ${-share}% higher`;
}

/** Who won one world, from its `lead`: "a", "b" or null for a draw, and why in one sentence. */
export function verdict({ side, by }, names) {
  const other = side === "a" ? "b" : "a";
  if (side === null) {
    return { title: "Draw", why: by === null ? "Against each other, neither setup scored." : "Against each other, the two setups came within 2%." };
  }
  const [win, lose] = [side, other].map((key) => key.toUpperCase());
  return {
    title: `${win} wins: ${names[side]}`,
    why: by === null
      ? `Against each other, ${lose} scored nothing.`
      : `Against each other, on both sides of the field, ${win} scored ${percent(by)} more than ${lose}.`,
  };
}

const node = (tag, className, ...children) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
};

// The colour is the setup's own on every card. On the field it is the side's, and the page says so while you watch.
const who = (key, name) => node("span", "rounds-who", node("span", `swatch ${key}`), node("strong", "", `${key.toUpperCase()}: ${name}`));

// On a narrow screen each row becomes a block, so the roles are written out and each cell carries its heading.
const role = (element, name, label) => {
  element.setAttribute("role", name);
  if (label) element.setAttribute("data-label", label);
  return element;
};

const COLUMNS = ["World", "A alone", "B alone", "Against each other", "The rival cost A", "The rival cost B"];

/** The table of the issue: one row for each world, `rows` as [{ name, scores }]. */
function scoreTable(rows) {
  const head = role(node("tr", "", ...COLUMNS.map((title) => role(node("th", "", title), "columnheader"))), "row");
  const body = rows.map(({ name, scores }) => {
    const { side, by } = scores.lead;
    const against = side === null ? ["Draw"] : [side.toUpperCase(), node("span", "rounds-hint", by === null ? "ahead" : `ahead by ${percent(by)}`)];
    const cells = [
      [whole(scores.alone.a)],
      [whole(scores.alone.b)],
      against,
      [costText(scores.cost.a)],
      [costText(scores.cost.b)],
    ].map((content, i) => role(node("td", "", node("span", "rounds-cell", node("b", "", content[0]), ...content.slice(1))), "cell", COLUMNS[i + 1]));
    return role(node("tr", "", role(node("th", "", name), "rowheader"), ...cells), "row");
  });
  return role(node("table", "rounds-scores",
    node("caption", "visually-hidden", "Scores of the four rounds"),
    role(node("thead", "", head), "rowgroup"),
    role(node("tbody", "", ...body), "rowgroup"),
  ), "table");
}

/** One card for a round. `watch(i)` shows it on the field. */
function roundCard(result, i, names, watch) {
  const [left, right] = ROUNDS[i];
  const sides = [left, right].map((key, slot) =>
    node("div", "rounds-side",
      key ? who(key, names[key]) : node("span", "rounds-who rounds-hint", "No rival"),
      key ? node("span", "watch-score", node("b", "", whole(result.sides[slot].food)), ` food · ${whole(result.sides[slot].ants)} ants`) : "",
    ),
  );
  const button = node("button", "", `Watch round ${i + 1}`);
  button.type = "button";
  button.addEventListener("click", () => watch(i));
  const [first, second] = [left, right].map((key) => key?.toUpperCase());
  return node("li", "rounds-card",
    node("h4", "", `Round ${i + 1}: ${right ? `${first} on the left, ${second} on the right` : `${first} alone`}`),
    ...sides,
    button,
  );
}

/** The winner and why, then the table, then the four rounds. */
export function renderRounds(box, { names, seed, ticks, results, reference, watch }) {
  const scores = tally(results, reference);
  const { title, why } = verdict(scores.lead, names);
  const banner = node("div", "rounds-verdict",
    node("h3", "", ...(scores.lead.side ? [node("span", `swatch ${scores.lead.side}`), title] : [title])),
    node("p", "", why),
  );
  box.replaceChildren(
    banner,
    node("p", "status-line rounds-names", who("a", names.a), " against ", who("b", names.b), `. Seed ${seed}, ${whole(ticks)} ticks.`),
    scoreTable([{ name: "The field", scores }]),
    node("p", "status-line", "Only the two rounds against each other decide the winner. A score counts food brought home, " +
      "colony size and the share of ants that reach old age."),
    node("p", "status-line", "A score alone is shown beside it: 1,000 is what the default colony scores alone here if " +
      "none of its ants dies early. The rival cost is how much lower a setup scored with the other one on the field."),
    node("p", "status-line", "Each setup plays both sides, because the side of the field can change a result. " +
      "Another seed is another world, and can end differently."),
    node("ol", "rounds-list", ...results.map((result, i) => roundCard(result, i, names, watch))),
  );
  return scores;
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
      const scores = renderRounds(box, {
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
      say(`The four rounds are done. ${verdict(scores.lead, { a: a.name, b: b.name }).title}.`);
      idle();
    } catch (err) {
      if (mine !== run) return;
      idle();
      say(`The rounds failed: ${err.message}`);
    }
  });
  return { reset };
}
