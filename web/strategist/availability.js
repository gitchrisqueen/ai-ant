// Decides, before anything is downloaded, whether a model can run in this browser.

export function requiresWebgpu(entry) {
  return entry?.needs?.wasm === false;
}

/** Returns null when the model can run, otherwise a plain reason for the visitor. */
export async function unavailableReason(entry, gpu = globalThis.navigator?.gpu) {
  if (!requiresWebgpu(entry)) return null;
  const why = entry.needs.reason ? ` ${entry.needs.reason}` : "";
  if (typeof gpu?.requestAdapter !== "function") {
    return `Not available: this browser has no WebGPU.${why}`;
  }
  let adapter = null;
  try {
    adapter = await gpu.requestAdapter();
  } catch {
    adapter = null;
  }
  if (!adapter) return `Not available: WebGPU found no usable graphics adapter.${why}`;
  const missing = (entry.needs.webgpuFeatures ?? []).filter((f) => !adapter.features?.has(f));
  if (missing.length > 0) {
    return `Not available: this graphics adapter lacks the WebGPU feature ${missing.join(", ")}.${why}`;
  }
  return null;
}

export function notAvailableError(reason) {
  const err = new Error(reason);
  err.code = "NOT_AVAILABLE";
  return err;
}
