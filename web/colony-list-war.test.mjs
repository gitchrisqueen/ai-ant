import assert from "node:assert/strict";
import { test } from "node:test";

import { createColonyList } from "./founding.js";

const node = () => ({
  children: [], style: {}, textContent: "",
  append(...more) { this.children.push(...more); },
});
const text = (item) => (typeof item === "string" ? item : item.textContent + item.children.map(text).join(""));

function list() {
  const el = { items: [], ownerDocument: { createElement: node }, replaceChildren(...items) { this.items = items; } };
  return { el, lines: () => el.items.map(text) };
}

// A daughter in slot 2 has a line of its own
const rows = [0, 2].map((slot, i) => ({ slot, number: i + 1, ants: 10, delivered: 0, stored: 5 }));

test("with war on, every colony's line says how many ants it lost in fights", () => {
  const { el, lines } = list();
  const colonies = createColonyList(el);
  const deaths = [3, 0, 7];
  const war = { readFightDeaths: (slot) => deaths[slot] };
  colonies.update(rows, "light", null, war);
  assert.match(lines()[0], /3 lost in fights/);
  assert.match(lines()[1], /7 lost in fights/);
  deaths[2] = 8;
  colonies.update(rows, "light", null, war);
  assert.match(lines()[1], /8 lost in fights/);
});

test("at peace no line speaks of fights", () => {
  const { el, lines } = list();
  createColonyList(el).update(rows, "light");
  assert.doesNotMatch(lines().join(), /fights/);
});
