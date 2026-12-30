// The text to copy by hand is shown from its first line: selecting it all leaves a browser at the last one.
import test from "node:test";
import assert from "node:assert/strict";
import { checkEntry } from "../arena/index.js";
import * as setup from "../arena/setup.js";
import { mountAiSetup } from "./ai-setup.js";

test("the box with the rules opens at the top", async () => {
  const nodes = new Map();
  const node = () => {
    const listeners = {};
    const element = {
      scrollTop: 0, dataset: {},
      addEventListener: (type, fn) => (listeners[type] = fn),
      fire: (type) => listeners[type]?.(),
      focus() {},
      select: () => (element.scrollTop = 900),
      append() {},
    };
    return element;
  };
  const get = (id) => nodes.get(id) ?? nodes.set(id, node()).get(id);
  globalThis.document = { getElementById: get, createElement: node };
  Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
  mountAiSetup({ setup, checkEntry, useEntry() {} });
  await get("arena-ai-copy-a").fire("click");
  assert.equal(get("arena-ai-rules-a").value, setup.rulesText());
  assert.equal(get("arena-ai-rules-a").scrollTop, 0);
});
