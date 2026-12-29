// The Arena's "from your AI" block (issue 66), with a stand-in document: text stays text and nothing is sent.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { checkEntry } from "../arena/index.js";
import * as setup from "../arena/setup.js";
import { mountAiSetup } from "./ai-setup.js";

const page = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const IDS = ["", "-copy", "-rules", "-answer", "-use", "-out"];

function stage({ clipboard, isStandin } = {}) {
  const nodes = new Map();
  const node = () => {
    const listeners = {};
    const element = {
      value: "", textContent: "", hidden: true, dataset: {}, children: [],
      addEventListener: (type, run) => (listeners[type] = run),
      append: (child) => element.children.push(child),
      remove: () => {},
      select: () => {},
      fire: (type) => listeners[type]?.(),
      set innerHTML(_) {
        assert.fail("innerHTML must not be used");
      },
    };
    return element;
  };
  const get = (id) => nodes.get(id) ?? nodes.set(id, node()).get(id);
  const used = [];
  globalThis.document = { getElementById: get, createElement: node };
  Object.defineProperty(globalThis, "navigator", { value: { clipboard }, configurable: true });
  globalThis.fetch = () => assert.fail("no network request");
  mountAiSetup({ setup, checkEntry, isStandin, useEntry: (side, entry) => used.push([side, entry]) });
  return { get, used };
}

test("the page holds the block for both colonies, inside the setup fold", () => {
  for (const side of ["a", "b"]) {
    for (const part of IDS) assert.ok(page.includes(`id="arena-ai${part}-${side}"`), `arena-ai${part}-${side}`);
    const at = page.indexOf(`id="arena-ai-${side}"`);
    assert.ok(page.lastIndexOf("<details", at) > page.lastIndexOf("</details>", at), "inside a fold");
  }
  const arena = page.slice(page.indexOf('id="view-arena"'), page.indexOf("</section>", page.indexOf('id="view-arena"')));
  assert.equal(arena.match(/primary-btn/g).length, 1, "Watch match stays the one filled button");
});

test("a good answer is used, and its name and reason are shown as text", () => {
  const { get, used } = stage();
  const html = "<img src=x onerror=alert(1)>";
  get("arena-ai-answer-b").value = JSON.stringify({ name: html, why: html, body: { speed: 0.9 } });
  get("arena-ai-use-b").fire("click");
  assert.equal(used.length, 1);
  assert.equal(used[0][0], "b");
  assert.equal(used[0][1].name, html);
  const out = get("arena-ai-out-b").textContent;
  assert.ok(out.includes(`Loaded “${html}” into Colony B.`), out);
  assert.ok(out.includes(`The AI’s reason: ${html}`), out);
  assert.match(out, /speed 0\.9, sense_distance 0\.55/);
  assert.match(out, /Left out, so the default is used: sense_distance/);
  assert.equal(get("arena-select-b").children[0].textContent, `${html} (from your AI)`);
});

test("with the stand-in, an answer is only checked: no one is told to press Watch match", () => {
  const { get, used } = stage({ isStandin: true });
  get("arena-ai-answer-a").value = '{ "name": "keen" }';
  get("arena-ai-use-a").fire("click");
  assert.equal(used.length, 1);
  const out = get("arena-ai-out-a").textContent;
  assert.match(out, /“keen” is a valid setup, now in Colony A\. It cannot be played: the ant engine did not load\./);
  assert.doesNotMatch(out, /Watch match/);
});

test("a refused answer changes nothing and says what to send back", () => {
  const { get, used } = stage();
  get("arena-ai-answer-a").value = '{ "body": { "speed": 3 } }';
  get("arena-ai-use-a").fire("click");
  assert.equal(used.length, 0);
  assert.match(get("arena-ai-out-a").textContent, /Not used.*Send this to your AI:\nspeed is 3\. It must be from 0 to 1\./s);
});

test("the rules are copied, or shown to copy by hand when the browser does not allow it", async () => {
  let copied = "";
  const ok = stage({ clipboard: { writeText: async (text) => void (copied = text) } });
  await ok.get("arena-ai-copy-a").fire("click");
  assert.equal(copied, setup.rulesText());
  assert.match(ok.get("arena-ai-out-a").textContent, /Copied/);
  const no = stage();
  await no.get("arena-ai-copy-a").fire("click");
  assert.equal(no.get("arena-ai-rules-a").value, setup.rulesText());
  assert.equal(no.get("arena-ai-rules-a").hidden, false);
});
