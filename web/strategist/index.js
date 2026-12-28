// AI_ANT Strategist entry point matching docs/contract.md:
//   export const info   // { name, model, version, license, source, downloadBytes, runtime, revision }
//   export async function createStrategist({ onStatus })
//   // returns { load(), decide(stats, history), dispose() }
//   // decide resolves to [{ tool, value, reason }], with at most 3 entries

import manifestData from "./models.json" with { type: "json" };
import {
  TOOLS,
  TOOL_NAMES,
  MAX_ACTIONS,
  CONSTRAINED_JSON_SCHEMA,
  validateActions,
  parseModelOutput,
  validateManifest,
} from "./schema.js";
import { buildPromptMessages, parseStats, summarizeHistory, SYSTEM_PROMPT } from "./prompt.js";
import { createScriptedStrategist, decideScripted, scriptedInfo } from "./scripted.js";
import { createDecisionRecorder, createReplayStrategist } from "./record.js";

export const manifest = Object.freeze(manifestData);

export function getModelEntry(modelId = manifest.defaultModelId) {
  const entry = manifest.models.find((m) => m.id === modelId);
  if (!entry) {
    throw new Error(`Unknown strategist model id "${String(modelId)}"`);
  }
  return entry;
}

function toContractInfo(entry) {
  return Object.freeze({
    name: entry.name,
    model: entry.model,
    version: entry.version,
    license: entry.license,
    source: entry.source,
    downloadBytes: entry.downloadBytes,
    runtime: entry.runtime,
    revision: entry.revision,
  });
}

const defaultEntry = getModelEntry(manifest.defaultModelId);

// Contract export: metadata for the default browser AI strategist.
export const info = toContractInfo(defaultEntry);

function defaultWorkerFactory() {
  if (typeof Worker !== "function") {
    throw new Error("Web Workers are not available in this environment");
  }
  return new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
}

/**
 * Contract export: create a strategist instance.
 * Does NO network requests and spawns NO Web Worker until load() is called.
 * With no model loaded, decide() resolves to [] and changes nothing.
 *
 * Options:
 *   - onStatus(status): optional status/progress callback
 *   - modelId: optional entry id from models.json (defaults to manifest.defaultModelId)
 *   - mode: "ai" (default) | "scripted"
 *   - fallbackOnError: if true and load() fails, fall back to scripted strategist (default false)
 *   - onDecision(record): optional hook receiving { stats, historyTicks, actions, valid, durationMs, model, revision, runtime }
 *   - workerFactory: optional custom Worker factory for tests
 *   - timeoutMs: optional per-decision timeout in ms (default 30000)
 */
export async function createStrategist(options = {}) {
  const {
    onStatus,
    modelId = manifest.defaultModelId,
    mode = "ai",
    fallbackOnError = false,
    onDecision,
    workerFactory = defaultWorkerFactory,
    timeoutMs = 90000,
  } = options || {};

  if (mode === "scripted") {
    return createScriptedStrategist({ onStatus, onDecision });
  }

  const entry = getModelEntry(modelId);
  const modelInfo = toContractInfo(entry);

  let state = "idle"; // idle | loading | ready | error | fallback | disposed
  let worker = null;
  let loadPromise = null;
  let decideInFlight = false;
  let nextReqId = 1;
  const pending = new Map();
  let lastTick = -1;
  let lastApplied = {};
  let fallbackStrategist = null;

  const emit = (status) => {
    if (typeof onStatus === "function") {
      try {
        onStatus({
          runtime: entry.runtime,
          runtimeVersion: entry.runtimeVersion,
          model: entry.model,
          revision: entry.revision,
          ...status,
        });
      } catch {
        // Never allow status listeners to crash the strategist
      }
    }
  };

  const recordDecision = (rec) => {
    if (typeof onDecision === "function") {
      try {
        onDecision({
          model: modelInfo.model,
          revision: modelInfo.revision,
          runtime: modelInfo.runtime,
          runtimeVersion: entry.runtimeVersion,
          ...rec,
        });
      } catch {
        // Ignore recorder errors
      }
    }
  };

  function settlePending(errMessage) {
    for (const [, p] of pending) {
      if (p.timer) clearTimeout(p.timer);
      if (p.resolveOnCancel) {
        p.resolve(p.cancelValue);
      } else {
        p.reject(new Error(errMessage));
      }
    }
    pending.clear();
  }

  function attachWorker(w) {
    w.onmessage = (event) => {
      const msg = event?.data;
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "status") {
        emit(msg.status || {});
        return;
      }

      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (p.timer) clearTimeout(p.timer);

      if (msg.type === "error") {
        if (p.resolveOnCancel) {
          p.resolve({ rawText: "", durationMs: 0, error: msg.message || "worker error" });
        } else {
          p.reject(new Error(msg.message || "worker error"));
        }
        return;
      }

      p.resolve(msg);
    };

    w.onerror = (event) => {
      const message = event?.message || "Worker crashed";
      state = "error";
      emit({ state: "error", message });
      settlePending(message);
    };
  }

  function sendRequest(payload, { timeout = 0, resolveOnCancel = false, cancelValue = null } = {}) {
    return new Promise((resolve, reject) => {
      if (!worker || state === "disposed") {
        if (resolveOnCancel) return resolve(cancelValue);
        return reject(new Error("Strategist worker is not running"));
      }
      const id = nextReqId++;
      let timer = null;
      if (timeout > 0) {
        timer = setTimeout(() => {
          pending.delete(id);
          if (resolveOnCancel) {
            resolve({ rawText: "", durationMs: timeout, error: "decision timed out" });
          } else {
            reject(new Error("Worker request timed out"));
          }
        }, timeout);
      }
      pending.set(id, { resolve, reject, timer, resolveOnCancel, cancelValue });
      worker.postMessage({ id, ...payload });
    });
  }

  emit({ state: "idle", message: "Model not loaded" });

  return {
    async load() {
      if (state === "disposed") {
        throw new Error("Strategist has been disposed");
      }
      if (state === "ready" || state === "fallback") {
        return;
      }
      if (loadPromise) {
        return loadPromise;
      }

      state = "loading";
      emit({ state: "loading", phase: "worker", message: "Starting strategist worker" });

      loadPromise = (async () => {
        try {
          worker = workerFactory();
          attachWorker(worker);
          const res = await sendRequest({ type: "load", entry });
          if (state === "disposed") return;
          state = "ready";
          emit({
            state: "ready",
            device: res?.device || "unknown",
            dtype: res?.dtype || null,
            message: `${entry.name} ready (${res?.device || "unknown"})`,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          if (worker) {
            try {
              worker.terminate();
            } catch {
              // Ignore terminate errors
            }
            worker = null;
          }
          if (state === "disposed") return;

          if (fallbackOnError) {
            fallbackStrategist = await createScriptedStrategist({ onStatus, onDecision });
            await fallbackStrategist.load();
            state = "fallback";
            emit({
              state: "fallback",
              message: `Model load failed (${message}); using scripted strategist`,
            });
            return;
          }

          state = "error";
          emit({ state: "error", message });
          throw err;
        } finally {
          loadPromise = null;
        }
      })();

      return loadPromise;
    },

    async decide(stats, history = []) {
      if (state === "disposed") return [];

      if (state === "fallback" && fallbackStrategist) {
        return fallbackStrategist.decide(stats, history);
      }

      // Contract: with no model loaded, nothing changes.
      if (state !== "ready" || !worker || decideInFlight) {
        return [];
      }

      const statsCopy = stats && typeof stats.length === "number" ? Array.from(stats) : [];
      const currentTick = statsCopy.length > 0 && Number.isFinite(statsCopy[0]) ? Math.round(statsCopy[0]) : 0;
      if (lastTick >= 0 && currentTick < lastTick) {
        // World restarted; clear remembered last-applied settings.
        lastApplied = {};
      }
      lastTick = currentTick;

      const historyTicks = Array.isArray(history) ? history.map((h) => h?.tick ?? null) : [];
      const messages = buildPromptMessages(statsCopy, history, { lastApplied });

      decideInFlight = true;
      const t0 = performance.now();
      try {
        const res = await sendRequest(
          {
            type: "decide",
            messages,
            jsonSchema: CONSTRAINED_JSON_SCHEMA,
            maxNewTokens: entry.promptFormat?.maxNewTokens || 128,
          },
          {
            timeout: timeoutMs,
            resolveOnCancel: true,
            cancelValue: { rawText: "", durationMs: 0, error: "cancelled" },
          }
        );

        if (state !== "ready") return [];

        const durationMs =
          typeof res?.durationMs === "number" && res.durationMs > 0
            ? res.durationMs
            : Math.round((performance.now() - t0) * 100) / 100;

        if (res?.error) {
          recordDecision({
            stats: statsCopy,
            historyTicks,
            actions: [],
            valid: false,
            error: res.error,
            durationMs,
          });
          return [];
        }

        // Model output is untrusted: ALWAYS validate in code.
        const checked = parseModelOutput(res?.rawText);
        if (!checked.ok) {
          recordDecision({
            stats: statsCopy,
            historyTicks,
            actions: [],
            valid: false,
            error: checked.error,
            durationMs,
          });
          return [];
        }

        for (const a of checked.actions) {
          lastApplied[a.tool] = a.value;
        }

        recordDecision({
          stats: statsCopy,
          historyTicks,
          actions: checked.actions,
          valid: true,
          error: null,
          durationMs,
        });

        return checked.actions;
      } catch (err) {
        recordDecision({
          stats: statsCopy,
          historyTicks,
          actions: [],
          valid: false,
          error: err instanceof Error ? err.message : String(err),
          durationMs: Math.round((performance.now() - t0) * 100) / 100,
        });
        return [];
      } finally {
        decideInFlight = false;
      }
    },

    dispose() {
      if (state === "disposed") return;
      state = "disposed";
      decideInFlight = false;
      settlePending("Strategist disposed");
      if (worker) {
        try {
          worker.terminate();
        } catch {
          // Ignore terminate errors
        }
        worker = null;
      }
      if (fallbackStrategist) {
        fallbackStrategist.dispose();
        fallbackStrategist = null;
      }
      emit({ state: "disposed", message: "Strategist disposed" });
    },
  };
}

export {
  TOOLS,
  TOOL_NAMES,
  MAX_ACTIONS,
  CONSTRAINED_JSON_SCHEMA,
  SYSTEM_PROMPT,
  validateActions,
  parseModelOutput,
  validateManifest,
  buildPromptMessages,
  parseStats,
  summarizeHistory,
  createScriptedStrategist,
  decideScripted,
  scriptedInfo,
  createDecisionRecorder,
  createReplayStrategist,
};
