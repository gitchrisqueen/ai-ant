// The league standings in the Arena view, from ./standings.json. Without a good file the section stays hidden.
// Everything from the file is put on the page as text.

const MADE_WITH = ["person", "ai-assisted", "ai"];
// The ratings are measured from this setup, so it has no range of its own.
const FIXED = "house/default-rules";
const COLUMNS = ["Rank range", "Setup", "Rating (95% range)", "Won-drawn-lost", "Mean food", "Made with"];

const number = (value) => {
  if (!Number.isFinite(value)) throw new Error("not a number");
  return Math.round(value);
};

// "4 to 5" or "3". Anything but two ordered places in a table of `count` rows is a dash.
function places(range, count) {
  const [best, worst] = Array.isArray(range) && range.length === 2 ? range : [];
  if (!Number.isInteger(best) || !Number.isInteger(worst) || best < 1 || worst < best || worst > count) return "—";
  return best === worst ? `${best}` : `${best} to ${worst}`;
}

/** The texts to show, or null if this is not a standings file. */
export function readStandings(data) {
  try {
    const { date, engine, rows } = data;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^[0-9a-f]{64}$/.test(engine.moduleSha256) || !rows.length) return null;
    // A table of other league rules is another kind of table.
    const rules = number(engine.rules);
    const texts = rows.map((row) => [
      places(row.rankRange, rows.length),
      String(row.entry),
      row.entry === FIXED
        ? `${number(row.elo)} (fixed)`
        : `${number(row.elo)} (${number(row.eloCi[0])} to ${number(row.eloCi[1])})`,
      `${number(row.wins)}-${number(row.draws)}-${number(row.losses)}`,
      `${number(row.meanFood)}`,
      MADE_WITH.includes(row.madeWith) ? row.madeWith : "not said",
    ]);
    // "Made with" is the last column. It is left out while it has nothing to say.
    const width = texts.some((row) => row.at(-1) !== "not said") ? COLUMNS.length : COLUMNS.length - 1;
    return {
      made: `Made on ${date}. League rules ${rules}, engine build ${engine.moduleSha256.slice(0, 12)}, defaults ${number(engine.defaultsVersion)}.`,
      columns: COLUMNS.slice(0, width),
      rows: texts.map((row) => row.slice(0, width)),
    };
  } catch {
    return null;
  }
}

/** Fills the section and shows it. `shown` comes from readStandings. */
export function renderStandings(section, shown) {
  const doc = section.ownerDocument;
  const make = (tag, text, role) => {
    const element = doc.createElement(tag);
    if (text !== undefined) element.textContent = text;
    // Narrow screens lay a row out as a block, which can drop the table's meaning. The roles keep it.
    if (role) element.setAttribute("role", role);
    return element;
  };
  const head = make("tr", undefined, "row");
  head.append(...shown.columns.map((name) => make("th", name, "columnheader")));
  const body = make("tbody", undefined, "rowgroup");
  for (const texts of shown.rows) {
    const row = make("tr", undefined, "row");
    texts.forEach((text, i) => {
      const cell = make("td", text, "cell");
      cell.setAttribute("data-label", shown.columns[i]);
      row.append(cell);
    });
    body.append(row);
  }
  const thead = make("thead", undefined, "rowgroup");
  thead.append(head);
  const table = section.querySelector("table");
  table.replaceChildren(thead, body);
  section.querySelector("[data-standings-made]").textContent = shown.made;
  section.hidden = false;
}

let asked = false;

/** Asks for the file once, when the Arena is first opened. It does nothing from file://. */
export async function showStandings(section, get = globalThis.fetch) {
  if (asked || !section) return;
  asked = true;
  try {
    const response = await get("./standings.json");
    const shown = response.ok ? readStandings(await response.json()) : null;
    if (shown) renderStandings(section, shown);
  } catch {
    // No file: the section stays hidden.
  }
}
