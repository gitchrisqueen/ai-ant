// Arena sliders: sync with setup JSON, defaults against core/, non-destructive edits, and link round-trip.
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
  SLIDERS_INVALID_MSG,
  GENES_ADDED_MSG,
  defaultGenesForBrain,
  formatSliderValue,
  sliderValuesFromEntry,
  applySliderChange,
} from "./arena-view.js";

// What app.js does with a setup: the entry check, then the three values it shows.
const slidersOf = (raw) => sliderValuesFromEntry(arena.checkEntry(raw).entry);
const readPreset = (name) => readFileSync(new URL(`../arena/entries/${name}.json`, import.meta.url), "utf8");

function parseBloodFloatArray(source, name) {
  const match = source.match(new RegExp(`const\\s+${name}\\s*:\\s*\\[f32;\\s*\\d+\\]\\s*=\\s*\\[([\\s\\S]*?)\\]`));
  assert.ok(match, `missing ${name} in core/brain.blood`);
  return match[1]
    .replace(/\/\/[^\n]*/g, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number);
}

function parseWorldDefault(source, field) {
  // One number for each colony, all the same. The engine decides how many colonies it has room for.
  const match = source.match(new RegExp(`${field}:\\s*\\[([0-9.]+f32(?:,\\s*[0-9.]+f32)+)\\]`));
  assert.ok(match, `missing ${field} in core/world.blood`);
  const values = match[1].split(",").map(parseFloat);
  assert.deepEqual(values, values.map(() => values[0]));
  return values[0];
}

test("web gene and setting defaults match core/brain.blood and core/world.blood", () => {
  const brainSrc = readFileSync(new URL("../core/brain.blood", import.meta.url), "utf8");
  const worldSrc = readFileSync(new URL("../core/world.blood", import.meta.url), "utf8");

  const coreTraits = parseBloodFloatArray(brainSrc, "FOUNDER_TRAITS");
  const coreWeights = parseBloodFloatArray(brainSrc, "FOUNDER_WEIGHTS");
  assert.deepEqual(Array.from(DEFAULT_TRAIT_GENES), coreTraits);
  assert.deepEqual(Array.from(DEFAULT_NETWORK_WEIGHTS), coreWeights);

  assert.equal(DEFAULT_SLIDER_VALUES.speed, coreTraits[0]);
  assert.equal(DEFAULT_SLIDER_VALUES.outside, parseWorldDefault(worldSrc, "outside_share"));
  assert.equal(DEFAULT_SLIDER_VALUES.brood, parseWorldDefault(worldSrc, "brood_feed"));

  const rulesGenes = defaultGenesForBrain(0);
  assert.equal(rulesGenes.length, 72);
  assert.deepEqual(rulesGenes.slice(0, 8), coreTraits);
  assert.deepEqual(rulesGenes.slice(8), new Array(64).fill(0));

  const netGenes = defaultGenesForBrain(1);
  assert.equal(netGenes.length, 72);
  assert.deepEqual(netGenes.slice(0, 8), coreTraits);
  assert.deepEqual(netGenes.slice(8, 67), coreWeights);
  assert.deepEqual(netGenes.slice(67), [0, 0, 0, 0, 0]);
});

test("the sliders show the values of a setup, or the engine's defaults", () => {
  assert.deepEqual(slidersOf(readPreset("default-rules")), DEFAULT_SLIDER_VALUES);
  assert.deepEqual(slidersOf(readPreset("default-network")), DEFAULT_SLIDER_VALUES);
  assert.deepEqual(slidersOf(readPreset("trail-harvesters")), { speed: 0.55, outside: 0.75, brood: 0.55 });

  const precise = JSON.parse(readPreset("trail-harvesters"));
  precise.genes[0] = 0.6123;
  assert.equal(slidersOf(JSON.stringify(precise)).speed, 0.6123);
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
    const edited = applySliderChange(arena, raw, "speed", 0.9);
    assert.equal(edited.ok, false);
    assert.equal(edited.text, raw);
  }
});

test("moving sliders edits only the changed field, preserves key order, padded names, and empty settings", () => {
  // Custom key order, padded name, and empty settings object stay intact when moving Speed.
  const customOrder = JSON.stringify(
    { notes: "keep order", brain: 0, author: "  ada  ", name: "  fast pair  ", settings: {}, format: 1 },
    null,
    2,
  );
  const movedSpeed = applySliderChange(arena, customOrder, "speed", 0.82);
  assert.equal(movedSpeed.ok, true);
  const parsed = JSON.parse(movedSpeed.text);
  assert.deepEqual(Object.keys(parsed), ["notes", "brain", "author", "name", "settings", "format", "genes"]);
  assert.equal(parsed.name, "  fast pair  ");
  assert.equal(parsed.author, "  ada  ");
  assert.deepEqual(parsed.settings, {});
  assert.equal(parsed.genes[0], 0.82);
  assert.equal(movedSpeed.text, JSON.stringify(parsed, null, 2));

  // Moving outside/brood on a setup without genes keeps genes absent; moving speed writes all 72.
  const baseRules = readPreset("default-rules");
  const step1 = applySliderChange(arena, baseRules, "outside", 0.85);
  assert.equal(step1.ok, true);
  assert.equal(step1.addedGenes, false);
  assert.equal(step1.entry.genes, undefined);
  assert.deepEqual(step1.entry.settings, { 5: 0.85 });

  const step2 = applySliderChange(arena, step1.text, "brood", 0.72);
  assert.equal(step2.ok, true);
  assert.equal(step2.entry.genes, undefined);
  assert.deepEqual(step2.entry.settings, { 5: 0.85, 7: 0.72 });

  const step3 = applySliderChange(arena, step2.text, "speed", 0.92);
  assert.equal(step3.ok, true);
  assert.equal(step3.addedGenes, true);
  assert.equal(applySliderChange(arena, step3.text, "speed", 0.5).addedGenes, false);
  assert.equal(step3.entry.genes.length, 72);
  assert.equal(step3.entry.genes[0], 0.92);
  assert.deepEqual(step3.entry.genes.slice(8), new Array(64).fill(0));
  assert.equal(arena.checkEntry(step3.text).ok, true);

  // Moving speed on default-network (brain 1, no genes) keeps default network weights.
  const netMove = applySliderChange(arena, readPreset("default-network"), "speed", 0.88);
  assert.equal(netMove.ok, true);
  assert.equal(netMove.entry.brain, 1);
  assert.equal(netMove.entry.genes.length, 72);
  assert.equal(netMove.entry.genes[0], 0.88);
  assert.deepEqual(netMove.entry.genes.slice(8, 67), Array.from(DEFAULT_NETWORK_WEIGHTS));
  assert.equal(arena.checkEntry(netMove.text).ok, true);

  // Rich entry keeps genes[1..71], settings["6"], and notes.
  const richRaw = readPreset("trail-harvesters");
  const richBefore = arena.checkEntry(richRaw).entry;
  const richAfter = applySliderChange(arena, richRaw, "speed", 0.95);
  assert.equal(richAfter.ok, true);
  assert.equal(richAfter.entry.genes[0], 0.95);
  assert.deepEqual(richAfter.entry.genes.slice(1), richBefore.genes.slice(1));
  assert.equal(richAfter.entry.settings["6"], 1.5);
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

test("page removes unbuilt brain modes and wires accessible Arena labels, status regions, and notes", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");

  for (const forbidden of ["one-brain", "build-brain", "One Brain", "Build a Brain", "no cost yet"]) {
    assert.equal(html.includes(forbidden), false, `index.html should not contain ${forbidden}`);
    assert.equal(app.includes(forbidden), false, `app.js should not contain ${forbidden}`);
  }
  // Every way into the page leads to something: the Living Colony, the Arena and the Glossary are there, and a
  // mode that is not built (Break the Colony, while the page still shows it) says so on its button.
  const modes = [...html.matchAll(/<button[^>]*data-mode="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g)];
  for (const id of ["living", "arena", "glossary"]) assert.ok(modes.some(([, mode]) => mode === id), `no ${id} button`);
  for (const [, mode, inner] of modes) {
    if (!["living", "arena", "glossary"].includes(mode)) assert.match(inner, /planned/i, `${mode} does not say it is planned`);
  }
  // The advice about the sliders says where it comes from.
  assert.match(html, /40 test matches/);
  assert.match(html, /higher is better/i);
  // The word "genes" appears only after Ant walking speed has written them.
  assert.equal(html.includes("&ldquo;genes&rdquo;"), false);
  assert.match(html, /<p id="arena-genes-note"[^>]*><\/p>/);
  assert.match(GENES_ADDED_MSG, /delete that whole list/);
  assert.equal(SLIDERS_INVALID_MSG, "Fix the setup to use the sliders");

  for (const [side, label] of [["a", "Colony A"], ["b", "Colony B"]]) {
    assert.equal(html.includes(`for="arena-json-${side}">${label} setup (JSON)</label>`), true);
    assert.equal(html.includes(`id="arena-sliders-${side}" aria-describedby="arena-sliders-status-${side}"`), true);
    assert.equal(html.includes(`id="arena-sliders-status-${side}" class="status-line arena-sliders-status" role="status" aria-live="polite"`), true);
    assert.equal(html.includes(`id="arena-hint-${side}-brood">(no change above 0.50)</span>`), true);
    assert.equal(html.includes(`id="arena-slider-${side}-brood" aria-describedby="arena-hint-${side}-brood"`), true);
    for (const key of ["speed", "outside", "brood"]) {
      const id = `arena-slider-${side}-${key}`;
      assert.equal(html.includes(`id="${id}"`), true, `missing input #${id}`);
      assert.equal(html.includes(`for="${id}"`), true, `missing label for #${id}`);
    }
  }
});
