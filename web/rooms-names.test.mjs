// The names of the rooms at the foot of the nest picture stay inside their boxes when the picture is narrow, and
// are as they were when it is not; the population chart says what it shows; the last small fixes of issue 229.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { drawRooms } from "./farm.js";
import { drawPopulationChart } from "./charts.js";
import { MAX_TICKS } from "./recording.js";

// A 2D context that measures text as 0.4 of the font size for each letter and notes each name and its card
function recorder() {
  const out = { fonts: [], cards: [] };
  const ctx = new Proxy({ font: "" }, {
    get(target, name) {
      if (name === "measureText") {
        return (text) => ({ width: text.length * 0.4 * Number.parseFloat(target.font.slice(4)) });
      }
      if (name === "strokeRect") return (x, y, w) => out.cards.push(w);
      if (name === "fillText") return (text) => out.fonts.push([text, Number.parseFloat(target.font.slice(4))]);
      return name in target ? target[name] : () => {};
    },
    set: (target, name, value) => ((target[name] = value), true),
  });
  return { ctx, out };
}
const colony = { index: 0, stored: 208, eggs: 10, larvae: 11, pupae: 10, queenless: false, nest: { food: true } };
const draw = (width, upright = false) => {
  const { ctx, out } = recorder();
  const rooms = { x: 0, y: 0, w: width, h: upright ? 240 : 40, upright };
  drawRooms(ctx, { documentElement: null }, colony, rooms, "light", 1);
  return out;
};

test("the names of the rooms fit in their boxes in a narrow picture", () => {
  const narrow = draw(175);
  const size = narrow.fonts[0][1];
  assert.equal(size, 13, "smaller than the 16 px of a narrow picture, and not below 10");
  // "Brood 31" is the widest name that shares a box: each box is (175 - the number's room, at most a third) / 2 wide
  const widest = 8 * 0.4 * size + 12;
  const slim = Math.min(175 / 3, 9 * 0.4 * size + 24);
  assert.ok(widest <= (175 - slim) / 2 - 4, "the widest name with its padding is inside its box");
});

test("a wide picture and a column keep the font they had", () => {
  assert.deepEqual([...new Set(draw(700).fonts.map(([, size]) => size))], [14]);
  assert.deepEqual([...new Set(draw(320).fonts.map(([, size]) => size))], [16]);
  assert.deepEqual([...new Set(draw(120, true).fonts.map(([, size]) => size))], [16]);
});

test("the population chart says what it shows: ants of each nest with new nests, else the colonies", () => {
  const labels = [];
  const canvas = {
    width: 0, height: 0, getBoundingClientRect: () => ({ width: 300, height: 120 }),
    getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }),
    closest: () => null,
    setAttribute: (name, value) => labels.push([name, value]),
  };
  const sample = { tick: 0, pop0: 5, pop1: 5, food0: 1, food1: 1 };
  drawPopulationChart(canvas, [sample, sample], true, false);
  drawPopulationChart(canvas, [{ ...sample, nests: [{ number: 1, slot: 0, ants: 5 }] }, sample], true, false);
  assert.equal(labels[0][1], "Population and stored food over time");
  assert.match(labels[1][1], /^Ants alive over time, one line for each nest/);
});

test("a run that is too long to load again is named when it is saved", () => {
  assert.equal(MAX_TICKS, 1_080_000);
  const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");
  assert.match(app, /saved\.endTick > MAX_TICKS/);
});

test("the heading of Settings stays clear of the bar, and the brush slider is 24 px high", () => {
  const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
  assert.match(css, /\/\* Settings \*\/\n\.instruments \{[^}]*scroll-padding-top: 64px/);
  assert.match(css, /\.brush-row input\[type="range"\] \{\s*min-height: 24px/);
  const chart = readFileSync(new URL("./charts.js", import.meta.url), "utf8");
  assert.match(chart, /food1Col = isDark \? "#9f9242" : "#8f7a14"/);
});
