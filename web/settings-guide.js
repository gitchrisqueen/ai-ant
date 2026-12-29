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
// With no ant left, fewer deaths only means that fewer ants were born. So nothing else is said.
const diedOut = (level) => level.ants.every((n) => n === 0);

function side(row, level) {
  const to = row[level];
  if (to.value === row.start.value) {
    return `It already starts at its ${level === "low" ? "lowest" : "highest"} tested value.`;
  }
  if (diedOut(to)) return `At ${to.value}: every colony died out.`;
  const found = changes(row.start, to).map((c) => c.text);
  return `At ${to.value}: ${found.length ? list(found) : NONE}.`;
}

function costs(row) {
  const found = [];
  for (const level of ["low", "high"]) {
    if (diedOut(row[level])) continue;
    const all = changes(row.start, row[level]);
    const good = all.filter((c) => c.good).map((c) => c.text);
    const bad = all.filter((c) => !c.good).map((c) => c.text);
    if (good.length && bad.length) found.push(`At ${row[level].value}: ${list(good)}, but ${list(bad)}.`);
  }
  return found.join(" ") || "No trade-off showed in these runs.";
}

const summary = ({ value, ants, food, deaths }) => {
  const of = (values) => ({ average: Number(mean(values).toFixed(1)), spread: Number(spread(values).toFixed(1)) });
  return { value, ants: of(ants), food: of(food), deaths: of(deaths) };
};

const RUNS = "Measured with 10 seeds: one colony, a small field, 10 simulated minutes.";
const NOT_MEASURED = "Not measured.";

function howWeKnow(s, row) {
  const lines = [row ? RUNS : s.known ?? NOT_MEASURED];
  if (row && s.gene !== undefined) lines.push("Trait runs use founders with fixed genes.");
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
  if (s.above !== undefined) return "Any size above 0 works. A size of 0 or less is refused.";
  if (s.id === "seed") return "A typed seed or a recording refuses 0. A match link accepts 0.";
  if (s.id === "wall-tool") {
    return `A size of 0 or less is refused. Below ${s.range[0]} is raised to ${s.range[0]}. Above ${s.range[1]} is cut.`;
  }
  if (s.id === "brush") return "The slider stops at both ends.";
  if (s.outside === "cut") {
    const files = s.gene !== undefined || s.genes ? "A setup file or a link" : s.ai ? "A setup file, link or recording" : "A link or recording";
    return `The engine cuts a value outside to the nearest end. ${files} with it is refused.`;
  }
  if (s.outside === "refused-below-cut-above") return `Below ${s.range[0]} is refused. Above ${s.range[1]} is cut to ${s.range[1]}.`;
  return s.outside === "refused" ? "A value outside is refused." : null;
}

function rangeText(s) {
  if (s.above !== undefined) return `Any number above 0. It starts at ${s.start}.`;
  if (!s.range) return null;
  const [low, high] = s.range;
  const span = low === high ? `Only ${low}` : `${low} to ${high}`;
  return s.start === null ? `${span}.` : `${span}. It starts at ${s.start}.`;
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

/** Why the trail comes back after a wipe. With no scent strength no ant lays any, so there is nothing to promise. */
export function wipeNote(scentStrength) {
  return scentStrength > 0 ? "Ants that carry food lay it again on the way home." : "";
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

export const TRY_THIS_FIRST = TRY_FIRST.map((id) => GUIDE.find((e) => e.id === id));
