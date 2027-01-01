// The home page's league table, built from arena/league/standings.json.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { entriesNote, readStandings, taskRows } from "./build-home.mjs";

const standings = readStandings(fileURLToPath(new URL("../../arena/league/standings.json", import.meta.url)));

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

test("a broken league file, or an entry without an owner, never stops the site", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const dir = mkdtempSync(join(tmpdir(), "ai-ant-league-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "standings.json");
  const empty = { date: "", rows: [], tasks: [] };
  assert.deepEqual(readStandings(file), empty);
  for (const text of ["", "null", "{}", '{"date":"2027-01-01","rows":[],"tasks":{}}']) {
    writeFileSync(file, text);
    assert.deepEqual(readStandings(file), empty, text);
  }
  assert.equal(warn.mock.callCount(), 5);
  assert.equal(taskRows(empty).match(/nobody yet/g).length, 5);
  assert.equal(entriesNote(empty), "No setup is in it yet.");
  const tasks = standings.tasks.map((task) => ({ ...task, rows: [{ entry: "solo", place: 1, seconds: 9 }] }));
  assert.ok(taskRows({ tasks }).includes("<td>solo</td><td>9</td>"));
});

test("the note counts whose setups are in the league", () => {
  const [a, b, c] = ["house/a", "house/b", "ada/c"].map((entry) => ({ entry }));
  assert.equal(entriesNote({ rows: [a, b] }), "All 2 setups in it are ours so far.");
  assert.equal(entriesNote({ rows: [a, b, c] }), "1 of its 3 setups came from visitors.");
});
