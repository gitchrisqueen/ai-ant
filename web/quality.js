// Drawing quality levels and automatic switching, following docs/graphics.md section 4.
// Pure state machine: no DOM or WebGL references, so tests run directly in Node.

export const QUALITY_LEVELS = Object.freeze([
  Object.freeze({
    level: 0,
    id: "software",
    name: "Software",
    maxDpr: 1,
    shadows: false,
    shine: false,
    closeSheet: false,
    halfScent: false,
    software: true,
  }),
  Object.freeze({
    level: 1,
    id: "light",
    name: "Light",
    maxDpr: 1,
    shadows: false,
    shine: false,
    closeSheet: false,
    halfScent: true,
    software: false,
  }),
  Object.freeze({
    level: 2,
    id: "balanced",
    name: "Balanced",
    maxDpr: 1.5,
    shadows: false,
    shine: false,
    closeSheet: true,
    halfScent: false,
    software: false,
  }),
  Object.freeze({
    level: 3,
    id: "full",
    name: "Full",
    maxDpr: 2,
    shadows: true,
    shine: true,
    closeSheet: true,
    halfScent: false,
    software: false,
  }),
]);

export const WARMUP_MS = 2000;
export const RESIZE_IGNORE_MS = 1000;
export const WINDOW_MS = 1000;
export const DOWN_COST_MS = 9;
export const DOWN_SECS_TIMER = 2;
export const UP_COST_MS = 4;
export const UP_SECS_TIMER = 10;
export const UP_COOLDOWN_MS = 60000;
export const MAX_AUTO_UPS = 2;
export const GAP_FACTOR = 1.4;
export const ENGINE_LIMIT_MS = 8;
export const DOWN_SECS_NO_TIMER = 3;
export const DEFAULT_SCREEN_INTERVAL_MS = 1000 / 60;
export const SOFTWARE_SLOW_MS = 33;
export const SOFTWARE_RECOVER_FPS_MS = 22;
export const SOFTWARE_HALF_MS = 66;
export const SOFTWARE_RECOVER_SIZE_MS = 45;

const MIN_SAMPLES = 5;

export function qualityPreset(level) {
  const n = Number.isFinite(level) ? Math.round(level) : 2;
  return QUALITY_LEVELS[Math.max(0, Math.min(3, n))];
}

/** Nearest-rank percentile of a numeric array, for p in (0, 1]. */
export function percentile(values, p) {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return sorted[idx];
}

export function parseQualityMode(value, hasGpu = true) {
  if (value === "auto" || value === "" || value === null || value === undefined) return "auto";
  const n = Number(value);
  if (!Number.isFinite(n)) return "auto";
  const clamped = Math.max(0, Math.min(hasGpu ? 3 : 0, Math.round(n)));
  return clamped;
}

/**
 * Automatic quality controller.
 * - Starts at Balanced (2) with a GPU, or Software (0) without one.
 * - With a GPU timer: p75(cpu + gpu) > 9 ms for 2 s drops one level;
 *   p75 < 4 ms for 10 s raises one level (at least 60 s after any drop, at most twice per visit).
 * - Without a GPU timer: p75(frame gap) > 1.4 * screen interval for 3 s (while engine p75 <= 8 ms)
 *   drops one level; never raises.
 * - Ignores the first 2 s, hidden tabs, and 1 s after resizing.
 * - At Software (0): paces draws to 30 fps (15 fps above 33 ms) and halves canvas size above 66 ms.
 */
export function createQualityController({
  hasGpu = true,
  hasGpuTimer = false,
  startMs = 0,
  startLevel,
  screenIntervalMs = DEFAULT_SCREEN_INTERVAL_MS,
} = {}) {
  const maxAutoLevel = hasGpu ? 3 : 0;
  let mode = "auto";
  let level = hasGpu ? qualityPreset(startLevel ?? 2).level : 0;
  let gpuTimer = Boolean(hasGpu && hasGpuTimer);
  let reason = hasGpu ? "Auto" : "No GPU";

  let ignoreUntilMs = startMs + WARMUP_MS;
  let windowStartMs = null;
  let costs = [];
  let gaps = [];
  let sims = [];
  let softCosts = [];
  let softWindowStartMs = null;
  let slowSecs = 0;
  let fastSecs = 0;
  let lastDropMs = -Infinity;
  let upsUsed = 0;
  let estimatedIntervalMs = Math.min(DEFAULT_SCREEN_INTERVAL_MS, Math.max(4, screenIntervalMs));

  let softwareFps = 30;
  let softwareHalf = false;
  let lastSoftwareDrawMs = -Infinity;

  function clearWindow() {
    windowStartMs = null;
    costs = [];
    gaps = [];
    sims = [];
  }

  function clearSoftWindow() {
    softWindowStartMs = null;
    softCosts = [];
  }

  function resetCounters() {
    slowSecs = 0;
    fastSecs = 0;
    clearWindow();
  }

  function updateSoftwarePacing(now, cpuRenderMs) {
    if (level !== 0 || !Number.isFinite(cpuRenderMs)) return false;
    if (softWindowStartMs === null) softWindowStartMs = now;
    softCosts.push(cpuRenderMs);
    if (now - softWindowStartMs < WINDOW_MS || softCosts.length < 3) return false;
    const p75 = percentile(softCosts, 0.75);
    softWindowStartMs = now;
    softCosts = [];
    const prevHalf = softwareHalf;
    if (p75 > SOFTWARE_SLOW_MS) softwareFps = 15;
    else if (p75 < SOFTWARE_RECOVER_FPS_MS) softwareFps = 30;
    if (p75 > SOFTWARE_HALF_MS) softwareHalf = true;
    else if (p75 < SOFTWARE_RECOVER_SIZE_MS) softwareHalf = false;
    return softwareHalf !== prevHalf;
  }

  return {
    get level() {
      return level;
    },
    get mode() {
      return mode;
    },
    get preset() {
      return QUALITY_LEVELS[level];
    },
    get reason() {
      return reason;
    },
    get hasGpu() {
      return hasGpu;
    },
    get hasGpuTimer() {
      return gpuTimer;
    },
    get softwareFps() {
      return softwareFps;
    },
    get softwareHalf() {
      return softwareHalf;
    },
    get upsUsed() {
      return upsUsed;
    },

    /** Effective density cap, including Level 0's half-size fallback. */
    densityLimit() {
      const base = QUALITY_LEVELS[level].maxDpr;
      return level === 0 && softwareHalf ? base * 0.5 : base;
    },

    /** Whether a normal animation tick should draw now (Level 0 paces to 30 or 15 fps). */
    shouldDraw(now, force = false) {
      if (force || level > 0) return true;
      const minGap = 1000 / softwareFps;
      return now - lastSoftwareDrawMs >= minGap - 0.5;
    },

    noteDraw(now) {
      if (level === 0) lastSoftwareDrawMs = now;
    },

    setHasGpuTimer(flag) {
      if (!hasGpu) return;
      const next = Boolean(flag);
      if (next !== gpuTimer) {
        gpuTimer = next;
        resetCounters();
      }
    },

    noteResize(now) {
      ignoreUntilMs = Math.max(ignoreUntilMs, now + RESIZE_IGNORE_MS);
      clearWindow();
    },

    noteHidden(hidden, now) {
      if (hidden) {
        resetCounters();
        clearSoftWindow();
      } else {
        ignoreUntilMs = Math.max(ignoreUntilMs, now + RESIZE_IGNORE_MS);
        resetCounters();
        clearSoftWindow();
      }
    },

    setMode(nextValue, now = 0) {
      const parsed = parseQualityMode(nextValue, hasGpu);
      const prevLevel = level;
      const prevMode = mode;
      mode = parsed;
      if (mode === "auto") {
        level = hasGpu ? 2 : 0;
        reason = hasGpu ? "Auto" : "No GPU";
        lastDropMs = -Infinity;
        upsUsed = 0;
        ignoreUntilMs = Math.max(ignoreUntilMs, now + RESIZE_IGNORE_MS);
      } else {
        level = mode;
        reason = "Manual";
      }
      if (level !== 0) {
        softwareFps = 30;
        softwareHalf = false;
        clearSoftWindow();
      }
      resetCounters();
      return prevLevel !== level || prevMode !== mode;
    },

    record({ now, cpuRenderMs = 0, gpuMs = null, rafDeltaMs = 0, simMs = 0, hidden = false, paused = false }) {
      if (hidden) {
        resetCounters();
        clearSoftWindow();
        return { changed: false, scaleChanged: false, level, preset: QUALITY_LEVELS[level], reason };
      }

      const scaleChanged = !paused ? updateSoftwarePacing(now, cpuRenderMs) : false;

      if (mode !== "auto" || paused || !hasGpu) {
        clearWindow();
        return { changed: false, scaleChanged, level, preset: QUALITY_LEVELS[level], reason };
      }
      if (now < ignoreUntilMs) {
        clearWindow();
        return { changed: false, scaleChanged, level, preset: QUALITY_LEVELS[level], reason };
      }

      if (gpuMs !== null && Number.isFinite(gpuMs)) {
        if (!gpuTimer) {
          gpuTimer = true;
          resetCounters();
        }
      }

      if (windowStartMs === null) windowStartMs = now;
      if (gpuTimer) {
        if (gpuMs !== null && Number.isFinite(gpuMs)) costs.push(Math.max(0, cpuRenderMs) + Math.max(0, gpuMs));
      } else if (rafDeltaMs > 0 && rafDeltaMs < 2000) {
        gaps.push(rafDeltaMs);
        sims.push(Math.max(0, simMs));
      }

      if (now - windowStartMs < WINDOW_MS) {
        return { changed: false, scaleChanged, level, preset: QUALITY_LEVELS[level], reason };
      }

      const prevLevel = level;
      if (gpuTimer) {
        if (costs.length >= MIN_SAMPLES) {
          const p75 = percentile(costs, 0.75);
          if (p75 > DOWN_COST_MS) {
            slowSecs++;
            fastSecs = 0;
            if (slowSecs >= DOWN_SECS_TIMER && level > 0) {
              level--;
              lastDropMs = now;
              slowSecs = 0;
              reason = "Lowered after slow frames";
            }
          } else if (p75 < UP_COST_MS) {
            fastSecs++;
            slowSecs = 0;
            const cooled = now - lastDropMs >= UP_COOLDOWN_MS;
            if (fastSecs >= UP_SECS_TIMER && level < maxAutoLevel && upsUsed < MAX_AUTO_UPS && cooled) {
              level++;
              upsUsed++;
              fastSecs = 0;
              reason = "Raised after fast frames";
            }
          } else {
            slowSecs = 0;
            fastSecs = 0;
          }
        }
      } else if (gaps.length >= MIN_SAMPLES) {
        // Track faster displays (e.g. 120 Hz), but never raise the baseline above 60 Hz (16.67 ms).
        const p10 = percentile(gaps, 0.1);
        if (p10 >= 4 && p10 < estimatedIntervalMs) estimatedIntervalMs = p10;
        const p75Gap = percentile(gaps, 0.75);
        const p75Sim = percentile(sims, 0.75);
        if (p75Gap > GAP_FACTOR * estimatedIntervalMs && p75Sim <= ENGINE_LIMIT_MS) {
          slowSecs++;
          if (slowSecs >= DOWN_SECS_NO_TIMER && level > 0) {
            level--;
            lastDropMs = now;
            slowSecs = 0;
            reason = "Lowered after slow frames";
          }
        } else {
          slowSecs = 0;
        }
      }

      windowStartMs = now;
      costs = [];
      gaps = [];
      sims = [];
      if (level !== prevLevel) {
        if (level !== 0) {
          softwareFps = 30;
          softwareHalf = false;
          clearSoftWindow();
        }
        return { changed: true, scaleChanged: true, level, prevLevel, preset: QUALITY_LEVELS[level], reason };
      }
      return { changed: false, scaleChanged, level, preset: QUALITY_LEVELS[level], reason };
    },
  };
}
