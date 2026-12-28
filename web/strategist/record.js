// Decision recording and deterministic replay for future Arena evaluation.
// Each decision captures stats in, actions out, model, runtime, and pinned revision.

import { validateActions } from "./schema.js";

export function createDecisionRecorder(modelInfo = {}) {
  const decisions = [];

  return {
    record(entry) {
      const statsCopy = entry?.stats && typeof entry.stats.length === "number"
        ? Array.from(entry.stats, (v) => (Number.isFinite(v) ? v : 0))
        : [];
      const tick = statsCopy.length > 0 ? Math.round(statsCopy[0]) : null;
      const checked = validateActions(entry?.actions ?? []);

      const item = {
        index: decisions.length,
        tick,
        appliedTick: typeof entry?.appliedTick === "number" ? entry.appliedTick : null,
        stats: statsCopy,
        historyTicks: Array.isArray(entry?.historyTicks) ? [...entry.historyTicks] : [],
        actions: checked.ok ? checked.actions : [],
        valid: typeof entry?.valid === "boolean" ? entry.valid : checked.ok,
        error: entry?.error ?? (checked.ok ? null : checked.error),
        durationMs: typeof entry?.durationMs === "number" ? entry.durationMs : null,
        model: entry?.model ?? modelInfo.model ?? "unknown",
        revision: entry?.revision ?? modelInfo.revision ?? "unknown",
        runtime: entry?.runtime ?? modelInfo.runtime ?? "unknown",
        runtimeVersion: entry?.runtimeVersion ?? modelInfo.runtimeVersion ?? null,
      };
      decisions.push(item);
      return item;
    },

    getDecisions() {
      return decisions.map((d) => ({ ...d, stats: [...d.stats], actions: d.actions.map((a) => ({ ...a })) }));
    },

    exportLog() {
      return {
        format: 1,
        model: {
          name: modelInfo.name ?? null,
          model: modelInfo.model ?? null,
          version: modelInfo.version ?? null,
          runtime: modelInfo.runtime ?? null,
          runtimeVersion: modelInfo.runtimeVersion ?? null,
          source: modelInfo.source ?? null,
          revision: modelInfo.revision ?? null,
          license: modelInfo.license ?? null,
        },
        decisions: this.getDecisions(),
      };
    },

    clear() {
      decisions.length = 0;
    },
  };
}

/**
 * Deterministic replay strategist with the exact contract interface.
 * Matches recorded decisions by tick when available, or sequentially by index.
 * Always re-validates recorded actions through validateActions.
 */
export async function createReplayStrategist(recording, { onStatus, matchBy = "tick" } = {}) {
  const entries = Array.isArray(recording?.decisions) ? recording.decisions : [];
  const byTick = new Map();
  for (const d of entries) {
    if (typeof d?.tick === "number" && !byTick.has(d.tick)) {
      byTick.set(d.tick, d);
    }
  }

  let cursor = 0;
  let disposed = false;

  const emit = (status) => {
    if (typeof onStatus === "function") {
      try {
        onStatus(status);
      } catch {
        // Ignore callback errors
      }
    }
  };

  return {
    async load() {
      if (disposed) return;
      emit({
        state: "ready",
        runtime: "replay",
        model: recording?.model?.model ?? "replay",
        revision: recording?.model?.revision ?? "unknown",
        decisions: entries.length,
      });
    },

    async decide(stats) {
      if (disposed) return [];
      let rec = null;
      if (matchBy === "tick" && stats && typeof stats[0] === "number" && Number.isFinite(stats[0])) {
        rec = byTick.get(Math.round(stats[0])) ?? null;
      } else if (cursor < entries.length) {
        rec = entries[cursor++];
      }
      if (!rec) return [];
      const checked = validateActions(rec.actions);
      return checked.ok ? checked.actions : [];
    },

    dispose() {
      disposed = true;
      emit({ state: "disposed", runtime: "replay" });
    },
  };
}
