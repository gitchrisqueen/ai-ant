// The home page's league table, built from arena/league/standings.json.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { entriesNote, taskRows } from "./build-home.mjs";

const standings = JSON.parse(readFileSync(new URL("../../arena/league/standings.json", import.meta.url), "utf8"));

test("every task shows all its first places, and only those", () => {
  const rows = taskRows(standings).split("\n");
  assert.equal(rows.length, standings.tasks.length);
  for (const task of standings.tasks) {
    const row = rows.find((line) => line.includes(`>${task.name}<`));
    const cells = row.match(/<td>.*?<\/td>/g).map((cell) => cell.slice(4, -5).split("<br>"));
    const first = task.rows.filter((entry) => entry.place === 1);
    assert.equal(cells[0].length, first.length, task.name);
    assert.deepEqual(cells[1], first.map((entry) => entry.seconds.toFixed(0)), task.name);
  }
});

test("a visitor's setup keeps its sender's name, and its text cannot become markup", () => {
  const rows = [{ entry: "ada/<b>-deep", place: 1, seconds: 12.3 }];
  const tasks = standings.tasks.map((task) => ({ ...task, rows }));
  const html = taskRows({ ...standings, tasks });
  assert.ok(html.includes("&#60;b&#62; deep (ada)"));
  assert.ok(!html.includes("<b>"));
});

test("a task without a first place stops the build", () => {
  assert.throws(() => taskRows({ ...standings, tasks: [] }), /no first place/);
});

test("the note counts whose setups are in the league", () => {
  const [a, b, c] = ["house/a", "house/b", "ada/c"].map((entry) => ({ entry }));
  assert.equal(entriesNote({ rows: [a, b] }), "All 2 setups in it are ours so far.");
  assert.equal(entriesNote({ rows: [a, b, c] }), "1 of its 3 setups came from visitors.");
});
