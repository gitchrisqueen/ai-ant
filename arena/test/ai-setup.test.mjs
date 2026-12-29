// The AI setup feature: the option table, the rules text, the converter and the two commands (issue 66).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { SETTING_RANGES, checkEntry, createMatch, geneRange } from "../index.js";
import { OPTIONS } from "../options.js";
import { convertAnswer, numbersOf, rulesText, MAX_ANSWER_BYTES } from "../setup.js";
import { loadEngine } from "../../scenarios/host.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CLI = join(ROOT, "arena", "cli.mjs");
const engine = await loadEngine(readFileSync(process.env.AI_ANT_WASM || join(ROOT, "build", "ant.wasm")));
const convert = (answer) => convertAnswer(typeof answer === "string" ? answer : JSON.stringify(answer), checkEntry);
const atMax = () => checkEntry(readFileSync(join(ROOT, "arena", "entries", "everything-at-maximum.json"), "utf8"));

test("the table holds 11 options whose ranges are those of the Arena", () => {
  assert.deepEqual(OPTIONS.map((o) => o.name), ["speed", "sense_distance", "sense_angle", "turn", "wander", "scent_laid",
    "scent_pull", "trail", "foragers", "scent", "brood"]);
  for (const o of OPTIONS) {
    assert.deepEqual([o.min, o.max], o.gene !== undefined ? geneRange(o.gene) : SETTING_RANGES[o.setting], o.name);
    assert.ok(o.def >= o.min && o.def <= o.max, o.name);
  }
});

test("setting a colony default by hand gives the same ant_hash as not setting it", () => {
  const plain = { format: 1, name: "plain", author: "test", brain: 0 };
  const hash = (entry) => {
    const match = createMatch(engine, entry, plain, { seed: 7, ticks: 900 });
    while (!match.step(900).done);
    return match.result().ant_hash;
  };
  const unset = hash(plain);
  for (const o of OPTIONS.filter((o) => o.setting)) {
    assert.equal(hash({ ...plain, settings: { [o.setting]: o.def } }), unset, o.name);
  }
});

test("the gene defaults are the average of new colonies", () => {
  const genes = OPTIONS.filter((o) => o.gene !== undefined);
  const sums = genes.map(() => 0);
  const stats = new Float32Array(20);
  const seeds = 60;
  for (let seed = 1; seed <= seeds; seed++) {
    const world = engine.create({ seed, width: 1024, height: 640, maxAnts: 5000, colonies: 2, brain0: 0, brain1: 0 });
    for (const colony of [0, 1]) {
      world.readStats(colony, stats);
      genes.forEach((o, i) => (sums[i] += stats[11 + o.gene]));
    }
    world.free();
  }
  genes.forEach((o, i) => assert.ok(Math.abs(sums[i] / (2 * seeds) - o.def) < 0.015, `${o.name}: ${sums[i] / (2 * seeds)}`));
});

test("the rules text names every option with its range and default, in about 450 words", () => {
  const text = rulesText();
  for (const o of OPTIONS) assert.ok(text.includes(`- ${o.name}: ${o.min} to ${o.max}, default ${o.def}.`), o.name);
  for (const fact of ["multiplied together", "nothing above 0.5", "costs no energy", "almost the same genes"]) {
    assert.ok(text.includes(fact), fact);
  }
  const words = text.split(/\s+/).filter(Boolean).length;
  assert.ok(words > 350 && words < 550, `${words} words`);
  // The example in the text is itself a good answer.
  assert.equal(convert(text.slice(text.indexOf('{ "name"'))).ok, true);
});

test("an answer becomes an entry, with defaults named for what is left out", () => {
  const out = convert({ name: "keen", body: { speed: 0.95 }, start: { scent: 1.5 }, why: "Speed is free." });
  assert.equal(out.ok, true, out.errors.join(" "));
  assert.equal(checkEntry(JSON.stringify(out.entry)).ok, true);
  assert.equal(out.entry.brain, 0);
  assert.equal(out.entry.genes[0], 0.95);
  assert.deepEqual(out.entry.settings, { 5: 0.35, 6: 1.5, 7: 0.5 });
  assert.equal(out.entry.notes, "Speed is free.");
  assert.deepEqual(numbersOf(out.entry).slice(0, 2), ["speed 0.95", "sense_distance 0.55"]);
  assert.deepEqual(out.defaulted, OPTIONS.map((o) => o.name).filter((n) => n !== "speed" && n !== "scent"));
});

test("text and code marks around the JSON are ignored", () => {
  const json = '{ "name": "a", "body": { "speed": 1 } }';
  for (const wrapped of [`\`\`\`json\n${json}\n\`\`\``, `Here is my setup:\n\n${json}\n\nGood luck!`,
    `I set {speed} high.\n\`\`\`\n${json}\n\`\`\``]) {
    assert.equal(convert(wrapped).ok, true, wrapped);
  }
});

test("the same answer, opponent and seed give the same ant_hash twice", () => {
  const answer = { name: "again", body: { speed: 0.9, wander: 0.1 }, start: { foragers: 0.8 } };
  const run = () => {
    const match = createMatch(engine, convert(answer).entry, atMax().entry, { seed: 31, ticks: 900 });
    while (!match.step(900).done);
    return match.result().ant_hash;
  };
  assert.equal(run(), run());
});

test("everything-at-maximum has every number at the top of its range", () => {
  const { ok, entry } = atMax();
  assert.equal(ok, true);
  for (const o of OPTIONS) assert.equal(o.gene !== undefined ? entry.genes[o.gene] : entry.settings[o.setting], o.max, o.name);
});

test("hostile answers are refused with a plain reason, or kept as plain text", () => {
  const refused = {
    "over 16 KiB": [`{"name":"${"x".repeat(MAX_ANSWER_BYTES)}"}`, /16 KiB/],
    "over 16 KiB in bytes only": [`{"why":"${"é".repeat(9000)}"}`, /16 KiB/],
    "broken JSON": ['{ "name": "a", ', /not valid JSON/],
    "no JSON": ["I cannot help with that.", /not valid JSON/],
    "nothing": ["  ", /no answer/],
    "a list": ["[1, 2]", /not valid JSON/],
    "200 nested brackets": [`${"[".repeat(200)}${"]".repeat(200)}`, /not valid JSON/],
    "200 brackets inside": [`{"body":{"speed":${"[".repeat(200)}${"]".repeat(200)}}}`, /speed must be a number/],
    "unknown field": [{ colour: 1 }, /unknown field "colour"/],
    "unknown name": [{ body: { colour: 1 } }, /unknown name "colour"/],
    "a name in the wrong part": [{ body: { brood: 1 } }, /unknown name "brood"/],
    "__proto__": ['{"__proto__":{"polluted":1}}', /unknown field "__proto__"/],
    "__proto__ inside": ['{"body":{"__proto__":1}}', /unknown name "__proto__"/],
    "too high": [{ body: { speed: 1.4 } }, /speed is 1\.4\. It must be from 0 to 1\./],
    "too low": [{ start: { scent: -1 } }, /scent is -1\. It must be from 0 to 2\./],
    "infinite": ['{"body":{"speed":1e999}}', /speed must be a number/],
    "text for a number": [{ body: { speed: "fast" } }, /speed must be a number/],
    "a part that is a number": [{ start: 3 }, /"start" must be an object/],
    "long name": [{ name: "x".repeat(65) }, /at most 64 characters/],
    "long why": [{ why: "x".repeat(501) }, /at most 500 characters/],
    "direction characters": [{ name: "a\u202eb" }, /plain text/],
  };
  for (const [label, [answer, reason]] of Object.entries(refused)) {
    const out = convert(answer);
    assert.equal(out.ok, false, label);
    assert.match(out.errors.join(" "), reason, label);
  }
  assert.equal({}.polluted, undefined);
  const html = "<img src=x onerror=alert(1)>";
  const out = convert({ name: html, why: html });
  assert.equal(out.ok, true);
  assert.equal(out.entry.name, html);
  assert.equal(out.entry.notes, html);
});

test("brief prints the rules text and setup prints the entry", () => {
  assert.equal(execFileSync(process.execPath, [CLI, "brief"], { encoding: "utf8" }), rulesText());
  const dir = mkdtempSync(join(tmpdir(), "ai-ant-setup-"));
  try {
    const file = join(dir, "answer.json");
    const setup = (text) => {
      writeFileSync(file, text);
      return spawnSync(process.execPath, [CLI, "setup", file], { encoding: "utf8" });
    };
    const good = setup('{ "name": "a\\u009b", "body": { "speed": 1 } }');
    assert.equal(good.status, 0, good.stderr);
    assert.equal(good.stdout.includes("\u009b"), false, "no raw control character reaches the terminal");
    assert.equal(checkEntry(good.stdout).ok, true);
    assert.match(good.stderr, /Defaults used for: sense_distance/);
    const bad = setup('{ "body": { "speed": 2 } }');
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /speed is 2\./);
    assert.equal(bad.stdout, "");
    assert.match(setup("x".repeat(MAX_ANSWER_BYTES + 1)).stderr, /16 KiB/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
