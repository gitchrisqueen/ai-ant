// A strategy with rules as an Arena entry: the check, the match and the rules number. Needs build/ant.wasm.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { checkEntry, createMatch, playMatch, runTournament, verifyResults } from "../index.js";
import { loadArenaEngine } from "../loader.mjs";
import { DECIDE_TICKS, STATS_NEEDED, nestRules, readEntry } from "../scoring/rules.mjs";

const file = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const example = (name) => file(`../scoring/examples/${name}.json`);
const NURSES = checkEntry(example("nurses-first")).entry;
const PLAIN = checkEntry(file("../entries/default-rules.json")).entry;
const loaded = await loadArenaEngine();
const { module } = loaded;
const SPEC = { seed: 733001, ticks: 2700 };

test("checkEntry takes a strategy with rules, with its author and hash", () => {
  for (const name of ["nurses-first", "hide-from-danger", "trail-layers"]) {
    const out = checkEntry(example(name));
    assert.deepEqual(out.errors, []);
    assert.equal(out.entry.format, 2);
    assert.deepEqual(checkEntry(out.entry).entry, out.entry, "an accepted entry is accepted again");
    assert.equal(checkEntry(out.entry).hash, out.hash);
  }
});

test("checkEntry refuses a hostile strategy", () => {
  const good = JSON.parse(example("nurses-first"));
  const bad = {
    "five rules": { ...good, nest: Array(5).fill(good.nest[0]) },
    "an unknown field": { ...good, run: "alert(1)" },
    "a code condition": { ...good, nest: [{ if: ["alert(1)"], do: { outside: 1 } }] },
    "too long": { ...good, why: "x".repeat(17000) },
  };
  for (const [what, entry] of Object.entries(bad)) assert.equal(checkEntry(JSON.stringify(entry)).ok, false, what);
  assert.equal(checkEntry(example("nurses-first").replace('"name"', '"__proto__": {}, "name"')).ok, false);
});

/** The match by hand, as the pass test of issue 72 plays one: keys 23 to 25, founders, settings, rules every 150 ticks. */
function byHand(entries, { seed, ticks }) {
  const world = module.create({ seed, width: 1024, height: 640, maxAnts: 5000, colonies: 2, brain0: 0, brain1: 0 });
  for (const key of [23, 24, 25]) assert.ok(world.set(0, key, 1));
  const sides = entries.map((entry) => (entry.format === 2 ? readEntry(JSON.stringify(entry)) : entry));
  sides.forEach((side, colony) => {
    if (side.genes) world.setFounder(colony, Float32Array.from(side.genes));
    for (const [key, value] of Object.entries(side.settings ?? {})) world.set(colony, Number(key), value);
  });
  const rules = sides.map((side) => (side.nest ? nestRules(side) : null));
  const stats = new Float32Array(STATS_NEEDED);
  for (let tick = 0; tick < ticks; tick += DECIDE_TICKS) {
    rules.forEach((decide, colony) => {
      if (!decide) return;
      world.readStats(colony, stats);
      for (const [key, value] of decide(stats, world.readWaiting(colony))) world.set(colony, key, value);
    });
    world.step(DECIDE_TICKS);
  }
  const hash = world.hash().toString(16).padStart(16, "0");
  world.free();
  return hash;
}

test("a match with rules is rules 2 and ends as the same match played by hand, however it is stepped", () => {
  const whole = playMatch(module, NURSES, PLAIN, SPEC);
  assert.equal(whole.rules, 2);
  assert.equal(whole.ant_hash, byHand([NURSES, PLAIN], SPEC));
  const match = createMatch(module, NURSES, PLAIN, SPEC);
  for (let i = 0; !match.step([1, 4, 149, 151][i % 4]).done; i++);
  assert.equal(match.result().ant_hash, whole.ant_hash);
});

test("the match says which rule is on, and nothing for a colony without rules", () => {
  const off = { if: ["store_per_ant > 99999"], do: { outside: 0 } };
  const on = { if: ["store_per_ant < 99999"], do: { outside: 0.3 } };
  const always = checkEntry({ ...NURSES, nest: [off, on] }).entry;
  const never = checkEntry({ ...NURSES, nest: [off] }).entry;
  const match = createMatch(module, always, never, { seed: 1, ticks: 300, keepWorld: true });
  match.step(1);
  assert.deepEqual([match.ruleOn(0), match.ruleOn(1)], [1, null]);
  match.cancel();
  const plain = createMatch(module, PLAIN, never, { seed: 1, ticks: 300 });
  plain.step(1);
  assert.equal(plain.ruleOn(0), undefined);
  plain.cancel();
});

test("without rules a match is rules 1 and as before; rules 1 refuses a strategy with rules", () => {
  const short = { seed: 5, ticks: 300 };
  const before = playMatch(module, PLAIN, PLAIN, short);
  assert.equal(before.rules, 1);
  assert.equal(playMatch(module, PLAIN, PLAIN, { ...short, rules: 1 }).ant_hash, before.ant_hash);
  assert.notEqual(playMatch(module, PLAIN, PLAIN, { ...short, rules: 2 }).ant_hash, before.ant_hash);
  assert.throws(() => createMatch(module, NURSES, PLAIN, { ...short, rules: 1 }), /rules 2/);
  assert.throws(() => createMatch(module, PLAIN, PLAIN, { ...short, rules: 3 }), /rules/);
  assert.throws(() => createMatch(module, NURSES, PLAIN, { ...short, startingAdults: 50 }), /startingAdults/);
});

test("one tournament has one rules number, and it is checked again", () => {
  const other = checkEntry(file("../entries/fast-scouts.json")).entry;
  const options = { seeds: [5], ticks: 300, bootstrapSamples: 100, moduleSha256: loaded.sha256 };
  const results = runTournament(module, [NURSES, PLAIN, other], options);
  assert.equal(results.matchSettings.rules, 2);
  const between = results.matches.find((m) => m.a === PLAIN.name && m.b === other.name);
  assert.equal(between.ant_hash, playMatch(module, PLAIN, other, { seed: 5, ticks: 300, rules: 2 }).ant_hash);
  assert.deepEqual(verifyResults(module, results, options).errors, []);
  const relabelled = { ...results, matchSettings: { ...results.matchSettings, rules: 1 } };
  assert.equal(verifyResults(module, relabelled, options).ok, false);
  const old = runTournament(module, [PLAIN, other], options);
  assert.equal(old.matchSettings.rules, 1);
  delete old.matchSettings.rules;
  assert.deepEqual(verifyResults(module, old, options).errors, []);
});
