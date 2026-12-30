import test from "node:test";
import assert from "node:assert/strict";
import { makeNestScene, summarize, measureBatch } from "./shared.js";
import { createNestMotion, findNestAnt, NEST_ANT_STRIDE } from "../web/farm.js";
import { parseCliArgs, softwareNotice, formatReport } from "../tools/draw-bench.mjs";

test("summarize computes median, p95, instability and negative counts", () => {
  const steady = summarize([2.0, 2.1, 2.0, 2.1, 2.0, 2.1]);
  assert.ok(Math.abs(steady.medianMs - 2.05) < 1e-6);
  assert.equal(steady.p95Ms, 2.1);
  assert.equal(steady.unstable, false);
  assert.equal(steady.negatives, 0);

  const drifting = summarize([2.0, 2.0, 2.0, 5.0, 5.0, 5.0]);
  assert.equal(drifting.unstable, true);

  const neg = summarize([-0.5, 1.0, 1.0, 1.0]);
  assert.equal(neg.negatives, 1);
});

test("measureBatch cancels readback overhead, retries negative diffs and never clips persistent negatives", async () => {
  // Fake clock: each draw costs 2.5 ms, each readback costs 10 ms.
  let clock = 0;
  const steady = await measureBatch({
    draw: (n) => { clock += n * 2.5; },
    wait: () => { clock += 10; },
    now: () => clock,
    samples: 6,
    nLo: 8,
    nHi: 24,
  });
  assert.ok(Math.abs(steady.medianMs - 2.5) < 1e-9);
  assert.equal(steady.negatives, 0);
  assert.equal(steady.retries, 0);

  // First attempt has a jitter spike during nLo (negative diff); retry recovers.
  let reads = 0;
  clock = 0;
  const recovered = await measureBatch({
    draw: (n) => { clock += n * 2.0; },
    wait: () => { reads++; clock += reads === 3 ? 60 : 5; }, // spike on the first nLo readback
    now: () => clock,
    samples: 2,
    nLo: 4,
    nHi: 12,
    maxRetries: 2,
  });
  assert.equal(recovered.retries, 1);
  assert.equal(recovered.negatives, 0);
  assert.ok(Math.abs(recovered.medianMs - 2.0) < 1e-9);

  // Persistent negative difference is reported as negative, never clipped to 0.
  let step = 0;
  clock = 0;
  const persistent = await measureBatch({
    draw: (n) => { clock += n * 1.0; },
    wait: () => { step++; clock += step % 3 === 0 ? 50 : 1; }, // nLo always spikes
    now: () => clock,
    samples: 2,
    nLo: 4,
    nHi: 12,
    maxRetries: 1,
  });
  assert.equal(persistent.negatives, 2);
  assert.ok(persistent.samples.every((v) => v < 0), "negative diffs kept raw, never clipped to 0");
});

test("makeNestScene writes [id, x, y, direction, carrying] matching web/farm.js", () => {
  const scene = makeNestScene(200);
  const ants = scene.pair[0];
  const motion = createNestMotion();
  const headings = new Set();
  for (let i = 0; i < scene.nestAntCount; i++) {
    const o = i * NEST_ANT_STRIDE;
    const id = ants[o], x = ants[o + 1], y = ants[o + 2], dir = ants[o + 3], carrying = ants[o + 4];
    assert.ok(dir >= 0 && dir <= 7, `direction in 0..7, got ${dir}`);
    assert.ok(carrying === 0 || carrying === 1, `tunnel carrying must be 0 or 1 (< 2 surface), got ${carrying}`);
    const slot = motion.place(ants, o, 1000, 16, true);
    const expectedAngle = ((dir - 2) * Math.PI) / 4;
    assert.ok(Math.abs(motion.heading[slot] - expectedAngle) < 1e-5);
    headings.add(dir);
    const found = findNestAnt({ ants, antCount: scene.nestAntCount }, id);
    assert.deepEqual(found, { x: x + 0.5, y: y + 0.5 });
  }
  assert.ok(headings.size >= 4, "tunnel ants face multiple directions");
});

test("parseCliArgs, softwareNotice and formatReport distinguish software reasons and show backend/renderer/dpr", () => {
  const cfg = parseCliArgs(["--quick", "--json", "out/run.json"], {}, "linux");
  assert.deepEqual(cfg.ants, [200, 1000, 5000]);
  assert.deepEqual(cfg.zooms, [1, 3, 8]);
  assert.deepEqual(cfg.views, ["field", "nest"]);
  assert.equal(cfg.jsonFile, "out/run.json");
  assert.equal(cfg.headless, true);

  assert.equal(softwareNotice({ requestedBackend: "canvas2d", allowSoftware: false, backend: "canvas2d", isSoftware: true }), "software drawing was asked for");
  assert.equal(softwareNotice({ requestedBackend: "webgl", allowSoftware: true, backend: "webgl2", isSoftware: true }), "software drawing was asked for");
  assert.equal(softwareNotice({ requestedBackend: "auto", allowSoftware: false, backend: "canvas2d", isSoftware: true }), "no GPU was found");
  assert.equal(softwareNotice({ requestedBackend: "auto", allowSoftware: false, backend: "webgl2", isSoftware: false }), "hardware GPU");

  const text = formatReport({
    commitShort: "abc1234", timestamp: "2026-12-30T00:00:00.000Z", notice: "no GPU was found",
    theme: "light", samples: 5,
    rows: [
      { view: "field", ants: 200, nestAnts: 0, zoom: 1, backend: "canvas2d", dpr: 1, medianMs: 8.5, p95Ms: 10.2, gpuMs: null, renderer: "Canvas 2D software fallback", note: "" },
    ],
  });
  assert.match(text, /Mode: no GPU was found/);
  assert.match(text, /canvas2d\s+1\s+8\.50\s+10\.20\s+-\s+Canvas 2D software fallback/);
});
