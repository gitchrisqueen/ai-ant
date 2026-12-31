// Turns the list in settings.mjs and the numbers in settings-measured.js into the guide that the page,
// docs/settings.md and settings.json show. No sentence about an effect is written by hand: each one comes
// from a difference that is larger than the spread of the paired differences.
import { SETTINGS, TRY_FIRST } from "./settings.mjs";
import { MEASURED } from "./settings-measured.js";

const METRICS = [
  { name: "ants", more: "more ants alive", less: "fewer ants alive", good: 1 },
  { name: "food", more: "more food brought home", less: "less food brought home", good: 1 },
  { name: "deaths", more: "more deaths", less: "fewer deaths", good: -1 },
];

const mean = (list) => list.reduce((sum, v) => sum + v, 0) / list.length;

/** The sample standard deviation: the spread between seeds. */
export function spread(list) {
  const m = mean(list);
  return Math.sqrt(list.reduce((sum, v) => sum + (v - m) ** 2, 0) / (list.length - 1));
}

/** The difference `to - from`, paired by seed. It is clear when it is larger than the spread of those differences. */
export function paired(from, to) {
  const diffs = to.map((v, i) => v - from[i]);
  const difference = mean(diffs);
  const deviation = spread(diffs);
  return { difference, deviation, clear: Math.abs(difference) > deviation };
}

const changes = (from, to) =>
  METRICS.map((m) => ({ m, ...paired(from[m.name], to[m.name]) }))
    .filter((c) => c.clear)
    .map((c) => ({ text: c.difference > 0 ? c.m.more : c.m.less, good: Math.sign(c.difference) === c.m.good }));

const list = (parts) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
const NONE = "no clear effect";
// The runs count adults only. With none left, fewer deaths only means that fewer ants were born.
// So nothing else is said.
const noAdults = (level) => level.ants.every((n) => n === 0);

function side(row, level) {
  const to = row[level];
  if (to.value === row.start.value) {
    return `It already starts at its ${level === "low" ? "lowest" : "highest"} tested value.`;
  }
  if (noAdults(to)) return `At ${to.value}: no adults were left.`;
  const found = changes(row.start, to).map((c) => c.text);
  return `At ${to.value}: ${found.length ? list(found) : NONE}.`;
}

/** What got worse where something else got better. The gain itself is said under "Turn it up" or "Turn it down". */
function costs(row) {
  const found = [];
  for (const level of ["low", "high"]) {
    if (noAdults(row[level])) continue;
    const all = changes(row.start, row[level]);
    const good = all.filter((c) => c.good).map((c) => c.text);
    const bad = all.filter((c) => !c.good).map((c) => c.text);
    if (good.length && bad.length) found.push(`At ${row[level].value}: ${list(bad)}.`);
  }
  return found.join(" ") || "No trade-off showed in these runs.";
}

const summary = ({ value, ants, food, deaths }) => {
  const of = (values) => ({ average: Number(mean(values).toFixed(1)), spread: Number(spread(values).toFixed(1)) });
  return { value, ants: of(ants), food: of(food), deaths: of(deaths) };
};

const RUNS = "Measured with 10 seeds: one colony, a small field, 10 simulated minutes.";
const NOT_MEASURED = "Not measured.";

const nameOf = (id) => SETTINGS.find((s) => s.id === id).name;

/** What must be on first, for a setting that rests on another: the whole chain. */
export function needsText(s) {
  const chain = [];
  for (let id = s.needs; id; id = SETTINGS.find((other) => other.id === id).needs) chain.unshift(nameOf(id));
  return chain.length ? `Set these on first, in this order: ${chain.join(", then ")}.` : null;
}

/** How the effects were measured, said once: at the top of the page's guide, in the document and in the file. */
export const HOW_MEASURED = "Each effect compares a tested low or high value with the start value. Everything else stays at its start value. "
  + `Each value ran in the same ${MEASURED.seeds.length} worlds (seeds ${MEASURED.seeds[0]} to ${MEASURED.seeds.at(-1)}): one colony, a small field, 10 simulated minutes. `
  + "An effect counts only when its average is larger than its spread from world to world. "
  + `“${NONE[0].toUpperCase()}${NONE.slice(1)}” means that these runs could not tell a difference, not that the setting does nothing. `
  + "In runs of a trait, all the first ants have exactly the tested number. In an ordinary colony they vary a little around it.";

function howWeKnow(s, row) {
  const lines = [row ? RUNS : s.known ?? NOT_MEASURED];
  if (row && s.needs) lines.push(`Both sides of each comparison had this on: ${nameOf(s.needs)}.`);
  if (s.paper) lines.push(`${s.paper.says} Source: https://doi.org/${s.paper.doi}`);
  return lines.join(" ");
}

function engineName(s) {
  if (s.key !== undefined) return `key ${s.key}`;
  if (s.gene !== undefined) return `gene ${s.gene}`;
  if (s.genes) return `genes ${s.genes[0]} to ${s.genes[1]}`;
  if (s.input !== undefined) return `tool ${s.input}`;
  if (s.brain !== undefined) return `brain ${s.brain}`;
  return null;
}

/** What the engine or the page does with a value outside the range. */
function outsideText(s) {
  if (s.above !== undefined) return s.start === null ? null : "Any size above 0 works. A size of 0 or less is refused.";
  if (s.id === "seed") return "A typed seed or a recording refuses 0. A match link accepts 0.";
  if (s.id === "wall-tool") {
    return `A size of 0 or less is refused. Below ${s.range[0]} is raised to ${s.range[0]}. Above ${s.range[1]} is cut.`;
  }
  if (s.id === "brush") return "The slider stops at both ends.";
  if (s.outside === "cut") {
    const files = s.gene !== undefined || s.genes ? "Setup files and links" : s.ai ? "Setup files, links and recordings" : "Links and recordings";
    return `The simulation cuts it to the nearest end. ${files} refuse it.`;
  }
  if (s.outside === "refused-below-cut-above") return `Below ${s.range[0]} is refused. Above ${s.range[1]} is cut to ${s.range[1]}.`;
  return s.outside === "refused" ? "A value outside is refused." : null;
}

function rangeText(s) {
  if (s.above !== undefined) return s.start === null ? "No number to set. Each click puts one on the field." : `Any number above 0. It starts at ${s.start}.`;
  if (!s.range) return null;
  const [low, high] = s.range;
  const span = low === high ? `Only ${low}` : `${low} to ${high}`;
  if (s.start === null) return `${span}.`;
  // The founders of an ordinary colony vary a little around the number of a trait.
  return s.gene !== undefined && !s.exact ? `${span}. Starts around ${s.start}.` : `${span}. It starts at ${s.start}.`;
}

function effects(s, row) {
  if (s.brain === 1) {
    const found = changes(MEASURED.settings.network.rules, MEASURED.settings.network.network).map((c) => c.text);
    return { up: null, down: null, compared: `Compared with Rules: ${found.length ? list(found) : NONE}.`, costs: null };
  }
  if (row) return { up: side(row, "high"), down: side(row, "low"), compared: null, costs: costs(row) };
  const unmeasured = s.range && s.range[0] !== s.range[1] ? NOT_MEASURED : null;
  return { up: unmeasured, down: unmeasured, compared: null, costs: unmeasured };
}

function entry(s) {
  const row = s.brain === undefined ? MEASURED.settings[s.id] : undefined;
  const compared = s.brain === 1 ? MEASURED.settings.network : undefined;
  return {
    id: s.id,
    name: s.name,
    term: s.term,
    kind: s.kind,
    engine: engineName(s),
    linkValues: s.link ?? [],
    means: s.means,
    range: s.range,
    start: s.start,
    rangeText: rangeText(s),
    outside: outsideText(s),
    howToSet: s.set ?? null,
    needs: needsText(s),
    appliesTo: s.scope,
    when: s.when,
    ...effects(s, row),
    watch: s.watch,
    worksWith: s.works.map((id) => SETTINGS.find((other) => other.id === id).name),
    howWeKnow: compared ? `${RUNS}` : howWeKnow(s, row),
    lowAgainstHigh: row ? (changes(row.low, row.high).length ? "a clear difference" : NONE) : null,
    measured: row
      ? { low: summary(row.low), start: summary(row.start), high: summary(row.high) }
      : compared
        ? { rules: summary(compared.rules), network: summary(compared.network) }
        : null,
  };
}

export const GUIDE = SETTINGS.map(entry);

/** The short line of the page's fold: range, start value and when it can change. */
export function factLine(e) {
  return [e.rangeText, `Change it: ${e.when.toLowerCase()}.`].filter(Boolean).join(" ");
}

/** Why the trail comes back after a wipe. It is said only if every colony on the field has a scent strength above 0. */
export function wipeNote(...scentStrengths) {
  return scentStrengths.every((strength) => strength > 0) ? "Ants that carry food lay it again on the way home." : "";
}

/** The labelled lines the page shows under an entry. */
export function effectLines(e) {
  return [
    ["Turn it up", e.up],
    ["Turn it down", e.down],
    ["Compared", e.compared],
    ["Costs", e.costs],
    ["Watch for", e.watch],
  ].filter(([, text]) => text);
}

/** Everything in the fold of an entry on the page: the short facts first, then the effects. */
export function pageLines(e) {
  const facts = [["Range", factLine(e)], ["Applies to", `${e.appliesTo}.`], ["Outside the range", e.outside],
    ["How to set it", e.howToSet], ["First", e.needs]];
  return [...facts.filter(([, text]) => text), ...effectLines(e)];
}

export const TRY_THIS_FIRST = TRY_FIRST.map((id) => GUIDE.find((e) => e.id === id));
