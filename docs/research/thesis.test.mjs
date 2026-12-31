// The measures of thesis.mjs on made-up numbers, and one short match against the page's own round.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as arena from "../../arena/index.js";
import { loadEngine } from "../../scenarios/host.mjs";
import { createRound } from "../../web/arena-rounds.js";
import { WORLDS, WORLD_TICKS } from "../../web/arena-worlds.js";
import {
  FAST_GROWERS, apart, difference, growersCost, jobs, level, opposite, play, rankCorrelation, steady,
  until, FINAL_SEEDS, lines, load,
} from "./thesis.mjs";
import { byChance, weight } from "./thesis-weight.mjs";

test("a goal that is not reached counts as all the time there was", () => {
  assert.deepEqual(until([0, 1, 0, 2], 3), { time: 4, reached: true });
  assert.deepEqual(until([5, 1, 0, 2], 3, 1), { time: 3, reached: true });
  assert.deepEqual(until([5, 1, 0, 1], 3, 1), { time: 3, reached: false });
  assert.deepEqual(level([10, 20, 15], 20), { time: 2, reached: true });
  assert.deepEqual(level([10, 12, 15], 20), { time: 3, reached: false });
});

test("pairs are told apart by the difference on the same seeds", () => {
  const [low, high, noisy] = [[1, 2, 3, 4], [2, 3.1, 4, 5.1], [9, -5, 8, -2]];
  assert.equal(difference(high, low).clear, true);
  assert.equal(difference(noisy, low).clear, false);
  assert.equal(apart([low, high, noisy]), 1 / 3);
  assert.deepEqual(opposite(["x", "y"], [low, high], [high, low]), [["x", "y"]]);
  assert.equal(rankCorrelation([1, 2, 3], [30, 20, 10]), -1);
});

test("the plan plays tuning seeds only", () => {
  const span = (list) => {
    const seeds = new Set(list.map((j) => j.seed));
    return [Math.min(...seeds), Math.max(...seeds), seeds.size, list.length];
  };
  assert.deepEqual(span(jobs()), [985001, 985012, 12, 1872]);
  assert.deepEqual(span(jobs(undefined, true)), [991001, 991020, 20, 1200]); // only with --final
});

test("the cost of fast growth is in percent of the slow growers' time", () => {
  assert.deepEqual(growersCost((name) => (FAST_GROWERS.includes(name) ? 110 : 88), [1, 2]), [25, 25]);
});

test("the chances of the lines, and the saved report on what they are worth", () => {
  const chance = byChance();
  assert.ok(Math.abs(chance.different - (14 * 13 * 12 * 11 * 10) / 14 ** 5) < 1e-12);
  assert.ok(Math.abs(chance.slower - 26 / 32) < 1e-12);
  assert.ok(Math.abs(chance.three - 0.0457101) < 1e-6);
  const said = [];
  weight((line) => said.push(line));
  assert.equal(`${said.join("\n")}\n`, readFileSync(new URL("thesis/weight-report.txt", import.meta.url), "utf8"));
});

test("a clock is steady when every other seed gives the same order", () => {
  const names = [1, 2, 3], seeds = [10, 11, 12, 13];
  assert.equal(steady(names, seeds, (name, seed) => name * seed), 1);
  assert.equal(steady(names, seeds, (name, seed) => (seed % 2 ? -name : name)), -1);
});

test("the saved test matches give the saved report, and all seven lines pass", () => {
  const file = (name) => new URL(`thesis/${name}`, import.meta.url);
  const said = [], done = load([fileURLToPath(file("final.jsonl.gz"))]);
  const passed = lines(done, FINAL_SEEDS, undefined, (line) => said.push(line));
  assert.deepEqual(passed, new Array(7).fill(true));
  assert.equal(`${said.join("\n")}\n`, readFileSync(file("final-report.txt"), "utf8"));
});

const wasm = new URL("../../build/ant.wasm", import.meta.url);
test("a match is the page's solo round", { skip: !existsSync(wasm) && "needs ./dev wasm" }, async () => {
  const engine = await loadEngine(readFileSync(wasm));
  const entry = JSON.parse(readFileSync(new URL("strategy-answers/opus-1.json", import.meta.url), "utf8"));
  const world = WORLDS.find((w) => w.id === "two-routes");
  const round = createRound(arena, engine, [entry, null], { seed: 985001, world, rules: 2 });
  while (!round.step(WORLD_TICKS).done);
  const own = play(engine, entry, "two-routes", 985001);
  assert.equal(BigInt(own.hash).toString(16).padStart(16, "0"), round.result().hash);
  assert.equal(own.far.length, 240);
});
