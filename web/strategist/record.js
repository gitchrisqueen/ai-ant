// Decision recording and deterministic replay for future Arena evaluation.
// Decisions capture stats in, actions out, model, runtime, and pinned revision.
// Replay uses the ordered list of actually applied world.set commands and their appliedTick
// (per docs/contract.md), never guessing from the decision tick.

import { TOOLS, validateActions } from "./schema.js";

const KEY_TO_TOOL = Object.freeze(
  Object.fromEntries(Object.entries(TOOLS).map(([tool, spec]) => [spec.key, { tool, ...spec }]))
);

function validateAppliedEntry(entry, idx = 0) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    return { ok: false, error: `applied[${idx}] must be an object` };
  }
  const { decisionIndex = null, colony, key, value, appliedTick } = entry;
  if (decisionIndex !== null && (!Number.isInteger(decisionIndex) || decisionIndex < 0)) {
    return { ok: false, error: `applied[${idx}].decisionIndex must be null or a non-negative integer` };
  }
  if (!Number.isInteger(colony) || colony < 0) {
    return { ok: false, error: `applied[${idx}].colony must be a non-negative integer` };
  }
  const spec = Number.isInteger(key) && Object.hasOwn(KEY_TO_TOOL, key) ? KEY_TO_TOOL[key] : null;
  if (!spec) {
    return { ok: false, error: `applied[${idx}].key (${String(key)}) is not a valid strategist key (5, 6, 7)` };
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < spec.min || value > spec.max) {
    return {
      ok: false,
      error: `applied[${idx}].value (${String(value)}) outside [${spec.min}, ${spec.max}] for key ${key}`,
    };
  }
  if (!Number.isInteger(appliedTick) || appliedTick < 0) {
    return { ok: false, error: `applied[${idx}].appliedTick must be a non-negative integer` };
  }
  return {
    ok: true,
    entry: {
      order: Number.isInteger(entry.order) && entry.order >= 0 ? entry.order : idx,
      decisionIndex: decisionIndex ?? null,
      colony,
      key,
      value,
      appliedTick,
      tool: spec.tool,
    },
  };
}

/**
 * Pure check of whether a recording can be replayed. `status` is one of:
 *   "ready"           has applied commands
 *   "empty"           valid: the run applied no command, so there is nothing to replay
 *   "no-applied-data" older recording without an `applied` list: NOT replayable
 *   "invalid"         not an object, or a bad applied entry: NOT replayable
 * Replay never guesses from decision.tick.
 */
export function checkReplayable(recording) {
  const decisionCount = Array.isArray(recording?.decisions) ? recording.decisions.length : 0;
  if (!recording || typeof recording !== "object") {
    return {
      replayable: false,
      status: "invalid",
      reason: "Recording must be an object",
      appliedCount: 0,
      decisionCount: 0,
      ticks: [],
    };
  }
  if (!Array.isArray(recording.applied)) {
    return {
      replayable: false,
      status: "no-applied-data",
      reason: "Recording has no applied-command data (made before commands were recorded)",
      appliedCount: 0,
      decisionCount,
      ticks: [],
    };
  }

  const tickSet = new Set();
  for (let i = 0; i < recording.applied.length; i++) {
    const checked = validateAppliedEntry(recording.applied[i], i);
    if (!checked.ok) {
      return {
        replayable: false,
        status: "invalid",
        reason: checked.error,
        appliedCount: 0,
        decisionCount,
        ticks: [],
      };
    }
    tickSet.add(checked.entry.appliedTick);
  }

  return {
    replayable: true,
    status: recording.applied.length === 0 ? "empty" : "ready",
    reason: null,
    appliedCount: recording.applied.length,
    decisionCount,
    ticks: Array.from(tickSet).sort((a, b) => a - b),
  };
}

/**
 * Pure replay helper for the page: returns all recorded applied commands for `tick`
 * (matching `appliedTick === tick`) in their exact original recorded order.
 * Returns [] if the recording is not replayable or has no commands on `tick`, without guessing.
 */
export function commandsAt(recording, tick) {
  if (!Number.isInteger(tick) || tick < 0) return [];
  const status = checkReplayable(recording);
  if (!status.replayable) return [];

  const out = [];
  for (let i = 0; i < recording.applied.length; i++) {
    const checked = validateAppliedEntry(recording.applied[i], i);
    if (checked.ok && checked.entry.appliedTick === tick) {
      out.push(checked.entry);
    }
  }
  return out;
}

export function createDecisionRecorder(modelInfo = {}) {
  const decisions = [];
  const applied = [];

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
        appliedTick: Number.isInteger(entry?.appliedTick) && entry.appliedTick >= 0 ? entry.appliedTick : null,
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
        dtype: entry?.dtype ?? null,
        letter: entry?.letter ?? null,
        plainLetter: entry?.plainLetter ?? null,
        choice: entry?.choice ?? null,
        command: entry?.command ? { ...entry.command } : null,
        raw: entry?.raw ?? null,
      };
      decisions.push(item);
      return item;
    },

    /**
     * Record a single command that the page actually applied via world.set(colony, key, value).
     * Preserves exact call order even when multiple commands share the same appliedTick.
     */
    recordApplied({ decisionIndex = null, colony, key, value, appliedTick }) {
      const checked = validateAppliedEntry(
        { order: applied.length, decisionIndex, colony, key, value, appliedTick },
        applied.length
      );
      if (!checked.ok) {
        throw new RangeError(checked.error);
      }
      const cmd = checked.entry;
      applied.push(cmd);

      if (cmd.decisionIndex !== null && decisions[cmd.decisionIndex] && decisions[cmd.decisionIndex].appliedTick === null) {
        decisions[cmd.decisionIndex].appliedTick = cmd.appliedTick;
      }

      return { ...cmd };
    },

    getDecisions() {
      return decisions.map((d) => ({ ...d, stats: [...d.stats], actions: d.actions.map((a) => ({ ...a })) }));
    },

    getApplied() {
      return applied.map((c) => ({ ...c }));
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
        applied: this.getApplied(),
      };
    },

    clear() {
      decisions.length = 0;
      applied.length = 0;
    },
  };
}

/**
 * Deterministic replay strategist with the exact contract interface plus `commandsAt(tick)`
 * and `replayable` / `replayError` inspection.
 * Always replays by `appliedTick` (never guesses from `decision.tick`).
 * An "empty" recording replays with no commands; one without applied data is not replayable.
 */
export async function createReplayStrategist(recording, { onStatus } = {}) {
  const status = checkReplayable(recording);
  const byAppliedTick = new Map();

  if (status.replayable) {
    for (let i = 0; i < recording.applied.length; i++) {
      const checked = validateAppliedEntry(recording.applied[i], i);
      if (checked.ok) {
        const list = byAppliedTick.get(checked.entry.appliedTick) || [];
        list.push(checked.entry);
        byAppliedTick.set(checked.entry.appliedTick, list);
      }
    }
  }

  let disposed = false;

  const emit = (s) => {
    if (typeof onStatus === "function") {
      try {
        onStatus(s);
      } catch {
        // Ignore callback errors
      }
    }
  };

  function pureCommandsAt(tick) {
    if (!status.replayable || !Number.isInteger(tick) || tick < 0) return [];
    const list = byAppliedTick.get(tick);
    return list ? list.map((c) => ({ ...c })) : [];
  }

  return {
    replayable: status.replayable,
    replayStatus: status.status,
    replayError: status.reason,

    commandsAt: pureCommandsAt,

    async load() {
      if (disposed) return;
      if (!status.replayable) {
        emit({
          state: "not_replayable",
          replayable: false,
          replayStatus: status.status,
          runtime: "replay",
          model: recording?.model?.model ?? "replay",
          revision: recording?.model?.revision ?? "unknown",
          message: status.reason || "Recording is not replayable",
        });
        return;
      }
      emit({
        state: "ready",
        replayable: true,
        replayStatus: status.status,
        runtime: "replay",
        model: recording?.model?.model ?? "replay",
        revision: recording?.model?.revision ?? "unknown",
        appliedCount: status.appliedCount,
        decisions: status.decisionCount,
      });
    },

    async decide(stats) {
      if (disposed || !status.replayable) return [];
      if (!stats || typeof stats[0] !== "number" || !Number.isFinite(stats[0])) return [];

      const tick = Math.round(stats[0]);
      const cmds = pureCommandsAt(tick);
      if (cmds.length === 0) return [];

      // Contract decide() returns unique tools (at most 3). If multiple commands on the same
      // appliedTick set the same tool, keep original order with the later write winning.
      const order = [];
      const latestByTool = new Map();
      for (const cmd of cmds) {
        if (!latestByTool.has(cmd.tool)) order.push(cmd.tool);
        latestByTool.set(cmd.tool, {
          tool: cmd.tool,
          value: cmd.value,
          reason: `replay appliedTick=${cmd.appliedTick}`,
        });
      }
      const actions = order.map((t) => latestByTool.get(t));
      const checked = validateActions(actions);
      return checked.ok ? checked.actions : [];
    },

    dispose() {
      disposed = true;
      emit({ state: "disposed", runtime: "replay" });
    },
  };
}
