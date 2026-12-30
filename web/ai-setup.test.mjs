// The Arena's "from your AI" block (issue 66), with a stand-in document: text stays text and nothing is sent.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { checkEntry } from "../arena/index.js";
import * as setup from "../arena/setup.js";
import { mountAiSetup } from "./ai-setup.js";

const page = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const IDS = ["", "-copy", "-rules", "-answer", "-use", "-out"];

function stage({ clipboard, isStandin, missing } = {}) {
  const nodes = new Map();
  const node = () => {
    const listeners = {};
    const element = {
      value: "", textContent: "", hidden: true, dataset: {}, children: [],
      addEventListener: (type, run) => (listeners[type] = run),
      append: (child) => element.children.push(child),
      remove: () => {},
      calls: [],
      focus: () => element.calls.push("focus"),
      select: () => element.calls.push("select"),
      fire: (type) => listeners[type]?.(),
      set innerHTML(_) {
        assert.fail("innerHTML must not be used");
      },
    };
    return element;
  };
  const get = (id) => nodes.get(id) ?? nodes.set(id, node()).get(id);
  const find = (id) => (id === missing ? null : get(id));
  const used = [];
  globalThis.document = { getElementById: find, createElement: node };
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
  const start = page.indexOf('id="view-arena"');
  const arena = page.slice(start, page.indexOf("</section>", start));
  assert.equal(arena.match(/primary-btn/g).length, 1, "Watch match stays the one filled button");
});

test("a block that cannot start stays hidden and does not stop the rest of the Arena", (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const { get } = stage({ missing: "arena-ai-use-a" }); // must not throw: the Arena's own buttons are set up after it
  assert.equal(get("arena-ai-a").hidden, true);
  assert.equal(get("arena-ai-b").hidden, false);
  assert.match(logged.mock.calls[0].arguments[0], /colony A is not shown/);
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

test("a slider or a hand edit clears the AI mark and the message of that side only", () => {
  for (const id of ["arena-json-a", "arena-slider-a-speed", "arena-slider-a-outside", "arena-slider-a-brood"]) {
    const { get } = stage();
    for (const side of ["a", "b"]) {
      get(`arena-ai-answer-${side}`).value = '{ "name": "keen" }';
      get(`arena-ai-use-${side}`).fire("click");
    }
    get(id).fire("input");
    assert.equal(get("arena-select-a").children[0].textContent, "Edited by hand", id);
    assert.equal(get("arena-ai-out-a").textContent, "", id);
    assert.equal(get("arena-select-b").children[0].textContent, "keen (from your AI)", id);
    assert.match(get("arena-ai-out-b").textContent, /Numbers/, id);
  }
});

test("the status line stays in the accessibility tree while it is empty", () => {
  const styles = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
  assert.doesNotMatch(styles, /\.arena-ai-out:empty/);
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
  assert.deepEqual(no.get("arena-ai-rules-a").calls, ["focus", "select"]);
  no.get("arena-ai-answer-a").value = "{}";
  no.get("arena-ai-use-a").fire("click");
  assert.equal(no.get("arena-ai-rules-a").hidden, true, "hidden again once an answer is used");
  await no.get("arena-ai-copy-a").fire("click");
  no.get("arena-select-a").fire("change");
  assert.equal(no.get("arena-ai-rules-a").hidden, true, "and once another setup is picked");
});
