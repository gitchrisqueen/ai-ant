// Simple quality levels (Full / Light) and one-way Auto fallback. See docs/graphics.md section 4.

export const QUALITY = Object.freeze({
  full: Object.freeze({ id: "full", name: "Full", maxDpr: 2, shadows: true, shine: true, closeSheet: true, halfScent: false }),
  light: Object.freeze({ id: "light", name: "Light", maxDpr: 1, shadows: false, shine: false, closeSheet: false, halfScent: true }),
});

export const WARMUP_MS = 3000;
export const RESIZE_IGNORE_MS = 1000;
export const WINDOW_MS = 1000;
export const SLOW_DRAW_MS = 9;
export const GAP_DRAW_FLOOR_MS = 4; // frame gaps without slow drawing (e.g. steady 30 Hz screen) never trigger Light
export const SLOW_GAP_MS = 24;
export const ENGINE_LIMIT_MS = 8;
export const SLOW_SECS = 3;
const MIN_SAMPLES = 5;

export function percentile(values, p) {
  if (!values || !values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(s.length * p) - 1))];
}

/**
 * Starts at Full when a GPU is available. Modes: "auto" (default), "full", "light".
 * Auto does one thing: after 3 consecutive slow seconds caused by drawing (not the engine),
 * it switches once to Light and stays there. Never raises automatically, never switches twice.
 */
export function createQuality({ hasGpu = true, hasGpuTimer = false, startMs = 0 } = {}) {
  let mode = "auto";
  let level = "full";
  let switched = false;
  let note = hasGpu ? "" : "Canvas 2D (no GPU)";
  let gpuTimer = Boolean(hasGpu && hasGpuTimer);
  let ignoreUntil = startMs + WARMUP_MS;
  let windowStart = null;
  let draws = [];
  let gaps = [];
  let sims = [];
  let slowSecs = 0;

  const clearWindow = () => { windowStart = null; draws = []; gaps = []; sims = []; };
  const reset = () => { slowSecs = 0; clearWindow(); };

  return {
    get mode() { return mode; },
    get level() { return level; },
    get preset() { return QUALITY[level]; },
    get switched() { return switched; },
    get note() { return note; },

    noteResize(now) {
      ignoreUntil = Math.max(ignoreUntil, now + RESIZE_IGNORE_MS);
      clearWindow();
    },

    noteHidden(hidden, now) {
      reset();
      if (!hidden) ignoreUntil = Math.max(ignoreUntil, now + RESIZE_IGNORE_MS);
    },

    setMode(next, now = 0) {
      const valid = next === "full" || next === "light" ? next : "auto";
      const targetLevel = valid === "light" ? "light" : "full";
      const changed = valid !== mode || targetLevel !== level || switched;
      mode = valid;
      level = targetLevel;
      switched = false;
      note = hasGpu ? "" : "Canvas 2D (no GPU)";
      if (mode === "auto") ignoreUntil = Math.max(ignoreUntil, now + WARMUP_MS);
      reset();
      return changed;
    },

    record({ now, cpuRenderMs = 0, gpuMs = null, rafDeltaMs = 0, simMs = 0, hidden = false, paused = false }) {
      if (hidden) { reset(); return false; }
      if (!hasGpu || mode !== "auto" || switched || paused || now < ignoreUntil) { clearWindow(); return false; }
      if (windowStart === null) windowStart = now;
      if (gpuMs !== null && Number.isFinite(gpuMs)) {
        gpuTimer = true;
        draws.push(Math.max(0, cpuRenderMs) + Math.max(0, gpuMs));
      } else if (!gpuTimer) {
        draws.push(Math.max(0, cpuRenderMs));
      }
      if (rafDeltaMs > 0 && rafDeltaMs < 2000) gaps.push(rafDeltaMs);
      sims.push(Math.max(0, simMs));
      if (now - windowStart < WINDOW_MS) return false;

      const hasDraw = draws.length >= MIN_SAMPLES;
      const p75Draw = hasDraw ? percentile(draws, 0.75) : 0;
      const p75Gap = gaps.length >= MIN_SAMPLES ? percentile(gaps, 0.75) : 0;
      const p75Sim = sims.length >= MIN_SAMPLES ? percentile(sims, 0.75) : 0;
      windowStart = now; draws = []; gaps = []; sims = [];
      if (!hasDraw) return false;

      const slow = gpuTimer
        ? p75Draw > SLOW_DRAW_MS
        : p75Draw > SLOW_DRAW_MS || (p75Gap > SLOW_GAP_MS && p75Draw > GAP_DRAW_FLOOR_MS);
      if (p75Sim <= ENGINE_LIMIT_MS && slow) {
        if (++slowSecs >= SLOW_SECS) {
          level = "light";
          switched = true;
          note = "Switched to Light after slow frames.";
          slowSecs = 0;
          return true;
        }
      } else {
        slowSecs = 0;
      }
      return false;
    },
  };
}
