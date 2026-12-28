// Plain scripted strategist with the same contract interface and no AI model.
// Used both as a fair non-AI comparison baseline and as an explicit fallback.
// Does NOT claim to beat or lose to any AI model; that requires measured matches.

import { parseStats, summarizeHistory } from "./prompt.js";
import { validateActions } from "./schema.js";

export const scriptedInfo = Object.freeze({
  name: "Scripted Baseline",
  model: "heuristic-rules",
  version: "1.0.0",
  license: "MIT",
  source: "local:web/strategist/scripted.js",
  downloadBytes: 0,
  runtime: "scripted",
  revision: "1.0.0",
});

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

/**
 * Pure deterministic rule-based steering from colony 0 stats and recent history.
 * Always returns a validated array of 1..3 actions matching the contract.
 */
export function decideScripted(stats, history = []) {
  const s = parseStats(stats);
  const trend = summarizeHistory(s, history);

  // If the colony has died out (no adults and no brood), take no action.
  if (s.ants === 0 && s.brood === 0) {
    return [];
  }

  const foodFalling = trend ? trend.dFood < -15 : false;
  const foodRising = trend ? trend.dFood > 20 : false;
  const lowDeliveries = trend ? trend.deliveryPerSec < 0.25 : s.carryingRatio < 0.05;
  const highDeliveries = trend ? trend.deliveryPerSec > 0.8 : s.carryingRatio > 0.18;

  // 1. set_foragers (key 5, 0..1): balance foraging effort vs nest energy safety
  let foragers = 0.65;
  let foragersReason = "balanced foraging share";

  if (s.food < 25 || s.foodPerAnt < 0.4) {
    foragers = s.ants < 15 ? 0.7 : 0.9;
    foragersReason = "critical food store, boost foraging";
  } else if (s.food < 70 || foodFalling) {
    foragers = 0.8;
    foragersReason = "falling food store, send more foragers";
  } else if (s.food > 220 && foodRising && s.brood > 20) {
    foragers = 0.45;
    foragersReason = "high food surplus, conserve adult energy";
  } else if (s.carryingRatio < 0.04 && s.ants >= 20) {
    foragers = 0.78;
    foragersReason = "few carriers, widen search outside nest";
  }

  // 2. set_scent (key 6, 0..2): reinforce active trails or ease stale trails
  let scent = 1.0;
  let scentReason = "steady trail scent";

  if (highDeliveries || s.carryingRatio >= 0.15) {
    scent = 1.55;
    scentReason = "active food flow, reinforce trails";
  } else if (s.ants < 20) {
    scent = 1.35;
    scentReason = "small colony, strengthen sparse trails";
  } else if (lowDeliveries && s.carrying === 0) {
    scent = 0.75;
    scentReason = "no active carriers, reduce stale trails";
  } else if (s.genes[5] > 0.75) {
    // Colony genes already lay strong scent; avoid saturating the field
    scent = 0.85;
    scentReason = "high scent gene, keep trails crisp";
  }

  // 3. set_brood_feed (key 7, 0..1): protect adults during famine, grow during surplus
  let broodFeed = 0.55;
  let broodReason = "steady brood feeding";

  if (s.food < 20 || s.foodPerAnt < 0.3) {
    broodFeed = 0.15;
    broodReason = "starvation risk, reserve food for adults";
  } else if (s.food < 50 || foodFalling) {
    broodFeed = 0.35;
    broodReason = "tight food store, trim brood feed";
  } else if (s.larvae > 0 && (s.food > 140 || (s.food > 90 && foodRising))) {
    broodFeed = 0.85;
    broodReason = "food surplus with larvae, grow colony";
  } else if (s.brood === 0 && s.food >= 40) {
    broodFeed = 0.5;
    broodReason = "no brood yet, neutral brood share";
  }

  const candidate = [
    { tool: "set_foragers", value: round2(clamp(foragers, 0, 1)), reason: foragersReason },
    { tool: "set_scent", value: round2(clamp(scent, 0, 2)), reason: scentReason },
    { tool: "set_brood_feed", value: round2(clamp(broodFeed, 0, 1)), reason: broodReason },
  ];

  const checked = validateActions(candidate);
  return checked.ok ? checked.actions : [];
}

/**
 * Create a scripted strategist with the exact same interface as createStrategist:
 *   { load(), decide(stats, history), dispose() }
 */
export async function createScriptedStrategist({ onStatus, onDecision } = {}) {
  let disposed = false;

  const emit = (status) => {
    if (typeof onStatus === "function") {
      try {
        onStatus(status);
      } catch {
        // Never let a listener crash the strategist
      }
    }
  };

  return {
    async load() {
      if (disposed) return;
      emit({ state: "ready", runtime: "scripted", model: scriptedInfo.model, message: "Scripted strategist ready" });
    },

    async decide(stats, history = []) {
      if (disposed) return [];
      const t0 = performance.now();
      const actions = decideScripted(stats, history);
      const durationMs = Math.round((performance.now() - t0) * 100) / 100;

      if (typeof onDecision === "function") {
        try {
          onDecision({
            stats: stats ? Array.from(stats) : [],
            historyTicks: Array.isArray(history) ? history.map((h) => h?.tick ?? null) : [],
            actions,
            valid: true,
            durationMs,
            model: scriptedInfo.model,
            revision: scriptedInfo.revision,
            runtime: scriptedInfo.runtime,
          });
        } catch {
          // Ignore recorder errors
        }
      }
      return actions;
    },

    dispose() {
      disposed = true;
      emit({ state: "disposed", runtime: "scripted", model: scriptedInfo.model });
    },
  };
}
