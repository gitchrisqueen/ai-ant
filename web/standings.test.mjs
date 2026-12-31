import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { readStandings, renderStandings, showStandings } from "./standings.js";

const real = JSON.parse(readFileSync(new URL("../arena/league/standings.json", import.meta.url), "utf8"));

/** Just enough of an element. It has no innerHTML, so markup cannot be added by mistake. */
function element(tag) {
  return {
    tag,
    attributes: {},
    children: [],
    textContent: "",
    hidden: true,
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    append(...more) {
      this.children.push(...more);
    },
    replaceChildren(...more) {
      this.children = more;
    },
  };
}

function section() {
  const parts = { table: element("table"), "[data-standings-made]": element("p") };
  return { ...element("section"), parts, ownerDocument: { createElement: element }, querySelector: (name) => parts[name] };
}

test("the committed standings are read", () => {
  const shown = readStandings(real);
  assert.equal(shown.rows.length, real.rows.length);
  assert.match(shown.made, /^Made on \d{4}-\d{2}-\d{2}, league rules \d+\.$/);
  assert.deepEqual(shown.rows.map((row) => row[1]), real.rows.map((row) => row.entry));
  assert.equal(shown.rows.find((row) => row[1] === "house/default-rules")[2], "1000 (fixed)");
});

test("a file that is not a standings file is not shown", () => {
  for (const bad of [null, {}, { ...real, rows: [] }, { ...real, date: "<b>" }, { ...real, rows: [{ entry: "x" }] }]) {
    assert.equal(readStandings(bad), null);
  }
});

test("text from the file stays text", () => {
  const hostile = "<img src=x onerror=alert(1)>";
  const target = section();
  renderStandings(target, readStandings({ ...real, rows: [{ ...real.rows[0], entry: hostile, madeWith: hostile }] }));
  const [, body] = target.parts.table.children;
  const cells = body.children[0].children;
  assert.equal(cells[1].textContent, hostile);
  assert.equal(cells[1].children.length, 0);
  assert.equal(cells.length, 5);
  assert.equal(cells[1].attributes["data-label"], "Setup");
  assert.equal(target.hidden, false);
});

test("a rank range that is not two ordered places is a dash", () => {
  const shownFor = (rankRange) => readStandings({ ...real, rows: [{ ...real.rows[0], rankRange }, ...real.rows.slice(1)] }).rows[0][0];
  assert.equal(shownFor([4, 5]), "4 to 5");
  assert.equal(shownFor([3, 3]), "3");
  for (const bad of [[], [1], [1, 2, 3], [0, 1], [5, 4], [1.5, 2], ["1", "2"], null, undefined, 7]) {
    assert.equal(shownFor(bad), "—", JSON.stringify(bad));
  }
});

test("a rank range beyond the number of rows is a dash", () => {
  const two = (rankRange) => readStandings({ ...real, rows: [{ ...real.rows[0], rankRange }, real.rows[1]] }).rows[0][0];
  assert.equal(two([1, 2]), "1 to 2");
  assert.equal(two([1, 3]), "—");
  assert.equal(two([3, 3]), "—");
});

test("the Made with column appears only when a row says something", () => {
  const rows = (madeWith) => [real.rows[0], { ...real.rows[1], madeWith }];
  const quiet = readStandings({ ...real, rows: rows("not said") });
  assert.equal(quiet.columns.includes("Made with"), false);
  assert.ok(quiet.rows.every((row) => row.length === 5));
  const said = readStandings({ ...real, rows: rows("ai") });
  assert.equal(said.columns.at(-1), "Made with");
  assert.deepEqual(said.rows.map((row) => row.at(-1)), ["not said", "ai"]);
});

test("a lost connection is asked again the next time", async () => {
  const target = section();
  let asks = 0;
  const lost = async () => {
    asks += 1;
    throw new TypeError("no network");
  };
  await showStandings(target, lost);
  await showStandings(target, lost);
  assert.equal(target.hidden, true);
  assert.equal(asks, 2);
});

test("a missing file leaves the section hidden, and it is asked for once", async () => {
  const target = section();
  let asks = 0;
  const get = async () => {
    asks += 1;
    return { ok: false };
  };
  await showStandings(target, get);
  await showStandings(target, get);
  assert.equal(target.hidden, true);
  assert.equal(asks, 1);
});
