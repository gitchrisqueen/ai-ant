import test from "node:test";
import assert from "node:assert/strict";

import {
  info,
  createStrategist,
  createScriptedStrategist,
  decideScripted,
  scriptedInfo,
  validateActions,
  parseStats,
  summarizeHistory,
  createDecisionRecorder,
  createReplayStrategist,
  commandsAt,
  checkReplayable,
  TOOLS,
} from "./index.js";

function makeStats(overrides = {}) {
  const s = new Float32Array(20);
  s[0] = overrides.tick ?? 300;
  s[1] = overrides.ants ?? 100;
  s[2] = overrides.eggs ?? 10;
  s[3] = overrides.larvae ?? 15;
  s[4] = overrides.pupae ?? 8;
  s[5] = overrides.food ?? 120;
  s[6] = overrides.births ?? 30;
  s[7] = overrides.deaths ?? 20;
  s[8] = overrides.meanGen ?? 1.4;
  s[9] = overrides.maxGen ?? 3;
  s[10] = overrides.delivered ?? 85;
  for (let i = 0; i < 8; i++) s[11 + i] = 0.5;
  if (overrides.genes) {
    for (let i = 0; i < 8; i++) {
      if (overrides.genes[i] !== undefined) s[11 + i] = overrides.genes[i];
    }
  }
  s[19] = overrides.carrying ?? 12;
  return s;
}

function makeHistory(points) {
  return points.map((p) => ({
    tick: p.tick,
    stats: makeStats(p),
  }));
}

// Ten fixed colony situations moved from sensible.js before that file was removed.
function situation(name, { ants, eggs, larvae, pupae, food, before, carrying }, expected) {
  const make = (tick, stored) => {
    const s = new Float32Array(20);
    s.set([tick, ants, eggs, larvae, pupae, stored, 60, 40, 2, 4, 200]);
    s.fill(0.5, 11, 19);
    s[19] = carrying;
    return s;
  };
  return Object.freeze({
    name,
    stats: make(900, food),
    history: Object.freeze([{ tick: 750, stats: make(750, before) }]),
    expected,
  });
}

const TEN_SITUATIONS = [
  situation(
    "starving",
    { ants: 80, eggs: 4, larvae: 20, pupae: 5, food: 8, before: 40, carrying: 2 },
    [
      { tool: "set_foragers", value: 0.9, reason: "critical food store, boost foraging" },
      { tool: "set_scent", value: 1, reason: "steady trail scent" },
      { tool: "set_brood_feed", value: 0.15, reason: "starvation risk, reserve food for adults" },
    ],
  ),
  situation(
    "rich, many young",
    { ants: 140, eggs: 25, larvae: 35, pupae: 18, food: 260, before: 200, carrying: 32 },
    [
      { tool: "set_foragers", value: 0.45, reason: "high food surplus, conserve adult energy" },
      { tool: "set_scent", value: 1.55, reason: "active food flow, reinforce trails" },
      { tool: "set_brood_feed", value: 0.85, reason: "food surplus with larvae, grow colony" },
    ],
  ),
  situation(
    "rich, no young",
    { ants: 120, eggs: 0, larvae: 0, pupae: 0, food: 300, before: 260, carrying: 30 },
    [
      { tool: "set_foragers", value: 0.65, reason: "balanced foraging share" },
      { tool: "set_scent", value: 1.55, reason: "active food flow, reinforce trails" },
      { tool: "set_brood_feed", value: 0.5, reason: "no brood yet, neutral brood share" },
    ],
  ),
  situation(
    "food low and shrinking, many young",
    { ants: 90, eggs: 8, larvae: 20, pupae: 6, food: 55, before: 110, carrying: 10 },
    [
      { tool: "set_foragers", value: 0.8, reason: "falling food store, send more foragers" },
      { tool: "set_scent", value: 1, reason: "steady trail scent" },
      { tool: "set_brood_feed", value: 0.35, reason: "tight food store, trim brood feed" },
    ],
  ),
  situation(
    "good haul, food growing",
    { ants: 100, eggs: 6, larvae: 10, pupae: 4, food: 150, before: 100, carrying: 30 },
    [
      { tool: "set_foragers", value: 0.65, reason: "balanced foraging share" },
      { tool: "set_scent", value: 1.55, reason: "active food flow, reinforce trails" },
      { tool: "set_brood_feed", value: 0.85, reason: "food surplus with larvae, grow colony" },
    ],
  ),
  situation(
    "enough food, nothing coming in",
    { ants: 100, eggs: 4, larvae: 8, pupae: 3, food: 120, before: 118, carrying: 1 },
    [
      { tool: "set_foragers", value: 0.78, reason: "few carriers, widen search outside nest" },
      { tool: "set_scent", value: 1, reason: "steady trail scent" },
      { tool: "set_brood_feed", value: 0.55, reason: "steady brood feeding" },
    ],
  ),
  situation(
    "food low, no young",
    { ants: 60, eggs: 0, larvae: 0, pupae: 0, food: 50, before: 52, carrying: 6 },
    [
      { tool: "set_foragers", value: 0.8, reason: "falling food store, send more foragers" },
      { tool: "set_scent", value: 1, reason: "steady trail scent" },
      { tool: "set_brood_feed", value: 0.5, reason: "no brood yet, neutral brood share" },
    ],
  ),
  situation(
    "very small colony",
    { ants: 12, eggs: 1, larvae: 1, pupae: 0, food: 100, before: 100, carrying: 0 },
    [
      { tool: "set_foragers", value: 0.65, reason: "balanced foraging share" },
      { tool: "set_scent", value: 1.35, reason: "small colony, strengthen sparse trails" },
      { tool: "set_brood_feed", value: 0.55, reason: "steady brood feeding" },
    ],
  ),
  situation(
    "rich, many young, little coming in",
    { ants: 130, eggs: 25, larvae: 30, pupae: 15, food: 280, before: 285, carrying: 4 },
    [
      { tool: "set_foragers", value: 0.78, reason: "few carriers, widen search outside nest" },
      { tool: "set_scent", value: 1, reason: "steady trail scent" },
      { tool: "set_brood_feed", value: 0.85, reason: "food surplus with larvae, grow colony" },
    ],
  ),
  situation(
    "rich, no young, nothing coming in",
    { ants: 110, eggs: 0, larvae: 0, pupae: 0, food: 250, before: 252, carrying: 1 },
    [
      { tool: "set_foragers", value: 0.78, reason: "few carriers, widen search outside nest" },
      { tool: "set_scent", value: 1, reason: "steady trail scent" },
      { tool: "set_brood_feed", value: 0.5, reason: "no brood yet, neutral brood share" },
    ],
  ),
];

test("contract info export has required fields", () => {
  const required = ["name", "model", "version", "license", "source", "downloadBytes", "runtime", "revision"];
  for (const key of required) {
    assert.ok(Object.hasOwn(info, key), `info missing ${key}`);
    assert.ok(Object.hasOwn(scriptedInfo, key), `scriptedInfo missing ${key}`);
  }
  assert.equal(typeof info.downloadBytes, "number");
  assert.equal(scriptedInfo.downloadBytes, 0);
  assert.equal(scriptedInfo.runtime, "scripted");
});

test("checker accepts valid actions and boundary values", () => {
  const ok1 = validateActions([
    { tool: "set_foragers", value: 0, reason: "stay inside" },
    { tool: "set_scent", value: 2, reason: "max trail" },
    { tool: "set_brood_feed", value: 1, reason: "feed all brood" },
  ]);
  assert.equal(ok1.ok, true);
  assert.equal(ok1.actions.length, 3);

  const okEmpty = validateActions([]);
  assert.equal(okEmpty.ok, true);
  assert.deepEqual(okEmpty.actions, []);
});

test("checker rejects bad tools, duplicate tools, and more than 3 actions", () => {
  const badToolNames = [
    "set_temperature",
    "add_food",
    "set_key_5",
    "",
    "__proto__",
    "constructor",
    "toString",
    123,
    null,
  ];
  for (const tool of badToolNames) {
    const r = validateActions([{ tool, value: 0.5, reason: "test" }]);
    assert.equal(r.ok, false, `should reject tool ${String(tool)}`);
    assert.deepEqual(r.actions, []);
  }

  const dup = validateActions([
    { tool: "set_foragers", value: 0.5, reason: "first" },
    { tool: "set_foragers", value: 0.8, reason: "second" },
  ]);
  assert.equal(dup.ok, false);

  const tooMany = validateActions([
    { tool: "set_foragers", value: 0.5, reason: "a" },
    { tool: "set_scent", value: 1.0, reason: "b" },
    { tool: "set_brood_feed", value: 0.5, reason: "c" },
    { tool: "set_foragers", value: 0.6, reason: "d" },
  ]);
  assert.equal(tooMany.ok, false);
});

test("checker rejects bad numbers, extra fields, and bad reasons", () => {
  const cases = [
    { tool: "set_foragers", value: -0.01 },
    { tool: "set_foragers", value: 1.01 },
    { tool: "set_scent", value: -0.1 },
    { tool: "set_scent", value: 2.001 },
    { tool: "set_brood_feed", value: -1 },
    { tool: "set_brood_feed", value: 1.5 },
    { tool: "set_foragers", value: Number.NaN },
    { tool: "set_foragers", value: Number.POSITIVE_INFINITY },
    { tool: "set_foragers", value: Number.NEGATIVE_INFINITY },
    { tool: "set_foragers", value: "0.5" },
    { tool: "set_scent", value: true },
    { tool: "set_brood_feed", value: null },
    { tool: "set_brood_feed", value: undefined },
    { tool: "set_foragers", value: {} },
  ];
  for (const c of cases) {
    const r = validateActions([{ tool: c.tool, value: c.value, reason: "test" }]);
    assert.equal(r.ok, false, `should reject ${c.tool}=${String(c.value)}`);
    assert.deepEqual(r.actions, []);
  }

  assert.equal(validateActions([{ tool: "set_foragers", value: 0.5, reason: "ok", extra: 1 }]).ok, false);
  assert.equal(validateActions([{ tool: "set_foragers", value: 0.5 }]).ok, false);
  assert.equal(validateActions([{ tool: "set_foragers", value: 0.5, reason: "   " }]).ok, false);
  assert.equal(validateActions([{ tool: "set_foragers", value: 0.5, reason: "bad\nline" }]).ok, false);
});

test("scripted strategist gives the same actions for the ten fixed situations", () => {
  assert.equal(TEN_SITUATIONS.length, 10);
  for (const s of TEN_SITUATIONS) {
    assert.deepEqual(decideScripted(s.stats, s.history), s.expected, s.name);
  }
});

test("scripted strategist gives valid actions across diverse sample colony stats", async () => {
  const statuses = [];
  const strategist = await createStrategist({ mode: "scripted", onStatus: (s) => statuses.push(s) });
  await strategist.load();
  assert.equal(statuses.at(-1)?.state, "ready");
  assert.equal(scriptedInfo.downloadBytes, 0);

  const scenarios = [
    {
      name: "starving colony",
      stats: makeStats({ tick: 600, ants: 80, food: 10, carrying: 2, larvae: 20 }),
      history: makeHistory([
        { tick: 300, ants: 95, food: 45, delivered: 20, carrying: 3 },
        { tick: 450, ants: 88, food: 25, delivered: 22, carrying: 2 },
      ]),
      check: (actions) => {
        const byTool = Object.fromEntries(actions.map((a) => [a.tool, a.value]));
        assert.ok(byTool.set_foragers >= 0.8, "should boost foragers when starving");
        assert.ok(byTool.set_brood_feed <= 0.25, "should cut brood feed when starving");
      },
    },
    {
      name: "booming surplus colony",
      stats: makeStats({ tick: 1800, ants: 140, food: 260, carrying: 32, larvae: 35, delivered: 420 }),
      history: makeHistory([
        { tick: 1500, ants: 120, food: 200, delivered: 350, carrying: 25 },
        { tick: 1650, ants: 130, food: 230, delivered: 385, carrying: 28 },
      ]),
      check: (actions) => {
        const byTool = Object.fromEntries(actions.map((a) => [a.tool, a.value]));
        assert.ok(byTool.set_brood_feed >= 0.8, "should feed brood well during surplus");
        assert.ok(byTool.set_scent >= 1.3, "should reinforce strong food trails");
      },
    },
    {
      name: "small struggling colony",
      stats: makeStats({ tick: 900, ants: 12, food: 50, carrying: 1, eggs: 2, larvae: 2, pupae: 1 }),
      history: [],
    },
    {
      name: "no carriers exploring",
      stats: makeStats({ tick: 450, ants: 90, food: 90, carrying: 0, delivered: 0 }),
      history: makeHistory([{ tick: 300, ants: 92, food: 100, carrying: 0, delivered: 0 }]),
    },
    {
      name: "healthy balanced start",
      stats: makeStats({ tick: 150, ants: 100, food: 200, carrying: 10, delivered: 15 }),
      history: [],
    },
  ];

  for (const sc of scenarios) {
    const actions = await strategist.decide(sc.stats, sc.history);
    const checked = validateActions(actions);
    assert.equal(checked.ok, true, `${sc.name}: ${checked.error}`);
    assert.ok(actions.length >= 1 && actions.length <= 3, `${sc.name}: expected 1..3 actions`);
    if (sc.check) sc.check(actions);
    assert.deepEqual(decideScripted(sc.stats, sc.history), actions);
  }

  const dead = await strategist.decide(makeStats({ ants: 0, eggs: 0, larvae: 0, pupae: 0, food: 0 }), []);
  assert.deepEqual(dead, []);

  strategist.dispose();
  assert.deepEqual(await strategist.decide(makeStats(), []), []);
});

test("stats parser and history summary handle Float32Array, 12-entry history, and malformed input", () => {
  const history = [];
  for (let i = 0; i < 15; i++) {
    history.push({ tick: i * 150, stats: makeStats({ tick: i * 150, food: 200 - i * 5, delivered: i * 10 }) });
  }
  const current = parseStats(makeStats({ tick: 2250, food: 110, delivered: 160 }));
  const trend = summarizeHistory(current, history);
  assert.equal(trend.dFood, -75);
  assert.equal(trend.dDelivered, 130);

  const safe = parseStats(null);
  assert.equal(safe.tick, 0);
  assert.equal(safe.ants, 0);
  assert.equal(summarizeHistory(safe, []), null);
  assert.equal(Object.keys(TOOLS).length, 3);
});

test("recordApplied and commandsAt replay at appliedTick in original order, never guessing", async () => {
  const recorder = createDecisionRecorder(scriptedInfo);
  const strategist = await createScriptedStrategist({
    onDecision: (d) => recorder.record(d),
  });
  await strategist.load();

  const actions = await strategist.decide(makeStats({ tick: 30, food: 20 }), []);
  assert.ok(actions.length >= 1);

  recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 5, value: 0.8, appliedTick: 60 });
  recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 6, value: 1.5, appliedTick: 60 });
  recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 5, value: 0.9, appliedTick: 60 });
  recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 7, value: 0.3, appliedTick: 90 });

  const log = recorder.exportLog();
  assert.equal(checkReplayable(log).replayable, true);

  assert.deepEqual(commandsAt(log, 30), []);
  const at60 = commandsAt(log, 60);
  assert.deepEqual(
    at60.map(({ colony, key, value, appliedTick, order }) => ({ colony, key, value, appliedTick, order })),
    [
      { colony: 0, key: 5, value: 0.8, appliedTick: 60, order: 0 },
      { colony: 0, key: 6, value: 1.5, appliedTick: 60, order: 1 },
      { colony: 0, key: 5, value: 0.9, appliedTick: 60, order: 2 },
    ],
  );
  assert.equal(commandsAt(log, 90).length, 1);

  const replay = await createReplayStrategist(log);
  assert.equal(replay.replayable, true);
  await replay.load();
  assert.deepEqual(replay.commandsAt(30), []);
  assert.deepEqual(replay.commandsAt(60), at60);
  assert.deepEqual(await replay.decide(makeStats({ tick: 30 })), []);
  const decided60 = await replay.decide(makeStats({ tick: 60 }));
  assert.deepEqual(
    decided60.map(({ tool, value }) => ({ tool, value })),
    [
      { tool: "set_foragers", value: 0.9 },
      { tool: "set_scent", value: 1.5 },
    ],
  );

  assert.throws(() => recorder.recordApplied({ decisionIndex: 0, colony: 0, key: "5", value: 0.5, appliedTick: 60 }));
  assert.throws(() => recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 99, value: 0.5, appliedTick: 60 }));
  assert.throws(() => recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 5, value: 1.5, appliedTick: 60 }));
  assert.throws(() => recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 5, value: 0.5, appliedTick: -1 }));
  assert.throws(() => recorder.recordApplied({ decisionIndex: 0, colony: -1, key: 5, value: 0.5, appliedTick: 60 }));

  replay.dispose();
  strategist.dispose();
});

test("recordings without applied-command data are not replayable; an empty run is", async () => {
  const recorder = createDecisionRecorder(scriptedInfo);
  recorder.record({
    stats: makeStats({ tick: 30 }),
    actions: [{ tool: "set_foragers", value: 0.7, reason: "old recording" }],
    valid: true,
    durationMs: 10,
  });

  const logNoApplied = recorder.exportLog();
  assert.equal(logNoApplied.decisions.length, 1);
  assert.equal(logNoApplied.applied.length, 0);

  const legacyLog = { format: 1, model: logNoApplied.model, decisions: logNoApplied.decisions };

  const empty = checkReplayable(logNoApplied);
  assert.deepEqual([empty.replayable, empty.status, empty.appliedCount], [true, "empty", 0]);
  assert.deepEqual(commandsAt(logNoApplied, 30), [], "must not guess from decision.tick");
  const emptyReplay = await createReplayStrategist(logNoApplied);
  await emptyReplay.load();
  assert.equal(emptyReplay.replayStatus, "empty");
  assert.deepEqual(await emptyReplay.decide(makeStats({ tick: 30 })), []);

  const check = checkReplayable(legacyLog);
  assert.equal(check.status, "no-applied-data");
  assert.equal(check.replayable, false);
  assert.ok(check.reason && check.reason.length > 0);
  assert.deepEqual(commandsAt(legacyLog, 30), [], "must not guess from decision.tick");

  const statuses = [];
  const replay = await createReplayStrategist(legacyLog, { onStatus: (s) => statuses.push(s) });
  assert.equal(replay.replayable, false);
  assert.ok(replay.replayError);
  await replay.load();
  assert.equal(statuses.at(-1)?.state, "not_replayable");
  assert.equal(statuses.at(-1)?.replayable, false);
  assert.deepEqual(replay.commandsAt(30), []);
  assert.deepEqual(await replay.decide(makeStats({ tick: 30 })), []);
  replay.dispose();
});
