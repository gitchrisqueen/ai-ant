// Adapter for @huggingface/transformers + @huggingface/transformers-structured-output.
// Pins both package versions and the Hugging Face model revision SHA from models.json.

import { requiresWebgpu, unavailableReason, notAvailableError } from "../availability.js";

const DEFAULT_CDN = "https://cdn.jsdelivr.net/npm";

// The structured-output package imports transformers' +esm build, so the adapter must
// import that same URL or the browser loads the library twice.
export function runtimeUrls(entry) {
  const ver = entry.runtimeVersion;
  const soVer = entry.structuredOutputVersion || ver;
  const tfUrl =
    entry.runtimeSource || `${DEFAULT_CDN}/@huggingface/transformers@${ver}/+esm`;
  const soUrl =
    (Array.isArray(entry.runtimeExtraSources) && entry.runtimeExtraSources[0]) ||
    `${DEFAULT_CDN}/@huggingface/transformers-structured-output@${soVer}/+esm`;
  return { tfUrl, soUrl };
}

async function defaultImportRuntime(entry) {
  const { tfUrl, soUrl } = runtimeUrls(entry);
  const [tf, so] = await Promise.all([import(tfUrl), import(soUrl)]);
  return {
    pipeline: tf.pipeline,
    env: tf.env,
    ModelRegistry: tf.ModelRegistry,
    StructuredOutputProcessor: so.StructuredOutputProcessor,
  };
}

async function defaultIsCached(runtime, entry, { device, dtype }) {
  const check = runtime.ModelRegistry?.is_pipeline_cached;
  if (typeof check !== "function") return false;
  return runtime.ModelRegistry.is_pipeline_cached("text-generation", entry.source, {
    revision: entry.revision,
    device,
    dtype,
  });
}

async function detectDevice(entry, preferredDevice) {
  if (preferredDevice) return preferredDevice;
  const isNode = typeof process !== "undefined" && Boolean(process.versions?.node) && typeof self === "undefined";
  if (isNode) return "cpu";
  if (typeof navigator !== "undefined" && navigator.gpu && typeof navigator.gpu.requestAdapter === "function") {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) return "webgpu";
    } catch {
      // Fall through to WASM CPU
    }
  }
  return "wasm";
}

function dtypeForDevice(entry, device) {
  const pf = entry.promptFormat || {};
  if (device === "webgpu") return pf.dtypeWebgpu || "q4f16";
  return pf.dtypeCpu || "q4";
}

export async function load(entry, options = {}) {
  const {
    onStatus,
    onConfirmFallbackDownload,
    onConfirmDownload,
    requireDownloadConsent = false,
    isCached = defaultIsCached,
    importRuntime = defaultImportRuntime,
    device: preferredDevice,
    detectDeviceFn = detectDevice,
    checkGpu = unavailableReason,
    cacheDir,
  } = options;
  const emit = (s) => {
    if (typeof onStatus === "function") onStatus(s);
  };

  // Refuse before the runtime or any model file is requested.
  const webgpuOnly = requiresWebgpu(entry);
  if (webgpuOnly) {
    const reason =
      preferredDevice && preferredDevice !== "webgpu"
        ? `Not available: ${entry.name} only runs with WebGPU.`
        : await checkGpu(entry);
    if (reason) throw notAvailableError(reason);
  }

  emit({
    state: "loading",
    phase: "runtime",
    runtime: entry.runtime,
    runtimeVersion: entry.runtimeVersion,
    model: entry.model,
    revision: entry.revision,
    message: `Loading ${entry.runtime}@${entry.runtimeVersion}`,
  });

  const runtime = await importRuntime(entry);
  const { pipeline, env, StructuredOutputProcessor } = runtime;
  if (cacheDir && env) {
    env.cacheDir = cacheDir;
  }

  let device = webgpuOnly ? "webgpu" : await detectDeviceFn(entry, preferredDevice);
  let dtype = dtypeForDevice(entry, device);

  const progressCallback = (info) => {
    emit({
      state: "loading",
      phase: "model",
      runtime: entry.runtime,
      model: entry.model,
      revision: entry.revision,
      device,
      progress: typeof info?.progress === "number" ? info.progress : undefined,
      file: info?.file,
      loaded: info?.loaded,
      total: info?.total,
      message: info?.status || "Downloading model",
    });
  };

  if (requireDownloadConsent) {
    let cached = false;
    try {
      cached = (await isCached(runtime, entry, { device, dtype })) === true;
    } catch {
      cached = false; // a blocked or broken cache counts as not cached
    }
    if (!cached) {
      const bytes = device === "webgpu" ? entry.downloadBytes : (entry.downloadBytesCpu ?? entry.downloadBytes);
      let approved = false;
      try {
        approved =
          (await onConfirmDownload?.({
            reason: "The model is no longer in the browser cache",
            device,
            dtype,
            downloadBytes: bytes,
            source: entry.source,
            revision: entry.revision,
          })) === true;
      } catch {
        approved = false;
      }
      if (!approved) {
        const err = new Error(`Model is not in the browser cache; downloading ${bytes} bytes again was not approved`);
        err.code = "DOWNLOAD_DECLINED";
        emit({ state: "error", phase: "download-declined", code: err.code, device, message: err.message });
        throw err;
      }
    }
  }

  let generator;
  try {
    generator = await pipeline("text-generation", entry.source, {
      revision: entry.revision,
      device,
      dtype,
      progress_callback: progressCallback,
    });
  } catch (err) {
    if (device === "webgpu" && !preferredDevice && !webgpuOnly) {
      const fallbackDevice = "wasm";
      const fallbackDtype = dtypeForDevice(entry, fallbackDevice);
      const fallbackBytes = entry.downloadBytesCpu ?? entry.downloadBytes;
      const reason = err?.message || "WebGPU initialization failed";
      const { tfUrl } = runtimeUrls(entry);

      const fallbackDetails = {
        reason,
        fromDevice: "webgpu",
        toDevice: fallbackDevice,
        fromDtype: dtype,
        toDtype: fallbackDtype,
        downloadBytes: fallbackBytes,
        downloadBytesWebgpu: entry.downloadBytes,
        downloadBytesCpu: fallbackBytes,
        source: entry.source,
        revision: entry.revision,
        runtime: entry.runtime,
        runtimeVersion: entry.runtimeVersion,
        runtimeSource: tfUrl,
      };

      // Never start a second (CPU/WASM) download without explicit approval (default: false).
      let approved = false;
      if (typeof onConfirmFallbackDownload === "function") {
        try {
          approved = (await onConfirmFallbackDownload(fallbackDetails)) === true;
        } catch {
          approved = false;
        }
      }

      if (!approved) {
        const declineErr = new Error(
          `WebGPU load failed (${reason}); CPU/WASM fallback download (${fallbackBytes} bytes) was not approved`
        );
        declineErr.code = "FALLBACK_DOWNLOAD_DECLINED";
        emit({
          state: "error",
          phase: "fallback-declined",
          runtime: entry.runtime,
          model: entry.model,
          revision: entry.revision,
          device: "webgpu",
          downloadBytesCpu: fallbackBytes,
          message: declineErr.message,
        });
        throw declineErr;
      }

      device = fallbackDevice;
      dtype = fallbackDtype;
      emit({
        state: "loading",
        phase: "fallback",
        runtime: entry.runtime,
        model: entry.model,
        revision: entry.revision,
        device,
        downloadBytes: fallbackBytes,
        message: `WebGPU unavailable (${reason}); user approved WASM CPU fallback download`,
      });
      generator = await pipeline("text-generation", entry.source, {
        revision: entry.revision,
        device,
        dtype,
        progress_callback: progressCallback,
      });
    } else {
      throw err;
    }
  }

  if (StructuredOutputProcessor && typeof StructuredOutputProcessor.warmup === "function") {
    emit({
      state: "loading",
      phase: "warmup",
      runtime: entry.runtime,
      model: entry.model,
      revision: entry.revision,
      device,
      message: "Preparing constrained output grammar",
    });
    StructuredOutputProcessor.warmup(generator.tokenizer);
  }

  return {
    runtime: entry.runtime,
    runtimeVersion: entry.runtimeVersion,
    model: entry.model,
    revision: entry.revision,
    device,
    dtype,
    entry,
    generator,
    StructuredOutputProcessor,
  };
}

export async function generate(handle, { messages, jsonSchema, maxNewTokens }) {
  const { generator, StructuredOutputProcessor, entry } = handle;
  const enableThinking = Boolean(entry.promptFormat?.enableThinking);
  const limit = maxNewTokens || entry.promptFormat?.maxNewTokens || 128;

  const generateOptions = {
    max_new_tokens: limit,
    do_sample: false,
    tokenizer_encode_kwargs: { enable_thinking: enableThinking },
  };

  if (StructuredOutputProcessor && jsonSchema) {
    generateOptions.logits_processor = new StructuredOutputProcessor(
      generator.tokenizer,
      { type: "json_schema", json_schema: jsonSchema },
      { enable_thinking: enableThinking }
    );
  }

  const output = await generator(messages, generateOptions);
  const first = Array.isArray(output) ? output[0] : output;
  const generated = first?.generated_text;

  if (Array.isArray(generated)) {
    const last = generated[generated.length - 1];
    if (typeof last === "string") return last;
    if (last && typeof last.content === "string") return last.content;
    return "";
  }
  return typeof generated === "string" ? generated : "";
}

export async function dispose(handle) {
  if (handle?.generator && typeof handle.generator.dispose === "function") {
    await handle.generator.dispose();
  }
}
