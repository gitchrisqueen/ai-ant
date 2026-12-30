import test from "node:test";
import assert from "node:assert/strict";
import {
  QUALITY_LEVELS,
  qualityPreset,
  percentile,
  parseQualityMode,
  createQualityController,
  WARMUP_MS,
  RESIZE_IGNORE_MS,
  UP_COOLDOWN_MS,
} from "./quality.js";

function feedSecond(ctrl, startMs, opts, frames = 10) {
  let last = null;
  const step = 1000 / frames;
  for (let i = 0; i <= frames; i++) {
    last = ctrl.record({ now: startMs + i * step, ...opts });
  }
  return last;
}

test("quality presets match docs/graphics.md section 4", () => {
  assert.equal(QUALITY_LEVELS.length, 4);
  assert.deepEqual(
    QUALITY_LEVELS.map((q) => [q.level, q.name, q.maxDpr, q.shadows, q.shine, q.closeSheet, q.halfScent, q.software]),
    [
      [0, "Software", 1, false, false, false, false, true],
      [1, "Light", 1, false, false, false, true, false],
      [2, "Balanced", 1.5, false, false, true, false, false],
      [3, "Full", 2, true, true, true, false, false],
    ],
  );
  assert.equal(qualityPreset(99).level, 3);
  assert.equal(qualityPreset(-5).level, 0);
  assert.equal(percentile([10, 2, 8, 4, 6], 0.75), 8);
});

test("starts at Balanced (2) with GPU and Software (0) without GPU", () => {
  const gpu = createQualityController({ hasGpu: true, hasGpuTimer: true, startMs: 0 });
  assert.equal(gpu.level, 2);
  assert.equal(gpu.preset.name, "Balanced");
  assert.equal(gpu.mode, "auto");

  const cpu = createQualityController({ hasGpu: false, startMs: 0 });
  assert.equal(cpu.level, 0);
  assert.equal(cpu.preset.name, "Software");
  assert.equal(parseQualityMode("3", false), 0);
  cpu.setMode("3", 5000);
  assert.equal(cpu.level, 0);
});

test("ignores first 2 s, hidden tabs, and 1 s after resizing", () => {
  const ctrl = createQualityController({ hasGpu: true, hasGpuTimer: true, startMs: 0 });
  // Slow frames during warmup (0..2000 ms) never drop quality
  feedSecond(ctrl, 0, { cpuRenderMs: 5, gpuMs: 12 });
  feedSecond(ctrl, 1000, { cpuRenderMs: 5, gpuMs: 12 });
  assert.equal(ctrl.level, 2);

  // 1 slow second after warmup is not enough (needs 2 in a row)
  feedSecond(ctrl, WARMUP_MS, { cpuRenderMs: 5, gpuMs: 12 });
  assert.equal(ctrl.level, 2);

  // Resize resets window and ignores the next 1 s
  ctrl.noteResize(WARMUP_MS + 1000);
  feedSecond(ctrl, WARMUP_MS + 1000, { cpuRenderMs: 5, gpuMs: 12 });
  assert.equal(ctrl.level, 2);

  // Hidden tab clears counters
  ctrl.record({ now: WARMUP_MS + 2500, cpuRenderMs: 5, gpuMs: 12, hidden: true });
  feedSecond(ctrl, WARMUP_MS + 3000, { cpuRenderMs: 5, gpuMs: 12 });
  assert.equal(ctrl.level, 2);

  // Second consecutive slow second after ignore window drops from 2 -> 1
  const res = feedSecond(ctrl, WARMUP_MS + 4000, { cpuRenderMs: 5, gpuMs: 12 });
  assert.equal(res.changed, true);
  assert.equal(ctrl.level, 1);
});

test("with GPU timer: forced load drops in 2 s; stepping up waits 10 s, 60 s cooldown, max twice per visit", () => {
  const ctrl = createQualityController({ hasGpu: true, hasGpuTimer: true, startMs: 0 });
  let t = WARMUP_MS;

  // Forced load: 12 ms total -> drops 2 -> 1 in 2 seconds (<= 3 s requirement)
  feedSecond(ctrl, t, { cpuRenderMs: 2, gpuMs: 10 });
  t += 1000;
  assert.equal(ctrl.level, 2);
  const dropped = feedSecond(ctrl, t, { cpuRenderMs: 2, gpuMs: 10 });
  t += 1000;
  assert.equal(dropped.changed, true);
  assert.equal(ctrl.level, 1);

  // Fast frames (< 4 ms) for 30 s right after drop: blocked by 60 s cooldown
  for (let s = 0; s < 30; s++) {
    feedSecond(ctrl, t, { cpuRenderMs: 0.5, gpuMs: 1.5 });
    t += 1000;
  }
  assert.equal(ctrl.level, 1);

  // Finish the 60 s cooldown and run fast frames -> steps up 1 -> 2 (up #1)
  while (t < WARMUP_MS + 2000 + UP_COOLDOWN_MS + 1000) {
    feedSecond(ctrl, t, { cpuRenderMs: 0.5, gpuMs: 1.5 });
    t += 1000;
  }
  assert.equal(ctrl.level, 2);
  assert.equal(ctrl.upsUsed, 1);

  // Another 10 s fast -> steps up 2 -> 3 (up #2)
  for (let s = 0; s < 10; s++) {
    feedSecond(ctrl, t, { cpuRenderMs: 0.5, gpuMs: 1.5 });
    t += 1000;
  }
  assert.equal(ctrl.level, 3);
  assert.equal(ctrl.upsUsed, 2);

  // Drop again (3 -> 2), then wait 90 s of fast frames -> never steps up a third time
  feedSecond(ctrl, t, { cpuRenderMs: 3, gpuMs: 10 }); t += 1000;
  feedSecond(ctrl, t, { cpuRenderMs: 3, gpuMs: 10 }); t += 1000;
  assert.equal(ctrl.level, 2);
  for (let s = 0; s < 90; s++) {
    feedSecond(ctrl, t, { cpuRenderMs: 0.5, gpuMs: 1.0 });
    t += 1000;
  }
  assert.equal(ctrl.level, 2);
  assert.equal(ctrl.upsUsed, 2);
});

test("without GPU timer: drops after 3 s of frame gaps > 1.4x interval unless engine > 8 ms, never raises", () => {
  const ctrl = createQualityController({ hasGpu: true, hasGpuTimer: false, startMs: 0 });
  let t = WARMUP_MS;

  // Engine-bound (simMs = 11 ms > 8 ms): does NOT drop drawing quality
  for (let s = 0; s < 5; s++) {
    feedSecond(ctrl, t, { rafDeltaMs: 30, simMs: 11 });
    t += 1000;
  }
  assert.equal(ctrl.level, 2);

  // Draw-bound (rafDeltaMs = 28 ms > 1.4 * 16.67 ms, simMs = 2 ms <= 8 ms): drops on 3rd second
  feedSecond(ctrl, t, { rafDeltaMs: 28, simMs: 2 }); t += 1000;
  assert.equal(ctrl.level, 2);
  feedSecond(ctrl, t, { rafDeltaMs: 28, simMs: 2 }); t += 1000;
  assert.equal(ctrl.level, 2);
  const res = feedSecond(ctrl, t, { rafDeltaMs: 28, simMs: 2 }); t += 1000;
  assert.equal(res.changed, true);
  assert.equal(ctrl.level, 1);

  // Fast frames for 90 s: never raises without a GPU timer
  for (let s = 0; s < 90; s++) {
    feedSecond(ctrl, t, { rafDeltaMs: 16.6, simMs: 1 });
    t += 1000;
  }
  assert.equal(ctrl.level, 1);
});

test("no flicker over 5 simulated minutes under borderline or alternating load", () => {
  // 1. Brief 1 s spikes and mid-band (5-8 ms) fluctuations for 5 minutes: zero transitions.
  const calm = createQualityController({ hasGpu: true, hasGpuTimer: true, startMs: 0 });
  let t = WARMUP_MS;
  let calmChanges = 0;
  for (let sec = 0; sec < 300; sec++) {
    const cost = sec % 7 === 0 ? 11 : sec % 2 === 0 ? 5.5 : 7.5;
    if (feedSecond(calm, t, { cpuRenderMs: 1, gpuMs: cost - 1 }).changed) calmChanges++;
    t += 1000;
  }
  assert.equal(calmChanges, 0, "brief spikes and mid-band costs cause zero switches");

  // 2. Extreme alternating slow/fast load for 5 minutes: at most 2 raises total, never within 60 s of a drop.
  const ctrl = createQualityController({ hasGpu: true, hasGpuTimer: true, startMs: 0 });
  t = WARMUP_MS;
  let lastDrop = -Infinity;
  let raises = 0;
  for (let sec = 0; sec < 300; sec++) {
    const slow = Math.floor(sec / 15) % 2 === 1;
    const cost = slow ? 11 : 2.5;
    const res = feedSecond(ctrl, t, { cpuRenderMs: 1, gpuMs: cost - 1 });
    if (res.changed) {
      if (res.level < res.prevLevel) lastDrop = t + 1000;
      else {
        raises++;
        assert.ok(t + 1000 - lastDrop >= UP_COOLDOWN_MS, "raise respected 60 s cooldown after drop");
      }
    }
    t += 1000;
  }
  assert.ok(raises <= 2, `at most 2 auto raises per visit, got ${raises}`);
});

test("manual menu override locks level until returned to auto", () => {
  const ctrl = createQualityController({ hasGpu: true, hasGpuTimer: true, startMs: 0 });
  ctrl.setMode("3", 100);
  assert.equal(ctrl.level, 3);
  assert.equal(ctrl.mode, 3);
  let t = WARMUP_MS + RESIZE_IGNORE_MS;
  for (let s = 0; s < 5; s++) {
    feedSecond(ctrl, t, { cpuRenderMs: 5, gpuMs: 20 });
    t += 1000;
  }
  assert.equal(ctrl.level, 3, "manual Full stays locked under load");

  ctrl.setMode("auto", t);
  assert.equal(ctrl.mode, "auto");
  assert.equal(ctrl.level, 2);
});

test("software level paces to 30 fps, drops to 15 fps above 33 ms and half size above 66 ms", () => {
  const ctrl = createQualityController({ hasGpu: false, startMs: 0 });
  assert.equal(ctrl.level, 0);
  assert.equal(ctrl.softwareFps, 30);
  assert.equal(ctrl.densityLimit(), 1);

  assert.equal(ctrl.shouldDraw(100), true);
  ctrl.noteDraw(100);
  assert.equal(ctrl.shouldDraw(116), false, "throttles at 30 fps");
  assert.equal(ctrl.shouldDraw(116, true), true, "forced redraws bypass pacing");
  assert.equal(ctrl.shouldDraw(134), true);

  // Draw times above 33 ms -> 15 fps
  feedSecond(ctrl, 1000, { cpuRenderMs: 42 }, 6);
  assert.equal(ctrl.softwareFps, 15);
  assert.equal(ctrl.densityLimit(), 1);

  // Draw times above 66 ms -> 15 fps and half size
  const scaled = feedSecond(ctrl, 2000, { cpuRenderMs: 75 }, 6);
  assert.equal(scaled.scaleChanged, true);
  assert.equal(ctrl.softwareFps, 15);
  assert.equal(ctrl.softwareHalf, true);
  assert.equal(ctrl.densityLimit(), 0.5);

  // Fast software frames recover size and rate
  const recovered = feedSecond(ctrl, 3000, { cpuRenderMs: 14 }, 6);
  assert.equal(recovered.scaleChanged, true);
  assert.equal(ctrl.softwareHalf, false);
  assert.equal(ctrl.softwareFps, 30);
  assert.equal(ctrl.densityLimit(), 1);
});
