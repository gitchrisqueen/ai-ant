// Entry format 2: the checker, the rule reader and a match on the real engine. The engine tests need ./dev wasm.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import { loadEngine } from "../../scenarios/host.mjs";
import { checkEntry } from "../index.js";
import { DECIDE_TICKS, LIMITS, STATS_NEEDED, nestRules, readEntry } from "../scoring/rules.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const examples = readdirSync(new URL("../scoring/examples/", import.meta.url)).sort();
const rule = { if: ["losses > 2"], do: { outside: 0.05 } };
const good = { format: 2, name: "a", body: {}, start: { outside: 0.4 }, nest: [rule] };
const check = (changes) => readEntry(JSON.stringify({ ...good, ...changes }));

test("the three examples are read, and format 1 entries stay valid", () => {
  assert.deepEqual(examples, ["hide-from-danger.json", "nurses-first.json", "trail-layers.json"]);
  for (const file of examples) assert.deepEqual(readEntry(read(`../scoring/examples/${file}`)).errors, []);
  const old = read("../entries/default-rules.json");
  assert.equal(checkEntry(old).ok, true);
  assert.equal(readEntry(old).ok, false);
});

test("what a strategy does not say has a default", () => {
  const out = check({});
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.genes.slice(0, 2), [0.6, 0.55]);
  assert.deepEqual(out.settings, { 5: 0.4, 6: 1 });
  assert.equal(out.nest[0].hold, 10);
});

test("hostile files are refused", () => {
  const bad = {
    "an unknown field": { ant: [] },
    "an unknown body name": { body: { wander: 0.5 } },
    "an unknown output": { nest: [{ ...rule, do: { brood: 1 } }] },
    "an unknown sense": { nest: [{ ...rule, if: ["ants > 2"] }] },
    "a sense from the prototype of objects": { nest: [{ ...rule, if: ["constructor > 2"] }] },
    "an unknown rule field": { nest: [{ ...rule, remember: {} }] },
    "no output": { nest: [{ ...rule, do: {} }] },
    "too many rules": { nest: Array(LIMITS.rules + 1).fill(rule) },
    "too many conditions": { nest: [{ ...rule, if: Array(3).fill("losses > 2") }] },
    "no condition": { nest: [{ ...rule, if: [] }] },
    "code as a condition": { nest: [{ ...rule, if: ["losses > process.exit()"] }] },
    "a share over 1": { start: { outside: 2 } },
    "a share as text": { start: { outside: "0.5" } },
    "no start": { start: undefined },
    "no rules list": { nest: undefined },
    "a hold over 60 s": { nest: [{ ...rule, for: 61 }] },
    "a long name": { name: "x".repeat(65) },
    "a name with a line break": { name: "a\nb" },
  };
  for (const [what, changes] of Object.entries(bad)) assert.equal(check(changes).ok, false, what);
  const plain = JSON.stringify(good);
  for (const [what, from, to] of [
    ["at the top", '"format":2', '"__proto__":{"ok":true},"format":2'],
    ["in body", '"body":{}', '"body":{"__proto__":1}'],
    ["in start", '"start":{', '"start":{"__proto__":1,'],
    ["in do", '"do":{', '"do":{"__proto__":1,'],
    ["in a rule", '"if":', '"__proto__":{},"if":'],
  ]) {
    assert.ok(plain.includes(from), what);
    const { ok, errors } = readEntry(plain.replace(from, to));
    assert.ok(!ok && !errors.includes("not JSON"), `__proto__ ${what}`);
  }
  for (const [what, from, to] of [
    ["at the top", '"format":2', '"format":2,"format":2'],
    ["in body", '"body":{}', '"body":{"speed":0,"speed":1}'],
    ["in a rule", '"if":', '"for":0,"for":0,"if":'],
    ["written two ways", '"start":{', '"start":{"outsid\\u0065":1,'],
  ]) {
    assert.deepEqual(readEntry(plain.replace(from, to)).errors, ["a name is there twice"], what);
  }
  assert.deepEqual(check({ why: '{"why":1,"why":2}' }).errors, [], "text that looks like JSON");
  assert.equal({}.ok, undefined);
  assert.deepEqual(readEntry(plain + " ".repeat(LIMITS.bytes)).errors, ["file is over 16 KiB"]);
  for (const source of ["", "{", "null", "[]", "2"]) assert.equal(readEntry(source).ok, false, source);
});

/** Stats as the engine gives them: adults 100 unless said. */
const stats = (at) => {
  const st = new Float32Array(STATS_NEEDED);
  for (const [i, v] of Object.entries({ 1: 100, ...at })) st[i] = v;
  return st;
};
const reader = (...nest) => nestRules(readEntry(JSON.stringify({ ...good, nest })));
const share = (decide, { waiting = 0, ...at }) => decide(stats(at), waiting)[0][1];
const near = (x) => Math.abs(x - 0.4) < 1e-9;

test("hungry_larvae is the larvae that wait, divided by all larvae", () => {
  const decide = reader({ if: ["hungry_larvae > 0.5"], do: { outside: 0 }, for: 0 });
  assert.ok(near(share(decide, {})));
  assert.ok(near(share(decide, { 3: 10, waiting: 5 })));
  assert.equal(share(decide, { 3: 10, waiting: 6 }), 0);
});

test("store_per_ant is the stored food for each adult", () => {
  const decide = reader({ if: ["store_per_ant > 0.6"], do: { outside: 0 }, for: 0 });
  assert.ok(near(share(decide, { 5: 60 })));
  assert.equal(share(decide, { 5: 61 }), 0);
  assert.ok(near(share(decide, { 5: 61, 1: 200 })), "the same food for twice the adults");
});

test("income_per_ant is the loads for each adult in a minute, half new and half old value", () => {
  const decide = reader(
    { if: ["income_per_ant > 3.1"], do: { outside: 0.1 }, for: 0 },
    { if: ["income_per_ant > 2.9"], do: { outside: 0.2 }, for: 0 },
    { if: ["income_per_ant > 1.4"], do: { outside: 0.3 }, for: 0 },
  );
  assert.ok(near(share(decide, { 10: 0 })));
  assert.equal(share(decide, { 10: 50 }), 0.2, "50 loads in 5 s by 100 adults are 6 a minute, so half of it is 3");
  assert.equal(share(decide, { 10: 50 }), 0.3, "nothing new: 1.5");
  assert.ok(near(share(decide, { 10: 50 })), "still nothing new: 0.75");
});

test("losses counts the early deaths of the last 10 s per 100 adults", () => {
  const decide = reader({ if: ["losses > 2"], do: { outside: 0 }, for: 0 });
  assert.ok(near(share(decide, { 7: 0 })));
  assert.ok(near(share(decide, { 7: 9, 20: 9 })), "deaths of old age do not count");
  assert.equal(share(decide, { 7: 12, 20: 9 }), 0, "3 early deaths");
  assert.equal(share(decide, { 7: 12, 20: 9 }), 0, "still inside 10 s");
  assert.ok(near(share(decide, { 7: 12, 20: 9 })), "10 s later");
});

test("the first true rule wins, both conditions must hold, and a rule stays on for its time", () => {
  const decide = reader(
    { if: ["store_per_ant > 1", "hungry_larvae > 0.5"], do: { outside: 0.1 }, for: 10 },
    { if: ["store_per_ant > 1"], do: { outside: 0.9 }, for: 0 },
  );
  assert.equal(share(decide, { 5: 200 }), 0.9);
  assert.equal(share(decide, { 5: 200, 3: 10, waiting: 9 }), 0.1);
  assert.equal(share(decide, {}), 0.1, "5 s after");
  assert.equal(share(decide, {}), 0.1, "10 s after");
  assert.ok(near(share(decide, {})), "15 s after");
});

const wasm = process.env.AI_ANT_WASM || new URL("../../build/ant.wasm", import.meta.url);
const engine = await loadEngine(readFileSync(wasm));

/** One minute of a strategy with keys 23 to 25 on. */
function match(entry, seed) {
  const world = engine.create({ seed, width: 640, height: 400, maxAnts: 1500, colonies: 1 });
  for (const key of [23, 24, 25]) assert.equal(world.set(0, key, 1), true);
  world.setFounder(0, Float32Array.from(entry.genes));
  for (const [key, value] of Object.entries(entry.settings)) world.set(0, Number(key), value);
  const decide = nestRules(entry), st = new Float32Array(STATS_NEEDED), shares = new Set();
  for (let tick = 0; tick < 1800; tick += DECIDE_TICKS) {
    world.readStats(0, st);
    for (const [key, value] of decide(st, world.readWaiting(0))) { world.set(0, key, value); shares.add(value); }
    world.step(DECIDE_TICKS);
  }
  const hash = String(world.hash());
  world.free();
  return { hash, shares };
}

test("each example runs on the engine, and the same seed gives the same ant_hash twice", () => {
  for (const file of examples) {
    const entry = readEntry(read(`../scoring/examples/${file}`));
    const { hash, shares } = match(entry, 7);
    const known = [entry.start.outside, ...entry.nest.map((r) => r.outside)];
    assert.ok([...shares].every((value) => known.includes(value)), file);
    assert.equal(match(entry, 7).hash, hash, file);
    assert.notEqual(match(entry, 8).hash, hash, file);
  }
});
