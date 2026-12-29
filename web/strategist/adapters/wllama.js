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

// llama.cpp gives no letter scores here, so the chosen token scores 1 and the others 0.
export async function generate(handle, { jobs }) {
  const results = [];
  for (const { messages, letters } of jobs) {
    const response = await handle.wllama.createChatCompletion({
      messages,
      temperature: 0,
      max_tokens: 4,
      response_format: {
        type: "json_schema",
        json_schema: { name: "choice", strict: true, schema: { type: "string", enum: letters } },
      },
    });
    const content = response?.choices?.[0]?.message?.content;
    const rawText = typeof content === "string" ? content : "";
    const answer = rawText.trim().replace(/^"|"$/g, "");
    const scores = letters.includes(answer)
      ? Object.fromEntries(letters.map((l) => [l, l === answer ? 1 : 0]))
      : undefined;
    results.push({ rawText, scores });
  }
  return { results };
}

export async function dispose(handle) {
  if (handle?.wllama && typeof handle.wllama.exit === "function") {
    await handle.wllama.exit();
  }
}
