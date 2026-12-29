// Node-only engine loader for arena/cli.mjs and arena/tune.mjs.
// Per docs/contract.md ("One JavaScript loader"), scenarios/host.mjs is the only code
// that touches WebAssembly memory.

import { readFileSync, existsSync } from "node:fs";
import { resolve, extname } from "node:path";
import { pathToFileURL } from "node:url";
import { sha256Hex } from "./index.js";

export async function loadArenaEngine(options = {}) {
  const {
    modulePath,
    hostPath: customHostPath,
    useFake = false,
    repoRoot = resolve(import.meta.dirname, ".."),
  } = options;

  if (useFake) {
    const fakePath = resolve(import.meta.dirname, "test", "fake_module.mjs");
    return loadJsEngine(fakePath, "fake");
  }

  if (modulePath) {
    const abs = resolve(modulePath);
    if (!existsSync(abs)) {
      throw new Error(`Engine module not found: ${abs}`);
    }
    if (extname(abs) === ".wasm") {
      return loadWasmViaHost(abs, repoRoot, customHostPath);
    }
    return loadJsEngine(abs, "js");
  }

  const defaultWasm = resolve(repoRoot, "build", "ant.wasm");
  if (existsSync(defaultWasm)) {
    return loadWasmViaHost(defaultWasm, repoRoot, customHostPath);
  }

  throw new Error(
    `No built engine module found at ${defaultWasm}. Build it with "./dev wasm", pass --module <path>, or pass --fake for the test stand-in.`,
  );
}

async function loadWasmViaHost(wasmPath, repoRoot, customHostPath) {
  const hostPath = customHostPath
    ? resolve(customHostPath)
    : resolve(repoRoot, "scenarios", "host.mjs");
  if (!existsSync(hostPath)) {
    throw new Error(
      `Cannot load ${wasmPath}: ${hostPath} is not present (per docs/contract.md, scenarios/host.mjs is the single WebAssembly loader).`,
    );
  }
  const bytes = readFileSync(wasmPath);
  const sha256 = sha256Hex(bytes);
  const host = await import(pathToFileURL(hostPath).href);
  if (typeof host.loadEngine !== "function") {
    throw new Error(`scenarios/host.mjs does not export loadEngine(bytes).`);
  }
  const engine = await host.loadEngine(bytes);
  return {
    module: Object.assign({}, engine, { sha256 }),
    sha256,
    source: wasmPath,
    kind: "wasm",
  };
}

async function loadJsEngine(jsPath, kind) {
  const bytes = readFileSync(jsPath);
  const sha256 = sha256Hex(bytes);
  const imported = await import(pathToFileURL(jsPath).href);
  let engine;
  if (typeof imported.loadEngine === "function") {
    engine = await imported.loadEngine();
  } else if (typeof imported.default === "object" && typeof imported.default?.create === "function") {
    engine = imported.default;
  } else if (typeof imported.create === "function") {
    engine = imported;
  } else {
    throw new Error(`JS module ${jsPath} must export loadEngine() returning { create }.`);
  }
  return {
    module: Object.assign({}, engine, { sha256 }),
    sha256,
    source: jsPath,
    kind,
  };
}
