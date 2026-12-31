// What web/usage.js sends, and when it sends nothing. No request leaves the machine: fetch is a fake.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

import { checkEntry } from "../arena/index.js";
import { createUsage, NAMES, usage as published } from "./usage.js";

const KEY = "test-key";
const PAGE = "https://gitchrisqueen.github.io/ai-ant/simulation/?mode=secret-query#match=secret-hash";
const OWN = "https://gitchrisqueen.github.io/ai-ant/simulation";
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function browser({ address = PAGE, navigator = {}, fetch, coarse = false, screen = [1920, 1080] } = {}) {
  const requests = [];
  const listeners = {};
  const on = (type, fn) => (listeners[type] ??= []).push(fn);
  const env = {
    location: new URL(address),
    navigator,
    document: { visibilityState: "visible", addEventListener: on },
    window: {
      addEventListener: on,
      matchMedia: () => ({ matches: coarse }),
      screen: { width: screen[0], height: screen[1] },
    },
    fetch:
      fetch ??
      (async (url, options) => {
        if (url.endsWith("version.json")) return { json: async () => ({ version: "v1.2.3" }) };
        requests.push({ url, options, body: JSON.parse(options.body) });
        return {};
      }),
  };
  const fire = (type, event) => (listeners[type] ?? []).forEach((fn) => fn(event));
  return { env, requests, listeners, fire };
}

/** Does everything the page can report. */
function doEverything(usage, fire) {
  for (const page of ["home", "simulation", "arena"]) usage.opened(page);
  for (let now = 0; now <= 61000; now += 20) usage.frame(now, true, "full", false);
  usage.setting("slider-key-1");
  usage.tool("wall");
  usage.nest("flat");
  usage.nest("3d");
  usage.match([{}, {}])(true);
  usage.link("standings opened");
  usage.link("entry guide opened");
  fire("error", { error: new TypeError("unreachable"), filename: `${OWN}/app.js`, lineno: 12 });
}

test("the names in the code are the table in docs/usage-data.md, and each is sent", async () => {
  const doc = readFileSync(new URL("../docs/usage-data.md", import.meta.url), "utf8");
  const table = doc.split("## The list")[1].split("\n## ")[0];
  const listed = [...table.matchAll(/^\| ([a-z][a-z ]*?) \|/gm)].map((m) => m[1]);
  assert.deepEqual(listed, [...NAMES]);

  const { env, requests, fire } = browser();
  doEverything(createUsage(env, KEY), fire);
  await settle();
  assert.deepEqual([...new Set(requests.map((r) => r.body.event))].sort(), [...NAMES].sort());
});

test("a request carries fixed values only, no address, and needs no preflight", async () => {
  const { env, requests, fire } = browser();
  doEverything(createUsage(env, KEY), fire);
  await settle();
  for (const { url, options, body } of requests) {
    assert.equal(url, "https://us.i.posthog.com/i/v0/e/");
    assert.deepEqual(
      { ...options, body: undefined },
      { method: "POST", keepalive: true, credentials: "omit", referrerPolicy: "no-referrer", body: undefined },
    );
    assert.equal(body.api_key, KEY);
    assert.equal(body.distinct_id, "visitor");
    assert.equal(body.properties.version, "v1.2.3");
    assert.equal(body.properties.$process_person_profile, false);
    assert.equal(body.properties.$geoip_disable, true);
    assert.doesNotMatch(options.body, /secret|\?mode|#match|https:/);
  }
});

test("nothing is sent from anywhere but the published page, or when the browser asks", async () => {
  const silent = [
    { address: "http://gitchrisqueen.github.io/ai-ant/" },
    { address: "http://localhost:8000/ai-ant/" },
    { address: "https://127.0.0.1/ai-ant/" },
    { address: "file:///tmp/ai-ant.html" },
    { address: "https://someone-else.github.io/ai-ant/" },
    { address: "https://gitchrisqueen.github.io.example.org/ai-ant/" },
    { address: "https://gitchrisqueen.github.io/other/" },
    { navigator: { globalPrivacyControl: true } },
    { navigator: { doNotTrack: "1" } },
    { navigator: { webdriver: true } },
    { key: "" },
  ];
  for (const { key = KEY, ...options } of silent) {
    const { env, requests, listeners, fire } = browser(options);
    let calls = 0;
    const real = env.fetch;
    env.fetch = (...args) => (calls++, real(...args));
    doEverything(createUsage(env, key), fire);
    await settle();
    assert.equal(calls + requests.length, 0, JSON.stringify(options));
    assert.deepEqual(listeners, {});
  }
  // This is not a browser.
  assert.doesNotThrow(() => published.opened("home"));
});

test("each name once, at most 5 page errors and 20 requests", async () => {
  const { env, requests, fire } = browser();
  const usage = createUsage(env, KEY);
  doEverything(usage, fire);
  doEverything(usage, fire);
  usage.tool("food");
  for (let line = 1; line <= 50; line++) {
    fire("error", { error: new Error("x"), filename: `${OWN}/app.js`, lineno: line });
  }
  await settle();
  const count = (name) => requests.filter((r) => r.body.event === name).length;
  assert.equal(count("page error"), 5);
  assert.equal(count("page opened"), 3);
  assert.equal(count("nest opened"), 2);
  for (const name of NAMES.filter((n) => !["page error", "page opened", "nest opened"].includes(n))) {
    assert.equal(count(name), 1, name);
  }
  assert.ok(requests.length <= 20, `${requests.length} requests`);
});

test("only known values are sent", async () => {
  const { env, requests } = browser();
  const usage = createUsage(env, KEY);
  usage.opened("pasted words");
  usage.tool("pasted words");
  usage.nest("pasted words");
  usage.setting("pasted words");
  usage.link("pasted words");
  await settle();
  assert.equal(requests.length, 0);
});

test("a fetch that fails or throws does nothing", async () => {
  for (const fetch of [async () => Promise.reject(new Error("offline")), () => { throw new Error("blocked"); }]) {
    let calls = 0;
    const { env } = browser({ fetch: (...args) => (calls++, fetch(...args)) });
    const usage = createUsage(env, KEY);
    assert.doesNotThrow(() => usage.opened("home"));
    await settle();
    await settle();
    assert.equal(calls, 2, "the version and one count, and no retry");
  }
});

test("an error with pasted text in it sends no part of that text", async () => {
  const { env, requests, fire } = browser();
  const usage = createUsage(env, KEY);
  const pasted = `Unexpected token in "my-private-notes"\n    at https://gitchrisqueen.github.io/ai-ant/hidden.js:7:7`;
  const error = new SyntaxError(pasted);
  error.stack = `SyntaxError: ${pasted}\n    at parse (${OWN}/arena-view.js?v=abc:41:9)`;
  fire("error", { error, message: `Uncaught SyntaxError: ${pasted}`, filename: "", lineno: 0 });
  const named = new Error(pasted);
  named.name = "my-private-notes";
  fire("unhandledrejection", { reason: named });
  fire("unhandledrejection", { reason: "my-private-notes" });
  usage.error(new RangeError("my-private-notes"));
  await settle();
  assert.ok(requests.length >= 2);
  for (const { options } of requests) assert.doesNotMatch(options.body, /private|notes|hidden|token|\?v=/);
  const { version, $process_person_profile, $geoip_disable, ...first } = requests[0].body.properties;
  assert.deepEqual(first, { kind: "SyntaxError", file: "arena-view.js", line: 41 });
});

test("an error in another origin's script is not sent", async () => {
  const { env, requests, fire } = browser();
  createUsage(env, KEY);
  fire("error", { error: new Error("x"), filename: "chrome-extension://abc/content.js", lineno: 1 });
  await settle();
  assert.equal(requests.length, 0);
});

test("the frame rate is the middle one, from a visible and running page only", async () => {
  const { env, requests } = browser({ coarse: true, screen: [390, 844] });
  const usage = createUsage(env, KEY);
  let now = 0;
  env.document.visibilityState = "hidden";
  for (let i = 0; i < 5000; i++) usage.frame((now += 100), true, "full", false);
  env.document.visibilityState = "visible";
  for (let i = 0; i < 5000; i++) usage.frame((now += 100), false, "full", false);
  await settle();
  assert.equal(requests.length, 0);
  for (let i = 0; i < 2000; i++) usage.frame((now += i % 10 ? 20 : 200), true, "light", true);
  await settle();
  const rate = requests.find((r) => r.body.event === "frame rate").body.properties;
  assert.deepEqual([rate.fps, rate.device, rate.quality, rate.three_d], [50, "phone", "light", true]);
  assert.ok(requests.some((r) => r.body.event === "colony watched"));
});

test("a setup that came with the page is shipped, a changed one is pasted, and leaving counts", async () => {
  const folder = new URL("../arena/entries/", import.meta.url);
  const shipped = readdirSync(folder)
    .filter((name) => name.endsWith(".json"))
    .map((name) => checkEntry(readFileSync(new URL(name, folder), "utf8")).entry);
  const run = async (entries, finish) => {
    const { env, requests, fire } = browser();
    const usage = createUsage(env, KEY);
    usage.shipped(shipped);
    finish(usage.match(entries), fire);
    await settle();
    return requests.map((r) => [r.body.properties.setups, r.body.properties.ended]);
  };
  // The page checks the textarea's text again before a match, so that must give the same entry.
  const again = shipped.map((entry) => checkEntry(JSON.stringify(entry, null, 2)).entry);
  assert.deepEqual(await run(again, (end) => end(true)), [["shipped", true]]);
  const changed = [{ ...shipped[0], name: "changed" }, shipped[0]];
  assert.deepEqual(await run(changed, (end) => end(false)), [["pasted", false]]);
  assert.deepEqual(await run(changed, (_end, fire) => fire("pagehide", {})), [["pasted", false]]);
});

test("a change or press of a setting names the control, never its value", async () => {
  const at = (selector, id = "") => ({ id, closest: (asked) => (asked === selector ? {} : null) });
  const changed = browser();
  createUsage(changed.env, KEY);
  changed.fire("click", { isTrusted: false, target: at("#btn-random-seed") });
  changed.fire("change", { target: { ...at("", "input-seed"), value: "987654" } });
  await settle();
  assert.deepEqual(changed.requests.map((r) => r.body.properties.setting), ["input-seed"]);
  assert.doesNotMatch(changed.requests[0].options.body, /987654/);
});

test("web/usage.js is the only published script that names an outside address to send to", () => {
  const root = new URL("../", import.meta.url);
  const published = readFileSync(new URL("tools/release/published.txt", root), "utf8").split("\n");
  // Addresses that are shown or linked, or that name a format. The page sends nothing to them.
  const shown = ["127.0.0.1", "doi.org", "gitchrisqueen.github.io", "github.com", "www.w3.org"];
  const found = {};
  for (const path of published.filter((p) => /^simulation\/.*\.m?js$/.test(p))) {
    const own = path.slice("simulation/".length);
    const file = [`web/${own}`, own, `scenarios/${own}`].map((p) => new URL(p, root)).find((url) => existsSync(url));
    assert.ok(file, `no source for ${path}`);
    for (const [, host] of readFileSync(file, "utf8").matchAll(/\b(?:https?|wss?):\/\/([\w.-]+)/g)) {
      if (!shown.includes(host)) (found[own] ??= []).push(host);
    }
  }
  assert.deepEqual(found, { "usage.js": ["us.i.posthog.com"] });
});
