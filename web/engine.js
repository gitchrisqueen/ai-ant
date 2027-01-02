// Engine bootstrap for the browser page.
// Talks to WebAssembly ONLY through `loadEngine` from scenarios/host.mjs (copied as ./host.mjs in builds),
// falling back to web/standin.js's identical `loadEngine` when host.mjs or ant.wasm is absent.

import { loadEngine as loadStandinEngine } from "./standin.js";

export const WORLD_W = 1024;
export const WORLD_H = 640;
export const FIELD_W = WORLD_W >> 2;
export const FIELD_H = WORLD_H >> 2;
export const ANT_STRIDE = 8;
export const THING_STRIDE = 5;
export const STATS_LEN = 20;
// Key 45: floats per used slot (scenarios/host.mjs), and the slots.
export const NEST_RECORD_LEN = 16;
export const COLONY_SLOTS = 8;
// Floats of one colony in the family record, and the most colonies it holds.
export const FAMILY_RECORD_LEN = 8;
export const FAMILY_MAX = 256;
export const GENES_LEN = 72;
// The loader's numbers (scenarios/host.mjs), written again: the loader is beside the page only in the built
// site. web/limits.test.mjs holds them equal.
export const MAX_WALLS = 256;
export const MAX_HEAPS = 256;
// Walls, food heaps, 64 dropped loads and two nests, each with its own limit.
export const MAX_THINGS = MAX_WALLS + MAX_HEAPS + 64 + 2;
// One limit for thing buffers on the page: MAX_THINGS plus room for dead caterpillar parts.
export const THING_BUFFER_LEN = MAX_THINGS + 512;

function decodeBase64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function tryImportHost() {
  // 1. Inline bundle hook (used by self-contained build/ai-ant.html when scenarios/host.mjs was present at build time)
  if (typeof globalThis !== "undefined" && typeof globalThis.__AI_ANT_HOST_LOAD_ENGINE__ === "function") {
    return { loadEngine: globalThis.__AI_ANT_HOST_LOAD_ENGINE__, maxThings: THING_BUFFER_LEN };
  }
  // 2. Try ./host.mjs (build/site/) then ../scenarios/host.mjs (repo checkout)
  if (typeof location !== "undefined" && (location.protocol === "http:" || location.protocol === "https:")) {
    for (const candidate of ["./host.mjs", "../scenarios/host.mjs"]) {
      try {
        const mod = await import(candidate);
        if (mod && typeof mod.loadEngine === "function") {
          return { loadEngine: mod.loadEngine, maxThings: Math.max(THING_BUFFER_LEN, mod.MAX_THINGS || 0) };
        }
      } catch {
        // Try next path
      }
    }
  }
  return null;
}

async function tryLoadWasmBytes() {
  if (
    typeof globalThis !== "undefined" &&
    typeof globalThis.__AI_ANT_WASM_B64__ === "string" &&
    globalThis.__AI_ANT_WASM_B64__.length > 0
  ) {
    try {
      return { bytes: decodeBase64(globalThis.__AI_ANT_WASM_B64__), source: "embedded" };
    } catch {
      return null;
    }
  }
  if (typeof location !== "undefined" && (location.protocol === "http:" || location.protocol === "https:")) {
    for (const candidate of ["./ant.wasm", "../build/ant.wasm"]) {
      try {
        const resp = await fetch(candidate);
        if (resp.ok) {
          const bytes = new Uint8Array(await resp.arrayBuffer());
          if (bytes.byteLength > 8) return { bytes, source: candidate };
        }
      } catch {
        // Try next path
      }
    }
  }
  return null;
}

export async function initEngine() {
  const host = await tryImportHost();
  const wasmPayload = host ? await tryLoadWasmBytes() : null;

  if (host && wasmPayload) {
    try {
      const engine = await host.loadEngine(wasmPayload.bytes);
      if (engine && typeof engine.create === "function") {
        const hasCaterpillars = Boolean(
          engine.module instanceof WebAssembly.Module
          && WebAssembly.Module.exports(engine.module).some(
            (e) => e.name === "ant_read_caterpillars" && e.kind === "function",
          ),
        );
        return {
          engine,
          isStandin: false,
          wasmBytes: wasmPayload.bytes.byteLength,
          moduleBytes: wasmPayload.bytes,
          maxThings: host.maxThings,
          hasCaterpillars,
          source: wasmPayload.source,
        };
      }
    } catch {
      // Invalid or incomplete module: fall back cleanly to stand-in
    }
  }

  const engine = await loadStandinEngine();
  return {
    engine,
    isStandin: true,
    wasmBytes: 0,
    maxThings: THING_BUFFER_LEN,
    hasCaterpillars: false,
    source: "standin",
  };
}
