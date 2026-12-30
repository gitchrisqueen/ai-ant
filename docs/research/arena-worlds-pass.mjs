// The pass test of issue 80, run by hand: ./dev wasm && node docs/research/arena-worlds-pass.mjs [first seed]
// Prints one line per clause and the engine's SHA-256. The output is kept in arena-worlds-pass.txt.
import { readFileSync } from "node:fs";

import * as arena from "../../arena/index.js";
import { loadArenaEngine } from "../../arena/loader.mjs";
import { createRound, roundValue, tally } from "../../web/arena-rounds.js";
import { loadsBetween } from "../../web/arena-route.js";
import { PER_SECOND, WORLDS } from "../../web/arena-worlds.js";

const { module } = await loadArenaEngine();
const wasm = readFileSync(new URL("../../build/ant.wasm", import.meta.url));
const entry = (name) => arena.checkEntry(readFileSync(new URL(`../../arena/entries/${name}.json`, import.meta.url), "utf8")).entry;
const DEFAULT = entry("default-rules");
const NO_SCENT = arena.checkEntry({ ...DEFAULT, name: "no-scent", settings: { 6: 0 } }).entry;
const FIRST = Number(process.argv[2] ?? 80101);
const SEEDS = Array.from({ length: 10 }, (_, i) => FIRST + i);
const world = (id) => WORLDS.find((w) => w.id === id);
const play = (left, right, seed, id) => {
  const round = createRound(arena, module, [left, right], { seed, world: world(id) });
  while (!round.step(600).done);
  const result = round.result();
  round.cancel();
  return result;
};
const sum = (list) => list.reduce((a, b) => a + b, 0);
const say = (clause, passed, text) => console.log(`${clause} ${passed ? "PASS" : "FAIL"}: ${text}`);
const fixed = (list, digits = 2) => list.map((n) => n.toFixed(digits)).join(" ");

console.log(`engine sha256 ${arena.sha256Hex(wasm)}`);
console.log(`seeds ${SEEDS[0]} to ${SEEDS.at(-1)}, worlds of 640 x 400, 7,200 ticks\n`);

// 1. Fair in total. A setup against itself plays the same match in rounds 1 and 2.
const sides = (id) => SEEDS.map((seed) => {
  const result = play(DEFAULT, DEFAULT, seed, id);
  const [left, right] = result.sides.map(roundValue);
  return { left, right, draw: tally([result, result, result, result], result).lead.side === null };
});
const far = sides("far-side");
const ratios = far.map(({ left, right }) => Math.max(left, right) / Math.min(left, right));
const draws = far.filter((s) => s.draw).length;
say("1a Far side", ratios.every((r) => r >= 1.5) && draws === 10,
  `better side scored ${fixed(ratios)} times the other in one round (least ${Math.min(...ratios).toFixed(2)}, need 1.5); ` +
  `draw after both rounds in ${draws} of 10 (certain here: the two rounds are the same match)`);
const meadow = sides("meadow");
const leftToRight = sum(meadow.map((s) => s.left)) / sum(meadow.map((s) => s.right));
say("1b Meadow", Math.abs(leftToRight - 1) <= 0.03,
  `mean left score / mean right score = ${leftToRight.toFixed(3)} (need within 3%); by seed ` +
  fixed(meadow.map((s) => s.left / s.right)));

// 2 and 3. Two routes, the default colony alone, on the left.
const WINDOW = 20 * PER_SECOND;
const solo = (colony) => SEEDS.map((seed) => {
  const { closes, loads } = play(colony, null, seed, "two-routes").route;
  const near = loadsBetween(loads, "near", closes - WINDOW, closes);
  const farBefore = loadsBetween(loads, "far", closes - WINDOW, closes);
  const before = near + farBefore;
  // The first 20 s after closing, ending within 120 s of it, with half the old flow through the far gap
  let back = null;
  for (let end = closes + WINDOW; end <= closes + 120 * PER_SECOND && back === null; end += PER_SECOND) {
    if (before && loadsBetween(loads, "far", end - WINDOW, end) >= before / 2) back = (end - closes) / PER_SECOND;
  }
  return { before, share: before ? near / before : 0, back };
});
const routed = solo(DEFAULT);
const recovered = routed.filter((r) => r.back !== null).length;
say("2 New route", routed.every((r) => r.share >= 0.9) && recovered >= 8,
  `loads in the 20 s before closing ${routed.map((r) => r.before).join(" ")}; through the near gap ` +
  `${routed.map((r) => `${Math.floor(r.share * 100)}%`).join(" ")} (need 90%); half the old flow through the far gap ` +
  `in ${recovered} of 10 (need 8), in the 20 s ending ${routed.map((r) => r.back ?? "never").join(" ")} s after closing`);
const without = solo(NO_SCENT);
const halves = without.filter((r, i) => r.before <= routed[i].before / 2).length;
say("3 Scent does it", halves === 10,
  `with scent 0, loads in the same 20 s ${without.map((r) => r.before).join(" ")}; at most half as many in ${halves} of 10`);

// 4 and 5. The four rounds of two different setups in every world, twice.
const [A, B] = [entry("trail-harvesters"), entry("fast-scouts")];
const rounds = [[A, B], [B, A], [A, null], [B, null]];
let same = 0;
let empty = 0;
const seconds = [];
for (const { id } of WORLDS) {
  const started = performance.now();
  const first = rounds.map(([l, r]) => play(l, r, SEEDS[0], id));
  seconds.push((performance.now() - started) / 1000);
  const second = rounds.map(([l, r]) => play(l, r, SEEDS[0], id));
  same += first.filter((result, i) => result.hash === second[i].hash).length;
  // The birth counter includes the one starting ant that is taken away before the first step.
  empty += first.slice(2).filter(({ sides: [, s] }) => s.births - 1 === 0 && s.food === 0 && s.brood === 0 && s.ants === 0).length;
  console.log(`   ${id} ant_hash ${first.map((r) => r.hash).join(" ")}`);
}
say("4 Repeatable", same === 16, `${same} of 16 rounds gave the same ant_hash the second time`);
say("5 Empty", empty === 8, `${empty} of 8 solo rounds: the other colony had 0 ants born, 0 brood, 0 food and 0 ants`);
console.log(`6 Speed NOT JUDGED HERE: the engine in Node took ${fixed(seconds, 1)} s for the four rounds of the four ` +
  "worlds. The browser is measured by hand; see arena-worlds.md.");
