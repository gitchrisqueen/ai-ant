import test from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { playEntry, standings } from "../league/league.mjs";

const REPO = resolve(import.meta.dirname, "..", "..");
const IDS = ["haul", "gather", "grow", "new-way", "lean-times"];

function repository(t) {
  const root = mkdtempSync(join(tmpdir(), "ai-ant-tasks-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const folder of ["core", "arena/entries", "arena/league/entries/octo"]) {
    mkdirSync(join(root, folder), { recursive: true });
  }
  writeFileSync(join(root, "core", "defaults.json"), '{ "defaultsVersion": 7 }');
  for (const name of ["default-rules", "fast-scouts"]) {
    copyFileSync(join(REPO, "arena", "entries", `${name}.json`), join(root, "arena", "entries", `${name}.json`));
  }
  const mine = { format: 1, name: "mine", author: "[x](javascript:1)", brain: 0, settings: { 5: 0.4 } };
  writeFileSync(join(root, "arena/league/entries/octo/mine.json"), JSON.stringify(mine));
  return root;
}

test("the standings carry five rankings, one row for each setup, and the old keys", async (t) => {
  const made = await standings({ root: repository(t), fake: true, seeds: [101, 202], date: "2026-01-31" });
  const data = JSON.parse(made.json);
  assert.deepEqual(Object.keys(data), ["date", "engine", "match", "confidence", "rows", "tasks"]);
  assert.deepEqual(data.tasks.map((task) => task.id), IDS);
  for (const task of data.tasks) {
    assert.deepEqual(Object.keys(task), ["id", "name", "world", "goal", "rows"]);
    assert.deepEqual(task.rows.map((r) => r.entry).sort(), ["house/default-rules", "house/fast-scouts", "octo/mine"]);
    assert.equal(task.rows[0].place, 1);
    for (const row of task.rows) {
      assert.deepEqual(Object.keys(row), ["entry", "place", "seconds", "reached"]);
      assert.ok(row.reached >= 0 && row.reached <= 2);
    }
  }
  assert.equal(made.markdown.match(/^\| Place \| Entry \| Seconds \| Reached \|$/gm).length, 5);
  assert.doesNotMatch(made.markdown, /javascript:/);
  // Every setup in place 1 carries the same mark
  for (const task of data.tasks) {
    const first = task.rows.filter((row) => row.place === 1);
    if (!first.some((row) => row.reached > 0)) continue;
    const mark = first.length > 1 ? "shared fastest" : "fastest";
    for (const row of first) assert.ok(made.markdown.includes(`| 1 (${mark}) | ${row.entry} |`), row.entry);
  }
  assert.match(made.markdown, /share a place when the difference is smaller than the noise between the seeds/);
  // The limits of a place stand below the tables
  assert.match(made.markdown, /A shared place does not mean equally fast/);
  assert.match(made.markdown, /nothing is corrected for the number of setups or tasks/);
  assert.match(made.markdown, /other seeds can give another order/);
});

test("the report on a new entry shows its five times beside the default colony's", async (t) => {
  const report = await playEntry("octo/mine", { root: repository(t), fake: true });
  assert.match(report, /\| Task \| octo\/mine \| house\/default-rules \|/);
  assert.match(report, /Three seeds are a first look, not a rank\./);
  for (const name of ["Haul", "Gather", "Grow", "New way", "Lean times"]) {
    assert.match(report, new RegExp(`^\\| ${name} \\| [^|]+ \\| [^|]+ \\|$`, "m"));
  }
  assert.doesNotMatch(report, /javascript:/);
});
