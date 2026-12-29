// Arena sliders: sync with setup JSON, safety on invalid/rich entries, and link round-trip.
// Needs build/ant.wasm for the match hash test: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as arena from "../arena/index.js";
import { loadArenaEngine } from "../arena/loader.mjs";
import { encodeLink, decodeLink, createWatch, MATCH_MAX_ANTS } from "./arena-match.js";
import {
  DEFAULT_TRAIT_GENES,
  DEFAULT_NETWORK_WEIGHTS,
  DEFAULT_SLIDER_VALUES,
  defaultGenesForBrain,
  formatSliderValue,
  readSliderState,
  applySliderChange,
} from "./arena-view.js";

const readPreset = (name) => readFileSync(new URL(`../arena/entries/${name}.json`, import.meta.url), "utf8");

test("default starting genes match core/brain.blood for rules and network brains", () => {
  const rulesGenes = defaultGenesForBrain(0);
  assert.equal(rulesGenes.length, 72);
  assert.deepEqual(rulesGenes.slice(0, 8), Array.from(DEFAULT_TRAIT_GENES));
  assert.deepEqual(rulesGenes.slice(8), new Array(64).fill(0));

  const netGenes = defaultGenesForBrain(1);
  assert.equal(netGenes.length, 72);
  assert.deepEqual(netGenes.slice(0, 8), Array.from(DEFAULT_TRAIT_GENES));
  assert.deepEqual(netGenes.slice(8, 67), Array.from(DEFAULT_NETWORK_WEIGHTS));
  assert.deepEqual(netGenes.slice(67), [0, 0, 0, 0, 0]);
});

test("reading sliders from presets and custom JSON never modifies text and preserves defaults", () => {
  const rules = readSliderState(arena, readPreset("default-rules"));
  assert.equal(rules.valid, true);
  assert.deepEqual(rules.values, DEFAULT_SLIDER_VALUES);

  const net = readSliderState(arena, readPreset("default-network"));
  assert.equal(net.valid, true);
  assert.deepEqual(net.values, DEFAULT_SLIDER_VALUES);

  const trail = readSliderState(arena, readPreset("trail-harvesters"));
  assert.equal(trail.valid, true);
  assert.deepEqual(trail.values, { speed: 0.55, outside: 0.75, brood: 0.55 });

  // Extra precision in hand-edited JSON is read faithfully.
  const precise = JSON.parse(readPreset("trail-harvesters"));
  precise.genes[0] = 0.6123;
  const readPrecise = readSliderState(arena, JSON.stringify(precise));
  assert.equal(readPrecise.valid, true);
  assert.equal(readPrecise.values.speed, 0.6123);
  assert.equal(formatSliderValue(0.6123), "0.6123");
  assert.equal(formatSliderValue(0.6), "0.60");
  assert.equal(formatSliderValue(NaN), "—");
});

test("invalid or hostile setups never throw and are never overwritten", () => {
  const badInputs = [
    "",
    "{",
    "[]",
    "null",
    '"hello"',
    JSON.stringify({ format: 1, name: "", author: "a", brain: 0 }),
    JSON.stringify({ format: 1, name: "x", author: "a", brain: 0, genes: [0.5] }),
    JSON.stringify({ format: 1, name: "x", author: "a", brain: 0, settings: { 5: 1.5 } }),
    JSON.stringify({ format: 1, name: "x", author: "a", brain: 0, extra: 1 }),
    JSON.stringify({ format: 1, name: "x", author: "a", brain: 0, settings: { 5: { toString: 0, valueOf: 0 } } }),
    " ".repeat(20 * 1024),
  ];

  for (const raw of badInputs) {
    const read = readSliderState(arena, raw);
    assert.equal(read.valid, false);
    assert.equal(read.values, null);

    const edited = applySliderChange(arena, raw, "speed", 0.9);
    assert.equal(edited.ok, false);
    assert.equal(edited.text, raw);
  }
});

test("moving sliders writes valid entries and preserves non-slider fields", () => {
  // Starting from default-rules (no genes, no settings):
  // moving outside/brood adds only settings; moving speed expands all 72 genes.
  const baseRules = readPreset("default-rules");
  const step1 = applySliderChange(arena, baseRules, "outside", 0.85);
  assert.equal(step1.ok, true);
  assert.equal(step1.entry.genes, undefined);
  assert.deepEqual(step1.entry.settings, { 5: 0.85 });

  const step2 = applySliderChange(arena, step1.text, "brood", 0.72);
  assert.equal(step2.ok, true);
  assert.equal(step2.entry.genes, undefined);
  assert.deepEqual(step2.entry.settings, { 5: 0.85, 7: 0.72 });

  const step3 = applySliderChange(arena, step2.text, "speed", 0.92);
  assert.equal(step3.ok, true);
  assert.equal(step3.entry.genes.length, 72);
  assert.equal(step3.entry.genes[0], 0.92);
  assert.deepEqual(step3.entry.genes.slice(1, 8), [0.55, 0.5, 0.55, 0.25, 0.65, 0.7, 0.75]);
  assert.deepEqual(step3.entry.genes.slice(8), new Array(64).fill(0));
  assert.deepEqual(step3.entry.settings, { 5: 0.85, 7: 0.72 });
  assert.equal(arena.checkEntry(step3.text).ok, true);

  // Starting from default-network (brain 1, no genes): moving speed keeps default network weights.
  const netMove = applySliderChange(arena, readPreset("default-network"), "speed", 0.88);
  assert.equal(netMove.ok, true);
  assert.equal(netMove.entry.brain, 1);
  assert.equal(netMove.entry.genes.length, 72);
  assert.equal(netMove.entry.genes[0], 0.88);
  assert.deepEqual(netMove.entry.genes.slice(8, 67), Array.from(DEFAULT_NETWORK_WEIGHTS));
  assert.equal(arena.checkEntry(netMove.text).ok, true);

  // Moving a slider on a rich entry preserves genes[1..71], settings["6"], and notes.
  const richRaw = readPreset("trail-harvesters");
  const richBefore = arena.checkEntry(richRaw).entry;
  const richAfter = applySliderChange(arena, richRaw, "speed", 0.95);
  assert.equal(richAfter.ok, true);
  assert.equal(richAfter.entry.genes[0], 0.95);
  assert.deepEqual(richAfter.entry.genes.slice(1), richBefore.genes.slice(1));
  assert.equal(richAfter.entry.settings["6"], 1.5);
  assert.equal(richAfter.entry.settings["5"], 0.75);
  assert.equal(richAfter.entry.settings["7"], 0.55);
  assert.equal(richAfter.entry.notes, richBefore.notes);
});

test("a setup made with the sliders passes the entry check and its link opens the same match with the same final hash", async () => {
  const { module } = await loadArenaEngine();

  let textA = readPreset("default-rules");
  textA = applySliderChange(arena, textA, "speed", 0.9).text;
  textA = applySliderChange(arena, textA, "outside", 0.85).text;
  textA = applySliderChange(arena, textA, "brood", 0.65).text;

  let textB = readPreset("default-network");
  textB = applySliderChange(arena, textB, "speed", 0.35).text;
  textB = applySliderChange(arena, textB, "outside", 0.45).text;
  textB = applySliderChange(arena, textB, "brood", 0.4).text;

  const checkA = arena.checkEntry(textA);
  const checkB = arena.checkEntry(textB);
  assert.equal(checkA.ok, true);
  assert.equal(checkB.ok, true);

  const spec = { seed: 1155, ticks: 600, maxAnts: MATCH_MAX_ANTS, startingAdults: null, worldSettings: {} };
  const direct = arena.playMatch(module, checkA.entry, checkB.entry, spec);

  const link = encodeLink(checkA.entry, checkB.entry, spec);
  assert.ok(link && link.startsWith("#match="), "slider-built setups fit in a match link");

  const decoded = decodeLink(arena, link);
  assert.equal(decoded.error, undefined);
  const watch = createWatch(arena, module, decoded.a, decoded.b, decoded.spec);
  watch.world.step(decoded.spec.ticks);
  const fromLink = watch.result();
  watch.cancel();

  assert.equal(fromLink.ant_hash, direct.ant_hash);
  assert.equal(fromLink.winner, direct.winner);
  assert.equal(fromLink.a.foodDelivered, direct.a.foodDelivered);
  assert.equal(fromLink.b.foodDelivered, direct.b.foodDelivered);
});

test("page removes One Brain and Build a Brain and labels all six Arena sliders", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");

  for (const forbidden of ["one-brain", "build-brain", "One Brain", "Build a Brain"]) {
    assert.equal(html.includes(forbidden), false, `index.html should not contain ${forbidden}`);
    assert.equal(app.includes(forbidden), false, `app.js should not contain ${forbidden}`);
  }
  assert.equal(html.includes('data-mode="break-colony"'), true);

  for (const side of ["a", "b"]) {
    for (const key of ["speed", "outside", "brood"]) {
      const id = `arena-slider-${side}-${key}`;
      assert.equal(html.includes(`id="${id}"`), true, `missing input #${id}`);
      assert.equal(html.includes(`for="${id}"`), true, `missing label for #${id}`);
    }
  }
});
