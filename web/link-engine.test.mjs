// A match link names the engine build it was made with, and the page says so when it is not this one.
import test from "node:test";
import assert from "node:assert/strict";
import * as arena from "../arena/index.js";
import { loadArenaEngine } from "../arena/loader.mjs";
import { mountArenaViewer } from "./arena-view.js";
import { encodeLink, decodeLink, MATCH_MAX_ANTS } from "./arena-match.js";

const OTHER = "This match link was made with another version of the simulation. The match still plays, but it may not end the same way as when the link was made.";
const NONE = "This match link does not say which version of the simulation it was made with. The match still plays, but it may not end the same way as when the link was made.";
const BYTES = new Uint8Array([1, 2, 3]); // stands for the engine module the page loaded
const BUILD = arena.sha256Hex(BYTES).slice(0, 16);
const { module } = await loadArenaEngine();
const entry = arena.checkEntry(JSON.stringify({ format: 1, name: "x", author: "a", brain: 0 })).entry;
const SPEC = { seed: 1155, ticks: 300, maxAnts: MATCH_MAX_ANTS, startingAdults: null, worldSettings: {} };

const element = () => {
  const listeners = {};
  return {
    textContent: "", value: "", dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener: (type, fn) => (listeners[type] = fn),
    fire: (type) => listeners[type]?.({}),
    append() {}, replaceChildren() {}, focus() {}, setAttribute() {},
  };
};

/** Opens the page at `link` and returns its elements, the drawn world and the address it was given. */
async function open(link) {
  const ids = new Map();
  const page = { byId: (id) => ids.get(id) ?? ids.set(id, element()).get(id), world: null, address: "" };
  const fakes = {
    document: { getElementById: page.byId, createElement: element, createTextNode: element, querySelectorAll: () => [] },
    window: { addEventListener() {}, scrollTo() {} },
    location: { hash: link, href: "http://test/", pathname: "/", search: "" },
    history: { replaceState: (_state, _title, address) => (page.address = address) },
  };
  for (const [name, value] of Object.entries(fakes)) Object.defineProperty(globalThis, name, { value, configurable: true });
  mountArenaViewer({
    engine: module, moduleBytes: BYTES, isStandin: false,
    loadArena: async () => arena,
    readSetup: () => ({ a: entry, b: entry, seed: SPEC.seed, ticks: SPEC.ticks }),
    showMatch: (world) => (page.world = world),
    hideMatch() {}, openArena() {}, finish() {},
  });
  await new Promise((resolve) => setImmediate(resolve));
  return page;
}

const linkWith = (extra) => encodeLink(entry, entry, { ...SPEC, ...extra });

test("a link from this engine says nothing", async () => {
  const page = await open(linkWith({ build: BUILD }));
  assert.ok(page.world, "the match is played");
  assert.equal(page.byId("watch-verdict").textContent, "");
});

for (const [label, extra, note] of [
  ["another engine", { build: "0".repeat(16) }, OTHER],
  ["no engine", {}, NONE],
  ["a damaged digest: markup", { build: "<img src=x onerror=alert(1)>" }, OTHER],
  ["a damaged digest: not text", { build: [BUILD] }, NONE],
]) {
  test(`a link naming ${label} is played, with one line that says so`, async () => {
    const page = await open(linkWith(extra));
    assert.ok(page.world, "the match is played");
    assert.equal(page.byId("watch-verdict").textContent, note);
    page.world.step(SPEC.ticks);
    assert.match(page.byId("watch-status").textContent, /^Finished/);
    assert.equal(page.byId("watch-verdict").textContent, note, "the line stays to the end");
    await page.byId("btn-watch-restart").fire("click");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(page.byId("watch-verdict").textContent, note, "and after a restart");
    await page.byId("btn-arena-watch").fire("click");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(page.byId("watch-verdict").textContent, "", "a match the visitor starts has no line");
  });
}

test("a new link carries the short digest of the engine, and only a text digest is read", async () => {
  const page = await open("");
  await page.byId("btn-arena-watch").fire("click");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(decodeLink(arena, page.address).build, BUILD);
  assert.equal(page.byId("watch-link").value, `http://test/${page.address}`);
  assert.equal("build" in decodeLink(arena, linkWith({ build: 7 })), false);
});
