// AI_ANT Strategist entry point matching docs/contract.md:
//   export const info   // { name, model, version, license, source, downloadBytes, runtime, revision }
//   export async function createStrategist({ onStatus })
//   // returns { load(), decide(stats, history), dispose() }
//   // decide resolves to [{ tool, value, reason }], with at most 3 entries

import { requiresWebgpu, unavailableReason, notAvailableError } from "./availability.js";
import { CHOICES, LETTERS, buildChoiceMessages, describeColony, pickLetter, choiceFor } from "./choices.js";
import { METHODS } from "./methods.js";
import { unhealthyError, judgeHealth, HEALTH_CASES, DECISION_CASES } from "./health.js";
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
import { createDecisionRecorder, createReplayStrategist, commandsAt, checkReplayable } from "./record.js";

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

/**
 * Ask this before offering a download. Resolves { available, reason, code }.
 */
export async function checkAvailability(modelId = manifest.defaultModelId) {
  const reason = await unavailableReason(getModelEntry(modelId));
  return Object.freeze({ available: reason === null, reason, code: reason === null ? null : "NOT_AVAILABLE" });
}

/**
 * Expose all download facts the page needs before asking the visitor to download:
 * both WebGPU and CPU/WASM model sizes, model source & pinned revision, license,
 * and pinned runtime source & version.
 */
export function describeDownload(modelId = manifest.defaultModelId) {
  const entry = getModelEntry(modelId);
  // A browser page with no WebGPU at all gets no offer. A missing adapter or feature
  // can only be found asynchronously: see checkAvailability().
  if (requiresWebgpu(entry) && typeof window !== "undefined" && !globalThis.navigator?.gpu) {
    throw notAvailableError(`Not available: this browser has no WebGPU. ${entry.needs.reason ?? ""}`.trim());
  }
  const cpu = !requiresWebgpu(entry);
  const runtimeSources = [
    ...(entry.runtimeSource ? [entry.runtimeSource] : []),
    ...(Array.isArray(entry.runtimeExtraSources) ? entry.runtimeExtraSources : []),
  ];
  return Object.freeze({
    modelId: entry.id,
    name: entry.name,
    model: entry.model,
    version: entry.version,
    source: entry.source,
    sourceUrl: `https://huggingface.co/${entry.source}/tree/${entry.revision}`,
    revision: entry.revision,
    license: entry.license,
    licenseUrl: entry.licenseUrl,
    downloadBytes: entry.downloadBytes,
    downloadBytesWebgpu: entry.downloadBytes,
    downloadBytesCpu: cpu ? (entry.downloadBytesCpu ?? entry.downloadBytes) : null,
    requiresWebgpu: !cpu,
    dtypeWebgpu: entry.promptFormat?.dtypeWebgpu ?? null,
    dtypeCpu: entry.promptFormat?.dtypeCpu ?? null,
    runtime: entry.runtime,
    runtimeVersion: entry.runtimeVersion,
    runtimeSource: entry.runtimeSource ?? runtimeSources[0] ?? null,
    runtimeSources: Object.freeze(runtimeSources),
    needs: Object.freeze({ ...entry.needs }),
    // Offered only if the first weights fail the health check on this graphics card.
    alternateDtype: entry.alternate?.dtype ?? null,
    alternateDownloadBytes: entry.alternate?.downloadBytes ?? null,
  });
}

// Decisions that may time out back to back before the strategist stops reloading.
export const MAX_CONSECUTIVE_TIMEOUTS = 3;

function defaultWorkerFactory() {
  if (typeof Worker !== "function") {
    throw new Error("Web Workers are not available in this environment");
  }
  return new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
}

function makeCancelledError(message = "Strategist load cancelled (disposed)") {
  const err = new Error(message);
  err.name = "AbortError";
  err.code = "CANCELLED";
  return err;
}

/**
 * Contract export: create a strategist instance.
 * Does NO network requests and spawns NO Web Worker until load() is called.
 * With no model loaded, decide() resolves to [] and changes nothing.
 *
 * Options:
 *   - onStatus(status): optional status/progress callback
 *   - onConfirmFallbackDownload(details): optional async/sync callback invoked if WebGPU init fails
 *       and a second (CPU/WASM) download would start. Must return strictly `true` to allow the
 *       second download; defaults to NOT downloading (`false`).
 *   - onConfirmDownload(details): optional async/sync callback. The first load() is the visitor's
 *       consent for one download. After a model has loaded once, any later worker start (reload after
 *       a timeout, or load() again) checks the browser cache, and if the files are not all there this
 *       must return strictly `true` before they are fetched again. Default: do not download.
 *   - onConfirmAlternateDownload(details): optional async/sync callback, asked when the weights fail
 *       the health check and the model has other weights to try (q4). details has { reason, dtype,
 *       downloadBytes, source, revision }. Only strictly `true` downloads them. Default: do not.
 *   - allowUnhealthy: keep a model that fails the health check after loading (bench only). By default
 *       load() rejects with code "MODEL_UNHEALTHY". The result arrives as status.health.
 *   - modelId: optional entry id from models.json (defaults to manifest.defaultModelId)
 *   - mode: "ai" (default) | "scripted"
 *   - fallbackOnError: if true and load() fails, fall back to scripted strategist (default false)
 *   - onDecision(record): optional hook receiving { stats, historyTicks, actions, valid, durationMs, model, revision, runtime }
 *   - workerFactory: optional custom Worker factory for tests
 *   - timeoutMs: optional per-decision timeout in ms (default 90000)
 *   - loadStallTimeoutMs: optional inactivity timeout during load/reload in ms (default 120000); resets on progress
 */
export async function createStrategist(options = {}) {
  const {
    onStatus,
    onConfirmFallbackDownload = null,
    onConfirmDownload = null,
    onConfirmAlternateDownload = null,
    allowUnhealthy = false,
    modelId = manifest.defaultModelId,
    mode = "ai",
    fallbackOnError = false,
    onDecision,
    workerFactory = defaultWorkerFactory,
    timeoutMs = 90000,
    loadStallTimeoutMs = 120000,
  } = options || {};

  if (mode === "scripted") {
    return createScriptedStrategist({ onStatus, onDecision });
  }

  const entry = getModelEntry(modelId);
  const modelInfo = toContractInfo(entry);

  let state = "idle"; // idle | loading | reloading | ready | stopped | error | fallback | disposed
  let worker = null;
  let loadPromise = null;
  let loadedDevice = null; // a reload must reuse this so it never needs different model files
  let hasLoaded = false; // the consent given by the first load() is used up once a model has loaded
  let activeEntry = entry; // becomes the alternate weights if the visitor accepts them
  let cancelQuestion = null;
  let decideInFlight = false;
  let consecutiveTimeouts = 0;
  let nextReqId = 1;
  const pending = new Map();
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
          dtype: activeEntry.promptFormat?.dtypeWebgpu ?? null,
          ...rec,
        });
      } catch {
        // Ignore recorder errors
      }
    }
  };

  function clearPendingTimer(p) {
    if (p.timer) {
      clearTimeout(p.timer);
      p.timer = null;
    }
  }

  function armStallTimer(id, p) {
    clearPendingTimer(p);
    if (!p.stallTimeout || p.stallTimeout <= 0) return;
    p.timer = setTimeout(() => {
      pending.delete(id);
      p.timer = null;
      p.reject(new Error(`Model load stalled (no progress for ${p.stallTimeout} ms)`));
    }, p.stallTimeout);
  }

  function pauseLoadStallTimers() {
    for (const p of pending.values()) {
      if (p.stallTimeout > 0) {
        clearPendingTimer(p);
      }
    }
  }

  function resetLoadStallTimers() {
    for (const [id, p] of pending) {
      if (p.stallTimeout > 0) {
        armStallTimer(id, p);
      }
    }
  }

  function settlePending(err) {
    const errorObj = err instanceof Error ? err : new Error(String(err));
    const entries = Array.from(pending.values());
    pending.clear();
    for (const p of entries) {
      clearPendingTimer(p);
      if (p.resolveOnCancel) {
        p.resolve(p.cancelValue);
      } else {
        p.reject(errorObj);
      }
    }
  }

  function terminateWorker() {
    if (!worker) return;
    const w = worker;
    worker = null;
    try {
      w.onmessage = null;
      w.onerror = null;
      w.terminate();
    } catch {
      // Ignore terminate errors
    }
  }

  function attachWorker(w) {
    w.onmessage = (event) => {
      if (w !== worker || state === "disposed") return;
      const msg = event?.data;
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "status") {
        // Progress arrived from the worker; reset stall timers so slow downloads do not time out.
        resetLoadStallTimers();
        emit(msg.status || {});
        return;
      }

      if (msg.type === "confirm-fallback" || msg.type === "confirm-download") {
        const ask = msg.type === "confirm-fallback" ? onConfirmFallbackDownload : onConfirmDownload;
        const confirmId = msg.confirmId;
        const details = msg.details || {};
        // Pause stall timers while waiting for visitor consent; default is NOT downloading (false).
        pauseLoadStallTimers();
        Promise.resolve()
          .then(() => {
            if (typeof ask !== "function") return false;
            return ask(details);
          })
          .then((answer) => answer === true)
          .catch(() => false)
          .then((approved) => {
            if (w !== worker || state === "disposed") return;
            resetLoadStallTimers();
            w.postMessage({ type: "confirm-reply", confirmId, approved });
          });
        return;
      }

      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      clearPendingTimer(p);

      if (msg.type === "error") {
        if (p.resolveOnCancel) {
          p.resolve({ rawText: "", durationMs: 0, error: msg.message || "worker error" });
        } else {
          const err = new Error(msg.message || "worker error");
          if (msg.code) err.code = msg.code;
          p.reject(err);
        }
        return;
      }

      p.resolve(msg);
    };

    w.onerror = (event) => {
      if (w !== worker || state === "disposed") return;
      const message = event?.message || "Worker crashed";
      state = "error";
      emit({ state: "error", message });
      terminateWorker();
      settlePending(new Error(message));
    };
  }

  function sendRequest(
    payload,
    { timeout = 0, stallTimeout = 0, resolveOnCancel = false, cancelValue = null } = {}
  ) {
    return new Promise((resolve, reject) => {
      if (!worker || state === "disposed") {
        if (resolveOnCancel) return resolve(cancelValue);
        return reject(makeCancelledError("Strategist worker is not running"));
      }
      const id = nextReqId++;
      const rec = {
        resolve,
        reject,
        timer: null,
        stallTimeout,
        resolveOnCancel,
        cancelValue,
      };
      if (stallTimeout > 0) {
        armStallTimer(id, rec);
      } else if (timeout > 0) {
        rec.timer = setTimeout(() => {
          pending.delete(id);
          rec.timer = null;
          if (resolveOnCancel) {
            resolve({ rawText: "", durationMs: timeout, error: "decision timed out", timedOut: true });
          } else {
            reject(new Error("Worker request timed out"));
          }
        }, timeout);
      }
      pending.set(id, rec);
      worker.postMessage({ id, ...payload });
    });
  }

  // Resolves true only for an explicit yes; dispose() answers no.
  async function askForAlternate(health) {
    const { dtype, downloadBytes } = entry.alternate;
    const details = {
      reason: unhealthyError(health).message,
      dtype,
      downloadBytes,
      source: entry.source,
      revision: entry.revision,
    };
    const approved = await new Promise((resolve) => {
      cancelQuestion = () => resolve(false);
      Promise.resolve()
        .then(() => onConfirmAlternateDownload?.(details))
        .then(
          (answer) => resolve(answer === true),
          () => resolve(false)
        );
    });
    cancelQuestion = null;
    return approved;
  }

  function startWorkerLoad({ isReload = false } = {}) {
    const phaseState = isReload ? "reloading" : "loading";
    state = phaseState;
    emit({
      state: phaseState,
      phase: "worker",
      reloading: isReload,
      message: isReload
        ? "Decision timed out; terminating wedged worker and reloading from browser cache"
        : "Starting strategist worker",
    });

    const p = (async () => {
      try {
        terminateWorker();
        if (state === "disposed") {
          throw makeCancelledError();
        }
        if (!isReload && requiresWebgpu(entry)) {
          const reason = await unavailableReason(entry);
          if (state === "disposed") throw makeCancelledError();
          if (reason) throw notAvailableError(reason);
        }
        const loadInNewWorker = async (requireConsent) => {
          terminateWorker();
          const nextWorker = workerFactory();
          if (state === "disposed") {
            try {
              nextWorker.terminate();
            } catch {
              // Ignore terminate errors
            }
            throw makeCancelledError();
          }
          worker = nextWorker;
          attachWorker(worker);

          const loaded = await sendRequest(
            {
              type: "load",
              entry: activeEntry,
              device: isReload ? loadedDevice : undefined,
              requireConsent,
              healthCheck: true, // every new worker: passing once says nothing about the next
            },
            { stallTimeout: loadStallTimeoutMs }
          );

          if (state === "disposed") {
            throw makeCancelledError();
          }

          loadedDevice = loaded?.device ?? null;
          hasLoaded = true;
          if (loaded?.health) {
            emit({
              state: "loading",
              phase: "health-result",
              health: loaded.health,
              message: `Model check: ${loaded.health.healthy ? "passed" : "failed"} (${activeEntry.promptFormat?.dtypeWebgpu})`,
            });
          }
          return loaded;
        };

        let res = await loadInNewWorker(hasLoaded);
        if (res?.health && !res.health.healthy && !allowUnhealthy) {
          if (entry.alternate && activeEntry === entry) {
            terminateWorker();
            const approved = await askForAlternate(res.health);
            if (state === "disposed") throw makeCancelledError();
            if (approved) {
              const { dtype, downloadBytes } = entry.alternate;
              activeEntry = {
                ...entry,
                version: dtype,
                downloadBytes,
                promptFormat: { ...entry.promptFormat, dtypeWebgpu: dtype },
              };
              // The yes just given is the consent for this download.
              res = await loadInNewWorker(false);
            }
          }
          if (!res.health.healthy) throw unhealthyError(res.health);
        }
        state = "ready";
        emit({
          state: "ready",
          reloaded: isReload,
          device: res?.device || "unknown",
          dtype: res?.dtype || activeEntry.promptFormat?.dtypeWebgpu || null,
          message: isReload
            ? `${entry.name} reloaded from cache (${res?.device || "unknown"})`
            : `${entry.name} ready (${res?.device || "unknown"})`,
        });
      } catch (err) {
        terminateWorker();
        if (state === "disposed") {
          throw err?.code === "CANCELLED" ? err : makeCancelledError();
        }

        const message = err instanceof Error ? err.message : String(err);

        if (fallbackOnError) {
          fallbackStrategist = await createScriptedStrategist({ onStatus, onDecision });
          await fallbackStrategist.load();
          if (state === "disposed") {
            fallbackStrategist.dispose();
            fallbackStrategist = null;
            throw makeCancelledError();
          }
          state = "fallback";
          emit({
            state: "fallback",
            message: `Model load failed (${message}); using scripted strategist`,
          });
          return;
        }

        state = "error";
        emit({ state: "error", message, ...(err?.code ? { code: err.code } : {}) });
        throw err;
      }
    })();

    loadPromise = p;
    // Cleared here, not in a finally inside the IIFE: that runs before `p` exists
    // when workerFactory throws synchronously.
    const clear = () => {
      if (loadPromise === p) loadPromise = null;
    };
    p.then(clear, clear);
    return p;
  }

  emit({ state: "idle", message: "Model not loaded" });

  return {
    async load() {
      if (state === "disposed") {
        throw makeCancelledError("Strategist has been disposed");
      }
      if (state === "ready" || state === "fallback") {
        return;
      }
      if (loadPromise) {
        return loadPromise;
      }
      consecutiveTimeouts = 0; // an explicit load() after a stop is a fresh start
      return startWorkerLoad({ isReload: false });
    },

    // `options.method` picks another way of asking (see methods.js); the bench uses it.
    async decide(stats, history = [], options = {}) {
      if (state === "disposed") return [];

      if (state === "fallback" && fallbackStrategist) {
        return fallbackStrategist.decide(stats, history);
      }

      // Contract: with no model loaded, or while reloading after timeout, nothing changes.
      if (state !== "ready" || !worker || decideInFlight) {
        return [];
      }

      const statsCopy = stats && typeof stats.length === "number" ? Array.from(stats) : [];
      const historyTicks = Array.isArray(history) ? history.map((h) => h?.tick ?? null) : [];
      const methodName = options.method ?? entry.promptFormat?.method ?? "six-letters-baseline";
      const method = METHODS[methodName];
      if (!method) throw new Error(`Unknown strategist method "${methodName}"`);
      const jobs = method.jobs(statsCopy, history);

      decideInFlight = true;
      const t0 = performance.now();
      try {
        const res = await sendRequest(
          {
            type: "decide",
            jobs,
          },
          {
            timeout: timeoutMs,
            resolveOnCancel: true,
            cancelValue: { rawText: "", durationMs: 0, error: "cancelled" },
          }
        );

        if (state === "disposed") return [];

        const durationMs =
          typeof res?.durationMs === "number" && res.durationMs > 0
            ? res.durationMs
            : Math.round((performance.now() - t0) * 100) / 100;

        if (res?.timedOut) {
          // The runtime cannot preempt mid-generation in JS/WASM; terminate the wedged
          // worker and reload from browser cache before any further decide() is allowed.
          recordDecision({
            stats: statsCopy,
            historyTicks,
            actions: [],
            valid: false,
            error: res.error || "decision timed out",
            durationMs,
          });
          terminateWorker();
          settlePending(new Error("decision timed out"));
          consecutiveTimeouts++;
          if (state !== "disposed" && consecutiveTimeouts >= MAX_CONSECUTIVE_TIMEOUTS) {
            const message = `${consecutiveTimeouts} decisions in a row timed out; the AI strategist has stopped. Choose Scripted or Off.`;
            if (fallbackOnError) {
              const scripted = await createScriptedStrategist({ onStatus, onDecision });
              await scripted.load();
              if (state === "disposed") return [];
              fallbackStrategist = scripted;
              state = "fallback";
            } else {
              state = "stopped";
            }
            emit({ state, reason: "repeated-timeouts", timeouts: consecutiveTimeouts, message });
            return [];
          }
          if (state !== "disposed") {
            // Attach a catch handler so a later dispose() or reload error cannot cause
            // an unhandled rejection when triggered asynchronously from decide().
            startWorkerLoad({ isReload: true }).catch(() => {});
          }
          return [];
        }

        if (state !== "ready") return [];
        consecutiveTimeouts = 0;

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

        const results = res?.results ?? [];
        const count = (key) => results.reduce((sum, r) => sum + (r?.nonFinite?.[key] ?? 0), 0);
        const [nan, inf] = [count("nan"), count("inf")];
        if (nan > 0 || inf > 0) {
          recordDecision({
            stats: statsCopy,
            historyTicks,
            actions: [],
            valid: false,
            error: `the model produced non-finite scores (NaN ${nan}, infinite ${inf})`,
            durationMs,
          });
          return [];
        }

        // Model output is untrusted: only an offered letter can become a command.
        const [first] = results;
        const { letter, plainLetter, values } = method.pick(results);
        const raw = {
          method: methodName,
          text: first?.rawText ?? "",
          values,
          scores: first?.scores ?? null,
          baseline: methodName === "six-letters-baseline" ? (results[1]?.scores ?? null) : null,
          top: first?.top ?? null,
          prompt: first?.prompt ?? null,
          readIndex: first?.readIndex ?? null,
          inputTokens: first?.inputTokens ?? null,
          nonFinite: first?.nonFinite ?? null,
          situation: describeColony(statsCopy, history),
        };
        const picked = choiceFor(letter);
        const actions = picked?.actions ?? [];
        recordDecision({
          stats: statsCopy,
          historyTicks,
          actions,
          valid: picked !== null,
          error: picked ? null : "model did not answer with an offered letter",
          durationMs,
          letter: picked ? letter : null,
          plainLetter,
          choice: picked?.choice.text ?? null,
          command: picked ? { tool: picked.choice.tool, value: picked.choice.value } : null,
          raw,
        });

        return actions;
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
      cancelQuestion?.();
      decideInFlight = false;
      terminateWorker();
      settlePending(makeCancelledError());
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
  commandsAt,
  checkReplayable,
  CHOICES,
  LETTERS,
  HEALTH_CASES,
  DECISION_CASES,
  METHODS,
  judgeHealth,
  describeColony,
  buildChoiceMessages,
  pickLetter,
  choiceFor,
};
