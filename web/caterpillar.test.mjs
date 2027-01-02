// Tests for caterpillars on the page: record parsing, status line, settings, refusal, drawing,
// dead-part food filtering, recordings and links.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CATERPILLAR_COLONY,
  CATERPILLAR_INPUT,
  CATERPILLAR_KEY,
  CATERPILLAR_STRIDE,
  LIVING_CATERPILLARS,
  caterpillarKeys,
  caterpillarLine,
  caterpillarPalette,
  caterpillarRefusal,
  caterpillarSends,
  caterpillarsOf,
  createCaterpillarControls,
  createCaterpillarLayer,
  createCaterpillarWatch,
  hasCaterpillarsExport,
  readBodies,
  segmentWave,
} from "./caterpillar.js";
import { layHeaps } from "./food.js";
import { kindKey } from "./harvest.js";
import { keysNow, pickLiveKeys, LIVE_KEYS } from "./live-keys.js";
import { buildWorld, decodeColonyLink, encodeColonyLink, readRecording, startKeys } from "./recording.js";
import { SETTINGS } from "./settings.mjs";
import { GLOSSARY } from "./glossary.js";

const source = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const size = { width: 1024, height: 640, maxAnts: 5000 };

// Build a flat Float32Array of caterpillar part records: id, index, x, y, radius, state, food, life.
const packParts = (...parts) => Float32Array.from(parts.flat());
const makeAlive = (id, count, x0 = 300, y0 = 200, food = 0, life = 0.2) =>
  Array.from({ length: count }, (_, i) => [id, i, x0 - i * 8, y0, 6, 0, i === 0 ? food : 0, life]);
const makeDead = (id, foods, x0 = 400, y0 = 300, startIndex = 0) =>
  foods.map((food, i) => [id, startIndex + i, x0 - (startIndex + i) * 8, y0, 6, 1, food, 1]);

const element = () => {
  const texts = [];
  return {
    texts,
    set textContent(v) { texts.push(v); },
    get textContent() { return texts.at(-1) ?? ""; },
  };
};

// ---- 1. Record parsing --------------------------------------------------------------------------

test("readBodies groups living and dead caterpillar parts in order", () => {
  assert.deepEqual(readBodies(new Float32Array(0), 0), []);
  const data = packParts(...makeAlive(1, 5, 300, 200, 14, 0.3), ...makeDead(2, [8, 0, 5, 0], 500, 250));
  const bodies = readBodies(data, 9);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0].id, 1);
  assert.equal(bodies[0].alive, true);
  assert.equal(bodies[0].food, 14);
  assert.equal(bodies[0].parts.length, 5);
  assert.equal(bodies[0].parts[0].index, 0);
  assert.equal(bodies[0].parts[4].index, 4);

  // Dead body skips empty parts (food <= 0) and sums the food left in the remaining parts.
  assert.equal(bodies[1].id, 2);
  assert.equal(bodies[1].alive, false);
  assert.equal(bodies[1].food, 13);
  assert.deepEqual(bodies[1].parts.map((p) => [p.index, p.food]), [[0, 8], [2, 5]]);
});

test("readBodies drops a dead body when every part is empty and keeps non-zero indices if head was eaten", () => {
  const emptyDead = packParts(...makeDead(3, [0, 0, 0]));
  assert.deepEqual(readBodies(emptyDead, 3), []);

  const headless = packParts(...makeDead(4, [6, 4], 400, 300, 2));
  const bodies = readBodies(headless, 2);
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].food, 10);
  assert.deepEqual(bodies[0].parts.map((p) => p.index), [2, 3]);
});

test("readBodies handles a full 28-part living caterpillar", () => {
  const longOne = packParts(...makeAlive(7, 28, 600, 300, 120, 0.7));
  const bodies = readBodies(longOne, 28);
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].parts.length, 28);
  assert.equal(bodies[0].food, 120);
});

// ---- 2. Status line -----------------------------------------------------------------------------

test("caterpillarLine describes the only caterpillar: eating, looking for food, or dead with food left", () => {
  assert.equal(caterpillarLine([]), "");
  const [alive] = readBodies(packParts(...makeAlive(1, 5, 200, 200, 10)), 5);
  assert.equal(caterpillarLine([alive]), "The caterpillar is looking for food.");
  assert.equal(caterpillarLine([alive], { eating: new Set([1]) }), "The caterpillar is eating.");

  const [dead] = readBodies(packParts(...makeDead(2, [12, 10, 5])), 3);
  assert.equal(caterpillarLine([dead]), "The caterpillar is dead, food left: 27.");
});

test("caterpillarLine picks the nearest caterpillar when several are on the field", () => {
  const data = packParts(
    ...makeAlive(1, 5, 100, 100, 4),
    ...makeAlive(2, 5, 500, 300, 9),
    ...makeDead(3, [15, 5], 900, 500),
  );
  const bodies = readBodies(data, 12);
  const eating = new Set([2]);
  assert.equal(caterpillarLine(bodies, { point: { x: 110, y: 100 }, eating }),
    "3 caterpillars out. Nearest is looking for food.");
  assert.equal(caterpillarLine(bodies, { point: { x: 505, y: 295 }, eating }),
    "3 caterpillars out. Nearest is eating.");
  assert.equal(caterpillarLine(bodies, { point: { x: 890, y: 500 }, eating }),
    "3 caterpillars out. Nearest: dead, food left: 20.");
});

test("every caterpillar status line stays short enough for two lines on a 390 px phone", () => {
  const [alive] = readBodies(packParts(...makeAlive(1, 5, 200, 200, 10)), 5);
  const [dead] = readBodies(packParts(...makeDead(2, [200, 200])), 2);
  const lines = [
    caterpillarLine([alive]),
    caterpillarLine([alive], { eating: new Set([1]) }),
    caterpillarLine([dead]),
    caterpillarLine([alive, dead], { point: { x: 200, y: 200 } }),
    caterpillarLine([alive, dead], { point: { x: 200, y: 200 }, eating: new Set([1]) }),
    caterpillarLine([alive, dead], { point: { x: 400, y: 300 } }),
  ];
  for (const text of lines) assert.ok(text.length <= 62, `${text.length}: ${text}`);
});

// ---- 3. Settings & controls ---------------------------------------------------------------------

test("Living Colony defaults caterpillars on every 180 s, and off leaves out key 49", () => {
  assert.deepEqual(LIVING_CATERPILLARS, { on: true, every: 180 });
  assert.deepEqual(caterpillarKeys(LIVING_CATERPILLARS), { [CATERPILLAR_KEY]: 180 });
  assert.deepEqual(caterpillarKeys({ on: false, every: 180 }), {});
  assert.deepEqual(caterpillarsOf({}), { on: false, every: 180 });
  assert.deepEqual(caterpillarsOf({ 49: 90 }), { on: true, every: 90 });
  assert.deepEqual(caterpillarsOf({ 49: 0 }), { on: false, every: 180 });
});

test("caterpillarSends sends key 49 only when turning on/off or changing time while on", () => {
  assert.deepEqual(caterpillarSends("on", { on: true, every: 180 }), [[49, 180]]);
  assert.deepEqual(caterpillarSends("on", { on: false, every: 180 }), [[49, 0]]);
  assert.deepEqual(caterpillarSends("every", { on: true, every: 90 }), [[49, 90]]);
  assert.deepEqual(caterpillarSends("every", { on: false, every: 90 }), []);
});

test("createCaterpillarControls formats time, updates aria-valuetext and fires on change", () => {
  const input = () => Object.assign(new EventTarget(), {
    value: "", checked: false, spoken: "",
    setAttribute(name, text) { if (name === "aria-valuetext") this.spoken = text; },
  });
  const controls = { on: input(), every: input() };
  const outputs = { every: element() };
  const sent = [];
  const panel = createCaterpillarControls(controls, outputs, (choice, part) => sent.push([part, { ...choice }]));
  panel.show(LIVING_CATERPILLARS);
  assert.equal(outputs.every.textContent, "3 min");
  assert.equal(controls.every.spoken, "3 min");

  controls.every.value = "30";
  controls.every.dispatchEvent(new Event("input"));
  assert.equal(outputs.every.textContent, "30 s");
  assert.equal(sent.length, 0);
  controls.every.dispatchEvent(new Event("change"));
  assert.deepEqual(sent, [["every", { on: true, every: 30 }]]);

  controls.on.checked = false;
  controls.on.dispatchEvent(new Event("change"));
  assert.deepEqual(sent.at(-1), ["on", { on: false, every: 30 }]);
});

// ---- 4. Watcher, refusal, missing export --------------------------------------------------------

test("hasCaterpillarsExport returns false for stand-in or engine without ant_read_caterpillars", () => {
  assert.equal(hasCaterpillarsExport({ isStandin: true, engine: {} }, {}), false);
  assert.equal(hasCaterpillarsExport({ isStandin: false, engine: {} }, {}), false);
  assert.equal(hasCaterpillarsExport({ isStandin: false, engine: {} }, { readCaterpillars: () => 0 }), true);
});

test("caterpillarRefusal explains each refusal cause in one short sentence", () => {
  const fourAlive = readBodies(packParts(
    ...makeAlive(1, 4, 100, 100),
    ...makeAlive(2, 4, 200, 100),
    ...makeAlive(3, 4, 300, 100),
    ...makeAlive(4, 4, 400, 100),
  ), 16);
  const wallThings = Float32Array.from([2, 200, 200, 24, -1, 3, 512, 320, 24, 0]);
  const oneAlive = readBodies(packParts(...makeAlive(1, 5, 700, 400)), 5);

  assert.match(caterpillarRefusal({ bodies: fourAlive, x: 500, y: 500, things: wallThings, thingCount: 2 }),
    /^4 caterpillars are alive already\./);
  assert.match(caterpillarRefusal({ bodies: oneAlive, x: 205, y: 200, things: wallThings, thingCount: 2 }),
    /wall/);
  assert.match(caterpillarRefusal({ bodies: oneAlive, x: 530, y: 320, things: wallThings, thingCount: 2 }),
    /nest/);
  assert.match(caterpillarRefusal({ bodies: oneAlive, x: 695, y: 400, things: wallThings, thingCount: 2 }),
    /another caterpillar/);
  assert.match(caterpillarRefusal({ bodies: oneAlive, x: 5, y: 5, things: wallThings, thingCount: 2 }),
    /room/);
});

test("createCaterpillarWatch tracks eating, arrivals by themselves, and dead-part peak food", () => {
  let parts = packParts();
  const world = {
    readCaterpillars(out) {
      const n = parts.length / CATERPILLAR_STRIDE;
      out.set(parts.subarray(0, Math.min(parts.length, out.length)));
      return n;
    },
  };
  const [line, said] = [element(), element()];
  const watch = createCaterpillarWatch({ line, said });
  watch.expect(world, { visits: true });

  // Nothing yet -> null view, empty line.
  watch.tick(world, 1);
  watch.sync(world, 1);
  assert.equal(watch.view(world), null);
  assert.equal(line.textContent, "");

  // One comes by itself!
  parts = packParts(...makeAlive(1, 5, 300, 200, 0, 0.01));
  watch.tick(world, 100);
  watch.sync(world, 100);
  assert.equal(line.textContent, "A caterpillar came by itself.");
  assert.equal(said.textContent, "A caterpillar came by itself.");
  assert.equal(watch.view(world).bodies.length, 1);

  // After 3 s (90 ticks), line shows what it is doing.
  watch.sync(world, 190);
  assert.equal(line.textContent, "The caterpillar is looking for food.");

  // It eats -> head food goes up -> line says eating.
  parts = packParts(...makeAlive(1, 6, 304, 200, 4, 0.1));
  watch.tick(world, 191);
  watch.sync(world, 191);
  assert.equal(line.textContent, "The caterpillar is eating.");

  // It dies -> food left across parts, peak food remembered as parts shrink.
  parts = packParts(...makeDead(1, [10, 10, 10], 304, 200));
  watch.tick(world, 300);
  watch.sync(world, 300);
  assert.equal(line.textContent, "The caterpillar is dead, food left: 30.");

  parts = packParts(...makeDead(1, [4, 10, 0], 304, 200));
  watch.tick(world, 350);
  watch.sync(world, 350);
  assert.equal(line.textContent, "The caterpillar is dead, food left: 14.");
  const view = watch.view(world);
  assert.equal(view.peakFood(1, 0), 10);
  assert.equal(view.bodies[0].parts.length, 2);
});

// ---- 5. Drawing, reduced motion, contrast, clearing ---------------------------------------------

test("segmentWave is zero under reduced motion and oscillates with real movement otherwise", () => {
  assert.equal(segmentWave(10, 2, true), 0);
  assert.equal(segmentWave(0, 0, false), 0);
  assert.notEqual(segmentWave(4, 1, false), segmentWave(6, 1, false));
});

test("createCaterpillarLayer touches nothing when null and clears whole sheet when bodies vanish", () => {
  const untouched = new Proxy({}, { get: (_, name) => assert.fail(`used ${String(name)}`) });
  createCaterpillarLayer(untouched).update({ caterpillars: null });

  const calls = [];
  const ctx = {
    setTransform: (...a) => calls.push(["setTransform", ...a]),
    clearRect: (...a) => calls.push(["clearRect", ...a]),
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
    arc() {}, ellipse() {}, fill() {}, stroke() {},
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  let sheet = null;
  const canvas = {
    width: 1024, height: 640, clientWidth: 1024,
    after(el) { sheet = el; },
  };
  const origDoc = globalThis.document;
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, setAttribute() {}, getContext: () => ctx }),
  };
  try {
    const layer = createCaterpillarLayer(canvas);
    const data = packParts(...makeAlive(1, 6, 300, 200, 8), ...makeDead(2, [10, 4], 500, 300));
    const bodies = readBodies(data, 8);
    const frame = {
      theme: "light",
      view: { x: 100, y: 100, w: 512, h: 320 },
      tick: 10,
      blend: 1,
      reducedMotion: false,
      quality: { shadows: true },
      caterpillars: {
        bodies,
        walked: new Map([[1, 12]]),
        prev: new Map(),
        peakFood: () => 10,
      },
    };
    layer.update(frame);
    assert.ok(sheet, "overlay sheet created on first draw");
    calls.length = 0;
    layer.update({ ...frame, caterpillars: null });
    assert.deepEqual(calls[0], ["setTransform", 1, 0, 0, 1, 0, 0]);
    assert.deepEqual(calls[1], ["clearRect", 0, 0, 1024, 640]);
  } finally {
    globalThis.document = origDoc;
  }
});

test("caterpillar colours stand out against light and dark ground", () => {
  const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const grounds = { light: "#EFE7D8", dark: "#151815" };
  for (const theme of ["light", "dark"]) {
    const p = caterpillarPalette(theme);
    const ground = grounds[theme];
    assert.ok(contrast(p.outline, ground) >= 3 || contrast(p.body, ground) >= 3, `${theme} living contrast`);
    assert.ok(contrast(p.deadRim, ground) >= 3 || contrast(p.deadInner, ground) >= 3, `${theme} dead contrast`);
  }
});

// ---- 6. Dead parts (colony -3) are not drawn as ordinary food heaps -----------------------------

test("layHeaps and kindKey ignore dead caterpillar parts (kind 1, colony -3)", () => {
  const things = Float32Array.from([
    1, 100, 100, 20, -1, // ordinary food heap
    1, 200, 200, 15, CATERPILLAR_COLONY, // dead caterpillar part (-3)
    1, 300, 300, 1, -2, // dropped load
  ]);
  const data = layHeaps(things, 3);
  // Only the 20-grain heap and the 1-grain dropped load are laid: (2 + 20) + (2 + 1) = 25 instances.
  assert.equal(data.length / 5, 25);
  const kinds = new Uint8Array([1, 2, 1]);
  assert.equal(kindKey(kinds, 3, things), "11");
});

// ---- 7. Recordings, links and live-keys ---------------------------------------------------------

test("recordings and share links carry key 49 and input 11, and refuse out-of-range values", () => {
  assert.ok(LIVE_KEYS.includes(CATERPILLAR_KEY));
  assert.deepEqual(pickLiveKeys({ 1: 0.04, 49: 180 }), { 49: 180 });
  const run = { start: { keys: { 49: 180 } }, commands: [{ type: "set", colony: 0, key: 49, value: 0, tick: 10 }] };
  assert.deepEqual(keysNow(run), { 49: 0 });

  const start = { seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys: { ...startKeys(), 49: 180 } };
  const commands = [
    { type: "input", kind: CATERPILLAR_INPUT, x: 400, y: 300, value: 1, tick: 20 },
    { type: "set", colony: 0, key: CATERPILLAR_KEY, value: 300, tick: 60 },
  ];
  const saved = { format: 1, start, commands, endTick: 120, hash: "12345", strategists: [], build: "abc" };
  const read = readRecording(JSON.stringify(saved), size);
  assert.equal(read.error, undefined);
  assert.deepEqual(read.saved.start.keys[49], 180);
  assert.deepEqual(read.saved.commands, commands);

  const link = decodeColonyLink(encodeColonyLink(saved), size);
  assert.equal(link.error, undefined);
  assert.deepEqual(link.saved.commands, commands);

  // Bad key 49 values and bad input 11 values are refused.
  for (const bad of [-1, 3601, 1.5]) {
    const badStart = { ...start, keys: { ...startKeys(), 49: bad } };
    const res = readRecording(JSON.stringify({ ...saved, start: badStart }), size);
    assert.match(res.error, /world settings/);
  }
  for (const badVal of [0, -1, 1e39]) {
    const badCmd = [{ type: "input", kind: CATERPILLAR_INPUT, x: 400, y: 300, value: badVal, tick: 5 }];
    assert.match(readRecording(JSON.stringify({ ...saved, commands: badCmd }), size).error, /value out of range/);
  }

  // An old recording without key 49 never calls world.set(0, 49, ...).
  const calls = [];
  const fakeEngine = {
    create: () => ({
      set: (c, k, v) => { calls.push([c, k, v]); return true; },
      free() {},
    }),
  };
  const oldStart = { seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys: startKeys() };
  assert.ok(buildWorld(fakeEngine, oldStart, size));
  assert.equal(calls.some(([, k]) => k === 49), false);
});

// ---- 8. Page wiring, glossary and settings guide words ------------------------------------------

test("page HTML, CSS, settings guide, glossary and published list include caterpillars", () => {
  const html = source("./index.html");
  assert.match(html, /class="tool-btn edits-run" data-tool="caterpillar"/);
  assert.match(html, /id="section-caterpillars"/);
  assert.match(html, /id="check-caterpillars"/);
  assert.match(html, /id="slider-key-49"[^>]*min="30"[^>]*max="600"[^>]*value="180"/);
  assert.match(html, /id="caterpillar-status"/);
  assert.match(html, /id="caterpillar-said"/);

  const css = source("./styles.css");
  assert.match(css, /\.stage-frame > #caterpillar-status/);

  const cat = SETTINGS.find((s) => s.id === "caterpillar");
  const every = SETTINGS.find((s) => s.id === "caterpillar-every");
  assert.ok(cat && every);
  assert.equal(cat.input, CATERPILLAR_INPUT);
  assert.equal(every.key, CATERPILLAR_KEY);
  assert.match(cat.means, /walk around/i);
  assert.match(cat.means, /holds the food it ate/i);
  for (const s of [cat, every]) {
    assert.doesNotMatch(`${s.means} ${s.watch}`, /\b(learn|clever|smart|keys?|hash|engine)\b/i);
    for (const sentence of `${s.means} ${s.watch}`.split(/(?<=[.?!])\s+/)) {
      assert.ok(sentence.split(/\s+/).filter(Boolean).length <= 20, `${s.id}: ${sentence}`);
    }
  }
  const glossaryIds = new Set(GLOSSARY.flatMap((g) => g.terms.map((t) => t.id)));
  assert.ok(glossaryIds.has("caterpillar") && glossaryIds.has("caterpillar-every"));

  const published = readFileSync(new URL("../tools/release/published.txt", import.meta.url), "utf8");
  assert.match(published, /^simulation\/caterpillar\.js$/m);
});

// Once the drawing for the small overview was also pasted into the search for the pressed ant, where
// there is nothing to draw on. Then a press on an ant failed while a caterpillar was on the field.
test("the page paints caterpillars itself in one place only, the small overview", () => {
  const app = source("./app.js");
  assert.equal(app.split("caterpillarPalette(theme)").length - 1, 1);
  const overview = app.indexOf('overview.getContext("2d")');
  const paints = app.indexOf("caterpillarPalette(theme)");
  const next = app.indexOf("\n  function ", overview);
  assert.ok(overview > 0 && paints > overview && paints < next);
});
