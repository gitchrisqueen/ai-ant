// The join of match-length.mjs, on made-up lines. No engine is needed.
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { NO_BROOD, analyse, oneEngine, readLines, report, runShard, schedule, worldsFor } from "./match-length.mjs";

const NAMES = ["best", "middle", NO_BROOD], WORLDS = ["w1", "w2"], SEEDS = [1, 2, 3, 4];
const side = (food, alive = [1, 1, 1]) => ({ food, adultTicks: [10, 20, 30], old: [0, 1, 2], deaths: [0, 1, 2], births: [100, 100, 100], alive });
// At the first look the plan without brood leads. Later it is last, and "best" is always ahead of "middle".
const FOOD = { best: [20, 40, 60], middle: [10, 20, 30], [NO_BROOD]: [30, 15, 15] };
const lines = (change = () => {}) => schedule(NAMES, WORLDS, SEEDS).map((job) => {
  // Between equal entries the left side wins in odd seeds and the right side in even ones.
  const tilt = job.left === job.right ? (job.seed % 2 ? 1.1 : 0.9) : 1;
  const line = { ...job, engine: "e", keys: {}, ticks: 2700, every: 900, cpu: [1, 2, 3], hash: "h",
    sides: [side(FOOD[job.left].map((x) => x * tilt)), side(FOOD[job.right])] };
  change(line);
  return line;
});

test("the join finds agreement, the no-brood plan, the sides, the order and the cost", () => {
  const { rows, deaths, firstPass, order } = analyse(lines(), SEEDS);
  assert.deepEqual(rows.map((r) => r.agree), [1 / 3, 1, 1]);
  assert.deepEqual(rows.map((r) => r.agreeSingle), [1 / 3, 1, 1]);
  assert.deepEqual(rows.map((r) => r.noBrood), [1, 0, 0]);
  assert.deepEqual(rows.map((r) => r.left), [0.5, 0.5, 0.5]);
  assert.deepEqual(rows.map((r) => r.move), [0, 0, 0]);
  assert.deepEqual(rows.map((r) => r.cpu), [4, 8, 12]); // two worlds, both sides
  assert.deepEqual(rows[0].fails, ["agreement", "no brood"]);
  assert.equal(firstPass, 1800);
  assert.deepEqual(order, ["best", "middle", NO_BROOD]);
  assert.equal(deaths.died, 0);
});

test("a side that always wins between equal entries fails the line", () => {
  const { rows, firstPass } = analyse(lines((l) => { if (l.left === l.right) l.sides[0].food = l.sides[0].food.map((x) => x * 2); }), SEEDS);
  assert.ok(rows.every((r) => r.left === 1 && r.fails.includes("sides")));
  assert.equal(firstPass, null);
});

test("a colony that died out is counted, and its matches can be left out", () => {
  const { rows, deaths } = analyse(lines((l) => {
    if (l.seed === 1 && l.world === "w1" && l.left === "best" && l.right === NO_BROOD) l.sides[1].alive = [1, 0, 0];
  }), SEEDS);
  assert.deepEqual([deaths.died, deaths.touched, deaths.matches, deaths.byEntry[NO_BROOD]], [1, 1, 12, 1]);
  assert.deepEqual(rows.map((r) => r.died > 0), [false, true, true]);
  assert.equal(rows[0].agreeSurvivors, 4 / 11);
});

test("the join refuses a missing game and two engines", () => {
  assert.throws(() => analyse(lines().slice(1), SEEDS), /missing/);
  assert.throws(() => analyse(lines((l) => { if (l.seed === 2) l.engine = "other"; }), SEEDS), /2 engines/);
  assert.match(report(analyse(lines(), SEEDS), "x"), /1800 ticks/);
});

test("shards share the jobs, go on after a stop and get over half a line", () => {
  const dir = mkdtempSync(join(tmpdir(), "ai-ant-shards-")), log = console.log;
  console.log = () => {};
  try {
    const jobs = schedule(NAMES, WORLDS, SEEDS), played = [];
    const play = (job) => { played.push(job.key); return job; };
    assert.ok(runShard({ dir, shard: "0/3", jobs, minutes: 0, play }) > 0);
    for (const shard of ["0/3", "1/3"]) assert.equal(runShard({ dir, shard, jobs, play }), 0);
    appendFileSync(join(dir, readdirSync(dir)[0]), '{"key":"half');
    for (const shard of ["0/3", "1/3", "2/3"]) assert.equal(runShard({ dir, shard, jobs, play }), 0);
    assert.equal(played.length, jobs.length);
    assert.equal(readLines(dir).size, jobs.length);
  } finally {
    console.log = log;
    rmSync(dir, { recursive: true });
  }
});

test("a longer world starts like the league's own", async () => {
  const [short, long] = [await worldsFor(7200), await worldsFor(18000)];
  const page = await import("../../web/arena-worlds.js");
  for (const [i, world] of page.WORLDS.entries()) {
    const own = world.events(5);
    if (page.WORLD_TICKS === 7200) assert.deepEqual(short.WORLDS[i].events(5), own);
    // In Feast and famine the crumbs are drawn after all feasts, so only the first feast is the same.
    const same = world.id === "feast" ? 19 : own.length;
    assert.deepEqual(long.WORLDS[i].events(5).slice(0, same), short.WORLDS[i].events(5).slice(0, same), world.id);
  }
  assert.ok(long.WORLDS[0].events(5).at(-1).at > 17000);
});

test("the saved games give the published table", () => {
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8], games = [...readLines(fileURLToPath(new URL(".", import.meta.url))).values()];
  assert.equal(games.length, 3200);
  const table = readFileSync(new URL("./match-length.txt", import.meta.url), "utf8");
  assert.equal(report(analyse(games, seeds), `Engine ${oneEngine(games)}. Seeds ${seeds.join(", ")}.`).trimEnd(), table.trimEnd());
});
