import test from "node:test";
import assert from "node:assert/strict";

import { TASKS } from "./arena-tasks.js";
import { readStandings, renderStandings } from "./standings.js";

const row = (entry, rank) => ({
  rank, rankRange: [1, 2], entry, elo: 1000, eloCi: [990, 1010], wins: 1, draws: 0, losses: 1, meanFood: 5,
});
const data = () => ({
  date: "2026-01-31",
  engine: { rules: 3, moduleSha256: "a".repeat(64) },
  match: { seeds: [1, 2, 3] },
  rows: [row("house/default-rules", 1), row("octo/mine", 2)],
  tasks: TASKS.map(({ id }, i) => ({
    id,
    name: "<b>not shown</b>",
    rows: [
      { entry: "house/default-rules", place: i ? 1 : 2, seconds: 100.4, reached: 3 },
      { entry: "octo/mine", place: i ? 2 : 1, seconds: 90, reached: i ? 2 : 3 },
    ],
  })),
});

/** Just enough of an element. It has no innerHTML. */
function element(tag) {
  return {
    tag, attributes: {}, style: {}, children: [], textContent: "", className: "", hidden: true,
    setAttribute(name, value) { this.attributes[name] = value; },
    append(...more) { this.children.push(...more); },
    replaceChildren(...more) { this.children = more; },
  };
}
const text = (node) => node.textContent + node.children.map(text).join("");

function section() {
  const cards = element("div");
  const tasks = { ...element("div"), cards, querySelector: () => cards };
  const parts = { table: element("table"), "[data-standings-made]": element("p"), "[data-standings-tasks]": tasks };
  const doc = { createElement: element };
  return { ...element("section"), parts, tasks, ownerDocument: doc, querySelector: (name) => parts[name] };
}

const cards = (target) => target.tasks.cards.children.map((card) => {
  const [name, goal, list] = card.children;
  return { name: name.textContent, goal: goal.textContent, list, rows: list.children.map(text) };
});

test("each task is a ranking of its own, from the fastest setup down", () => {
  const target = section();
  renderStandings(target, readStandings(data()));
  assert.equal(target.tasks.hidden, false);
  const [haul, gather] = cards(target);
  assert.deepEqual(cards(target).map((card) => card.name), TASKS.map((task) => task.name));
  assert.equal(haul.goal, TASKS[0].text);
  assert.deepEqual(haul.rows, ["1 octo/mine 90 s fastest", "2 house/default-rules 100 s"]);
  assert.deepEqual(gather.rows, ["1 house/default-rules 100 s fastest", "2 octo/mine 90 s in time on 2 of 3 seeds"]);
  assert.deepEqual(haul.list.children.map((row) => row.className), ["fastest", ""]);
  assert.deepEqual(haul.list.children.map((row) => row.children[3].style.width), ["89.6%", "100.0%"]);
  assert.equal(haul.list.attributes.role, "list");
  assert.doesNotMatch(text(target.tasks.cards), /not shown/);
});

test("a task nobody reached has no fastest setup", () => {
  const file = data();
  for (const one of file.tasks[0].rows) Object.assign(one, { place: 1, reached: 0, seconds: 240 });
  const target = section();
  renderStandings(target, readStandings(file));
  const [haul] = cards(target);
  assert.deepEqual(haul.rows, ["1 house/default-rules not in time", "1 octo/mine not in time"]);
  assert.deepEqual(haul.list.children.map((row) => row.className), ["missed", "missed"]);
});

test("a shared first place is said to be shared", () => {
  const file = data();
  for (const one of file.tasks[0].rows) one.place = 1;
  const [haul] = readStandings(file).times;
  assert.deepEqual(haul.rows.map((row) => [row.entry, row.notes, row.fastest]), [
    ["octo/mine", ["shared fastest"], true], ["house/default-rules", ["shared fastest"], true],
  ]);
});

test("a file without tasks, or with a bad one, shows the match standings as before", () => {
  const old = data();
  delete old.tasks;
  const short = data();
  short.tasks[4].rows.pop();
  const hostile = data();
  hostile.tasks[0].rows[0].seconds = "<img>";
  for (const file of [old, short, hostile, { ...data(), tasks: "x" }]) {
    const shown = readStandings(file);
    assert.equal(shown.times, null);
    const target = section();
    renderStandings(target, shown);
    assert.equal(target.hidden, false);
    assert.equal(target.tasks.hidden, true);
    assert.equal(target.parts.table.children[1].children.length, 2);
  }
});
