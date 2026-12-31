// Four rounds of one match (issue 80): both sides, then each setup alone. The two rounds against each other
// decide the winner. The solo rounds are shown beside it and are never added to it.
// Names come from a stranger's setup, so they only ever go in as text.
import { MATCH_WIDTH, MATCH_HEIGHT, MATCH_MAX_ANTS } from "./arena-match.js";
import { WORLDS, WORLD_HEIGHT, WORLD_KEYS, WORLD_TICKS, WORLD_WIDTH, routes, withEvents } from "./arena-worlds.js";
import { BUCKET, LOOK, buckets, createRouteCount, loadsBetween } from "./arena-route.js";
import { usage } from "./usage.js";

// The setup on the left and on the right; null is nobody. Both solo rounds are on the left, as in rounds 1 and 2.
export const ROUNDS = Object.freeze([["a", "b"], ["b", "a"], ["a", null], ["b", null]].map(Object.freeze));
const STATS = 23; // with the three extra ones: deaths of old age, and adults summed over the ticks
const CAP = 3; // food and size count up to 3 times the reference (docs/arena-scoring.md, section 2)
const LEVEL = 0.02; // closer than this against each other is level
// Stands on the empty side, which loses its ants before the first step. The default colony alone is the 1,000.
const NOBODY = Object.freeze({ format: 1, name: "nobody", author: "ai-ant", brain: 0 });
const DEFAULT_COLONY = Object.freeze({ format: 1, name: "default-rules", author: "ai-ant", brain: 0 });
const NO_ENGINE = "Four rounds cannot be played: the ant engine did not load, so the page runs a simpler stand-in. Reload the page or try a recent browser.";

/**
 * The engine, with one colony of every new world emptied: key 8 at 1, then "remove ants" on its nest.
 * Under rules 2 key 8 is refused and the founders are made again after key 23, so the ants go at the first step.
 */
function emptied(engine, colony, atFirstStep) {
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
        if (!atFirstStep) {
          world.set(colony, 8, 1);
          world.input(4, x, y, 60);
          continue;
        }
        let gone = false;
        return {
          ...world,
          step(ticks) {
            if (!gone) world.input(4, x, y, 60);
            gone = true;
            return world.step(ticks);
          },
        };
      }
      return world;
    },
  };
}

/**
 * One round, stepped from outside: `pair` is [left entry, right entry or null]. `engine`, `entries` and `spec`
 * are what a watched match of the same round needs. With a `world` from arena-worlds.js the round is played
 * in it, for its own length; a solo round of Two routes also counts the loads by gap. `rules` is the rules number
 * of the whole match: the rounds without one of the setups are played under it too.
 */
export function createRound(arena, engine, [left, right], { seed, ticks: asked, world = null, rules: number }) {
  const ticks = world ? WORLD_TICKS : asked;
  const spec = { seed, ticks, maxAnts: MATCH_MAX_ANTS, startingAdults: null, worldSettings: world ? WORLD_KEYS : {},
    width: world ? WORLD_WIDTH : MATCH_WIDTH, height: world ? WORLD_HEIGHT : MATCH_HEIGHT };
  const rules = number ?? (left.format === 2 || right?.format === 2 ? 2 : 1);
  if (rules === 2) spec.rules = 2;
  if (!right) spec.empty = 1;
  const built = world ? withEvents(engine, world.events(seed)) : engine;
  const used = right ? built : emptied(built, 1, rules === 2);
  const entries = [left, right ?? NOBODY];
  const match = arena.createMatch(used, ...entries, { ...spec, keepWorld: true });
  const route = world?.id === "two-routes" && !right ? createRouteCount(routes(seed)) : null;
  let done = 0;
  // The route count looks every few ticks, so the match is then stepped a few at a time.
  const advance = (count) => {
    if (!route) return match.step(count);
    let progress;
    for (let left_ = count; left_ > 0 && !progress?.done; left_ -= LOOK) {
      progress = match.step(Math.min(LOOK, left_));
      if (progress.ticksDone > done) route.look(match.world, (done = progress.ticksDone));
    }
    return progress;
  };
  let result = null;
  return {
    engine: used,
    entries,
    spec,
    step(count) {
      const progress = advance(count);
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
        if (route) result.route = { closes: route.closes, loads: route.loads };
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
    standard: scored(base, CAP), // the default colony alone: at most 1,000, less for each ant that dies early
  };
}

const whole = (n) => (n === null ? "—" : Math.round(n).toLocaleString("en-US"));
// A small lead keeps one decimal, so that a win never reads as "2%", which is a draw.
const percent = (share) => `${share < 0.1 ? (share * 100).toFixed(1) : Math.round(share * 100)}%`;
/** What the rival cost, and a note under it: a colony can also score more with a rival than alone. */
export function costText(cost) {
  if (cost === null) return ["—"];
  const share = Math.round(cost * 100);
  if (share >= 0) return [share ? `${share}%` : "none"];
  return ["none", `It scored ${-share}% more with the rival.`];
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

/** The table of the issue: one row for each world. Each cell is a value and, if it needs one, a note under it. */
function scoreTable(rows, names) {
  const several = rows.length > 1;
  const columns = [`A alone (${names.a})`, `B alone (${names.b})`, "Against each other", `The rival cost A (${names.a})`, `The rival cost B (${names.b})`];
  const heads = [...(several ? ["World"] : []), ...columns].map((title) => role(node("th", "", title), "columnheader"));
  const body = rows.map(({ name, scores: { alone, lead: { side, by }, cost } }) => {
    const cells = [
      [whole(alone.a)],
      [whole(alone.b)],
      side === null ? ["Draw"] : [side.toUpperCase(), by === null ? "ahead" : `ahead by ${percent(by)}`],
      costText(cost.a),
      costText(cost.b),
    ].map(([value, note], i) =>
      role(node("td", "", node("span", "rounds-cell", node("b", "", value), note ? node("span", "rounds-hint", note) : "")), "cell", columns[i]));
    return role(node("tr", "", ...(several ? [role(node("th", "", name), "rowheader")] : []), ...cells), "row");
  });
  return role(node("table", "rounds-scores",
    node("caption", "visually-hidden", "Scores of the four rounds"),
    role(node("thead", "", role(node("tr", "", ...heads), "row")), "rowgroup"),
    role(node("tbody", "", ...body), "rowgroup"),
  ), "table");
}

/** One card for a round. `watch(i)` shows it on the field. */
function roundCard(result, i, names, watch, world) {
  const [left, right] = ROUNDS[i];
  const sides = [left, right].map((key, slot) =>
    node("div", "rounds-side",
      key ? who(key, names[key]) : node("span", "rounds-who rounds-hint", "No rival"),
      key ? node("span", "watch-score", node("b", "", whole(result.sides[slot].food)), ` food · ${whole(result.sides[slot].ants)} ants`) : "",
    ),
  );
  const button = node("button", "", `Watch round ${i + 1}`);
  button.type = "button";
  button.setAttribute("aria-label", `Watch round ${i + 1}, ${world}`);
  button.addEventListener("click", watch);
  const [first, second] = [left, right].map((key) => key?.toUpperCase());
  return node("li", "rounds-card",
    node("h4", "", `Round ${i + 1}: ${right ? `${first} on the left, ${second} on the right` : `${first} alone`}`),
    ...sides,
    button,
  );
}

/** The winner of a match of several worlds: who won more of them against each other. Equal is a draw. */
export function matchWinner(leads) {
  const count = (side) => leads.filter((lead) => lead.side === side).length;
  const [a, b] = [count("a"), count("b")];
  return { side: a === b ? null : a > b ? "a" : "b", a, b, draws: leads.length - a - b };
}

function matchVerdict({ side, a, b, draws }, names, worlds) {
  const drawn = draws ? `, and ${draws} ${draws === 1 ? "was a draw" : "were draws"}` : "";
  if (side === null) return { title: "Draw", why: `Against each other, A and B each won ${a} of ${worlds} worlds${drawn}.` };
  const [win, lose] = side === "a" ? [a, b] : [b, a];
  const [winner, loser] = (side === "a" ? ["a", "b"] : ["b", "a"]).map((key) => key.toUpperCase());
  return {
    title: `${winner} wins: ${names[side]}`,
    why: `Against each other, ${winner} won ${win} of ${worlds} worlds${draws ? "," : " and"} ${loser} won ${lose}${drawn}.`,
  };
}

const svg = (tag, attributes) => {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
};
const time = (tick) => `${Math.floor(tick / 1800)}:${String(Math.floor(tick / 30) % 60).padStart(2, "0")}`;

/** Loads of each 10 seconds: the near gap's bars go up, the far gap's go down, on one scale. */
function routePicture({ closes, loads }, peak, label) {
  const counts = buckets(loads);
  const picture = svg("svg", { viewBox: `0 0 ${counts.length * 10} 84`, preserveAspectRatio: "none", class: "rounds-route", role: "img" });
  picture.setAttribute("aria-label", label);
  const height = (n) => (40 * n) / peak;
  counts.forEach(([near, far], i) => {
    // No bar for no loads: its outline would still show
    if (near) picture.append(svg("rect", { x: i * 10 + 1, y: 42 - height(near), width: 8, height: height(near), class: "near" }));
    if (far) picture.append(svg("rect", { x: i * 10 + 1, y: 42, width: 8, height: height(far), class: "far" }));
  });
  const at = (closes / BUCKET) * 10;
  picture.append(svg("line", { x1: 0, x2: counts.length * 10, y1: 42, y2: 42 }), svg("line", { x1: at, x2: at, y1: 0, y2: 84, class: "closes" }));
  return picture;
}

/** The route chart of Two routes: each setup alone, so that no rival is in the way. */
function routeChart(results, names) {
  const solos = [["a", results[2].route], ["b", results[3].route]];
  const peak = Math.max(1, ...solos.flatMap(([, route]) => buckets(route.loads).flat()));
  const charts = solos.map(([key, route]) => {
    const { closes, loads } = route;
    const span = (gap, from, to) => loadsBetween(loads, gap, from, to);
    const text = `Near gap closed at ${time(closes)}. Before: ${span("near", 0, closes)} loads through the near gap, ` +
      `${span("far", 0, closes)} through the far gap. After: ${span("near", closes, Infinity)} through the near gap, ${span("far", closes, Infinity)} through the far gap.`;
    const rows = buckets(loads).map(([near, far], i) =>
      node("tr", "", node("th", "", `${time(i * BUCKET)} to ${time((i + 1) * BUCKET)}`), node("td", "", String(near)), node("td", "", String(far))));
    return node("figure", "rounds-figure",
      node("figcaption", "", who(key, names[key]), " alone"),
      routePicture(route, peak, `${key.toUpperCase()} alone. ${text}`),
      node("p", "status-line", text),
      node("details", "",
        node("summary", "", `Loads every 10 seconds (${key.toUpperCase()})`),
        node("table", "rounds-loads",
          node("thead", "", node("tr", "", node("th", "", "Time"), node("th", "", "Near gap"), node("th", "", "Far gap"))),
          node("tbody", "", ...rows)),
      ),
    );
  });
  return node("section", "rounds-routes",
    node("h4", "", "Two routes: the gap each load came home through"),
    node("p", "status-line", "A load is the food that one ant carries home. Each bar counts the loads of 10 seconds: up through the near gap, " +
      "down through the far gap. The dashed line marks when the near gap closed."),
    ...charts,
    node("p", "rounds-claim", "The colony finds its way through scent. No ant plans, and no ant knows the map."),
  );
}

/** What the default colony alone scored, to compare with: one sentence for all worlds. */
function standards(rows) {
  const scored = rows.filter((row) => row.scores.standard !== null);
  if (!scored.length) return "The default colony alone brought no food home here, so there is nothing to compare with.";
  if (rows.length === 1) return `The default colony alone scored ${whole(scored[0].scores.standard)} here.`;
  return `The default colony alone scored ${scored.map((row) => `${whole(row.scores.standard)} in ${row.name}`).join(", ")}.`;
}

/**
 * The winner and why, then the table, then the rounds. `worlds` is [{ name, results, reference }], or give
 * `results` and `reference` of one match on the field. `watch(round, world)` shows a round on the field.
 */
export function renderRounds(box, { names, seed, ticks, results, reference, worlds, watch }) {
  const list = worlds ?? [{ name: "The field", results, reference }];
  const rows = list.map((world) => ({ ...world, scores: tally(world.results, world.reference) }));
  const match = matchWinner(rows.map((row) => row.scores.lead));
  const { title, why } = rows.length === 1 ? verdict(rows[0].scores.lead, names) : matchVerdict(match, names, rows.length);
  const banner = node("div", "rounds-verdict",
    node("h3", "", ...(match.side ? [node("span", `swatch ${match.side}`), title] : [title])),
    node("p", "", why),
  );
  const cards = (world, w) =>
    node("ol", "rounds-list", ...world.results.map((result, i) => roundCard(result, i, names, () => watch(i, w), world.name)));
  const rounds = rows.length === 1
    ? [cards(rows[0], 0)]
    : rows.map((row, w) => node("details", "arena-fold",
        node("summary", "", `${row.name}: ${verdict(row.scores.lead, names).title}. The four rounds`), cards(row, w)));
  box.replaceChildren(
    banner,
    node("p", "status-line rounds-names", who("a", names.a), " against ", who("b", names.b),
      `. ${rows.length === 1 ? `${rows[0].name}, seed` : "Seed"} ${seed}. Each round: ${time(ticks)} minutes of colony time.`),
    scoreTable(rows, names),
    node("p", "status-line", "A higher score is better. " + standards(rows)),
    node("details", "arena-fold",
      node("summary", "", "How the scores work"),
      node("p", "status-line", "Only the two rounds against each other decide the winner. A score counts food brought home, " +
        "colony size and the share of ants that reach old age."),
      node("p", "status-line", "The rival cost is how much lower a setup scored with the other one on the field."),
      node("p", "status-line", "Each setup plays both sides, because the side of the field can change a result. " +
        "Another seed is another world, and can end differently."),
    ),
    ...rows.filter((row) => row.results[2].route).map((row) => routeChart(row.results, names)),
    ...rounds,
  );
  return { side: match.side, title, scores: rows.map((row) => row.scores) };
}

/**
 * The buttons "Play four rounds" (one world) and "Play all four worlds". `page` gives what app.js has: engine,
 * isStandin, loadArena(), readSetup(), watch(match) and busy(boolean). Returns `reset()`, for when a setup
 * changes, `wait(boolean)`, `leave()` and `isRunning()`.
 */
export function mountRounds(page) {
  const one = document.getElementById("btn-arena-rounds");
  const all = document.getElementById("btn-arena-all");
  const picker = document.getElementById("arena-world");
  const about = document.getElementById("arena-world-about");
  const box = document.getElementById("arena-rounds");
  const status = document.getElementById("arena-rounds-status");
  const solos = new Map(); // a round with an empty side, kept while setup, world and seed are the same
  let run = 0; // the number of the run whose result is wanted
  let running = null; // the button of the run
  let counted = () => {}; // tells usage.js how the run ended
  // With the winner on the screen, the line that says the same is only read aloud
  const say = (text, shown = true) => {
    status.classList.toggle("visually-hidden", !shown);
    if (status.textContent !== text) status.textContent = text;
  };
  const chosen = () => WORLDS.find((world) => world.id === picker.value) ?? WORLDS[0];
  const describe = () => (about.textContent = `${chosen().about} On a laptop, four rounds take about 20 seconds, and all four worlds more than a minute.`);
  picker.replaceChildren(
    ...WORLDS.map((world) => {
      const option = node("option", "", world.name);
      option.value = world.id;
      return option;
    }),
  );
  describe();
  /** Off while the page plays a match of its own. */
  const wait = (on) => (one.disabled = all.disabled = on || page.isStandin);
  const idle = () => {
    running = null;
    one.textContent = "Play four rounds";
    all.textContent = "Play all four worlds";
    wait(false);
    page.busy(false);
  };
  function reset() {
    counted(false);
    run++;
    if (running) idle();
    box.hidden = true;
    box.replaceChildren();
    say(page.isStandin ? NO_ENGINE : "");
  }
  function stop() {
    reset();
    say("Stopped.");
  }
  picker.addEventListener("change", () => {
    reset();
    describe();
  });

  async function play(arena, engine, pair, spec, progress) {
    const [left, right] = pair;
    const key = right ? null : JSON.stringify([arena.checkEntry(left).hash, spec.seed, spec.world.id, spec.rules]);
    if (solos.has(key)) return solos.get(key);
    const round = createRound(arena, engine, pair, spec);
    const mine = run;
    try {
      for (let done = false; !done; ) {
        // Small chunks and a turn for the browser between them, so that the page stays usable
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (mine !== run) return null;
        const start = performance.now();
        let step;
        do step = round.step(4);
        while (!step.done && performance.now() - start < 12);
        progress(step.ticksDone / step.ticksTotal);
        done = step.done;
      }
    } finally {
      round.cancel(); // frees the world, also when the round was stopped or failed
    }
    const [a, b] = round.entries;
    const { width, height } = round.spec;
    const result = { ...round.result(), match: { a, b, spec: round.spec, engine: round.engine, world: { name: spec.world.name, width, height } } };
    if (key) solos.set(key, result);
    return result;
  }

  async function start(button, wanted) {
    if (running) return stop();
    if (page.isStandin) return;
    const setup = page.readSetup();
    if (!setup) return;
    reset();
    const mine = run;
    running = button;
    button.textContent = "Stop the rounds";
    (button === one ? all : one).disabled = true;
    page.busy(true);
    try {
      const arena = await page.loadArena();
      const { a, b, seed } = setup;
      counted = usage.match([a, b]);
      const entries = { a, b };
      const rules = a.format === 2 || b.format === 2 ? 2 : 1;
      const pairs = [...ROUNDS.map(([left, right]) => [entries[left], right ? entries[right] : null]), [DEFAULT_COLONY, null]];
      const worlds = [];
      for (const [w, world] of wanted.entries()) {
        const where = wanted.length === 1 ? world.name : `World ${w + 1} of ${wanted.length}, ${world.name}`;
        const results = [];
        for (const [i, pair] of pairs.entries()) {
          const label = `${where}: ${i < ROUNDS.length ? `round ${i + 1} of 4` : "the default colony alone, to compare"}`;
          const result = await play(arena, page.engine, pair, { seed, world, rules }, (share) =>
            // Read aloud, so it speaks only at each half
            say(`${label}, ${share < 0.5 ? "started" : "half way"}`),
          );
          if (mine !== run) return;
          results.push(result);
        }
        const reference = results.pop();
        worlds.push({ name: world.name, results, reference });
      }
      counted(true);
      const { title } = renderRounds(box, {
        names: { a: a.name, b: b.name },
        seed,
        ticks: WORLD_TICKS,
        worlds,
        watch: (i, w) => {
          const [left, right] = ROUNDS[i];
          const { match } = worlds[w].results[i];
          const letters = [left.toUpperCase(), right ? right.toUpperCase() : ""];
          page.watch({ ...match, spec: { ...match.spec, letters } });
        },
      });
      box.hidden = false;
      say(`Done. ${title}.`, false);
      idle();
    } catch (err) {
      if (mine !== run) return;
      counted(false);
      idle();
      say(`The rounds failed: ${err.message}`);
    }
  }
  one.addEventListener("click", () => start(one, [chosen()]));
  all.addEventListener("click", () => start(all, WORLDS));
  reset();
  idle();
  return { reset, wait, leave: () => running && stop(), isRunning: () => running !== null };
}
