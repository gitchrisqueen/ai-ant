// A strategy with rules on the page: the answer, the rule line, the link and the four rounds. Needs build/ant.wasm.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as arena from "../arena/index.js";
import * as setup from "../arena/setup.js";
import { loadArenaEngine } from "../arena/loader.mjs";
import { WORLDS } from "./arena-worlds.js";
import { mountAiSetup } from "./ai-setup.js";
import { createRound } from "./arena-rounds.js";
import { SLIDERS_RULES_MSG, mountArenaViewer } from "./arena-view.js";
import { createWatch, decodeLink, encodeLink, readResults, ruleTexts } from "./arena-match.js";

const file = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const example = file("../arena/scoring/examples/hide-from-danger.json");
const HIDE = arena.checkEntry(example).entry;
const PLAIN = arena.checkEntry(file("../arena/entries/default-rules.json")).entry;
const { module } = await loadArenaEngine();
const SPEC = { seed: 733002, ticks: 600, maxAnts: 5000, startingAdults: null, worldSettings: {} };
const convert = (text) => setup.convertAnswer(text, arena.checkEntry);
const answer = (changes) => JSON.stringify({ ...JSON.parse(example), ...changes });

test("an answer with rules is taken, also with words and code marks around it", () => {
  const out = convert(`Here you are:\n\`\`\`json\n${example}\n\`\`\``);
  assert.deepEqual(out.errors, []);
  assert.equal(out.entry.format, 2);
  assert.equal(out.entry.author, "ai-assistant");
  assert.deepEqual(out.defaulted, []);
  const numbers = ["speed 0.35", "scent 0.1", "sense_distance 0.2", "outside 0.55", "rules 2"];
  assert.deepEqual(setup.numbersOf(out.entry), numbers);
  assert.deepEqual(convert(answer({ body: { speed: 1 } })).defaulted, ["scent", "sense_distance"]);
});

test("a wrong answer gets one sentence that says what to change, and nothing of its own words", () => {
  const rule = { if: ["losses > 2"], do: { outside: 0.1 } };
  const cases = [
    [{ format: "2" }, /Set "format" to the number 2\./],
    [{ evil: 1 }, /Remove the unknown field "evil"/],
    [{ name: "" }, /Write "name" as 1 to 64 plain characters/],
    [{ name: "a\u2028b" }, /"name"/],
    [{ body: { speed: 2 } }, /body "speed" to a number from 0 to 1\./],
    [{ body: { wings: 1 } }, /only "speed", "scent" and "sense_distance"/],
    [{ start: {} }, /Write "start" as/],
    [{ nest: Array(5).fill(rule) }, /at most 4 rules/],
    [{ nest: [{ ...rule, then: 1 }] }, /In rule 1, use only "if", "do", "for" and "why"/],
    [{ nest: [rule, { ...rule, if: [] }] }, /Give rule 2 one or two conditions/],
    [{ nest: [{ ...rule, if: ["hunger > 1"] }] }, /In rule 1, write each condition like "store_per_ant < 0\.5"/],
    [{ nest: [{ ...rule, do: { inside: 1 } }] }, /In rule 1, write "do" as/],
    [{ nest: [{ ...rule, for: 61 }] }, /In rule 1, set "for" to a number of seconds from 0 to 60\./],
    [{ nest: [{ ...rule, why: "x".repeat(201) }] }, /In rule 1, make "why" at most 200 characters\./],
    [{ why: "x".repeat(501) }, /Make "why" at most 500 characters\./],
  ];
  for (const [changes, expected] of cases) {
    const out = convert(answer(changes));
    assert.equal(out.ok, false, String(expected));
    assert.equal(out.errors.length, 1);
    assert.match(out.errors[0], expected);
  }
  assert.ok(!convert(answer({ ["<img onerror=alert(1)>"]: 1 })).errors[0].includes("<img"));
});

test("the copy button gives the text of the page, and an answer of format 1 still works", async () => {
  const nodes = new Map();
  const node = () => {
    const listeners = {};
    const element = {
      value: "", textContent: "", dataset: {}, scrollTop: 0, focus() {}, select() {}, append() {}, remove() {},
      addEventListener: (type, run) => (listeners[type] = run),
      fire: (type) => listeners[type]?.(),
    };
    return element;
  };
  const get = (id) => nodes.get(id) ?? nodes.set(id, node()).get(id);
  globalThis.document = { getElementById: get, createElement: node };
  let copied = "";
  const clipboard = { writeText: async (text) => (copied = text) };
  Object.defineProperty(globalThis, "navigator", { value: { clipboard }, configurable: true });
  const used = [];
  mountAiSetup({ setup, checkEntry: arena.checkEntry, strategyText: "THE TEXT", useEntry: (_, e) => used.push(e) });
  await get("arena-ai-copy-a").fire("click");
  assert.equal(copied, "THE TEXT");
  get("arena-ai-answer-a").value = example;
  get("arena-ai-use-a").fire("click");
  assert.match(get("arena-ai-out-a").textContent, /The AI’s reason: The same colony/);
  get("arena-ai-answer-a").value = '{ "name": "old-way", "body": { "speed": 0.5 } }';
  get("arena-ai-use-a").fire("click");
  assert.deepEqual(used.map((e) => e.format), [2, 1]);
});

test("each rule has plain words, made from the senses and never from the answer", () => {
  assert.deepEqual(ruleTexts(HIDE), [
    "No rule is on",
    "Rule 1 is on: many ants die young and much food is stored",
    "Rule 2 is on: too many larvae wait",
  ]);
  const other = { if: ["hungry_larvae < 0.1", "store_per_ant < 1"], do: { outside: 1 }, why: "<b>" };
  const more = { if: ["income_per_ant > 1", "losses < 1"], do: { outside: 1 } };
  const less = { if: ["income_per_ant < 1"], do: { outside: 1 } };
  assert.deepEqual(ruleTexts({ ...HIDE, nest: [other, more, less] }).slice(1), [
    "Rule 1 is on: few larvae wait and little food is stored",
    "Rule 2 is on: much food comes in and few ants die young",
    "Rule 3 is on: little food comes in",
  ]);
});

test("a watched match says which rule is on for each colony", () => {
  const seen = [];
  const watch = createWatch(arena, module, HIDE, PLAIN, SPEC, (step) => seen.push(step.ruleOn));
  watch.world.step(1);
  assert.equal(seen.at(-1)[1], undefined);
  assert.ok([null, 0, 1].includes(seen.at(-1)[0]));
  watch.cancel();
});

test("a match link carries its rules number, and replays to the same hash", () => {
  const rules = (link) => JSON.parse(Buffer.from(link.slice("#match=".length), "base64url")).rules;
  const link = encodeLink(HIDE, PLAIN, SPEC);
  assert.equal(rules(link), 2);
  assert.equal(rules(encodeLink(PLAIN, PLAIN, SPEC)), 1);
  const read = decodeLink(arena, link);
  assert.deepEqual(read.spec, SPEC);
  assert.ok(!JSON.stringify(read.a).includes('"why"'), "the answer's reasons are left out of a link");
  assert.equal(arena.playMatch(module, read.a, read.b, read.spec).ant_hash,
    arena.playMatch(module, HIDE, PLAIN, SPEC).ant_hash);
});

test("a link whose rules number does not fit its setups is refused; a link without one is rules 1", () => {
  const link = (data) => `#match=${Buffer.from(JSON.stringify({ ...SPEC, ...data })).toString("base64url")}`;
  assert.equal(decodeLink(arena, link({ a: PLAIN, b: PLAIN })).error, undefined);
  for (const bad of [{ a: HIDE, b: PLAIN }, { a: HIDE, b: PLAIN, rules: 1 }, { a: PLAIN, b: PLAIN, rules: 2 },
    { a: PLAIN, b: PLAIN, rules: "1" }]) {
    assert.match(decodeLink(arena, link(bad)).error, /rules number/);
  }
});

test("a results file with strategies replays under its rules number", () => {
  const other = arena.checkEntry(file("../arena/entries/fast-scouts.json")).entry;
  const results = arena.runTournament(module, [HIDE, PLAIN, other],
    { seeds: [5], ticks: 300, bootstrapSamples: 100, moduleSha256: module.sha256 });
  const { rows, error } = readResults(arena, JSON.stringify(results));
  assert.equal(error, undefined);
  for (const row of rows) {
    assert.equal(arena.playMatch(module, row.a, row.b, row.spec).ant_hash, row.recorded.hash);
  }
  results.matchSettings.rules = 1;
  assert.match(readResults(arena, JSON.stringify(results)).error, /rules number/);
});

test("four rounds with a strategy are all rules 2: the empty side stays empty and the hash is the pass test's", () => {
  const world = WORLDS[0];
  const spec = { seed: 733003, world, rules: 2 };
  const play = (pair) => {
    const round = createRound(arena, module, pair, spec);
    assert.equal(round.spec.rules, 2);
    while (!round.step(900).done);
    return round.result();
  };
  const solo = play([HIDE, null]);
  assert.deepEqual([solo.sides[1].ants, solo.sides[1].brood, solo.sides[1].food], [0, 0, 0]);
  assert.ok(solo.sides[0].food > 0);
  // The default colony alone, the reference of the scores, is played under the same rules
  const reference = play([PLAIN, null]);
  assert.ok(reference.sides[0].ants > 0);
  const own = createRound(arena, module, [HIDE, null], { seed: spec.seed, world });
  assert.equal(own.spec.rules, 2, "a round with a strategy is rules 2 without being told");
  own.cancel();
});

test("the match screen shows the rule that is on, in a line that is not read aloud; the sliders are off", async () => {
  const nodes = new Map();
  const element = () => {
    const node = {
      textContent: "", value: "", hidden: false, disabled: false, className: "", dataset: {}, children: [],
      classList: { add() {}, remove() {}, toggle() {} },
      addEventListener() {},
      replaceChildren: (...kids) => (node.children = kids),
      append() {}, focus() {}, select() {},
    };
    return node;
  };
  const byId = (id) => nodes.get(id) ?? nodes.set(id, element()).get(id);
  let world = null;
  // Its second rule is always true and its first never, so the line has to change after the first step
  const never = { if: ["store_per_ant > 9999"], do: { outside: 0 } };
  const always = { if: ["store_per_ant < 9999"], do: { outside: 0.4 } };
  const mineEntry = arena.checkEntry({ ...HIDE, nest: [never, always] }).entry;
  const fakes = {
    document: { getElementById: byId, createElement: element, createTextNode: element, querySelectorAll: () => [] },
    window: { addEventListener() {}, scrollTo() {} },
    location: { hash: encodeLink(mineEntry, PLAIN, SPEC), href: "http://test/", pathname: "/", search: "" },
    history: { replaceState() {} },
  };
  for (const [name, value] of Object.entries(fakes)) Object.defineProperty(globalThis, name, { value, configurable: true });
  const viewer = mountArenaViewer({
    engine: module, moduleBytes: new Uint8Array([1]), isStandin: false, loadArena: async () => arena,
    readSetup: () => null, showMatch: (shown) => (world = shown), hideMatch() {}, openArena() {}, finish() {},
  });
  await new Promise((resolve) => setImmediate(resolve));
  const [mine, theirs] = [byId("watch-rule-0"), byId("watch-rule-1")];
  assert.deepEqual(mine.children.map((line) => line.textContent), ruleTexts(mineEntry));
  assert.deepEqual([mine.hidden, theirs.hidden, theirs.children.length], [false, true, 0]);
  const on = () => mine.children.filter((line) => line.className === "is-on").map((line) => line.textContent);
  assert.deepEqual(on(), ["No rule is on"], "before the first step");
  await new Promise((resolve) => setTimeout(resolve, 200));
  world.step(600);
  assert.deepEqual(on(), ["Rule 2 is on: little food is stored"]);
  viewer.syncSliders("a", HIDE);
  assert.equal(byId("arena-slider-a-speed").disabled, true);
  assert.equal(byId("arena-sliders-status-a").textContent, SLIDERS_RULES_MSG);
  viewer.syncSliders("a", PLAIN);
  assert.equal(byId("arena-slider-a-speed").disabled, false);
  viewer.endMatch();
});

test("the page has a rule line for each colony, outside every live region", () => {
  const page = file("./index.html");
  for (const side of [0, 1]) {
    const at = page.indexOf(`id="watch-rule-${side}"`);
    assert.ok(at > 0);
    const before = page.slice(page.indexOf('id="watch-bar"'), at);
    assert.ok(!/aria-live|role="status"/.test(before), "no live region holds it");
  }
});
