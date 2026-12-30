import test from "node:test";
import assert from "node:assert/strict";
import { parseCliArgs, summarizeSamples, formatReport } from "../tools/draw-bench.mjs";

test("parseCliArgs defaults to field and nest at 3 zooms and 200, 1000, 5000 ants", () => {
  const cfg = parseCliArgs([], {}, "linux");
  assert.deepEqual(cfg.ants, [200, 1000, 5000]);
  assert.deepEqual(cfg.zooms, [1, 3, 8]);
  assert.deepEqual(cfg.views, ["field", "nest"]);
  assert.equal(cfg.dpr, 1);
  assert.equal(cfg.samples, 15);
  assert.equal(cfg.headless, true, "headless automatically on Linux without DISPLAY");

  const mac = parseCliArgs(["--quick", "--levels", "--theme", "dark"], {}, "darwin");
  assert.equal(mac.samples, 5);
  assert.equal(mac.levels, true);
  assert.equal(mac.theme, "dark");
  assert.equal(mac.headless, false, "visible Chrome by default on macOS");
});

test("summarizeSamples computes median, p95 and stability flag", () => {
  const steady = summarizeSamples([2.0, 2.1, 2.0, 2.1, 2.0, 2.1]);
  assert.ok(Math.abs(steady.medianMs - 2.05) < 1e-6);
  assert.equal(steady.p95Ms, 2.1);
  assert.equal(steady.unstable, false);

  const drifting = summarizeSamples([2.0, 2.0, 2.0, 5.0, 5.0, 5.0]);
  assert.equal(drifting.unstable, true);
});

test("formatReport labels software drawing clearly and prints field and nest rows", () => {
  const text = formatReport({
    commit: "abc1234",
    timestamp: "2026-12-30T00:00:00.000Z",
    isSoftware: true,
    backend: "canvas2d",
    rendererInfo: "Canvas 2D software fallback",
    hasGpuTimer: false,
    fieldSize: { w: 1728, h: 1080 },
    nestSize: { w: 960, h: 540 },
    dpr: 1,
    theme: "light",
    samples: 5,
    rows: [
      { view: "field", ants: 200, nestAnts: 0, zoom: 1, quality: "Software(0)", medianMs: 4.12, p95Ms: 5.01, gpuMs: null, note: "" },
      { view: "nest", ants: 5000, nestAnts: 2000, zoom: 8, quality: "Canvas2D", medianMs: 6.45, p95Ms: 7.2, gpuMs: null, note: "" },
    ],
  });
  assert.match(text, /SOFTWARE DRAWING \(no hardware GPU\)/);
  assert.match(text, /field\s+200\s+-\s+1x\s+Software\(0\)\s+4\.12\s+5\.01\s+-/);
  assert.match(text, /nest\s+5000\s+2000\s+8x\s+Canvas2D\s+6\.45\s+7\.20\s+-/);
});
