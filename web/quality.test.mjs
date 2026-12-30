import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { QUALITY, createQuality, WARMUP_MS, RESIZE_IGNORE_MS } from "./quality.js";
import { stepFrame } from "./runlog.js";
import { loadEngine } from "../scenarios/host.mjs";

const WASM = fileURLToPath(new URL("../build/ant.wasm", import.meta.url));

function feedSecond(q, startMs, opts, frames = 10) {
  let switched = false;
  const step = 1000 / frames;
  for (let i = 0; i <= frames; i++) {
    if (q.record({ now: startMs + i * step, ...opts })) switched = true;
  }
  return switched;
}

test("starts at Full with a GPU; Light matches old level 1", () => {
  const q = createQuality({ hasGpu: true, hasGpuTimer: true, startMs: 0 });
  assert.equal(q.mode, "auto");
  assert.equal(q.level, "full");
  assert.deepEqual(q.preset, QUALITY.full);
  assert.equal(QUALITY.full.maxDpr, 2);
  assert.equal(QUALITY.full.shadows, true);
  assert.equal(QUALITY.full.shine, true);
  assert.equal(QUALITY.full.closeSheet, true);
  assert.equal(QUALITY.full.halfScent, false);

  assert.equal(QUALITY.light.maxDpr, 1);
  assert.equal(QUALITY.light.shadows, false);
  assert.equal(QUALITY.light.shine, false);
  assert.equal(QUALITY.light.closeSheet, false);
  assert.equal(QUALITY.light.halfScent, true);
});

test("Auto switches to Light once after 3 slow seconds and stays there", () => {
  const q = createQuality({ hasGpu: true, hasGpuTimer: true, startMs: 0 });
  let t = WARMUP_MS;
  assert.equal(feedSecond(q, t, { cpuRenderMs: 2, gpuMs: 10, simMs: 1 }), false); t += 1000;
  assert.equal(q.level, "full");
  assert.equal(feedSecond(q, t, { cpuRenderMs: 2, gpuMs: 10, simMs: 1 }), false); t += 1000;
  assert.equal(q.level, "full");
  assert.equal(feedSecond(q, t, { cpuRenderMs: 2, gpuMs: 10, simMs: 1 }), true); t += 1000;
  assert.equal(q.level, "light");
  assert.equal(q.switched, true);
  assert.match(q.note, /Light/);

  // Never steps up again even after 120 fast seconds, and never switches a second time.
  for (let s = 0; s < 120; s++) {
    assert.equal(feedSecond(q, t, { cpuRenderMs: 0.5, gpuMs: 1.0, simMs: 1 }), false);
    t += 1000;
  }
  assert.equal(q.level, "light");
  assert.equal(feedSecond(q, t, { cpuRenderMs: 5, gpuMs: 20, simMs: 1 }), false);
  assert.equal(q.level, "light");
});

test("a steady 30 Hz display does not trigger Auto", () => {
  const q = createQuality({ hasGpu: true, hasGpuTimer: false, startMs: 0 });
  let t = WARMUP_MS;
  // 30 Hz = 33.33 ms frame gaps, fast drawing (1.5 ms) -> never drops to Light
  for (let s = 0; s < 30; s++) {
    assert.equal(feedSecond(q, t, { cpuRenderMs: 1.5, rafDeltaMs: 33.33, simMs: 1.5 }, 10), false);
    t += 1000;
  }
  assert.equal(q.level, "full");

  // Slow frame gaps TOGETHER with slow drawing (5.5 ms) for 3 s DO trigger Light
  assert.equal(feedSecond(q, t, { cpuRenderMs: 5.5, rafDeltaMs: 33.33, simMs: 1.5 }, 10), false); t += 1000;
  assert.equal(feedSecond(q, t, { cpuRenderMs: 5.5, rafDeltaMs: 33.33, simMs: 1.5 }, 10), false); t += 1000;
  assert.equal(feedSecond(q, t, { cpuRenderMs: 5.5, rafDeltaMs: 33.33, simMs: 1.5 }, 10), true);
  assert.equal(q.level, "light");
});

test("ignores first 3 s, hidden tabs, paused worlds, 1 s after resize, and engine-bound frames", () => {
  const q = createQuality({ hasGpu: true, hasGpuTimer: true, startMs: 0 });
  // First 3 seconds ignored
  for (let s = 0; s < 3; s++) assert.equal(feedSecond(q, s * 1000, { cpuRenderMs: 4, gpuMs: 12, simMs: 1 }), false);
  assert.equal(q.level, "full");

  // Engine-bound (> 8 ms) ignored
  let t = WARMUP_MS;
  for (let s = 0; s < 5; s++) { assert.equal(feedSecond(q, t, { cpuRenderMs: 4, gpuMs: 12, simMs: 10 }), false); t += 1000; }
  assert.equal(q.level, "full");

  // Paused world ignored
  for (let s = 0; s < 5; s++) { assert.equal(feedSecond(q, t, { cpuRenderMs: 4, gpuMs: 12, simMs: 1, paused: true }), false); t += 1000; }
  assert.equal(q.level, "full");

  // Hidden tab resets streak
  feedSecond(q, t, { cpuRenderMs: 4, gpuMs: 12, simMs: 1 }); t += 1000;
  feedSecond(q, t, { cpuRenderMs: 4, gpuMs: 12, simMs: 1 }); t += 1000;
  q.noteHidden(true, t);
  q.record({ now: t + 100, cpuRenderMs: 4, gpuMs: 12, simMs: 1, hidden: true });
  q.noteHidden(false, t + 500);
  t += 500 + RESIZE_IGNORE_MS;
  assert.equal(feedSecond(q, t, { cpuRenderMs: 4, gpuMs: 12, simMs: 1 }), false); t += 1000;
  assert.equal(q.level, "full");

  // Resize ignores 1 second
  q.noteResize(t);
  assert.equal(feedSecond(q, t, { cpuRenderMs: 4, gpuMs: 12, simMs: 1 }), false); t += 1000;
  assert.equal(q.level, "full");
});

test("manual menu choices (auto, full, light) control the active level", () => {
  const q = createQuality({ hasGpu: true, hasGpuTimer: true, startMs: 0 });
  assert.equal(q.setMode("light", 100), true);
  assert.equal(q.level, "light");
  assert.equal(q.mode, "light");

  assert.equal(q.setMode("full", 200), true);
  assert.equal(q.level, "full");
  assert.equal(q.mode, "full");
  // Manual Full never auto-drops under load
  let t = 5000;
  for (let s = 0; s < 5; s++) { assert.equal(feedSecond(q, t, { cpuRenderMs: 5, gpuMs: 20, simMs: 1 }), false); t += 1000; }
  assert.equal(q.level, "full");

  assert.equal(q.setMode("auto", t), true);
  assert.equal(q.mode, "auto");
  assert.equal(q.level, "full");
});

test("simulation is independent of quality level: same seed and animation times give same ticks and hash", { skip: !existsSync(WASM) && "no build/ant.wasm" }, async () => {
  const engine = await loadEngine(readFileSync(WASM));
  const TICK_MS = 1000 / 30;
  // Deterministic sequence of frame timestamps (2 seconds at 60 Hz with slight realistic jitter)
  const times = Array.from({ length: 120 }, (_, i) => i * 16.67 + (i % 5) * 0.4);

  function runAt(mode) {
    const world = engine.create({ seed: 1155, colonies: 2, brain0: 0, brain1: 1, maxAnts: 5000 });
    const quality = createQuality({ hasGpu: true, startMs: 0 });
    quality.setMode(mode, 0);
    let lastMs = times[0], accum = 0, ticks = 0;
    try {
      for (const now of times) {
        const dt = Math.min(Math.max(0, now - lastMs), 150);
        lastMs = now;
        accum = Math.min(accum + dt, TICK_MS * 2);
        const budget = Math.floor(accum / TICK_MS);
        const done = stepFrame(budget, {
          advance: () => {},
          paused: () => false,
          room: () => 1,
          step: (n) => { ticks = Number(world.step(n)); return true; },
        });
        if (accum > 0) accum -= done * TICK_MS;
        quality.record({ now, cpuRenderMs: mode === "light" ? 1 : 4, rafDeltaMs: dt, simMs: 1 });
      }
      return { ticks, hash: String(world.hash()), level: quality.level };
    } finally {
      world.free();
    }
  }

  const full = runAt("full");
  const light = runAt("light");
  assert.equal(full.level, "full");
  assert.equal(light.level, "light");
  assert.ok(full.ticks > 50);
  assert.equal(full.ticks, light.ticks);
  assert.equal(full.hash, light.hash);
});
