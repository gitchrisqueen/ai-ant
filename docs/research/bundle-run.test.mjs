// The parts of bundle-run.mjs that could be wrong without a sign: the choice of the best plans, the comparison and
// the joining of shards. The matches here are made up; no engine is needed.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ARMS, BALANCED, DEFAULT, FEATURES, PLACES, SIMPLE, TEST, TUNING, beetles, choose, complete, events, gap, join, judge,
  keyOf, pair, report, searchJobs, second, shardOf, stays, testJobs,
} from "./bundle-run.mjs";

const SHA = "abc";
// A made-up match. With the reference at food 100 and size 100, a level of 1 is a score of 1000 and a level of
// 0.5 a score of 500, because food and size are both level^1.25.
const match = (j, level, more = {}) => ({ key: keyOf(j), engine: SHA, ticks: 7200, food: 100 * level ** 1.25,
  size: 100 * level ** 1.25, lives: 1, end: 10, hash: "1", ...more });
const lines = (rows) => rows.map((r) => `${JSON.stringify(r)}\n`).join("");
const mapOf = (rows) => new Map(rows.map((r) => [r.key, r]));
const reference = Object.fromEntries(PLACES.map((p) => [p, { food: 100, size: 100 }]));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("the arms are the ones of the plan", () => {
  assert.equal(Object.keys(ARMS).length, 22);
  assert.deepEqual(ARMS.all, FEATURES);
  for (const f of FEATURES) {
    assert.deepEqual(ARMS[`all but ${f}`], FEATURES.filter((x) => x !== f));
    assert.deepEqual(ARMS[`only ${f}`], [f]);
    if (f !== "hunger") assert.deepEqual(ARMS[`hunger and ${f}`], ["hunger", f]);
  }
  assert.deepEqual(TUNING.filter((s) => TEST.includes(s)), []);
});

test("the best plans come from each arm's own scores, and each from its own list", () => {
  const level = ({ arm, plan }) => {
    if (arm === "war" || plan === DEFAULT) return 1;
    if (arm === "all" && plan === "no brood") return 1.6;
    if (arm === "all" && plan === "outside 0.7, speed 0.6") return 1.4;
    if (arm === "none" && plan === "most ants") return 1.5;
    return 0.8;
  };
  const lock = choose(mapOf(searchJobs().map((j) => match(j, level(j)))));
  assert.deepEqual([lock.arms.all.simple, lock.arms.all.balanced], ["no brood", "outside 0.7, speed 0.6"]);
  assert.deepEqual([lock.arms.none.simple, lock.arms.none.balanced], ["most ants", DEFAULT]);
  for (const { simple, balanced } of Object.values(lock.arms)) {
    assert.ok(simple in SIMPLE && balanced in BALANCED);
  }
  near(lock.reference.meadow.food, 100);
  assert.equal(lock.arms.all.scores["no brood"], 1600);
});

test("the choice is by the mean of all tuning seeds and places, not by one lucky match", () => {
  const rows = searchJobs().map((j) => {
    let level = 0.8;
    if (j.plan === DEFAULT) level = 1;
    if (j.plan === "fastest ants") level = 1;
    if (j.plan === "most scent") level = j.seed === TUNING[0] && j.place === PLACES[0] ? 2.4 : 0.7;
    return match(j, level);
  });
  assert.equal(choose(mapOf(rows)).arms.all.simple, "fastest ants");
});

test("choosing with a missing match is refused", () => {
  const rows = searchJobs().map((j) => match(j, 1));
  assert.throws(() => choose(mapOf(rows.slice(1))), /1 of \d+ matches are missing/);
});

test("the gap is a share of the better plan, with the right sign", () => {
  near(gap(800, 1000), 0.2);
  near(gap(1000, 800), -0.2);
  assert.equal(gap(0, 500), 1);
  assert.equal(gap(500, 0), -1);
  assert.equal(gap(0, 0), 0);
});

test("a feature stays only if the gap falls by 5 points or more without it", () => {
  assert.equal(stays(0.3, 0.25), "stays");
  assert.equal(stays(0.3, 0.251), "goes");
  assert.equal(stays(0.3, 0.349), "goes");
  assert.equal(stays(0.3, 0.35), "goes: it helps the simple plan");
});

test("a pair is what the feature adds with hunger, less what it adds without", () => {
  const r = pair({ both: 0.3, hunger: 0.1, other: 0.12, none: 0.05 });
  near(r.extra, 0.13);
  assert.equal(r.word, "more with hunger");
  assert.equal(pair({ both: 0.15, hunger: 0.1, other: 0.15, none: 0.05 }).word, "less with hunger");
  assert.equal(pair({ both: 0.2, hunger: 0.1, other: 0.15, none: 0.05 }).word, "the same");
});

// Made-up test matches: the balanced plan always scores 1000, the simple one 1000 x (1 - behind).
const lock = { engine: SHA, seeds: TUNING, reference, arms: Object.fromEntries(Object.keys(ARMS).map((a) =>
  [a, { simple: "most ants", balanced: "best fixed" }])) };
const played = (behind, dead = () => false) => testJobs(lock).map((j) =>
  match(j, j.plan === "most ants" ? 1 - behind(j.arm, j.seed) : 1, { end: j.plan === DEFAULT && dead(j) ? 0 : 10 }));

test("the lines count worlds: 16 of 20 behind and 19 of 20 alive pass, one fewer does not", () => {
  const first = (n) => (seed) => seed < TEST[0] + n;
  for (const [n, pass] of [[16, true], [15, false]]) {
    const j = judge(mapOf(played((arm, seed) => (arm === "all" && first(n)(seed) ? 0.25 : 0.1))), lock);
    assert.deepEqual(j.line1, { count: n, pass });
  }
  for (const [n, pass] of [[1, true], [2, false]]) {
    // One place of four is enough to count the world as lost.
    const j = judge(mapOf(played(() => 0, (x) => x.place === "feast" && first(n)(x.seed))), lock);
    assert.deepEqual(j.line2, { count: 20 - n, pass });
  }
});

test("taking out, pairs and line 3 use the right arms", () => {
  const behind = { all: 0.4, "all but prices": 0.1, "all but digging": 0.38, "all but war": 0.5, none: 0.05,
    "only prices": 0.25, "only hunger": 0.1, "hunger and spiders": 0.3, "only spiders": 0.1 };
  const j = judge(mapOf(played((arm) => behind[arm] ?? 0.2)), lock);
  const word = (f) => j.out.find((r) => r.feature === f).word;
  assert.equal(word("prices"), "stays");
  assert.equal(word("digging"), "goes");
  assert.equal(word("war"), "goes: it helps the simple plan");
  assert.equal(j.line3.alone, "only prices");
  near(j.line3.points, 0.15);
  assert.equal(j.line3.pass, true);
  const spiders = j.pairs.find((r) => r.feature === "spiders");
  near(spiders.with, 0.2);
  near(spiders.without, 0.05);
  near(spiders.extra, 0.15);
  assert.equal(j.pairs.length, FEATURES.length - 1);
});

test("the second reading changes only the arms where prices make 'no brood' the best fixed setup", () => {
  const scores = { ...Object.fromEntries(Object.keys(SIMPLE).map((p) => [p, 1])), "no brood": 9, "most ants": 5 };
  const both = { ...lock, arms: Object.fromEntries(Object.keys(ARMS).map((a) =>
    [a, { simple: "no brood", balanced: "best fixed", scores }])) };
  const arms = second(both).arms;
  for (const arm of Object.keys(ARMS)) {
    assert.equal(arms[arm].simple, ARMS[arm].includes("prices") ? "most ants" : "no brood", arm);
    assert.equal(arms[arm].balanced, "best fixed");
  }
  assert.deepEqual(second(second(both)), second(both));
  const jobs = new Set(testJobs(both).map(keyOf));
  assert.ok(testJobs(second(both)).every((j) => jobs.has(keyOf(j))));
});

test("the report says when seeds are missing from it, and refuses missing matches", () => {
  const rows = played(() => 0.3);
  assert.doesNotMatch(report(mapOf(rows), lock, SHA), /NOT A RESULT/);
  assert.match(report(mapOf(rows), lock, SHA, TEST.slice(0, 2)), /NOT A RESULT/);
  assert.throws(() => report(mapOf(rows.slice(1)), lock, SHA), /missing/);
});

test("the shards share the matches out, and joined in any order they are the whole", () => {
  const jobs = testJobs(lock);
  assert.equal(new Set(jobs.map(keyOf)).size, jobs.length);
  const parts = [3, 1, 5, 2, 4].map((i) => lines(shardOf(jobs, i, 5).map((j) => match(j, 1))));
  const done = join(parts, SHA);
  assert.equal(done.size, jobs.length);
  complete(done, jobs);
  assert.throws(() => complete(join(parts.slice(1), SHA), jobs), /missing/);
});

test("joining leaves out a half-written line and takes a repeated match once", () => {
  const [a, b] = testJobs(lock).slice(0, 2).map((j) => match(j, 1));
  const done = join([lines([a]) + JSON.stringify(b).slice(0, 40), lines([a])], SHA);
  assert.deepEqual([...done.keys()], [a.key]);
});

test("joining refuses another engine, a short match and two different results", () => {
  const a = match(testJobs(lock)[0], 1);
  assert.throws(() => join([lines([{ ...a, engine: "other" }])], SHA), /engine other/);
  assert.throws(() => join([lines([{ ...a, ticks: 600 }])], SHA), /600 ticks/);
  assert.throws(() => join([lines([a, { ...a, hash: "2" }])], SHA), /two different results/);
});

test("both kinds of food are in every place in equal amounts, and the two beetles mirror each other", () => {
  for (const seed of TUNING) for (const place of PLACES) {
    const sum = [0, 0];
    for (const e of events(place, seed)) if (e.kind === "food" && e.at === 0) sum[e.of] += e.amount;
    if (place !== "feast") assert.ok(sum[0] > 0 && sum[1] > 0, `${place} ${seed}: ${sum}`);
    if (place === "far-side" || place === "meadow") assert.equal(sum[0], sum[1]);
    const [l, r] = beetles(seed);
    assert.deepEqual([l.x + r.x, l.y, l.at], [640, r.y, 3600]);
  }
});
