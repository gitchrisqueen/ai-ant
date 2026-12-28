// Runtime adapter registry. To add a new browser AI runtime, add one small adapter
// file exporting { load, generate, dispose } and register its runtime name here.

import * as transformersAdapter from "./transformers.js";
import * as wllamaAdapter from "./wllama.js";

const ADAPTERS = Object.freeze({
  "transformers.js": transformersAdapter,
  wllama: wllamaAdapter,
});

export function getAdapter(runtime) {
  if (typeof runtime === "string" && Object.hasOwn(ADAPTERS, runtime)) {
    return ADAPTERS[runtime];
  }
  throw new Error(`Unsupported strategist runtime: "${String(runtime)}"`);
}

export function listRuntimes() {
  return Object.keys(ADAPTERS);
}
