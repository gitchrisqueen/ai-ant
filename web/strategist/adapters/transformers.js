// Adapter for @huggingface/transformers + @huggingface/transformers-structured-output.
// Pins both package versions and the Hugging Face model revision SHA from models.json.

import { requiresWebgpu, unavailableReason, notAvailableError } from "../availability.js";

const DEFAULT_CDN = "https://cdn.jsdelivr.net/npm";

export function runtimeUrls(entry) {
  const tfUrl = entry.runtimeSource || `${DEFAULT_CDN}/@huggingface/transformers@${entry.runtimeVersion}/+esm`;
  return { tfUrl };
}

async function defaultImportRuntime(entry) {
  const tf = await import(runtimeUrls(entry).tfUrl);
  return { pipeline: tf.pipeline, env: tf.env, ModelRegistry: tf.ModelRegistry };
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
  const { pipeline, env } = runtime;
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

  return {
    runtime: entry.runtime,
    runtimeVersion: entry.runtimeVersion,
    model: entry.model,
    revision: entry.revision,
    device,
    dtype,
    entry,
    generator,
  };
}

function letterTokenIds(tokenizer, letters) {
  return letters.map((letter) => {
    const ids = tokenizer.encode(letter, { add_special_tokens: false });
    if (ids.length !== 1) throw new Error(`Choice letter ${letter} is not a single token`);
    return Number(ids[0]);
  });
}

/**
 * Generates one token. A logits processor reads the model's scores, then removes every
 * token except the allowed letters, so nothing else can be produced.
 */
async function scoreLetters(handle, messages, letters) {
  const { generator, entry } = handle;
  const ids = letterTokenIds(generator.tokenizer, letters);
  let scores = null;
  let top = [];
  const restrict = (_inputIds, logits) => {
    const data = logits.data;
    scores = Object.fromEntries(letters.map((l, i) => [l, data[ids[i]]]));
    const best = [];
    for (let id = 0; id < data.length; id++) {
      if (best.length < 5 || data[id] > best[4][1]) {
        best.push([id, data[id]]);
        best.sort((a, b) => b[1] - a[1]);
        best.length = Math.min(best.length, 5);
      }
    }
    top = best.map(([id, score]) => ({ token: generator.tokenizer.decode([id]), score }));
    data.fill(-Infinity);
    ids.forEach((id, i) => (data[id] = scores[letters[i]]));
    return logits;
  };
  await generator(messages, {
    max_new_tokens: 1,
    do_sample: false,
    repetition_penalty: 1,
    logits_processor: [restrict],
    tokenizer_encode_kwargs: { enable_thinking: Boolean(entry.promptFormat?.enableThinking) },
  });
  if (!scores || letters.some((l) => !Number.isFinite(scores[l]))) {
    throw new Error("The model returned no usable letter scores");
  }
  return { scores, top };
}

export async function generate(handle, { messages, letters, baselineMessages }) {
  if (baselineMessages && !handle.baseline) {
    handle.baseline = (await scoreLetters(handle, baselineMessages, letters)).scores;
  }
  const { scores, top } = await scoreLetters(handle, messages, letters);
  // rawText is what the model would have said with no restriction: its top token.
  return { rawText: top[0]?.token ?? "", scores, top, baseline: baselineMessages ? handle.baseline : null };
}

export async function dispose(handle) {
  if (handle?.generator && typeof handle.generator.dispose === "function") {
    await handle.generator.dispose();
  }
}
