// Web Worker entry point for the AI strategist.
// Spawned lazily ONLY when load() is called. Runs model download and inference off
// the main UI thread. Returns untrusted raw text to the main thread for validation.

import { getAdapter } from "./adapters/index.js";

let activeAdapter = null;
let activeHandle = null;
let busy = false;
let activeDecideId = null;
let cancelledDecideId = null;

function post(msg) {
  self.postMessage(msg);
}

self.onmessage = async (event) => {
  const msg = event?.data;
  if (!msg || typeof msg !== "object") return;
  const { id, type } = msg;

  try {
    if (type === "cancel") {
      if (msg.targetId != null && msg.targetId === activeDecideId) {
        cancelledDecideId = msg.targetId;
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
        });

        activeAdapter = adapter;
        activeHandle = handle;

        post({
          id,
          type: "loaded",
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
      activeDecideId = id;
      cancelledDecideId = null;
      try {
        const t0 = performance.now();
        const rawText = await activeAdapter.generate(activeHandle, {
          messages: msg.messages,
          jsonSchema: msg.jsonSchema,
          maxNewTokens: msg.maxNewTokens,
        });
        const durationMs = Math.round((performance.now() - t0) * 100) / 100;

        if (cancelledDecideId === id) {
          post({ id, type: "result", rawText: "", durationMs, error: "cancelled" });
          return;
        }
        post({ id, type: "result", rawText, durationMs });
      } finally {
        busy = false;
        activeDecideId = null;
        cancelledDecideId = null;
      }
      return;
    }

    if (type === "dispose") {
      if (activeHandle && activeAdapter) {
        await activeAdapter.dispose(activeHandle).catch(() => {});
      }
      activeHandle = null;
      activeAdapter = null;
      busy = false;
      activeDecideId = null;
      cancelledDecideId = null;
      post({ id, type: "disposed" });
    }
  } catch (err) {
    post({
      id,
      type: "error",
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
