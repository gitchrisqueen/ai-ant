// The Arena on a phone: a way back to Watch match, honest words about the copied text, readable chart labels.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { checkEntry } from "../arena/index.js";
import * as setup from "../arena/setup.js";
import { mountAiSetup } from "./ai-setup.js";
import { labelFont } from "./charts.js";

const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");

function stage(strategyText) {
  const nodes = new Map();
  const node = () => {
    const listeners = {}, attrs = new Set();
    const element = {
      value: "", textContent: "", dataset: {}, children: [], focus() {}, select() {}, remove() {},
      append: (...more) => element.children.push(...more),
      setAttribute: (name) => attrs.add(name),
      hasAttribute: (name) => attrs.has(name),
      addEventListener: (type, fn) => (listeners[type] = fn),
      fire: (type) => listeners[type]?.(),
    };
    return element;
  };
  const get = (id) => nodes.get(id) ?? nodes.set(id, node()).get(id);
  globalThis.document = { getElementById: get, createElement: node };
  Object.defineProperty(globalThis, "navigator", { value: { clipboard: { writeText: async () => {} } }, configurable: true });
  mountAiSetup({ setup, checkEntry, useEntry() {}, strategyText });
  return get;
}

test("without the instructions file, the visitor is told that the older text was copied", async () => {
  const older = stage("");
  await older("arena-ai-copy-a").fire("click");
  assert.match(older("arena-ai-out-a").textContent, /^Copied\..*older, shorter text/);
  const full = stage("THE TEXT");
  await full("arena-ai-copy-a").fire("click");
  assert.doesNotMatch(full("arena-ai-out-a").textContent, /older/);
});

test("both messages that say to press Watch match lead to the button", () => {
  const get = stage("THE TEXT");
  get("arena-ai-answer-a").value = '{ "name": "keen" }';
  get("arena-ai-use-a").fire("click");
  const [link] = get("arena-ai-out-a").children;
  assert.equal(link.textContent, "Go to Watch match");
  assert.match(link.className, /primary-btn/);
  assert.equal(link.hasAttribute("data-goto-watch"), true);
  assert.match(read("./index.html"), /press <span class="together"><button type="button" class="inline-go" data-goto-watch aria-label="Watch match: go to the button">Watch match<\/button>\.<\/span> /);
  assert.match(read("./arena-view.js"), /closest\?\.\("\[data-goto-watch\]"\)/);
});

test("the copy button speaks of instructions, not of rules", () => {
  const html = read("./index.html");
  assert.equal(html.match(/Copy the instructions for your AI/g).length, 2);
  assert.doesNotMatch(html, /Copy the rules/);
});

test("chart labels are 12px on a phone and 10px elsewhere", () => {
  const win = (matches) => ({ matchMedia: () => ({ matches }) });
  assert.match(labelFont(win(true)), /^12px /);
  assert.match(labelFont(win(false)), /^10px /);
  assert.match(labelFont(undefined), /^10px /);
});
