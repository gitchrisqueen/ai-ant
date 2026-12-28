// Web Worker entry point for the AI strategist.
// Spawned lazily ONLY when load() is called. Runs model download and inference off
// the main UI thread. Returns untrusted raw text to the main thread for validation.

import { getAdapter } from "./adapters/index.js";

let activeAdapter = null;
let activeHandle = null;
let busy = false;
let nextConfirmId = 1;
const pendingConfirms = new Map();

function post(msg) {
  self.postMessage(msg);
}

function requestConfirmation(type, details) {
  return new Promise((resolve) => {
    const confirmId = nextConfirmId++;
    pendingConfirms.set(confirmId, resolve);
    post({ type, confirmId, details });
  });
}

self.onmessage = async (event) => {
  const msg = event?.data;
  if (!msg || typeof msg !== "object") return;
  const { id, type } = msg;

  try {
    if (type === "confirm-reply") {
      const resolve = pendingConfirms.get(msg.confirmId);
      if (resolve) {
        pendingConfirms.delete(msg.confirmId);
        resolve(msg.approved === true);
      }
      return;
    }

    if (type === "load") {
      if (busy) {
        post({ id, type: "error", message: "worker busy" });
        return;
      }
      busy = true;
      try {
        if (activeHandle && activeAdapter) {
          await activeAdapter.dispose(activeHandle).catch(() => {});
          activeHandle = null;
          activeAdapter = null;
        }

        const entry = msg.entry;
        const adapter = getAdapter(entry?.runtime);
        const handle = await adapter.load(entry, {
          onStatus: (status) => post({ type: "status", status }),
          onConfirmFallbackDownload: (details) => requestConfirmation("confirm-fallback", details),
          requireDownloadConsent: msg.requireConsent === true,
          onConfirmDownload: (details) => requestConfirmation("confirm-download", details),
          device: msg.device || undefined,
        });

        activeAdapter = adapter;
        activeHandle = handle;

        let health = null;
        if (msg.healthCheck && adapter.healthCheck) {
          health = await adapter.healthCheck(handle, {
            onCase: (n, total) =>
              post({ type: "status", status: { state: "loading", phase: "health", message: `Checking the model (${n} of ${total})` } }),
          });
        }

        post({
          id,
          type: "loaded",
          health,
          device: handle.device || "unknown",
          dtype: handle.dtype || null,
        });
      } finally {
        busy = false;
      }
      return;
    }

    if (type === "decide") {
      if (!activeHandle || !activeAdapter) {
        post({ id, type: "result", rawText: "", durationMs: 0, error: "model not loaded" });
        return;
      }
      if (busy) {
        post({ id, type: "result", rawText: "", durationMs: 0, error: "worker busy" });
        return;
      }

      busy = true;
      try {
        const t0 = performance.now();
        const output = await activeAdapter.generate(activeHandle, {
          messages: msg.messages,
          letters: msg.letters,
          baselineMessages: msg.baselineMessages,
        });
        const durationMs = Math.round((performance.now() - t0) * 100) / 100;
        post({ id, type: "result", ...output, durationMs });
      } finally {
        busy = false;
      }
      return;
    }

    if (type === "dispose") {
      for (const [, resolve] of pendingConfirms) {
        resolve(false);
      }
      pendingConfirms.clear();
      if (activeHandle && activeAdapter) {
        await activeAdapter.dispose(activeHandle).catch(() => {});
      }
      activeHandle = null;
      activeAdapter = null;
      busy = false;
      post({ id, type: "disposed" });
    }
  } catch (err) {
    post({
      id,
      type: "error",
      message: err instanceof Error ? err.message : String(err),
      code: typeof err?.code === "string" ? err.code : undefined,
    });
  }
};
