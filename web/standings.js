// The league standings in the Arena view, from ./standings.json. Without a good file the section stays hidden.
// Everything from the file is put on the page as text. The names and sentences of the five tasks are the page's own.
import { TASKS } from "./arena-tasks.js";

const MADE_WITH = ["person", "ai-assisted", "ai"];
// The ratings are measured from this setup, so it has no range of its own.
const FIXED = "house/default-rules";
const COLUMNS = ["Place", "Setup", "Rating (95% range)", "Won-drawn-lost", "Mean food", "Made with"];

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

const count = (value, from, to) => {
  if (!Number.isInteger(value) || value < from || value > to) throw new Error("not a count");
  return value;
};

/**
 * The five task rankings, each from the fastest setup down. Null if the file has none or one of them is not
 * right: the match standings are then shown alone.
 */
function readTasks(data, entries) {
  try {
    const seeds = count(data.match.seeds.length, 1, 1000);
    return TASKS.map(({ id, name, text }) => {
      const found = new Map(data.tasks.find((task) => task.id === id).rows.map((row) => [String(row.entry), row]));
      const rows = entries.map((entry) => {
        const { place, seconds, reached } = found.get(entry);
        return {
          entry,
          place: count(place, 1, entries.length),
          seconds: number(seconds),
          exact: seconds,
          reached: count(reached, 0, seeds),
        };
      }).sort((a, b) => a.place - b.place || a.exact - b.exact);
      const slowest = Math.max(1, ...rows.map((row) => row.exact));
      const first = rows.filter((row) => row.place === 1);
      // Everyone who shares place 1 is marked alike, unless nobody of them reached the goal
      const mark = first.some((row) => row.reached > 0) ? (first.length > 1 ? "shared fastest" : "fastest") : "";
      return {
        name,
        text,
        rows: rows.map(({ entry, place, seconds, exact, reached }) => ({
          entry,
          place: `${place}`,
          time: reached ? `${seconds} s` : "not in time",
          fastest: place === 1 && mark !== "",
          missed: reached === 0,
          notes: [
            ...(place === 1 && mark ? [mark] : []),
            ...(reached > 0 && reached < seeds ? [`in time on ${reached} of ${seeds} seeds`] : []),
          ],
          bar: Math.max(0, exact / slowest),
        })),
      };
    });
  } catch {
    return null;
  }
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
      made: `Made on ${date}, league rules ${rules}.`,
      columns: COLUMNS.slice(0, width),
      rows: texts.map((row) => row.slice(0, width)),
      times: readTasks(data, texts.map((row) => row[1])),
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
  const box = section.querySelector("[data-standings-tasks]");
  if (box) renderTasks(box, shown.times, make);
  section.hidden = false;
}

/** One card for each task: its goal, then the setups from the fastest down, each with a bar as long as its time. */
function renderTasks(box, tasks, make) {
  box.hidden = !tasks;
  if (!tasks) return;
  const part = (tag, className, text) => {
    const element = make(tag, text);
    element.className = className;
    return element;
  };
  box.querySelector("[data-standings-cards]").replaceChildren(...tasks.map(({ name, text, rows }) => {
    // Without its numbers a list is no list to some screen readers. The role keeps it.
    const list = make("ol", undefined, "list");
    list.append(...rows.map(({ entry, place, time, fastest, missed, notes, bar }) => {
      const item = make("li");
      if (fastest) item.className = "fastest";
      if (missed) item.className = "missed";
      const line = part("span", "task-bar");
      line.setAttribute("aria-hidden", "true");
      line.style.width = `${(bar * 100).toFixed(1)}%`;
      // The spaces keep the words apart when a screen reader or a copy reads the row as one string
      item.append(part("span", "task-place", place), part("span", "task-entry", ` ${entry}`),
        part("span", "task-time", ` ${time}`), line, ...notes.map((note) => make("small", ` ${note}`)));
      return item;
    }));
    const card = part("div", "task-card");
    card.append(make("h5", name), make("p", text), list);
    return card;
  }));
}

let asked = false;

/** Asks for the file when the Arena is first opened. It does nothing from file://. */
export async function showStandings(section, get = globalThis.fetch) {
  if (asked || !section) return;
  asked = true;
  try {
    const response = await get("./standings.json");
    const shown = response.ok ? readStandings(await response.json()) : null;
    if (shown) renderStandings(section, shown);
  } catch {
    // No answer: the section stays hidden, and opening the Arena again asks again.
    asked = false;
  }
}
