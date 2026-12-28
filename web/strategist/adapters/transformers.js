// Adapter for @huggingface/transformers + @huggingface/transformers-structured-output.
// Pins both package versions and the Hugging Face model revision SHA from models.json.

import { requiresWebgpu, unavailableReason, notAvailableError } from "../availability.js";

import { HEALTH_CASES, DECISION_CASES, judgeHealth } from "../health.js";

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

/** The exact text the model receives: plain strings as they are, messages through the chat template once. */
export function promptText(handle, input) {
  if (typeof input === "string") return input;
  return handle.generator.tokenizer.apply_chat_template(input, {
    tokenize: false,
    add_generation_prompt: true,
    enable_thinking: Boolean(handle.entry.promptFormat?.enableThinking),
  });
}

/**
 * Generates one token. A logits processor reads the model's scores for the position after
 * the prompt and, when `letterIds` is given, removes every other token.
 */
async function nextToken(handle, input, letterIds = null) {
  const { generator } = handle;
  const prompt = promptText(handle, input);
  let read = null;
  const processor = (inputIds, logits) => {
    const data = logits.data;
    const best = [];
    const nonFinite = { nan: 0, inf: 0 };
    for (let id = 0; id < data.length; id++) {
      const v = data[id];
      if (!Number.isFinite(v)) {
        if (Number.isNaN(v)) nonFinite.nan++;
        else nonFinite.inf++;
      }
      if (best.length < 5 || v > best[4][1]) {
        best.push([id, v]);
        best.sort((a, b) => b[1] - a[1]);
        best.length = Math.min(best.length, 5);
      }
    }
    const inputTokens = inputIds?.[0]?.length ?? null;
    read = {
      prompt,
      inputTokens,
      readIndex: inputTokens === null ? null : inputTokens - 1,
      nonFinite,
      top: best.map(([id, score]) => ({ token: generator.tokenizer.decode([id]), score })),
      letterScores: letterIds?.map((id) => data[id]) ?? null,
    };
    if (letterIds) {
      data.fill(-Infinity);
      letterIds.forEach((id, i) => (data[id] = read.letterScores[i]));
    }
    return logits;
  };
  await generator(prompt, {
    add_special_tokens: false, // the chat template has already added them
    max_new_tokens: 1,
    do_sample: false,
    repetition_penalty: 1,
    logits_processor: [processor],
  });
  if (!read) throw new Error("The model produced no scores");
  return read;
}

async function scoreLetters(handle, messages, letters) {
  const read = await nextToken(handle, messages, letterTokenIds(handle.generator.tokenizer, letters));
  const scores = Object.fromEntries(letters.map((l, i) => [l, read.letterScores[i]]));
  if (letters.some((l) => !Number.isFinite(scores[l]))) {
    throw new Error("The model returned no usable letter scores");
  }
  return { ...read, scores };
}

export async function healthCheck(handle, { onCase } = {}) {
  const results = [];
  const all = [...HEALTH_CASES, ...DECISION_CASES];
  for (const c of all) {
    onCase?.(results.length + 1, all.length);
    const { prompt, readIndex, inputTokens, nonFinite, top } = await nextToken(handle, c.messages ?? c.text);
    const { name, expect, allowed } = c;
    results.push({ name, expect, allowed, prompt, readIndex, inputTokens, nonFinite, top });
  }
  return judgeHealth(results);
}

/** Scores each job's allowed tokens. A job marked `once` is asked once per loaded model. */
export async function generate(handle, { jobs }) {
  handle.cache ??= new Map();
  const results = [];
  for (const { messages, letters, once } of jobs) {
    const key = once ? JSON.stringify([messages, letters]) : null;
    let result = key ? handle.cache.get(key) : undefined;
    if (!result) {
      const { scores, top, prompt, readIndex, inputTokens, nonFinite } = await scoreLetters(handle, messages, letters);
      // rawText is what the model would have said with no restriction: its top token.
      result = { rawText: top[0]?.token ?? "", scores, top, prompt, readIndex, inputTokens, nonFinite };
      if (key) handle.cache.set(key, result);
    }
    results.push(result);
  }
  return { results };
}

export async function dispose(handle) {
  if (handle?.generator && typeof handle.generator.dispose === "function") {
    await handle.generator.dispose();
  }
}
