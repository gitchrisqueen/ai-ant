import test from "node:test";
import assert from "node:assert/strict";
import { makeNestScene, summarize, measureBatch } from "../tools/draw-bench-lib.mjs";
import { createNestMotion, findNestAnt, NEST_ANT_STRIDE } from "../web/farm.js";
import { parseCliArgs, softwareNotice, formatReport } from "../tools/draw-bench.mjs";

test("summarize computes median, p95, instability and negative counts", () => {
  const steady = summarize([2.0, 2.1, 2.0, 2.1, 2.0, 2.1]);
  assert.ok(Math.abs(steady.medianMs - 2.05) < 1e-6);
  assert.equal(steady.p95Ms, 2.1);
  assert.equal(steady.unstable, false);
  assert.equal(steady.negatives, 0);

  assert.equal(summarize([2.0, 2.0, 2.0, 5.0, 5.0, 5.0]).unstable, true);
  assert.equal(summarize([-0.5, 1.0, 1.0, 1.0]).negatives, 1);
});

test("measureBatch cancels readback overhead, retries negative diffs and never clips persistent negatives", async () => {
  let clock = 0;
  const steady = await measureBatch({
    draw: (n) => { clock += n * 2.5; },
    wait: () => { clock += 10; },
    now: () => clock,
    samples: 6, nLo: 8, nHi: 24,
  });
  assert.ok(Math.abs(steady.medianMs - 2.5) < 1e-9);
  assert.equal(steady.negatives, 0);
  assert.equal(steady.retries, 0);

  let reads = 0;
  clock = 0;
  const recovered = await measureBatch({
    draw: (n) => { clock += n * 2.0; },
    wait: () => { reads++; clock += reads === 3 ? 60 : 5; },
    now: () => clock,
    samples: 2, nLo: 4, nHi: 12, maxRetries: 2,
  });
  assert.equal(recovered.retries, 1);
  assert.equal(recovered.negatives, 0);
  assert.ok(Math.abs(recovered.medianMs - 2.0) < 1e-9);

  let step = 0;
  clock = 0;
  const persistent = await measureBatch({
    draw: (n) => { clock += n * 1.0; },
    wait: () => { step++; clock += step % 3 === 0 ? 50 : 1; },
    now: () => clock,
    samples: 2, nLo: 4, nHi: 12, maxRetries: 1,
  });
  assert.equal(persistent.negatives, 2);
  assert.ok(persistent.samples.every((v) => v < 0));
});

test("makeNestScene writes [id, x, y, direction, carrying] matching web/farm.js", () => {
  const scene = makeNestScene(200);
  const ants = scene.pair[0];
  const motion = createNestMotion();
  const dirs = new Set();
  for (let i = 0; i < scene.nestAntCount; i++) {
    const o = i * NEST_ANT_STRIDE;
    const id = ants[o], x = ants[o + 1], y = ants[o + 2], dir = ants[o + 3], carrying = ants[o + 4];
    assert.ok(dir >= 0 && dir <= 7);
    assert.ok(carrying === 0 || carrying === 1);
    const slot = motion.place(ants, o, 1000, 16, true);
    assert.ok(Math.abs(motion.heading[slot] - ((dir - 2) * Math.PI) / 4) < 1e-5);
    dirs.add(dir);
    assert.deepEqual(findNestAnt({ ants, antCount: scene.nestAntCount }, id), { x: x + 0.5, y: y + 0.5 });
  }
  assert.ok(dirs.size >= 4);
});

test("parseCliArgs refuses bad --samples and softwareNotice handles nest-only and software reasons", () => {
  for (const bad of ["0", "1", "-5", "2.5", "abc", "NaN"]) {
    assert.throws(() => parseCliArgs([`--samples=${bad}`], {}, "linux"), /Invalid --samples/);
  }
  const cfg = parseCliArgs(["--samples", "10", "--json", "out/run.json"], {}, "linux");
  assert.equal(cfg.samples, 10);
  assert.equal(cfg.jsonFile, "out/run.json");

  assert.equal(softwareNotice({ views: ["nest"], requestedBackend: "auto", allowSoftware: false, backend: "webgl2", isSoftware: false }), "nest view only (Canvas 2D)");
  assert.equal(softwareNotice({ views: ["field"], requestedBackend: "canvas2d", allowSoftware: false, backend: "canvas2d", isSoftware: true }), "software drawing was asked for");
  assert.equal(softwareNotice({ views: ["field"], requestedBackend: "webgl", allowSoftware: true, backend: "webgl2", isSoftware: true }), "software drawing was asked for");
  assert.equal(softwareNotice({ views: ["field"], requestedBackend: "auto", allowSoftware: false, backend: "canvas2d", isSoftware: true }), "no GPU was found");
  assert.equal(softwareNotice({ views: ["field"], requestedBackend: "auto", allowSoftware: false, backend: "webgl2", isSoftware: false }), "hardware GPU");

  const text = formatReport({
    commitShort: "ab83662", timestamp: "2026-12-30T00:00:00.000Z", notice: "nest view only (Canvas 2D)",
    browserVersion: "Chrome/145.0", platform: "linux/x64", theme: "light", samples: 5,
    rows: [{ view: "nest", ants: 200, nestAnts: 130, zoom: 8, backend: "canvas2d", dpr: 1, medianMs: 5.5, p95Ms: 6.2, gpuMs: null, renderer: "Canvas 2D", note: "" }],
  });
  assert.match(text, /Mode: nest view only \(Canvas 2D\)/);
  assert.doesNotMatch(text, /hardware GPU/);
});
