// The settings guide (issue 76): complete, true to the engine, the same everywhere, and in plain words.
// Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import * as arena from "../arena/index.js";
import { rulesText } from "../arena/setup.js";
import { FILES, guideJson, guideMarkdown } from "../arena/settings-doc.mjs";
import { measureRun, plan, RUN } from "../arena/measure-settings.mjs";
import { loadEngine } from "../scenarios/host.mjs";
import { decodeLink, encodeLink } from "./arena-match.js";
import { decodeColonyLink, encodeColonyLink, parseSeed, readRecording, startKeys } from "./recording.js";
import { renderGlossary, GLOSSARY } from "./glossary.js";
import { GUIDE, HOW_MEASURED, effectLines, factLine, pageLines, paired, wipeNote } from "./settings-guide.js";
import { MEASURED } from "./settings-measured.js";
import { SETTINGS, TRY_FIRST } from "./settings.mjs";

const bytes = readFileSync(process.env.AI_ANT_WASM || new URL("../build/ant.wasm", import.meta.url));
const engine = await loadEngine(bytes);
const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");

const world = (options = {}) =>
  engine.create({ seed: 7, width: 640, height: 400, maxAnts: 20000, colonies: 2, brain0: 0, brain1: 0, ...options });
const by = (id) => SETTINGS.find((s) => s.id === id);
/** Switch on what a setting rests on, in the order the engine needs. */
function prepare(w, s) {
  const chain = [];
  for (let id = s.needs; id; id = by(id).needs) chain.unshift(by(id).key);
  for (const key of chain) assert.ok(w.set(0, key, 1), `key ${key}`);
  return w;
}
const sorted = (list) => [...list].sort((a, b) => a - b);
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const plain = { format: 1, name: "a", author: "test", brain: 0 };
const spec = { seed: 1, ticks: 900, maxAnts: 5000, startingAdults: 100, worldSettings: {} };
const link = (changes) => decodeLink(arena, encodeLink(plain, plain, { ...spec, ...changes }));
const same = (name, found, listed) => assert.deepEqual(sorted(found), sorted(listed), `${name}: engine and guide differ`);

// ---- 1. Complete -----------------------------------------------------------------------------------------------

test("every key in the engine's source has an entry, and every entry names a key that is there", () => {
  const source = readFileSync(new URL("../core/main.blood", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
  assert.match(source, /pub fn ant_set\([^]*?apply_set\(mut w, colony, key, value\)/, "ant_set no longer hands the key to apply_set");
  const body = source.match(/\bfn apply_set\([^)]*\)[^{]*\{([^]*?)\n\}/)[1];
  const matched = [...body.matchAll(/\bkey\s*==\s*(\d+)u32/g)].map((m) => Number(m[1]));
  // Any other use of `key` could accept a key that this test does not see.
  assert.equal(body.match(/\bkey\b/g).length, matched.length, "apply_set reads `key` in a new way: teach this test");
  assert.ok(matched.length >= 11);
  same("keys", [...new Set(matched)], SETTINGS.filter((s) => s.key !== undefined).map((s) => s.key));
});

test("every gene, brain and tool has an entry, and no entry names one that does not exist", () => {
  const w = world();
  assert.ok(w.setFounder(0, new Float32Array(72).fill(1)));
  const queen = new Float32Array(216);
  w.readQueen(0, queen);
  w.free();
  const listed = SETTINGS.flatMap((s) =>
    s.gene !== undefined ? [s.gene] : s.genes ? upTo(s.genes[1] - s.genes[0] + 1).map((i) => s.genes[0] + i) : []);
  same("genes", upTo(72).filter((i) => queen[i] !== 0), listed);

  const brains = upTo(64).filter((brain0) => {
    const made = world({ brain0 });
    made?.free();
    return Boolean(made);
  });
  same("brains", brains, SETTINGS.filter((s) => s.brain !== undefined).map((s) => s.brain));

  const tools = upTo(256).filter((kind) => {
    const made = world();
    const accepted = made.input(kind, 300, 200, 20);
    made.free();
    return accepted;
  });
  same("tools", tools, SETTINGS.filter((s) => s.input !== undefined).map((s) => s.input));
});

test("every value a link can carry has an entry, and no entry names another", () => {
  const read = link({});
  assert.ok(!read.error, read.error);
  const carried = [...Object.keys(read.spec), "a", "b", ...arena.ALLOWED_ENTRY_KEYS];
  assert.deepEqual(SETTINGS.flatMap((s) => s.link ?? []).sort(), carried.sort());
  for (const key of [...arena.ALLOWED_ENTRY_SETTING_KEYS, ...arena.ALLOWED_WORLD_SETTING_KEYS]) {
    assert.ok(SETTINGS.some((s) => s.key === Number(key)), `key ${key}`);
  }
});

test("every value a colony link can carry has an entry", () => {
  const start = { seed: 1, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys: startKeys() };
  const address = encodeColonyLink({ format: 1, start, commands: [], endTick: 0, hash: "1", build: "abc" });
  const read = decodeColonyLink(address, { width: 1024, height: 640 });
  assert.ok(!read.error, read.error);
  const carried = Object.keys(read.saved).filter((name) => name !== "strategists");
  assert.deepEqual(SETTINGS.flatMap((s) => s.colonyLink ?? []).sort(), [...carried, "build"].sort());
});

test("every choice and switch of the page has an entry, and no entry names one that is not there", () => {
  const found = (pattern) => [...html.matchAll(pattern)].map((m) => m[1]);
  // The list of recorded matches picks a match to watch. It changes nothing.
  const selects = found(/<select[^>]*\sid="([^"]+)"/g).filter((id) => id !== "arena-rows");
  const tools = found(/data-tool="([^"]+)"/g).filter((tool) => tool !== "inspect" && tool !== "pan");
  const offered = [...selects, ...tools, ...found(/data-speed="([^"]+)"/g), ...found(/data-strat-mode="([^"]+)"/g)];
  const claimed = new Set(SETTINGS.flatMap((s) => s.controls ?? []));
  for (const control of offered) assert.ok(claimed.has(control), `${control} has no entry`);
  const nest = readFileSync(new URL("./nest.js", import.meta.url), "utf8");
  for (const control of claimed) {
    const there = html.includes(`id="${control}"`) || offered.includes(control) || nest.includes(`"${control}"`);
    assert.ok(there, `${control} is not on the page`);
  }
});

test("a setting with no control on the page says how it is set", () => {
  for (const s of SETTINGS) {
    if (s.key === undefined && s.gene === undefined && !s.genes && s.input === undefined) continue;
    const control = s.controls || html.includes(`id="slider-key-${s.key}"`);
    assert.equal(Boolean(s.set), !control, `${s.id}: ${control ? "has a control" : "needs a line on how to set it"}`);
  }
});

test("a setting that rests on another is off at the start, is refused without it and says so", () => {
  const resting = SETTINGS.filter((s) => s.needs);
  const pairs = resting.map((s) => `${s.id} on ${s.needs}`);
  for (const pair of ["walking on digging", "food-places on walking"]) assert.ok(pairs.includes(pair), pair);
  for (const s of resting) {
    assert.equal(s.start, 0);
    const w = world();
    assert.equal(w.set(0, s.key, 1), false, `${s.id} without ${s.needs}`);
    w.free();
    const e = GUIDE.find((entry) => entry.id === s.id);
    assert.ok(e.needs.includes(by(s.needs).name), e.needs);
    assert.equal(e.when, "Only before the first step");
  }
  assert.match(GUIDE.find((e) => e.id === "food-places").needs, /Digging, then Walking in and out/);
});

test("ids and glossary entries match, and the five to try first exist", () => {
  assert.equal(new Set(SETTINGS.map((s) => s.id)).size, SETTINGS.length);
  const terms = new Set(GLOSSARY.flatMap((g) => g.terms.map((t) => t.id)));
  for (const s of SETTINGS) assert.ok(terms.has(s.term), `${s.id} has no glossary entry`);
  assert.equal(TRY_FIRST.length, 5);
  for (const id of TRY_FIRST) assert.ok(by(id), id);
});

// ---- 2. Ranges -------------------------------------------------------------------------------------------------

const hashAfter = (key, value) => {
  const w = world();
  assert.ok(w.set(0, key, value), `key ${key} = ${value}`);
  w.step(900);
  const hash = w.hash();
  w.free();
  return hash;
};

test("each engine key takes its range ends, and one step outside does what the guide says", () => {
  for (const s of SETTINGS.filter((entry) => entry.key !== undefined)) {
    const [low, high] = s.range;
    const takes = (value) => {
      const w = prepare(world(), s);
      const accepted = w.set(0, s.key, value);
      w.free();
      return accepted;
    };
    for (const value of s.choices ?? [low, high]) assert.ok(takes(value), `${s.id} = ${value}`);
    for (const [end, outside] of [[low, low - s.step], [high, high + s.step]]) {
      if (s.outside === "cut") {
        assert.equal(hashAfter(s.key, outside), hashAfter(s.key, end), `${s.id}: ${outside} is not cut to ${end}`);
      } else {
        assert.equal(takes(outside), false, `${s.id}: ${outside} is not refused`);
      }
    }
    const w = prepare(world(), s);
    w.step(1);
    assert.equal(w.set(0, s.key, s.start), s.when === "At any time", `${s.id}: when it can change`);
    w.free();
  }
});

test("links and setup files refuse a setting outside its range", () => {
  for (const s of SETTINGS.filter((entry) => entry.outside === "cut" && entry.key !== undefined)) {
    const [low, high] = s.range;
    const ok = (value) =>
      arena.ALLOWED_ENTRY_SETTING_KEYS.includes(String(s.key))
        ? arena.checkEntry({ ...plain, settings: { [s.key]: value } }).ok
        : !link({ worldSettings: { [s.key]: value } }).error;
    assert.ok(ok(low) && ok(high), s.id);
    assert.ok(!ok(low - s.step) && !ok(high + s.step), s.id);
  }
});

test("each trait takes its range ends, and a value one step outside is cut", () => {
  for (const s of SETTINGS.filter((entry) => entry.kind === "trait")) {
    const [first, last] = s.genes ?? [s.gene, s.gene];
    for (const [value, kept] of [[s.range[0], s.range[0]], [s.range[1], s.range[1]],
      [s.range[0] - s.step, s.range[0]], [s.range[1] + s.step, s.range[1]]]) {
      const genes = new Float32Array(72);
      for (let i = first; i <= last; i++) genes[i] = value;
      const w = world();
      assert.ok(w.setFounder(0, genes));
      const queen = new Float32Array(216);
      w.readQueen(0, queen);
      for (let i = first; i <= last; i++) assert.equal(queen[i], Math.fround(kept), `${s.id} = ${value}`);
      w.step(1);
      assert.equal(w.setFounder(0, genes), false, `${s.id}: only before the first step`);
      w.free();
    }
  }
});

test("each tool takes and refuses the sizes the guide says", () => {
  // The middle of a large field, so that the widest wall covers no nest.
  const large = { width: 1024, height: 640 };
  const sizeOf = (kind, value) => {
    const w = world(large);
    const things = new Float32Array(5 * 256);
    const before = w.readThings(things);
    assert.ok(w.input(kind, 512, 320, value), `tool ${kind} = ${value}`);
    w.readThings(things);
    w.free();
    return things[before * 5 + 3];
  };
  const refused = (kind, value) => {
    const w = world(large);
    const accepted = w.input(kind, 512, 320, value);
    w.free();
    return !accepted;
  };
  const food = by("food-tool");
  assert.equal(sizeOf(food.input, food.range[0]), food.range[0]);
  assert.equal(sizeOf(food.input, food.range[1]), food.range[1]);
  assert.ok(refused(food.input, food.range[0] - food.step));
  assert.equal(sizeOf(food.input, food.range[1] + food.step), food.range[1]);
  const wall = by("wall-tool");
  for (const [value, kept] of [[4, 4], [200, 200], [3, 4], [201, 200]]) assert.equal(sizeOf(wall.input, value), kept);
  assert.deepEqual(wall.range, [4, 200]);
  assert.ok(refused(wall.input, 0) && refused(wall.input, -1));
  for (const s of SETTINGS.filter((entry) => entry.above !== undefined)) {
    assert.ok(refused(s.input, s.above) && !refused(s.input, 0.001) && !refused(s.input, 1e6), s.id);
  }
});

test("the field takes as many walls and food heaps as the guide says, each kind on its own", () => {
  const large = { width: 1024, height: 640 };
  for (const [id, kind, size] of [["wall-tool", 2, 4], ["food-tool", 1, 1]]) {
    const limit = Number(by(id).means.match(/at most (\d+)/)[1]);
    const w = world(large);
    let placed = 0;
    // The top rows of the field are clear of both nests.
    for (let i = 0; i < 2 * limit && w.input(by(id).input, 8 + (i % 100) * 10, 8 + Math.floor(i / 100) * 10, size); i++) placed++;
    const things = new Float32Array(5 * 600);
    const count = w.readThings(things);
    const held = upTo(count).filter((i) => things[i * 5] === kind && things[i * 5 + 4] !== -2).length;
    w.free();
    assert.ok(placed > 0 && placed <= limit, `${id}: placed ${placed}`);
    assert.equal(held, limit, id);
  }
});

test("the starting values and link values take and refuse what the guide says", () => {
  const [seedLow, seedHigh] = by("seed").range;
  assert.deepEqual([seedLow, seedHigh, seedLow - 1, seedHigh + 1].map((n) => parseSeed(n) !== null), [true, true, false, false]);
  // Seed 0 cannot be typed or recorded, but a match link takes it.
  assert.equal(link({ seed: 0 }).error, undefined);
  assert.equal(link({ seed: 0 }).spec.seed, 0);
  const keys = Object.fromEntries(SETTINGS.filter((s) => s.key <= 9).map((s) => [s.key, s.start]));
  const start = { seed: 0, colonies: 1, brain0: 0, brain1: 0, adults: 100, keys };
  const recording = JSON.stringify({ format: 1, start, commands: [], endTick: 0, hash: "1" });
  assert.match(readRecording(recording, { width: 1024, height: 640 }).error, /seed/);
  const [one, two] = by("colonies").range;
  for (const [colonies, made] of [[one, true], [two, true], [one - 1, false], [two + 1, false]]) {
    const w = world({ colonies });
    assert.equal(Boolean(w), made, `${colonies} colonies`);
    w?.free();
  }
  for (const [id, field] of [["match-length", "ticks"], ["ant-limit", "maxAnts"], ["start-ants", "startingAdults"]]) {
    const [low, high] = by(id).range;
    for (const [value, ok] of [[low, true], [high, true], [low - 1, false], [high + 1, false]]) {
      assert.equal(!link({ [field]: value }).error, ok, `${field} = ${value}`);
    }
  }
});

test("the sliders of the page have the ranges and start values of the guide", () => {
  const slider = (id) => {
    const tag = html.match(new RegExp(`<input type="range" id="${id}"[^>]*>`))[0];
    return ["min", "max", "value"].map((name) => Number(tag.match(new RegExp(` ${name}="([^"]+)"`))[1]));
  };
  for (const s of SETTINGS.filter((entry) => entry.key >= 1 && entry.key <= 7)) {
    assert.deepEqual(slider(`slider-key-${s.key}`), [...s.range, s.start], s.id);
  }
  assert.deepEqual(slider("slider-brush"), [...by("brush").range, by("brush").start]);
});

test("every slider and number box of the page links to its entry", () => {
  const inputs = [...html.matchAll(/<input type="(?:range|number)" id="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(inputs.length >= 16);
  for (const id of inputs) {
    const before = html.slice(0, html.indexOf(`id="${id}"`));
    const row = before.slice(Math.max(before.lastIndexOf('class="slider-row'), before.lastIndexOf('class="seed-control')));
    assert.match(row, /data-term="/, `${id} has no link`);
  }
});

// ---- 3. The same text everywhere -------------------------------------------------------------------------------

test("docs/settings.md and web/settings.json are up to date (node arena/settings-doc.mjs)", () => {
  for (const [file, make] of FILES) assert.equal(readFileSync(file, "utf8"), make(), file.pathname);
});

test("the page, docs/settings.md and settings.json give the same text for every entry", () => {
  const element = (tag) => ({ tag, textContent: "", children: [], append(...more) { this.children.push(...more); } });
  const root = { ...element("div"), ownerDocument: { createElement: element } };
  renderGlossary(root);
  const all = (node) => [node, ...node.children.flatMap(all)];
  const json = JSON.parse(guideJson()).settings;
  const doc = guideMarkdown();
  for (const [i, e] of GUIDE.entries()) {
    const shown = all(root).find((node) => node.id === `term-${e.term}`);
    const texts = all(shown).map((node) => node.textContent).filter(Boolean);
    const lines = effectLines(e);
    assert.deepEqual(texts.slice(0, 2), [e.name, e.means], e.id);
    for (const [name, text] of lines) {
      assert.equal(texts[texts.indexOf(name) + 1], text, `${e.id} on the page: ${name}`);
      assert.ok(doc.includes(`- **${name}:** ${text}`), `${e.id} in the document: ${name}`);
    }
    assert.ok(doc.includes(`### ${e.name}\n\n${e.means}\n`), e.id);
    assert.ok(doc.includes(`- **Applies to:** ${e.appliesTo}. ${e.when}.`), e.id);
    if (e.outside) assert.ok(doc.includes(`- **Outside the range:** ${e.outside}\n`), e.id);
    if (e.rangeText) assert.ok(doc.includes(`- **Range:** ${e.rangeText}\n`), e.id);
    assert.deepEqual(json[i], JSON.parse(JSON.stringify(e)), e.id);
  }
});

test("how it was measured is said once at the top of the page, and the same in both files", () => {
  const element = (tag) => ({ tag, textContent: "", children: [], append(...more) { this.children.push(...more); } });
  const root = { ...element("div"), ownerDocument: { createElement: element } };
  renderGlossary(root);
  const all = (node) => [node, ...node.children.flatMap(all)];
  assert.equal(all(root).filter((node) => node.textContent === HOW_MEASURED).length, 1);
  assert.equal(root.children[0].children[1].textContent, HOW_MEASURED);
  assert.equal(JSON.parse(guideJson()).howMeasured, HOW_MEASURED);
  assert.ok(guideMarkdown().includes(HOW_MEASURED));
});

test("a trait starts around its number, because founders vary, and the measured founders do not", () => {
  for (const e of GUIDE.filter((entry) => entry.engine?.startsWith("gene ") && !by(entry.id).exact)) assert.match(e.rangeText, /Starts around/, e.id);
  const speeds = [0, 1].map((colony) => {
    const w = world();
    const queen = new Float32Array(216);
    w.readQueen(colony, queen);
    w.free();
    return queen[0];
  });
  assert.notEqual(speeds[0], speeds[1]);
});

test("the AI setup rules and the Arena sliders give the start values of the guide", () => {
  assert.ok(rulesText().includes(`Each colony starts with ${by("start-ants").start} adult ants`));
  for (const s of SETTINGS.filter((entry) => entry.ai)) {
    assert.ok(rulesText().includes(`- ${s.ai.name}: ${s.range[0]} to ${s.range[1]}, default ${s.start}. ${s.ai.text}`), s.id);
  }
  for (const [name, id] of [["speed", "speed-gene"], ["outside", "outside"], ["brood", "brood-food"]]) {
    for (const side of ["a", "b"]) {
      const tag = html.match(new RegExp(`<input type="range" id="arena-slider-${side}-${name}"[^>]*>`))[0];
      const found = ["min", "max", "value"].map((a) => Number(tag.match(new RegExp(` ${a}="([^"]+)"`))[1]));
      assert.deepEqual(found, [...by(id).range, by(id).start], `${side} ${name}`);
    }
  }
});

// ---- The measured numbers --------------------------------------------------------------------------------------

test("the numbers cover every planned run, and one of them comes out the same again", () => {
  assert.deepEqual(MEASURED.seeds, [...RUN.seeds]);
  for (const row of plan()) {
    for (const [level, [value]] of Object.entries(row.levels)) {
      const data = MEASURED.settings[row.id][level];
      assert.equal(data.value, value, `${row.id} ${level}: measure again`);
      for (const name of ["ants", "food", "deaths"]) assert.equal(data[name].length, RUN.seeds.length);
    }
  }
  // Another engine build may give other numbers. The guide names the build it measured.
  if (createHash("sha256").update(bytes).digest("hex") === MEASURED.engine) {
    const [, config] = plan().find((row) => row.id === "temperature").levels.low;
    const { low } = MEASURED.settings.temperature;
    assert.deepEqual(measureRun(engine, config, 1), [low.ants[0], low.food[0], low.deaths[0]]);
  }
});

test("a difference counts only when it is larger than the spread of the paired differences", () => {
  assert.equal(paired([1, 2, 3, 4], [1, 2, 3, 4]).clear, false);
  // Average 2, spread 2.3: twice the standard error would count it, this rule does not.
  assert.equal(paired([0, 0, 0, 0], [4, 4, 0, 0]).clear, false);
  assert.equal(paired([10, 10, 10, 10], [9, 11, 8, 13]).clear, false);
  assert.equal(paired([10, 10, 10, 10], [20, 21, 19, 22]).clear, true);
});

test("where no adults were left, the guide says so and praises nothing", () => {
  let found = 0;
  for (const e of GUIDE.filter((entry) => entry.measured)) {
    for (const [level, line] of [["low", e.down], ["high", e.up]]) {
      if (e.measured[level]?.ants.average !== 0) continue;
      found++;
      assert.equal(line, `At ${e.measured[level].value}: no adults were left.`, e.id);
      assert.ok(!e.costs.includes(`At ${e.measured[level].value}:`), `${e.id}: ${e.costs}`);
    }
  }
  assert.ok(found >= 3);
});

test("each fold of the page has its own name, and says range, start value and when it can change", () => {
  const element = (tag) => ({ tag, textContent: "", children: [], append(...more) { this.children.push(...more); } });
  const root = { ...element("div"), ownerDocument: { createElement: element } };
  renderGlossary(root);
  const all = (node) => [node, ...node.children.flatMap(all)];
  const names = all(root).filter((node) => node.className === "gloss-effects").map((node) => node.children[0].textContent);
  assert.equal(names.length, GUIDE.length);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.includes("What changing Speed does"));
  for (const e of GUIDE) {
    const shown = all(root).find((node) => node.id === `term-${e.term}`);
    const texts = all(shown).map((node) => node.textContent);
    for (const [name, text] of pageLines(e)) assert.equal(texts[texts.indexOf(name) + 1], text, `${e.id}: ${name}`);
    assert.ok(factLine(e).includes(`Change it: ${e.when.toLowerCase()}.`), e.id);
    if (e.rangeText) assert.ok(factLine(e).startsWith(e.rangeText), e.id);
  }
});

test("after a wipe the page promises a trail only if ants lay scent", () => {
  for (const strengths of [[0], [0, 1], [1, 0], [0, 0]]) assert.equal(wipeNote(...strengths), "", String(strengths));
  assert.match(wipeNote(1, 0.01), /lay it again/);
});

test("the five to try first each have a clear effect", () => {
  for (const id of TRY_FIRST) assert.equal(GUIDE.find((e) => e.id === id).lowAgainstHigh, "a clear difference", id);
});

// ---- 4. Plain words ---------------------------------------------------------------------------------------------

const texts = (e) => [e.name, e.means, e.rangeText, e.outside, e.howToSet, e.needs, e.appliesTo, e.when, e.howWeKnow, factLine(e), HOW_MEASURED,
  ...effectLines(e).map(([, text]) => text)].filter(Boolean).map((t) => t.replace(/https:\/\/\S+/g, ""));

test("no sentence of an entry has more than 20 words", () => {
  for (const e of GUIDE) {
    for (const sentence of texts(e).flatMap((t) => t.split(/(?<=[.?!])\s+/))) {
      assert.ok(sentence.split(/\s+/).filter(Boolean).length <= 20, `${e.id}: ${sentence}`);
    }
  }
});

test("no text of an entry says key, hash or engine", () => {
  for (const e of GUIDE) assert.doesNotMatch([...texts(e), e.watch].join(" "), /\b(keys?|hash|engine)\b/i, e.id);
});

// Words of this simulation. Each one needs a Glossary entry that says it, in its name or its text.
const OURS = {
  ant: "colony", ants: "ants", arena: "ticks", brain: "colony-brain", brains: "colony-brain", brood: "brood",
  caterpillar: "caterpillar", caterpillars: "caterpillar",
  colonies: "colonies", colony: "colony", daughter: "queen", egg: "brood", eggs: "brood", gene: "gene", genes: "gene",
  larvae: "brood", link: "link", links: "link", match: "match", mutation: "mutation", nest: "colony", nests: "colony",
  network: "network", neural: "network", queen: "queen", rules: "rules", scent: "scent", seed: "seed", setup: "entry",
  setups: "entry", drawing: "drawing", foreign: "foreign-scent", javascript: "gen", json: "entry", max: "weights",
  nurses: "nurses", rounds: "rounds", scripted: "strategist", spider: "spider", strategist: "strategist",
  w: "weights", worlds: "arena-world", tick: "tick", ticks: "ticks", trail: "scent", trails: "scent", trait: "genes",
};

// Everyday words. A new word goes here only if a reader needs no explanation for it.
const EVERYDAY = new Set(`
can could
exactly others ran setting tell
ate body choice dies drops drown falls grows itself measurement rain shower something spoil suffers take taking until
walks water yet
after beetle fills harmful harms harvests ill kinds large life live makes meal s shortens war
address against ai alone answer author away a’s be behave better between bites bodies bold bolder born cannot care
cares carried changed choices clock code colony’s colours comparison control costly dark data decide demonstration
describing detail device did door draws edge enough erasing famine feast feels fight fights fits five follows group
had here hunter ignores ignoring inherited into jump kill lies light load map may meadow mean meet model must need
needs neighbour neither normal open opening optional optionally order other picture place places play plays price
program raise reaction resting room routes screen searching senses set she short sides sign simulation sliders slow
smooth stand switches them then three towards try turned turns up web world’s
a about above accepts actions add adds adjusted adult adults again ages ahead alive all allowed along already
also always amount an and angle another any appear appearing appears are around as at average b back because
before below bend both box breed breeds bright brings brought brush but button by can carries carry chance
change changes chart chooses circle circles clear click closely cold comes coming compare compared compares
cost costs count counts crew cross cut cuts deaths died difference differences dig digging direction
disappears distance do does double drifts each eat eats effect else end ends energy engine entry erase every
everything fade fading far fast faster fed fewer field file files find first fit fixed follow following food
for founders four from full get gets give go goes gone grow growing half halves hand happens has hatches have
heap heaps heat high highest hold holds home hour how if in inputs inside inspected instructions is it its
keep keeps know laid larger largest lasts lay laying lays leave leaves left less lets limits little living
long longer look looking loops lose low lowest many matches means measured middle minus minute minutes more
most moving much multiplies name near nearest never new next no none not nothing number numbers of off often
on once one only or ordinary our out outputs outside over own page paired piece plus pointer pull put puts
raised random rate reach reaches read real recording recordings refuse refused refuses remove removes restarts
rests result round run runs same seconds see seeds sees sensing separate sets settings share sharply show
showed shows side simulated size slider slowly slows small smells so soon source species speed speeds spread
start started starting starts starve stay stays steers step still stop stops stored straight strength strong
strongly tab takes temperature ten test tested tests text than that the their there these they this time times
tired to together tools toward trade tries tunnels turn two typed under units use uses value variation vary
view walk walking wall walls wander warmer way weights well were what when where whether which while who whole
wide widely winner wipe with within without workers works world written you young your zoom
`.split(/\s+/));

test("no entry uses a word that the Glossary does not explain", () => {
  const terms = new Map(GLOSSARY.flatMap((g) => g.terms.map((t) => [t.id, `${t.label} ${t.text}`.toLowerCase()])));
  const used = new Set(GUIDE.flatMap((e) => texts(e).join(" ").toLowerCase().match(/[a-z]+(?:’[a-z]+)?/g)));
  for (const [word, id] of Object.entries(OURS)) {
    // A word that no entry uses, such as one of a setting still to come, needs no term.
    if (!used.has(word)) continue;
    assert.match(terms.get(id) ?? "", new RegExp(`\\b${word.replace(/s$/, "")}`), `the entry "${id}" does not say "${word}"`);
  }
  const unknown = new Set();
  for (const e of GUIDE) {
    for (const word of texts(e).join(" ").toLowerCase().match(/[a-z]+(?:’[a-z]+)?/g)) {
      if (!OURS[word] && !EVERYDAY.has(word)) unknown.add(word);
    }
  }
  assert.deepEqual([...unknown].sort(), []);
});
