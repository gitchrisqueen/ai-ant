// Runner-up adapter for @wllama/wllama (llama.cpp WebAssembly + optional WebGPU).
// Pins package version, WASM URL, and Hugging Face GGUF revision SHA from models.json.

const DEFAULT_CDN = "https://cdn.jsdelivr.net/npm";

async function defaultImportWllama(entry) {
  const ver = entry.runtimeVersion;
  const modUrl = `${DEFAULT_CDN}/@wllama/wllama@${ver}/esm/index.js`;
  const mod = await import(modUrl);
  return {
    Wllama: mod.Wllama,
    wasmPaths: {
      default: `${DEFAULT_CDN}/@wllama/wllama@${ver}/esm/wasm/wllama.wasm`,
    },
  };
}

export async function load(entry, options = {}) {
  const { onStatus, importRuntime = defaultImportWllama, requireDownloadConsent, onConfirmDownload } = options;
  const emit = (s) => {
    if (typeof onStatus === "function") onStatus(s);
  };

  if (!entry.file) {
    throw new Error(`wllama model "${entry.id}" requires a "file" field in models.json`);
  }

  emit({
    state: "loading",
    phase: "runtime",
    runtime: entry.runtime,
    runtimeVersion: entry.runtimeVersion,
    model: entry.model,
    revision: entry.revision,
    message: `Loading @wllama/wllama@${entry.runtimeVersion}`,
  });

  // This adapter has no cache check, so any repeat load has to be approved.
  if (requireDownloadConsent && (await onConfirmDownload?.({ downloadBytes: entry.downloadBytes })) !== true) {
    const err = new Error("Downloading the model again was not approved");
    err.code = "DOWNLOAD_DECLINED";
    throw err;
  }

  const { Wllama, wasmPaths } = await importRuntime(entry);
  const wllama = new Wllama(wasmPaths);
  const modelUrl = `https://huggingface.co/${entry.source}/resolve/${entry.revision}/${entry.file}`;

  await wllama.loadModelFromUrl(modelUrl, {
    n_ctx: 1024,
    progressCallback: ({ loaded, total }) => {
      emit({
        state: "loading",
        phase: "model",
        runtime: entry.runtime,
        model: entry.model,
        revision: entry.revision,
        loaded,
        total,
        progress: total > 0 ? (loaded / total) * 100 : undefined,
        message: "Downloading GGUF model",
      });
    },
  });

  return {
    runtime: entry.runtime,
    runtimeVersion: entry.runtimeVersion,
    model: entry.model,
    revision: entry.revision,
    device: "wasm",
    entry,
    wllama,
  };
}

export async function generate(handle, { messages, jsonSchema, maxNewTokens }) {
  const { wllama, entry } = handle;
  const limit = maxNewTokens || entry.promptFormat?.maxNewTokens || 128;

  const response = await wllama.createChatCompletion({
    messages,
    temperature: 0,
    max_tokens: limit,
    response_format: jsonSchema
      ? {
          type: "json_schema",
          json_schema: {
            name: "colony_actions",
            strict: true,
            schema: jsonSchema,
          },
        }
      : { type: "json_object" },
  });

  const content = response?.choices?.[0]?.message?.content;
  return typeof content === "string" ? content : "";
}

export async function dispose(handle) {
  if (handle?.wllama && typeof handle.wllama.exit === "function") {
    await handle.wllama.exit();
  }
}
