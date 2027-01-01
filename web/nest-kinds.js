// With new nests (key 45) the trait chart shows any nest beside its mother nest. This holds the choice of nest,
// the words for the two bars, and which nests the chart reads.

/** The founding nest a nest comes from, by mothers. `mothers` maps a colony number to its mother's, 0 for none. */
export function familyRoot(number, mothers) {
  let at = number;
  for (const seen = new Set(); mothers.get(at) && !seen.has(at); at = mothers.get(at)) seen.add(at);
  return at;
}

/** The brain of a nest: its family's, which is one of the two the world started with. */
export const familyBrain = (nest, brains) => brains[(nest?.family ?? 1) - 1] ?? 0;

/**
 * The two bars: the mother nest above the chosen one. `chosen` is a colony number, or 0 for the newest daughter.
 * A mother who has ended has no ants to read, so her place is null.
 */
export function kindPair(rows, chosen) {
  const daughters = rows.filter((row) => row.mother);
  const newest = (list) => list.reduce((best, row) => (best && best.number > row.number ? best : row), null);
  const nest = rows.find((row) => row.number === chosen) ?? newest(daughters) ?? newest(rows);
  if (!nest.mother) {
    const other = rows.find((row) => row !== nest) ?? null;
    return { nest, pair: [nest, other] };
  }
  return { nest, pair: [rows.find((row) => row.number === nest.mother) ?? null, nest] };
}

export function kindCaption({ nest, pair: [upper, lower] }) {
  if (!nest.mother) {
    const second = lower ? ` Lower bar: nest ${lower.number}.` : "";
    return `Upper bar: nest ${upper.number}.${second}`;
  }
  const ended = `Nest ${nest.mother}, the mother nest, has ended.`;
  const first = upper ? `Upper bar: nest ${upper.number}, the mother nest.` : ended;
  return `${first} Lower bar: nest ${nest.number}.`;
}

/** `list` is the chart's rows. `changed()` is called when the visitor picks another nest. */
export function createNestKinds(list, changed) {
  const doc = list.ownerDocument;
  const section = list.closest("details");
  const box = doc.createElement("div");
  box.className = "nest-kinds";
  box.hidden = true;
  const label = doc.createElement("label");
  label.textContent = "Show nest ";
  const select = doc.createElement("select");
  label.append(select);
  const caption = doc.createElement("p");
  caption.className = "status-line";
  box.append(label, caption);
  list.before(box);
  let chosen = 0;
  let shown = "";
  select.addEventListener("change", () => {
    chosen = Number(select.value);
    changed();
  });

  /** `rows` is what readColonies gave, or null. Returns the chart's two nests, or null to leave it as it was. */
  return function choose(rows, brains, colors) {
    box.hidden = !rows?.length;
    section.classList.toggle("by-nest", !box.hidden);
    if (box.hidden) {
      chosen = 0;
      return null;
    }
    const sorted = [...rows].sort((a, b) => a.number - b.number);
    const found = kindPair(sorted, chosen);
    const named = (number, mother) => `Nest ${number}${mother ? `, from nest ${mother}` : ""}`;
    const options = sorted.map(({ number, mother }) => [number, named(number, mother)]);
    if (String(options) !== shown) {
      shown = String(options);
      select.replaceChildren(...options.map(([number, text]) => new doc.defaultView.Option(text, number)));
    }
    select.value = String(found.nest.number);
    const text = kindCaption(found);
    if (caption.textContent !== text) caption.textContent = text;
    return found.pair.map((row) => row && {
      slot: row.slot, name: `nest ${row.number}`, brain: familyBrain(row, brains), color: colors[row.slot],
    });
  };
}
