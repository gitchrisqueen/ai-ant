// The home page's league table, built from arena/league/standings.json.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { entriesNote, leagueValues, taskRows } from "./build-home.mjs";

const real = fileURLToPath(new URL("../../arena/league/standings.json", import.meta.url));
const standings = JSON.parse(readFileSync(real, "utf8"));

test("every task shows all its first places, and only those", () => {
  const rows = taskRows(standings).split("\n");
  assert.equal(standings.tasks.length, 5);
  assert.equal(rows.length, 5);
  for (const task of standings.tasks) {
    const row = rows.find((line) => line.includes(`>${task.name}<`));
    const cells = row.match(/<td>.*?<\/td>/g).map((cell) => cell.slice(4, -5).split("<br>"));
    const first = task.rows.filter((entry) => entry.place === 1);
    assert.ok(first.length > 0, task.name);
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

test("a broken league file never stops the site", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const dir = mkdtempSync(join(tmpdir(), "ai-ant-league-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "standings.json");
  const broken = ["", "null", "{}", '{"date":"x","rows":[null],"tasks":[null]}', '{"date":1,"rows":[],"tasks":[]}',
    '{"date":"x","rows":[],"tasks":[{"id":"haul","rows":[{"place":1,"seconds":1}]}]}'];
  const empty = leagueValues(file); // no such file
  for (const text of broken) {
    writeFileSync(file, text);
    assert.deepEqual(leagueValues(file), empty, text);
  }
  assert.equal(warn.mock.callCount(), 1 + broken.length);
  assert.equal(empty.TASK_ROWS.match(/nobody yet/g).length, 5);
  assert.equal(empty.ENTRIES_NOTE, "No setup is in it yet.");
  assert.equal(empty.LEAGUE_DATE, "");
});

test("the real league file is read without a warning", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const values = leagueValues(real);
  assert.equal(warn.mock.callCount(), 0);
  assert.equal(values.LEAGUE_DATE, standings.date);
  assert.ok(!values.TASK_ROWS.includes("nobody yet"));
});

test("an entry without an owner or without a name is shown as it is", () => {
  for (const [entry, shown] of [["solo", "solo"], ["house/", "house"]]) {
    const tasks = standings.tasks.map((task) => ({ ...task, rows: [{ entry, place: 1, seconds: 9 }] }));
    assert.ok(taskRows({ tasks }).includes(`<td>${shown}</td><td>9</td>`), entry);
  }
});

test("the note counts whose setups are in the league", () => {
  const [a, b, c] = ["house/a", "house/b", "ada/c"].map((entry) => ({ entry }));
  assert.equal(entriesNote({ rows: [a, b] }), "All 2 setups in it are ours so far.");
  assert.equal(entriesNote({ rows: [a, b, c] }), "1 of its 3 setups came from visitors.");
});
