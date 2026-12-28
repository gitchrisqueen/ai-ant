import test from "node:test";
import assert from "node:assert/strict";

import {
  info,
  manifest,
  createStrategist,
  describeDownload,
  checkAvailability,
  CHOICES,
  METHODS,
  describeColony,
  buildChoiceMessages,
  pickLetter,
  choiceFor,
  HEALTH_CASES,
  DECISION_CASES,
  judgeHealth,
  createScriptedStrategist,
  decideScripted,
  scriptedInfo,
  validateActions,
  parseModelOutput,
  validateManifest,
  buildPromptMessages,
  parseStats,
  createDecisionRecorder,
  createReplayStrategist,
  commandsAt,
  checkReplayable,
  TOOLS,
  CONSTRAINED_JSON_SCHEMA,
} from "./index.js";
import { getAdapter, listRuntimes } from "./adapters/index.js";
import * as transformersAdapter from "./adapters/transformers.js";

// Node has no WebGPU. Most tests need a browser that does.
const goodGpu = { requestAdapter: async () => ({ features: new Set(["shader-f16"]) }) };
const setGpu = (gpu) => Object.defineProperty(globalThis.navigator, "gpu", { value: gpu, configurable: true });
setGpu(goodGpu);

// A model that may still run on the processor, for the consent tests.
const cpuCapable = () => ({
  ...manifest.models[0],
  needs: { wasm: true },
  downloadBytesCpu: 412494159,
  promptFormat: { ...manifest.models[0].promptFormat, dtypeCpu: "q4" },
});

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
  // Mean genes 0..7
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

function createMockWorker({ onDecide, failLoad = false, delayMs = 0 } = {}) {
  let terminated = false;
  const sent = [];
  const worker = {
    sent,
    get terminated() {
      return terminated;
    },
    onmessage: null,
    onerror: null,
    postMessage(msg) {
      sent.push(msg);
      const reply = (payload) => {
        if (terminated) return;
        if (typeof worker.onmessage === "function") {
          worker.onmessage({ data: payload });
        }
      };
      const schedule = (fn) => (delayMs > 0 ? setTimeout(fn, delayMs) : queueMicrotask(fn));

      if (msg.type === "load") {
        schedule(() => {
          if (failLoad) {
            reply({ id: msg.id, type: "error", message: "simulated load failure" });
          } else {
            reply({ type: "status", status: { state: "loading", progress: 100 } });
            reply({ id: msg.id, type: "loaded", device: "wasm", dtype: "q4" });
          }
        });
      } else if (msg.type === "decide") {
        schedule(() => {
          const out = onDecide ? onDecide(msg) : "A";
          if (out && typeof out === "object" && out.error) {
            reply({ id: msg.id, type: "error", message: out.error });
          } else {
            reply({ id: msg.id, type: "result", results: [{ rawText: out }], durationMs: 12.5 });
          }
        });
      }
    },
    terminate() {
      terminated = true;
    },
  };
  return worker;
}

test("contract info export has required fields and pinned revision", () => {
  const required = ["name", "model", "version", "license", "source", "downloadBytes", "runtime", "revision"];
  for (const key of required) {
    assert.ok(Object.hasOwn(info, key), `info missing ${key}`);
  }
  assert.match(info.revision, /^[0-9a-f]{40}$/i);
  assert.equal(typeof info.downloadBytes, "number");
  assert.ok(info.downloadBytes > 0 && info.downloadBytes < 2_000_000_000);
  assert.equal(info.license, "Apache-2.0");
});

test("models.json manifest validates cleanly and every entry has an adapter", () => {
  const res = validateManifest(manifest);
  assert.equal(res.ok, true, `manifest errors: ${res.errors.join("; ")}`);
  assert.ok(manifest.models.length >= 2);
  for (const m of manifest.models) {
    const adapter = getAdapter(m.runtime);
    assert.equal(typeof adapter.load, "function");
    assert.equal(typeof adapter.generate, "function");
    assert.equal(typeof adapter.dispose, "function");
  }
  assert.ok(listRuntimes().includes("transformers.js"));
  assert.ok(listRuntimes().includes("wllama"));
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

  const parsedMap = parseModelOutput(
    JSON.stringify({
      set_brood_feed: { value: 0.4, reason: "moderate brood" },
      set_foragers: { value: 0.85, reason: "low food" },
    })
  );
  assert.equal(parsedMap.ok, true);
  assert.deepEqual(parsedMap.actions, [
    { tool: "set_foragers", value: 0.85, reason: "low food" },
    { tool: "set_brood_feed", value: 0.4, reason: "moderate brood" },
  ]);

  const parsedEmptyObj = parseModelOutput("{}");
  assert.equal(parsedEmptyObj.ok, true);
  assert.deepEqual(parsedEmptyObj.actions, []);

  const parsedWrapper = parseModelOutput(
    JSON.stringify({
      actions: [{ tool: "set_scent", value: 1.25, reason: "good trail" }],
    })
  );
  assert.equal(parsedWrapper.ok, true);
  assert.equal(parsedWrapper.actions.length, 1);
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

  const badTopKey = parseModelOutput('{"set_temperature":{"value":0.5,"reason":"warm"}}');
  assert.equal(badTopKey.ok, false);
});

test("checker rejects bad numbers (out of range, NaN, Infinity, non-numbers)", () => {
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

  assert.equal(parseModelOutput('{"set_foragers":{"value":1.2,"reason":"too high"}}').ok, false);
  assert.equal(parseModelOutput('{"set_scent":{"value":-0.5,"reason":"negative"}}').ok, false);
  assert.equal(parseModelOutput('{"set_brood_feed":{"value":"0.5","reason":"string num"}}').ok, false);
});

test("checker rejects extra fields at every nesting level and malformed untrusted text", () => {
  const extraInAction = validateActions([
    { tool: "set_foragers", value: 0.5, reason: "ok", extra: 1 },
  ]);
  assert.equal(extraInAction.ok, false);

  const extraInMapEntry = parseModelOutput(
    '{"set_foragers":{"value":0.5,"reason":"ok","colony":0}}'
  );
  assert.equal(extraInMapEntry.ok, false);

  const extraInTopMap = parseModelOutput(
    '{"set_foragers":{"value":0.5,"reason":"ok"},"notes":"hi"}'
  );
  assert.equal(extraInTopMap.ok, false);

  const extraInWrapper = parseModelOutput(
    '{"actions":[{"tool":"set_foragers","value":0.5,"reason":"ok"}],"meta":1}'
  );
  assert.equal(extraInWrapper.ok, false);

  const missingReason = validateActions([{ tool: "set_foragers", value: 0.5 }]);
  assert.equal(missingReason.ok, false);

  const emptyReason = validateActions([{ tool: "set_foragers", value: 0.5, reason: "   " }]);
  assert.equal(emptyReason.ok, false);

  const controlReason = validateActions([{ tool: "set_foragers", value: 0.5, reason: "bad\nline" }]);
  assert.equal(controlReason.ok, false);

  const malformed = [
    "",
    "   ",
    "not json",
    '```json\n{"set_foragers":{"value":0.5,"reason":"ok"}}\n```',
    '{"set_foragers":{"value":0.5,"reason":"ok"}} trailing text',
    "42",
    '"hello"',
    "null",
    null,
    undefined,
    123,
    "x".repeat(5000),
  ];
  for (const raw of malformed) {
    const r = parseModelOutput(raw);
    assert.equal(r.ok, false);
    assert.deepEqual(r.actions, []);
  }
});

test("scripted strategist gives valid actions across diverse sample colony stats", async () => {
  const statuses = [];
  const strategist = await createScriptedStrategist({ onStatus: (s) => statuses.push(s) });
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

    // Deterministic check
    const again = decideScripted(sc.stats, sc.history);
    assert.deepEqual(again, actions);
  }

  // Dead colony returns []
  const dead = await strategist.decide(makeStats({ ants: 0, eggs: 0, larvae: 0, pupae: 0, food: 0 }), []);
  assert.deepEqual(dead, []);

  strategist.dispose();
  assert.deepEqual(await strategist.decide(makeStats(), []), []);
});

test("AI strategist loads worker lazily only on load(), returns [] before load, and rejects bad worker output", async () => {
  let workerSpawns = 0;
  let nextRaw = "E";
  let activeWorker = null;
  const statuses = [];
  const recorder = createDecisionRecorder(info);

  const strategist = await createStrategist({
    onStatus: (s) => statuses.push(s),
    onDecision: (d) => recorder.record(d),
    workerFactory: () => {
      workerSpawns++;
      activeWorker = createMockWorker({ onDecide: () => nextRaw });
      return activeWorker;
    },
  });

  // Before load(): zero workers spawned, decide() returns []
  assert.equal(workerSpawns, 0);
  assert.deepEqual(await strategist.decide(makeStats(), []), []);
  assert.equal(workerSpawns, 0);

  // Now call load()
  await strategist.load();
  assert.equal(workerSpawns, 1);
  assert.equal(activeWorker.sent[0].type, "load");
  assert.equal(activeWorker.sent[0].entry.revision, info.revision);
  assert.equal(statuses.at(-1)?.state, "ready");

  // Valid model output -> validated actions
  const s1 = makeStats({ tick: 600, food: 60 });
  const h1 = makeHistory([{ tick: 450, food: 90 }]);
  const actions1 = await strategist.decide(s1, h1);
  assert.deepEqual(actions1, [{ tool: "set_scent", value: 1.6, reason: "E: lay stronger trails to the food" }]);

  // Untrusted bad model outputs -> [] without crashing
  for (const bad of [
    "Z",
    "AB",
    '{"set_foragers":{"value":99,"reason":"invalid range"}}',
    "",
    { error: "OOM inside worker" },
  ]) {
    nextRaw = bad;
    const out = await strategist.decide(makeStats({ tick: 750 }), h1);
    assert.deepEqual(out, []);
  }

  // Page applies actions at a later tick (e.g. decided at tick 600, applied at tick 645)
  recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 5, value: 0.75, appliedTick: 645 });
  recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 6, value: 1.4, appliedTick: 645 });

  // Verify decision recorder captured all decisions + applied commands with model & revision
  const log = recorder.exportLog();
  assert.equal(log.format, 1);
  assert.equal(log.model.revision, info.revision);
  assert.equal(log.decisions.length, 6);
  assert.equal(log.decisions[0].valid, true);
  assert.equal(log.decisions[1].valid, false);
  assert.equal(log.applied.length, 2);

  // Replay strategist replays at appliedTick (645), NOT decision tick (600)
  const replay = await createReplayStrategist(log);
  assert.equal(replay.replayable, true);
  await replay.load();
  assert.deepEqual(await replay.decide(s1), [], "must not replay at decision tick 600");
  const atApplied = await replay.decide(makeStats({ tick: 645 }));
  assert.deepEqual(
    atApplied.map(({ tool, value }) => ({ tool, value })),
    [
      { tool: "set_foragers", value: 0.75 },
      { tool: "set_scent", value: 1.4 },
    ]
  );
  assert.deepEqual(await replay.decide(makeStats({ tick: 9999 })), []);
  replay.dispose();

  // Dispose terminates worker and returns [] afterwards
  strategist.dispose();
  assert.equal(activeWorker.terminated, true);
  assert.deepEqual(await strategist.decide(makeStats({ tick: 900 }), []), []);
});

test("overlapping decide() calls do not pile up and fallbackOnError activates scripted fallback", async () => {
  const strategist = await createStrategist({
    workerFactory: () => createMockWorker({ delayMs: 30 }),
  });
  await strategist.load();

  const p1 = strategist.decide(makeStats({ tick: 300 }), []);
  const p2 = strategist.decide(makeStats({ tick: 330 }), []);
  assert.deepEqual(await p2, [], "overlapping call should resolve immediately to []");
  const r1 = await p1;
  assert.equal(r1.length, 1);
  strategist.dispose();

  const fbStatuses = [];
  const fb = await createStrategist({
    fallbackOnError: true,
    onStatus: (s) => fbStatuses.push(s),
    workerFactory: () => createMockWorker({ failLoad: true }),
  });
  await fb.load();
  assert.equal(fbStatuses.at(-1)?.state, "fallback");
  const fbActions = await fb.decide(makeStats({ tick: 300, food: 15 }), []);
  assert.equal(validateActions(fbActions).ok, true);
  assert.ok(fbActions.length >= 1);
  fb.dispose();
});

test("prompt builder handles Float32Array stats, 12-entry history, and malformed input safely", () => {
  const history = [];
  for (let i = 0; i < 15; i++) {
    history.push({ tick: i * 150, stats: makeStats({ tick: i * 150, food: 200 - i * 5, delivered: i * 10 }) });
  }
  const current = makeStats({ tick: 2250, food: 110, delivered: 160 });
  const msgs = buildPromptMessages(current, history, { lastApplied: { set_foragers: 0.7 } });
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, "system");
  assert.equal(msgs[1].role, "user");
  assert.ok(msgs[1].content.includes("t=2250"));
  assert.ok(msgs[1].content.includes("Last set: set_foragers=0.7"));
  // Keep prompt compact for small local models
  assert.ok(msgs[0].content.length + msgs[1].content.length < 1400);

  // Malformed stats never throw
  const safe = parseStats(null);
  assert.equal(safe.tick, 0);
  assert.equal(safe.ants, 0);
  assert.equal(Object.keys(TOOLS).length, 3);
  assert.equal(CONSTRAINED_JSON_SCHEMA.additionalProperties, false);
});

test("Finding A: decision timeout terminates wedged worker, prevents pile-up, and reloads from cache", async () => {
  const workers = [];
  const statuses = [];
  let releaseReload = null;

  const strategist = await createStrategist({
    timeoutMs: 25,
    loadStallTimeoutMs: 500,
    onStatus: (s) => statuses.push(s),
    workerFactory: () => {
      const idx = workers.length;
      let terminated = false;
      const sent = [];
      const w = {
        idx,
        sent,
        get terminated() {
          return terminated;
        },
        onmessage: null,
        onerror: null,
        postMessage(msg) {
          sent.push(msg);
          const reply = (payload) => {
            if (!terminated && typeof w.onmessage === "function") {
              w.onmessage({ data: payload });
            }
          };
          if (msg.type === "load") {
            if (idx === 0) {
              queueMicrotask(() => reply({ id: msg.id, type: "loaded", device: "wasm", dtype: "q4" }));
            } else {
              // Hold reload until test verifies calls during reload are blocked
              releaseReload = () => reply({ id: msg.id, type: "loaded", device: "wasm", dtype: "q4" });
            }
          } else if (msg.type === "decide") {
            if (idx === 0) {
              // Hang forever on first worker to trigger timeout
            } else {
              queueMicrotask(() =>
                reply({
                  id: msg.id,
                  type: "result",
                  results: [{ rawText: "B" }],
                  durationMs: 4,
                })
              );
            }
          }
        },
        terminate() {
          terminated = true;
        },
      };
      workers.push(w);
      return w;
    },
  });

  await strategist.load();
  assert.equal(workers.length, 1);

  // Trigger a decision that hangs and times out
  const timedOutRes = await strategist.decide(makeStats({ tick: 300 }), []);
  assert.deepEqual(timedOutRes, []);

  // First worker must be terminated and only ever received 1 load + 1 decide (no pile-up!)
  assert.equal(workers[0].terminated, true);
  assert.deepEqual(
    workers[0].sent.map((m) => m.type),
    ["load", "decide"]
  );
  assert.ok(statuses.some((s) => s.state === "reloading"));
  assert.equal(workers.length, 2, "fresh worker should be spawned to reload from cache");

  // Further decide() calls while reloading must return [] and NOT send decide to either worker
  assert.deepEqual(await strategist.decide(makeStats({ tick: 450 }), []), []);
  assert.deepEqual(await strategist.decide(makeStats({ tick: 600 }), []), []);
  assert.deepEqual(
    workers[0].sent.map((m) => m.type),
    ["load", "decide"]
  );
  assert.deepEqual(
    workers[1].sent.map((m) => m.type),
    ["load"]
  );

  // Finish reload from cache and verify decisions resume cleanly
  releaseReload();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(statuses.at(-1)?.state, "ready");
  assert.equal(statuses.at(-1)?.reloaded, true);

  const nextRes = await strategist.decide(makeStats({ tick: 750 }), []);
  assert.deepEqual(nextRes, [{ tool: "set_foragers", value: 0.45, reason: "B: keep more ants inside the nest" }]);
  strategist.dispose();
});

test("Finding A: load timeout measures lack of progress (stall), not total time", async () => {
  // 1. Progress keeps arriving every 15ms for ~75ms (> 35ms stallTimeout) -> succeeds!
  let slowWorker = null;
  const okStrategist = await createStrategist({
    loadStallTimeoutMs: 40,
    workerFactory: () => {
      let terminated = false;
      const w = {
        get terminated() {
          return terminated;
        },
        onmessage: null,
        onerror: null,
        postMessage(msg) {
          if (msg.type === "load") {
            let step = 0;
            const iv = setInterval(() => {
              if (terminated) {
                clearInterval(iv);
                return;
              }
              step++;
              if (step < 5) {
                w.onmessage?.({ data: { type: "status", status: { state: "loading", progress: step * 20 } } });
              } else {
                clearInterval(iv);
                w.onmessage?.({ data: { id: msg.id, type: "loaded", device: "wasm", dtype: "q4" } });
              }
            }, 15);
          }
        },
        terminate() {
          terminated = true;
        },
      };
      slowWorker = w;
      return w;
    },
  });
  await okStrategist.load();
  assert.equal(slowWorker.terminated, false);
  okStrategist.dispose();

  // 2. No progress arrives for > 30ms -> rejects as stalled and terminates worker
  let stalledWorker = null;
  const stalledStrategist = await createStrategist({
    loadStallTimeoutMs: 30,
    workerFactory: () => {
      let terminated = false;
      const w = {
        get terminated() {
          return terminated;
        },
        onmessage: null,
        onerror: null,
        postMessage() {
          // Never sends status or loaded
        },
        terminate() {
          terminated = true;
        },
      };
      stalledWorker = w;
      return w;
    },
  });
  await assert.rejects(stalledStrategist.load(), /stalled/i);
  assert.equal(stalledWorker.terminated, true);
  stalledStrategist.dispose();
});

test("Finding A: dispose() cancels an in-flight load and rejects load() instead of marking ready", async () => {
  let hangingWorker = null;
  const statuses = [];
  const strategist = await createStrategist({
    loadStallTimeoutMs: 5000,
    onStatus: (s) => statuses.push(s),
    workerFactory: () => {
      let terminated = false;
      const w = {
        get terminated() {
          return terminated;
        },
        onmessage: null,
        onerror: null,
        postMessage() {
          // Hang load indefinitely
        },
        terminate() {
          terminated = true;
        },
      };
      hangingWorker = w;
      return w;
    },
  });

  const loadPromise = strategist.load();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(hangingWorker.terminated, false);

  strategist.dispose();
  assert.equal(hangingWorker.terminated, true);
  await assert.rejects(loadPromise, (err) => err?.code === "CANCELLED" || err?.name === "AbortError");
  assert.equal(statuses.some((s) => s.state === "ready"), false);
  assert.equal(statuses.at(-1)?.state, "disposed");
});

test("Finding B: recordApplied and commandsAt replay at appliedTick in original order, never guessing", async () => {
  const recorder = createDecisionRecorder(info);
  const strategist = await createStrategist({
    onDecision: (d) => recorder.record(d),
    workerFactory: () =>
      createMockWorker({
        onDecide: () => "A",
      }),
  });
  await strategist.load();

  // Decided at tick 30
  const actions = await strategist.decide(makeStats({ tick: 30, food: 20 }), []);
  assert.equal(actions.length, 1);

  // Applied at tick 60, with multiple commands on the exact same appliedTick (including same key order)
  recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 5, value: 0.8, appliedTick: 60 });
  recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 6, value: 1.5, appliedTick: 60 });
  recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 5, value: 0.9, appliedTick: 60 });
  recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 7, value: 0.3, appliedTick: 90 });

  const log = recorder.exportLog();
  assert.equal(checkReplayable(log).replayable, true);

  // Pure commandsAt(recording, tick): nothing at decision tick 30, all 3 in original order at appliedTick 60
  assert.deepEqual(commandsAt(log, 30), []);
  const at60 = commandsAt(log, 60);
  assert.deepEqual(
    at60.map(({ colony, key, value, appliedTick, order }) => ({ colony, key, value, appliedTick, order })),
    [
      { colony: 0, key: 5, value: 0.8, appliedTick: 60, order: 0 },
      { colony: 0, key: 6, value: 1.5, appliedTick: 60, order: 1 },
      { colony: 0, key: 5, value: 0.9, appliedTick: 60, order: 2 },
    ]
  );
  assert.equal(commandsAt(log, 90).length, 1);

  // Replay strategist also exposes pure commandsAt(tick) and replays by appliedTick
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
    ]
  );

  // Validation rejects bad applied entries
  assert.throws(() => recorder.recordApplied({ decisionIndex: 0, colony: 0, key: "5", value: 0.5, appliedTick: 60 }));
  assert.throws(() => recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 99, value: 0.5, appliedTick: 60 }));
  assert.throws(() => recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 5, value: 1.5, appliedTick: 60 }));
  assert.throws(() => recorder.recordApplied({ decisionIndex: 0, colony: 0, key: 5, value: 0.5, appliedTick: -1 }));
  assert.throws(() => recorder.recordApplied({ decisionIndex: 0, colony: -1, key: 5, value: 0.5, appliedTick: 60 }));

  replay.dispose();
  strategist.dispose();
});

test("Finding B: recordings without applied-command data are not replayable; an empty run is", async () => {
  const recorder = createDecisionRecorder(info);
  recorder.record({
    stats: makeStats({ tick: 30 }),
    actions: [{ tool: "set_foragers", value: 0.7, reason: "old recording" }],
    valid: true,
    durationMs: 10,
  });

  // Exported log has decisions at tick 30, but zero applied commands
  const logNoApplied = recorder.exportLog();
  assert.equal(logNoApplied.decisions.length, 1);
  assert.equal(logNoApplied.applied.length, 0);

  // Also test legacy shape with missing `applied` property altogether
  const legacyLog = { format: 1, model: logNoApplied.model, decisions: logNoApplied.decisions };

  const empty = checkReplayable(logNoApplied);
  assert.deepEqual([empty.replayable, empty.status, empty.appliedCount], [true, "empty", 0]);
  assert.deepEqual(commandsAt(logNoApplied, 30), [], "must not guess from decision.tick");
  const emptyReplay = await createReplayStrategist(logNoApplied);
  await emptyReplay.load();
  assert.equal(emptyReplay.replayStatus, "empty");
  assert.deepEqual(await emptyReplay.decide(makeStats({ tick: 30 })), []);

  for (const rec of [legacyLog]) {
    assert.equal(checkReplayable(rec).status, "no-applied-data");
    const check = checkReplayable(rec);
    assert.equal(check.replayable, false);
    assert.ok(check.reason && check.reason.length > 0);
    assert.deepEqual(commandsAt(rec, 30), [], "must not guess from decision.tick");

    const statuses = [];
    const replay = await createReplayStrategist(rec, { onStatus: (s) => statuses.push(s) });
    assert.equal(replay.replayable, false);
    assert.ok(replay.replayError);
    await replay.load();
    assert.equal(statuses.at(-1)?.state, "not_replayable");
    assert.equal(statuses.at(-1)?.replayable, false);
    assert.deepEqual(replay.commandsAt(30), []);
    assert.deepEqual(await replay.decide(makeStats({ tick: 30 })), []);
    replay.dispose();
  }
});

test("describeDownload reports both sizes, pinned source and pinned runtime", () => {
  const d = describeDownload();
  assert.equal(d.downloadBytesWebgpu, 364630301);
  assert.equal(d.downloadBytesCpu, null);
  assert.equal(d.requiresWebgpu, true);
  assert.equal(d.revision, info.revision);
  assert.equal(d.source, info.source);
  for (const m of manifest.models) {
    const each = describeDownload(m.id);
    assert.ok(each.runtimeSources.length > 0, m.id);
    for (const url of each.runtimeSources) {
      const pin = url.includes("/onnxruntime-web@") ? "1.31.1" : each.runtimeVersion;
      assert.ok(url.includes(`@${pin}/`), `${url} is not pinned to ${pin}`);
    }
  }
});

test("a failed WebGPU start never downloads the CPU model unless the callback returns true", async () => {
  const entry = cpuCapable();
  const run = async (onConfirmFallbackDownload) => {
    const devices = [];
    const promise = transformersAdapter.load(entry, {
      onConfirmFallbackDownload,
      detectDeviceFn: async () => "webgpu",
      importRuntime: async () => ({
        env: {},
        pipeline: async (_task, _source, opts) => {
          devices.push(opts.device);
          if (opts.device === "webgpu") throw new Error("no adapter");
          return { tokenizer: {} };
        },
      }),
    });
    const error = await promise.then(() => null, (e) => e);
    return { devices, error };
  };

  for (const callback of [undefined, () => false, () => "yes", () => Promise.reject(new Error("x"))]) {
    const { devices, error } = await run(callback);
    assert.deepEqual(devices, ["webgpu"]);
    assert.equal(error?.code, "FALLBACK_DOWNLOAD_DECLINED");
  }

  let asked = null;
  const approved = await run(async (details) => {
    asked = details;
    return true;
  });
  assert.equal(approved.error, null);
  assert.deepEqual(approved.devices, ["webgpu", "wasm"]);
  assert.equal(asked.downloadBytes, 412494159);
});

test("the fallback question is relayed from the worker to the page and defaults to no", async () => {
  for (const [callback, expected] of [[undefined, false], [async () => true, true]]) {
    let reply = null;
    const strategist = await createStrategist({
      onConfirmFallbackDownload: callback,
      workerFactory: () => {
        let loadId = null;
        const w = {
          onmessage: null,
          onerror: null,
          postMessage(msg) {
            if (msg.type === "load") {
              loadId = msg.id;
              queueMicrotask(() => w.onmessage?.({ data: { type: "confirm-fallback", confirmId: 1, details: {} } }));
            } else if (msg.type === "confirm-reply") {
              reply = msg.approved;
              const data = msg.approved
                ? { id: loadId, type: "loaded", device: "wasm" }
                : { id: loadId, type: "error", message: "declined", code: "FALLBACK_DOWNLOAD_DECLINED" };
              queueMicrotask(() => w.onmessage?.({ data }));
            }
          },
          terminate() {},
        };
        return w;
      },
    });
    const error = await strategist.load().then(() => null, (e) => e);
    assert.equal(reply, expected);
    assert.equal(error?.code ?? null, expected ? null : "FALLBACK_DOWNLOAD_DECLINED");
    strategist.dispose();
  }
});

test("a reload after a timeout asks the worker for the device that already loaded", async () => {
  const loads = [];
  const strategist = await createStrategist({
    timeoutMs: 20,
    workerFactory: () => {
      const w = {
        onmessage: null,
        onerror: null,
        postMessage(msg) {
          if (msg.type !== "load") return; // decide hangs
          loads.push(msg.device);
          queueMicrotask(() => w.onmessage?.({ data: { id: msg.id, type: "loaded", device: "wasm" } }));
        },
        terminate() {},
      };
      return w;
    },
  });
  await strategist.load();
  await strategist.decide(makeStats({ tick: 300 }), []);
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(loads, [undefined, "wasm"]);
  strategist.dispose();
});

test("load() can be retried after the worker factory throws", async () => {
  let calls = 0;
  const strategist = await createStrategist({
    workerFactory: () => {
      calls++;
      throw new Error("no workers");
    },
  });
  await assert.rejects(strategist.load(), /no workers/);
  await assert.rejects(strategist.load(), /no workers/);
  assert.equal(calls, 2);
  strategist.dispose();
});

test("a repeat load downloads an uncached model only when the callback returns true", async () => {
  const entry = cpuCapable();
  const run = async ({ cached, onConfirmDownload, requireDownloadConsent = true }) => {
    let downloads = 0;
    const error = await transformersAdapter
      .load(entry, {
        requireDownloadConsent,
        onConfirmDownload,
        isCached: async () => (typeof cached === "function" ? cached() : cached),
        detectDeviceFn: async () => "wasm",
        importRuntime: async () => ({ env: {}, pipeline: async () => (downloads++, { tokenizer: {} }) }),
      })
      .then(() => null, (e) => e);
    return { downloads, code: error?.code ?? null };
  };
  const blocked = () => {
    throw new Error("cache blocked");
  };
  for (const cached of [false, blocked]) {
    for (const cb of [undefined, () => false, () => "yes"]) {
      assert.deepEqual(await run({ cached, onConfirmDownload: cb }), { downloads: 0, code: "DOWNLOAD_DECLINED" });
    }
    assert.deepEqual(await run({ cached, onConfirmDownload: async () => true }), { downloads: 1, code: null });
  }
  assert.deepEqual(await run({ cached: true }), { downloads: 1, code: null });
  assert.deepEqual(await run({ cached: false, requireDownloadConsent: false }), { downloads: 1, code: null });
});

test("the reload after a timeout and a later load() both require consent; the first load does not", async () => {
  const flags = [];
  const answers = [];
  const statuses = [];
  const strategist = await createStrategist({
    timeoutMs: 20,
    onStatus: (s) => statuses.push(s),
    workerFactory: () => {
      let loadId = null;
      const w = {
        onmessage: null,
        onerror: null,
        postMessage(msg) {
          const send = (data) => queueMicrotask(() => w.onmessage?.({ data }));
          if (msg.type === "load") {
            loadId = msg.id;
            flags.push(msg.requireConsent);
            if (msg.requireConsent) send({ type: "confirm-download", confirmId: 1, details: {} });
            else send({ id: msg.id, type: "loaded", device: "wasm" });
          } else if (msg.type === "confirm-reply") {
            answers.push(msg.approved);
            send({ id: loadId, type: "error", message: "declined", code: "DOWNLOAD_DECLINED" });
          }
        },
        terminate() {},
      };
      return w;
    },
  });
  await strategist.load();
  await strategist.decide(makeStats({ tick: 300 }), []);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(statuses.at(-1)?.code, "DOWNLOAD_DECLINED");
  await assert.rejects(strategist.load(), /declined/);
  assert.deepEqual(flags, [false, true, true]);
  assert.deepEqual(answers, [false, false]);
  strategist.dispose();
});

test("reloads stop after three timeouts in a row, and a good answer resets the count", async () => {
  for (const fallbackOnError of [false, true]) {
    let hang = true;
    let workers = 0;
    const statuses = [];
    const strategist = await createStrategist({
      timeoutMs: 15,
      fallbackOnError,
      onStatus: (s) => statuses.push(s),
      workerFactory: () => {
        workers++;
        const w = {
          onmessage: null,
          onerror: null,
          postMessage(msg) {
            const send = (data) => queueMicrotask(() => w.onmessage?.({ data }));
            if (msg.type === "load") send({ id: msg.id, type: "loaded", device: "wasm" });
            else if (!hang) send({ id: msg.id, type: "result", rawText: "{}", durationMs: 1 });
          },
          terminate() {},
        };
        return w;
      },
    });
    const decide = async () => {
      const out = await strategist.decide(makeStats({ tick: 300, food: 15 }), []);
      await new Promise((r) => setTimeout(r, 5));
      return out;
    };
    await strategist.load();
    await decide();
    await decide();
    hang = false;
    await decide(); // resets the count
    hang = true;
    await decide();
    await decide();
    assert.equal(statuses.at(-1).state, "ready");
    await decide();
    const last = statuses.at(-1);
    assert.equal(last.state, fallbackOnError ? "fallback" : "stopped");
    assert.equal(last.reason, "repeated-timeouts");
    assert.equal(workers, 5, "no reload after the third timeout in a row");
    const after = await decide();
    assert.equal(after.length > 0, fallbackOnError);
    assert.equal(workers, 5);
    strategist.dispose();
  }
});

test("the adapter imports the same transformers build that structured output imports", () => {
  for (const entry of manifest.models.filter((m) => m.runtime === "transformers.js")) {
    const { tfUrl } = transformersAdapter.runtimeUrls(entry);
    assert.equal(tfUrl, `https://cdn.jsdelivr.net/npm/@huggingface/transformers@${entry.runtimeVersion}/+esm`);
    assert.equal(describeDownload(entry.id).runtimeSources.filter((u) => u.includes("/transformers@")).length, 1);
  }
});

test("without usable WebGPU the default model is not available and nothing is fetched", async () => {
  const cases = [
    [undefined, /no WebGPU/],
    [{ requestAdapter: async () => null }, /no usable graphics adapter/],
    [{ requestAdapter: async () => Promise.reject(new Error("x")) }, /no usable graphics adapter/],
    [{ requestAdapter: async () => ({ features: new Set() }) }, /shader-f16/],
  ];
  for (const [gpu, reason] of cases) {
    setGpu(gpu);
    const availability = await checkAvailability();
    assert.equal(availability.available, false);
    assert.match(availability.reason, reason);

    let workers = 0;
    const strategist = await createStrategist({ workerFactory: () => (workers++, createMockWorker()) });
    await assert.rejects(strategist.load(), (e) => e.code === "NOT_AVAILABLE" && reason.test(e.message));
    assert.equal(workers, 0, "no worker, so no download");
    strategist.dispose();

    let imports = 0;
    await assert.rejects(
      transformersAdapter.load(manifest.models[0], { importRuntime: async () => (imports++, {}) }),
      (e) => e.code === "NOT_AVAILABLE"
    );
    assert.equal(imports, 0);
  }
  setGpu(goodGpu);
  assert.equal((await checkAvailability()).available, true);
});

test("the default model never falls back to the processor", async () => {
  const entry = manifest.models[0];
  assert.equal(entry.needs.wasm, false);
  assert.equal(entry.downloadBytesCpu, undefined);
  assert.equal(entry.promptFormat.dtypeCpu, undefined);
  const devices = [];
  let asked = 0;
  const error = await transformersAdapter
    .load(entry, {
      onConfirmFallbackDownload: () => (asked++, true),
      importRuntime: async () => ({
        env: {},
        pipeline: async (_t, _s, opts) => {
          devices.push(opts.device);
          throw new Error("gpu start failed");
        },
      }),
    })
    .then(() => null, (e) => e);
  assert.match(error.message, /gpu start failed/);
  assert.deepEqual(devices, ["webgpu"]);
  assert.equal(asked, 0);
  await assert.rejects(transformersAdapter.load(entry, { device: "wasm" }), (e) => e.code === "NOT_AVAILABLE");
});

test("restart limit: three timeouts mean three workers created and three stopped", async () => {
  let created = 0;
  let stopped = 0;
  const strategist = await createStrategist({
    timeoutMs: 15,
    workerFactory: () => {
      created++;
      let terminated = false;
      const w = {
        onmessage: null,
        onerror: null,
        postMessage(msg) {
          if (msg.type === "load") {
            queueMicrotask(() => w.onmessage?.({ data: { id: msg.id, type: "loaded", device: "webgpu" } }));
          } // decide never answers
        },
        terminate() {
          if (!terminated) stopped++;
          terminated = true;
        },
      };
      return w;
    },
  });
  await strategist.load();
  const seen = [];
  for (let i = 0; i < 6; i++) {
    await strategist.decide(makeStats({ tick: 300 + i }), []);
    await new Promise((r) => setTimeout(r, 5));
    seen.push([created, stopped]);
  }
  // Timeouts 1 and 2 replace the worker; timeout 3 stops it and starts none.
  assert.deepEqual(seen, [[2, 1], [3, 2], [3, 3], [3, 3], [3, 3], [3, 3]]);
  strategist.dispose();
  assert.deepEqual([created, stopped], [3, 3]);
});

test("there are 4 to 8 lettered choices and each maps to a checked command", () => {
  assert.ok(CHOICES.length >= 4 && CHOICES.length <= 8);
  for (const c of CHOICES) {
    const picked = choiceFor(c.letter);
    assert.equal(validateActions(picked.actions).ok, true);
    assert.deepEqual([picked.actions[0].tool, picked.actions[0].value], [c.tool, c.value]);
  }
  assert.equal(choiceFor("Z"), null);
});

test("a starving colony and a rich colony are described differently, in words", () => {
  const starving = makeStats({ food: 8, carrying: 1, larvae: 40 });
  const rich = makeStats({ food: 260, carrying: 32, larvae: 2, eggs: 1, pupae: 1 });
  assert.match(describeColony(starving), /starving/);
  assert.match(describeColony(rich), /rich/);
  const user = buildChoiceMessages(starving)[1].content;
  for (const c of CHOICES) assert.ok(user.includes(`${c.letter}: ${c.text}`));
});

test("the letter comes from the scores, with the model's standing preference removed", () => {
  const baseline = { A: 9, B: 1, C: 1, D: 1, E: 1, F: 1 };
  const scores = { A: 10, B: 2, C: 5, D: 2, E: 2, F: 2 };
  assert.deepEqual(pickLetter({ scores, baseline }), { letter: "C", plainLetter: "A" });
  assert.deepEqual(pickLetter({ scores }), { letter: "A", plainLetter: "A" });
  assert.equal(pickLetter({ rawText: '"D"' }).letter, "D");
  assert.equal(pickLetter({ rawText: "the answer is D" }).letter, null);
});

test("the recording keeps the letter, the choice, the command and the raw output", async () => {
  const recorder = createDecisionRecorder(info);
  const strategist = await createStrategist({
    onDecision: (d) => recorder.record(d),
    workerFactory: () => {
      const w = {
        onmessage: null,
        onerror: null,
        postMessage(msg) {
          const send = (data) => queueMicrotask(() => w.onmessage?.({ data }));
          if (msg.type === "load") send({ id: msg.id, type: "loaded", device: "webgpu" });
          else {
            assert.equal(msg.jobs[0].letters.join(""), "ABCDEF");
            assert.equal(msg.jobs[1].once, true);
            const scores = { A: 3, B: 0, C: 0, D: 0, E: 0, F: 0 };
            const flat = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
            const results = [{ rawText: "The", scores, top: [{ token: "The", score: 9 }] }, { scores: flat }];
            send({ id: msg.id, type: "result", results, durationMs: 1 });
          }
        },
        terminate() {},
      };
      return w;
    },
  });
  await strategist.load();
  await strategist.decide(makeStats({ tick: 300, food: 8 }), []);
  const [d] = recorder.exportLog().decisions;
  assert.equal(d.letter, "A");
  assert.equal(d.choice, "send more ants out to find food");
  assert.deepEqual(d.command, { tool: "set_foragers", value: 0.9 });
  assert.equal(d.raw.text, "The");
  assert.equal(d.raw.scores.A, 3);
  strategist.dispose();
});

test("the adapter removes every token except the allowed letters", async () => {
  const vocab = ["The", "A", "B", "C", "{", "D"];
  let templated = 0;
  const seen = [];
  const handle = {
    entry: manifest.models[0],
    generator: Object.assign(
      async (prompt, options) => {
        assert.equal(prompt, "<templated 1>");
        assert.equal(options.add_special_tokens, false);
        assert.equal(options.max_new_tokens, 1);
        const logits = { data: Float32Array.from([9, 1, 4, 2, 8, 0]) };
        options.logits_processor[0]([[1n, 2n, 3n]], logits);
        seen.push(Array.from(logits.data));
      },
      {
        tokenizer: {
          encode: (t) => [vocab.indexOf(t)],
          decode: ([id]) => vocab[id],
          apply_chat_template: () => `<templated ${++templated}>`,
        },
      }
    ),
  };
  const jobs = [{ messages: [], letters: ["A", "B", "C", "D"] }];
  const [out] = (await transformersAdapter.generate(handle, { jobs })).results;
  assert.deepEqual(seen[0], [-Infinity, 1, 4, 2, -Infinity, 0]);
  assert.equal(out.rawText, "The");
  assert.deepEqual(out.scores, { A: 1, B: 4, C: 2, D: 0 });
  assert.deepEqual([out.prompt, out.inputTokens, out.readIndex], ["<templated 1>", 3, 2]);
});

const healthResults = (topFor, nonFinite = { nan: 0, inf: 0 }) =>
  [...HEALTH_CASES, ...DECISION_CASES].map((c) => ({
    name: c.name,
    expect: c.expect,
    allowed: c.allowed,
    top: topFor(c).map((token) => ({ token, score: 1 })),
    nonFinite,
  }));
const rightToken = (c) => (c.allowed ? "B" : ` ${c.expect[0].toUpperCase()}${c.expect.slice(1)}`);

test("the health check passes right answers and fails noise or non-finite numbers", () => {
  const good = judgeHealth(healthResults((c) => [rightToken(c), "x"]));
  assert.deepEqual([good.healthy, good.passes], [true, 6]);
  assert.equal(judgeHealth(healthResults(() => [" migrationBuilder", ".Getenv", "gunta"])).healthy, false);
  assert.equal(judgeHealth(healthResults((c) => [rightToken(c)], { nan: 1, inf: 0 })).healthy, false);
  assert.equal(judgeHealth(healthResults((c) => [rightToken(c)], { nan: 0, inf: 3 })).healthy, false);
  assert.equal(judgeHealth([]).healthy, false);
});

test("the adapter health check asks plain and templated prompts and counts bad numbers", async () => {
  const prompts = [];
  const handle = {
    entry: manifest.models[0],
    generator: Object.assign(
      async (prompt, options) => {
        prompts.push(prompt);
        options.logits_processor[0]([[1n]], { data: Float32Array.from([1, NaN, Infinity]) });
      },
      { tokenizer: { decode: () => "noise", apply_chat_template: ([m]) => `<user>${m.content}` } }
    ),
  };
  const health = await transformersAdapter.healthCheck(handle);
  assert.equal(prompts[0], "The capital of France is");
  assert.ok(prompts[1].startsWith("<user>What is the capital of France?"));
  assert.deepEqual([health.healthy, health.nonFinite], [false, 16]);
});

test("load() refuses a model that fails the health check and can fall back to Scripted", async () => {
  const unhealthy = judgeHealth(healthResults(() => ["noise"]));
  const factory = (loads) => () => {
    const w = {
      onmessage: null,
      onerror: null,
      postMessage(msg) {
        if (msg.type !== "load") return;
        loads.push(msg.healthCheck);
        queueMicrotask(() => w.onmessage?.({ data: { id: msg.id, type: "loaded", device: "webgpu", health: unhealthy } }));
      },
      terminate() {},
    };
    return w;
  };
  const strategist = await createStrategist({ workerFactory: factory([]) });
  await assert.rejects(strategist.load(), (e) => e.code === "MODEL_UNHEALTHY" && /Scripted/.test(e.message));
  assert.deepEqual(await strategist.decide(makeStats(), []), []);
  strategist.dispose();

  const fallback = await createStrategist({ workerFactory: factory([]), fallbackOnError: true });
  await fallback.load();
  assert.ok((await fallback.decide(makeStats({ food: 8 }), [])).length > 0);
  fallback.dispose();

  const bench = await createStrategist({ workerFactory: factory([]), allowUnhealthy: true });
  await bench.load();
  bench.dispose();
});

test("the health check fails the recorded q4f16 output and passes the recorded q4 output", () => {
  // Recorded on an AMD gcn-4 card. q4f16 passed the short questions (5 of 6) yet put noise
  // first on decision prompts. q4 passed 5 of 6 and put "B" first on every decision.
  const run = (decisionTop) =>
    judgeHealth(
      healthResults((c) => (c.allowed ? decisionTop : c.name === "rhyme, chat" ? ["x"] : [rightToken(c)]))
    );
  for (const noise of [" migrationBuilder", "icker"]) {
    const q4f16 = run([noise]);
    assert.deepEqual([q4f16.passes, q4f16.decisionPasses, q4f16.healthy], [5, 0, false]);
  }
  const q4 = run(["B", "F", "E", "A", "D"]);
  assert.deepEqual([q4.passes, q4.decisionPasses, q4.healthy], [5, 2, true]);
});

test("failed q4f16 weights are replaced by q4 only after an explicit yes", async () => {
  const bad = judgeHealth(healthResults(() => ["noise"]));
  const good = judgeHealth(healthResults((c) => [rightToken(c)]));
  const run = async (onConfirmAlternateDownload, q4Health = good) => {
    const loads = [];
    const strategist = await createStrategist({
      onConfirmAlternateDownload,
      workerFactory: () => {
        const w = {
          onmessage: null,
          onerror: null,
          postMessage(msg) {
            if (msg.type !== "load") return;
            const dtype = msg.entry.promptFormat.dtypeWebgpu;
            loads.push([dtype, msg.requireConsent]);
            const health = dtype === "q4" ? q4Health : bad;
            queueMicrotask(() => w.onmessage?.({ data: { id: msg.id, type: "loaded", device: "webgpu", health } }));
          },
          terminate() {},
        };
        return w;
      },
    });
    const error = await strategist.load().then(() => null, (e) => e);
    strategist.dispose();
    return { loads, code: error?.code ?? null };
  };

  for (const no of [undefined, () => false, () => "yes", async () => Promise.reject(new Error("x"))]) {
    assert.deepEqual(await run(no), { loads: [["q4f16", false]], code: "MODEL_UNHEALTHY" });
  }
  let asked = null;
  const yes = (details) => ((asked = details), true);
  assert.deepEqual(await run(yes), { loads: [["q4f16", false], ["q4", false]], code: null });
  assert.deepEqual([asked.dtype, asked.downloadBytes], ["q4", 412494159]);
  assert.equal(describeDownload().alternateDownloadBytes, 412494159);
  // q4 can fail too: refused, and not asked a third time
  assert.deepEqual(await run(yes, bad), { loads: [["q4f16", false], ["q4", false]], code: "MODEL_UNHEALTHY" });
});

test("dispose() while the q4 question is open cancels the load and downloads nothing more", async () => {
  let workers = 0;
  let asked;
  const opened = new Promise((r) => (asked = r));
  const bad = judgeHealth(healthResults(() => ["noise"]));
  const strategist = await createStrategist({
    onConfirmAlternateDownload: () => (asked(), new Promise(() => {})),
    workerFactory: () => {
      workers++;
      const w = {
        onmessage: null,
        onerror: null,
        postMessage(msg) {
          if (msg.type === "load") {
            queueMicrotask(() => w.onmessage?.({ data: { id: msg.id, type: "loaded", device: "webgpu", health: bad } }));
          }
        },
        terminate() {},
      };
      return w;
    },
  });
  const loading = strategist.load();
  await opened;
  strategist.dispose();
  await assert.rejects(loading, (e) => e.code === "CANCELLED");
  assert.equal(workers, 1);
});

test("the fixed set is scored against answers written beforehand, and the advisor sets the bar", async () => {
  const { SITUATIONS, scoreAnswers, advisorLetters } = await import("./sensible.js");
  for (const s of SITUATIONS) {
    assert.ok(s.accept.length > 0 && s.accept.every((l) => !s.never.includes(l)), s.name);
  }
  const starving = SITUATIONS.find((s) => s.name === "starving");
  assert.deepEqual([starving.accept, starving.never.includes("B")], [["A", "C"], true]);
  const rich = SITUATIONS.find((s) => s.name === "rich, many young");
  assert.deepEqual([rich.accept, rich.never], [["D", "B"], ["C"]]);
  assert.equal(scoreAnswers(SITUATIONS.map((s) => [s.accept[0]])).n, SITUATIONS.length);
  assert.deepEqual(scoreAnswers(SITUATIONS.map((s) => [s.accept[0], s.never[0]])), { n: 0, of: 10, never: 10 });
  assert.equal(scoreAnswers(SITUATIONS.map((s) => advisorLetters(s.stats, s.history))).n, 7);
  for (const letter of ["A", "B", "C", "D", "E", "F"]) {
    assert.ok(scoreAnswers(SITUATIONS.map(() => [letter])).n <= 5, letter);
  }
});

test("a replacement worker must pass the health check, and non-finite logits reject a decision", async () => {
  const good = judgeHealth(healthResults((c) => [rightToken(c)]));
  const bad = judgeHealth(healthResults((c) => [rightToken(c)], { nan: 1, inf: 0 }));
  const scores = { A: 9, B: 0, C: 0, D: 0, E: 0, F: 0 };
  // The first worker passes and then hangs. Its replacement answers with finite letter
  // scores beside non-finite logits.
  const run = async (replacementHealth) => {
    const checks = [];
    const records = [];
    let workers = 0;
    const strategist = await createStrategist({
      timeoutMs: 20,
      onDecision: (d) => records.push(d),
      workerFactory: () => {
        const n = workers++;
        const w = {
          onmessage: null,
          onerror: null,
          postMessage(msg) {
            const send = (data) => queueMicrotask(() => w.onmessage?.({ data }));
            if (msg.type === "load") {
              checks.push(msg.healthCheck);
              const health = n === 0 ? good : replacementHealth;
              send({ id: msg.id, type: "loaded", device: "webgpu", health });
            } else if (n > 0) {
              const nonFinite = { nan: 3, inf: 0 };
              const results = [{ rawText: "A", scores }, { scores, nonFinite }]; // any one job is enough
              send({ id: msg.id, type: "result", results, durationMs: 1 });
            }
          },
          terminate() {},
        };
        return w;
      },
    });
    await strategist.load();
    await strategist.decide(makeStats({ tick: 300 }), []);
    await new Promise((r) => setTimeout(r, 10));
    const actions = await strategist.decide(makeStats({ tick: 450 }), []);
    strategist.dispose();
    return { checks, actions, last: records.at(-1) };
  };

  const refused = await run(bad);
  assert.deepEqual(refused.checks, [true, true]);
  assert.deepEqual(refused.actions, [], "an unchecked or failed replacement must not steer");

  const rejected = await run(good);
  assert.deepEqual(rejected.actions, [], "non-finite logits reject the decision");
  assert.equal(rejected.last.valid, false);
  assert.match(rejected.last.error, /non-finite/);
});

const scoresFor = (letters, favourite) => Object.fromEntries(letters.map((l) => [l, l === favourite ? 5 : 0]));

test("yes/no asks one question per action and picks the one most favoured", () => {
  const jobs = METHODS["yes-no"].jobs(makeStats({ food: 8 }), []);
  assert.equal(jobs.length, CHOICES.length);
  assert.ok(jobs[0].messages[1].content.includes("Should the colony send more ants out to find food?"));
  const results = jobs.map((_, i) => ({ scores: { Yes: i === 2 ? 4 : 1, No: 1 } }));
  assert.equal(METHODS["yes-no"].pick(results).letter, "C");
  assert.equal(METHODS["yes-no"].pick([]).letter, null);
});

test("two-way comparisons use both orders, so favouring one position cancels out", () => {
  const jobs = METHODS["two-way"].jobs(makeStats(), []);
  assert.equal(jobs.length, 30);
  // A model that always says "A" gives every action the same total.
  const positional = METHODS["two-way"].pick(jobs.map((j) => ({ scores: scoresFor(j.letters, "A") })));
  for (const v of Object.values(positional.values)) assert.ok(Math.abs(v - 5) < 1e-9);
  // A model that wants stronger trails wins it wherever it is listed.
  const wanted = "lay stronger trails to the food";
  const trails = jobs.map((j) => {
    const text = j.messages[1].content;
    return { scores: scoresFor(j.letters, text.includes(`B: ${wanted}`) ? "B" : "A") };
  });
  assert.equal(METHODS["two-way"].pick(trails).letter, "E");
});

test("decide() sends the jobs of the asked method and applies the picked command", async () => {
  const sent = [];
  const recorder = createDecisionRecorder(info);
  const strategist = await createStrategist({
    onDecision: (d) => recorder.record(d),
    workerFactory: () => {
      const w = {
        onmessage: null,
        onerror: null,
        postMessage(msg) {
          const send = (data) => queueMicrotask(() => w.onmessage?.({ data }));
          if (msg.type === "load") return send({ id: msg.id, type: "loaded", device: "webgpu" });
          sent.push(msg.jobs.length);
          const results = msg.jobs.map((j, i) => ({ scores: scoresFor(j.letters, i === 3 ? "Yes" : "No") }));
          send({ id: msg.id, type: "result", results, durationMs: 1 });
        },
        terminate() {},
      };
      return w;
    },
  });
  await strategist.load();
  const actions = await strategist.decide(makeStats(), [], { method: "yes-no" });
  assert.deepEqual(sent, [6]);
  assert.deepEqual([actions[0].tool, actions[0].value], ["set_brood_feed", 0.85]);
  assert.equal(recorder.exportLog().decisions[0].raw.method, "yes-no");
  strategist.dispose();
});

test("the adapter scores a repeated question once", async () => {
  let asked = 0;
  const handle = {
    entry: manifest.models[0],
    generator: Object.assign(
      async (_prompt, options) => {
        asked++;
        options.logits_processor[0]([[1n]], { data: Float32Array.from([1, 2]) });
      },
      { tokenizer: { encode: (t) => [t === "A" ? 0 : 1], decode: () => "A", apply_chat_template: () => "p" } }
    ),
  };
  const jobs = [
    { messages: [], letters: ["A", "B"] },
    { messages: [], letters: ["A", "B"], once: true },
  ];
  await transformersAdapter.generate(handle, { jobs });
  await transformersAdapter.generate(handle, { jobs });
  assert.equal(asked, 3);
});
