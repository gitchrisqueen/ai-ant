# In-Browser AI Runtimes and Small Models for Colony Steering

> **Removed:** The in-browser language model was removed from the page. It was already off in the published site, gave noise or one repeated letter on real graphics cards, depended on wall-clock timing, and this kind of advice did not beat fixed settings.

Status on 2027-01-01: the in-page model, its CPU fallback and `web/strategist/bench.html` are gone. The rest of this file is history.

*Researched on 2026-12-28 against live npm, GitHub, and Hugging Face metadata.*

> **Correction, 2026-12-28:** the default model does **not** run in a browser without WebGPU, so the CPU fallback described below is turned off. The CPU figures in this file come from Node.js (`onnxruntime-node`), not from a browser. See [Default model: CPU failure and replacement check](#default-model-cpu-failure-and-replacement-check).

## Problem & Constraints

The AI Strategist steers one ant colony (colony 0) in the visitor's browser by choosing up to three tool settings every 5 seconds or more:

- `set_foragers` (engine key 5): `0` to `1`
- `set_scent` (engine key 6): `0` to `2`
- `set_brood_feed` (engine key 7): `0` to `1`

Because a single language-model call takes hundreds of milliseconds on WebGPU and several seconds on CPU, the model steers colony-level policy rather than individual ants. Requirements from `docs/contract.md`:

- Free, openly licensed weights and runtime (no accounts, tokens, or gated downloads).
- Runs inside a browser Web Worker, loaded only when the visitor calls `load()`.
- Pinned runtime version and pinned model commit revision.
- Constrained output so untrusted model output is limited to the three tools and their numeric ranges (and always re-checked in code).
- Reasonable download size (well under 1 GB) and CPU fallback when WebGPU is unavailable.

---

## Runtime Comparison

| Runtime | Version | Release date | License (at source) | Runtime download | WebGPU need | Web Worker | Constrained output / tools |
|---|---|---|---|---|---|---|---|
| **Transformers.js** (`@huggingface/transformers` + `@huggingface/transformers-structured-output`) | `4.4.0` (both) | 2026-12-28 | `Apache-2.0` (uses `onnxruntime-web@1.31.1`, `MIT`) | ~164 KB JS + ~21 KB structured-output + 3.20–4.82 MB ORT WASM | Optional (`webgpu` with `wasm` CPU fallback; `cpu` in Node.js) | Yes (module worker) | Yes: `StructuredOutputProcessor` (zero-dep JSON Schema 2020-12 & regex logit masking, thinking-aware) + v4.4 parsed `tool_calls` |
| **wllama** (`@wllama/wllama`, `llama.cpp` WASM) | `4.1.0` | 2026-12-16 | `MIT` | ~39.5 KB JS + 2.29 MB `wllama.wasm` (0 npm deps) | Optional (WASM SIMD CPU + optional WebGPU; multi-thread needs `COOP`/`COEP`) | Yes (built-in worker) | Yes: native `llama.cpp` GBNF `grammar`, OpenAI-style `response_format` (`json_schema`), and `tools` / `tool_calls` |
| **WebLLM** (`@mlc-ai/web-llm`) | `0.2.89` | 2026-11-17 | `Apache-2.0` | ~1.68 MB ESM bundle (incl. `@mlc-ai/web-xgrammar@0.1.27`) + model shader `.wasm` | **Required** (no CPU fallback) | Yes (`CreateWebWorkerMLCEngine`) | Yes: XGrammar JSON Schema constrained decoding (`response_format`); function calling marked WIP |
| **ONNX Runtime Web** (`onnxruntime-web`) | `1.31.1` | 2026-10-26 | `MIT` | 3.20 MB (`ort-wasm-simd-threaded.wasm`) to 4.82 MB (`*.jsep.wasm`) | Optional (`webgpu`, `wasm`, `webnn`) | Yes | No (low-level tensor runtime only; no tokenizer, generation loop, or grammar engine by itself) |

### Runtime Sources Opened

- Transformers.js v4.4.0 release: https://github.com/huggingface/transformers.js/releases/tag/4.4.0
- Transformers.js Structured Output README: https://github.com/huggingface/transformers.js/blob/main/packages/transformers-structured-output/README.md
- npm metadata: https://registry.npmjs.org/@huggingface/transformers and https://registry.npmjs.org/@huggingface/transformers-structured-output
- wllama v4.1.0 release & guide: https://github.com/ngxson/wllama/releases/tag/4.1.0, https://raw.githubusercontent.com/ngxson/wllama/4.1.0/README.md, https://raw.githubusercontent.com/ngxson/wllama/4.1.0/guides/intro-v4.md, https://raw.githubusercontent.com/ngxson/wllama/4.1.0/package.json, https://raw.githubusercontent.com/ngxson/wllama/4.1.0/src/types/oai-compat.ts
- npm metadata: https://registry.npmjs.org/@wllama/wllama
- WebLLM v0.2.89 release & README: https://github.com/mlc-ai/web-llm/releases/tag/v0.2.89, https://raw.githubusercontent.com/mlc-ai/web-llm/v0.2.89/README.md
- npm metadata: https://registry.npmjs.org/@mlc-ai/web-llm
- npm metadata: https://registry.npmjs.org/onnxruntime-web

---

## Model Comparison

| Model | Source & pinned revision | Release date | License (at source) | Download size (4-bit) | WebGPU need | Web Worker | Constrained output / tool calling |
|---|---|---|---|---|---|---|---|
| **Qwen3-0.6B** | Base: `Qwen/Qwen3-0.6B` (`c1899de2...`)<br>ONNX: `onnx-community/Qwen3-0.6B-ONNX-OPT` (`4799e655597b49210adb5c1ebe5b9d3bd04005a0`)<br>GGUF: `ggml-org/Qwen3-0.6B-GGUF` (`afe8ad3577aa22500b3cd1c880f153b3b0e1cae8`) | Base: 2025-04-27 (upd. 2025-07-26)<br>ONNX-OPT: 2026-11-11<br>GGUF: 2025-04-28 (upd. 2026-11-12) | `Apache-2.0` (`Apache License, Version 2.0, January 2004`) | ONNX `q4f16`: 364.6 MB<br>ONNX `q4`: 412.5 MB<br>GGUF `Q4_0`: 429.0 MB<br>MLC `q4f16_1`: ~347 MB | Optional (Transformers.js / wllama); required for WebLLM | Yes | Native `<tools>` chat template; supports `enable_thinking: false` so JSON Schema decoding starts on token 1 without `<think>` latency |
| **Qwen2.5-0.5B-Instruct** | Base: `Qwen/Qwen2.5-0.5B-Instruct` (`7ae55760...`)<br>GGUF: `Qwen/Qwen2.5-0.5B-Instruct-GGUF` (`9217f5db79a29953eb74d5343926648285ec7e67`)<br>ONNX: `onnx-community/Qwen2.5-0.5B-Instruct` (`22942cb7d7ba4cc81bb4673549ca4d4614469b5e`) | Base: 2024-09-16<br>GGUF: 2024-09-17<br>ONNX: 2024-09-23 (upd. 2026-10-07) | `Apache-2.0` (`Apache License, Version 2.0, January 2004`) | GGUF `q4_k_m`: 491.4 MB<br>GGUF `q4_0`: 428.7 MB<br>ONNX `q4f16`: 490.0 MB<br>MLC `q4f16_1`: ~285 MB | Optional (Transformers.js / wllama); required for WebLLM | Yes | Native ChatML tool template; non-thinking model (no `<think>` toggle needed); works with JSON Schema and GBNF constraints |
| **SmolLM2-360M-Instruct** | Official (incl. `onnx/`): `HuggingFaceTB/SmolLM2-360M-Instruct` (`a10cc1512eabd3dde888204e902eca88bddb4951`)<br>GGUF: `bartowski/SmolLM2-360M-Instruct-GGUF` (`7be6f65f1db715fe5dc5a4634c0d459b4eed42ec`) | 2024-10-31 (ONNX upd. 2025-09-22) | `apache-2.0` (in model card) | ONNX `q4f16`: 274.8 MB<br>ONNX `q4`: 390.0 MB<br>GGUF `Q4_0`: 229.7 MB | Optional (Transformers.js / wllama) | Yes | ChatML instruct model; small parameter budget means it depends heavily on schema constraints for valid tool JSON |
| **Qwen3.5-0.8B** | Base: `Qwen/Qwen3.5-0.8B` (`2fc06364...`)<br>GGUF: `unsloth/Qwen3.5-0.8B-GGUF` (`6ab461498e2023f6e3c1baea90a8f0fe38ab64d0`)<br>ONNX: `onnx-community/Qwen3.5-0.8B-ONNX-OPT` (`9a4c21d8f724176b0a7edaaed36303044451886e`) | Base: 2026-02-28 / 2026-03-02<br>GGUF: 2026-03-01<br>ONNX-OPT: 2026-04-22 (upd. 2026-10-13) | `Apache-2.0` (`Apache License, Version 2.0, January 2004`) | GGUF `Q4_K_M` (text-only): 532.5 MB<br>ONNX `q4f16` (incl. vision): ~665 MB | Optional (Transformers.js / wllama) | Yes | Newer 2026 unified vision-language architecture (`image-text-to-text`); heavier ONNX download (vision encoder + 19 MB tokenizer) than needed for numeric stats |

### Notable Models Excluded

- **`google/functiongemma-270m-it`** (created 2025-10-08, updated 2026-01-14): gated (`manual` approval) and licensed under `gemma` (Gemma Terms of Use, not an OSI open license; requires a Hugging Face account/token).
- **`LiquidAI/LFM2.5-1.2B-Instruct`** (created 2026-01-06): licensed under custom `lfm1.0` (LFM Open License v1.0), not Apache-2.0/MIT.
- **`meta-llama/Llama-3.2-1B-Instruct`**: gated and licensed under the custom Llama 3.2 Community License.

### Model Sources Opened

- Qwen3-0.6B: https://huggingface.co/Qwen/Qwen3-0.6B, https://huggingface.co/Qwen/Qwen3-0.6B/blob/main/LICENSE, https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX-OPT, https://huggingface.co/ggml-org/Qwen3-0.6B-GGUF, https://huggingface.co/mlc-ai/Qwen3-0.6B-q4f16_1-MLC
- Qwen2.5-0.5B-Instruct: https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct, https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct/blob/main/LICENSE, https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF, https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct
- SmolLM2-360M-Instruct: https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct, https://huggingface.co/bartowski/SmolLM2-360M-Instruct-GGUF
- Qwen3.5-0.8B: https://huggingface.co/Qwen/Qwen3.5-0.8B, https://huggingface.co/Qwen/Qwen3.5-0.8B/blob/main/LICENSE, https://huggingface.co/onnx-community/Qwen3.5-0.8B-ONNX-OPT, https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF
- Excluded license/gating checks: https://huggingface.co/google/functiongemma-270m-it, https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct

---

## Pick and Runner-Up

### Primary Pick: **Transformers.js `4.4.0` (+ `@huggingface/transformers-structured-output@4.4.0`) with `Qwen3-0.6B` (`onnx-community/Qwen3-0.6B-ONNX-OPT`)**

Why this combination wins for AI_ANT today:

1. **Constrained output with exact per-tool bounds:** `@huggingface/transformers-structured-output@4.4.0` enforces a JSON Schema 2020-12 object directly on token logits (with zero extra runtime dependencies), locking output to the three tool keys, exact numeric ranges (`0..1`, `0..2`, `0..1`), bounded `reason` strings, and `additionalProperties: false`, while `enable_thinking: false` skips slow `<think>` blocks.
2. **Works with or without WebGPU (wrong for the browser, see the correction above):** Uses `device: "webgpu"` (`dtype: "q4f16"`, 364.6 MB) when available and automatically falls back to `device: "wasm"` (`dtype: "q4"`, 412.5 MB) on CPU-only browsers, unlike WebLLM which fails completely without WebGPU.
3. **No COOP/COEP hard wall & identical Node/browser codepath:** Runs in a standard module Web Worker on static hosts (and single-file exports with a Blob-worker fallback), and runs the exact same library, tokenizer, prompt, and `StructuredOutputProcessor` in Node.js for reproducible CPU testing.
4. **Clean open license and small footprint:** `Qwen/Qwen3-0.6B` and both Transformers.js packages are `Apache-2.0`; `onnxruntime-web` is `MIT`; total model download is ~365–413 MB.

### Runner-Up: **wllama `4.1.0` (`llama.cpp` WASM) with `Qwen2.5-0.5B-Instruct` (`Qwen/Qwen2.5-0.5B-Instruct-GGUF`, `q4_k_m`)**

Why it is a strong second choice:

- Tiny runtime (~39.5 KB JS + 2.29 MB `wllama.wasm`, `MIT`, zero npm dependencies), native `llama.cpp` GBNF/JSON Schema constrained decoding, OPFS resumable caching, and single-file GGUF downloads from the official `Qwen/Qwen2.5-0.5B-Instruct-GGUF` repo (`491.4 MB`, `Apache-2.0`).
- **Why runner-up instead of primary:** Multi-threaded CPU WASM requires `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy` headers (otherwise it drops to single-threaded CPU unless WebGPU is active), and wllama targets browser workers rather than native Node.js test execution. Still, it is included directly in `web/strategist/models.json` with a small adapter so switching or comparing runtimes in the future is trivial.

*(Note: WebLLM `0.2.89` with XGrammar is fast on WebGPU-capable desktops, but its hard WebGPU requirement disqualifies it as the sole default for general visitors.)*

---

## How to Add a Newer Model (or Runtime) Later

Model metadata is decoupled from the strategist core in `web/strategist/models.json`.

### Adding a new model on an existing runtime (manifest entry only)

1. Verify the model is ungated and openly licensed (e.g., `Apache-2.0` or `MIT`), and record its exact Hugging Face commit SHA (never leave `revision: "main"`).
2. Measure the exact download size in bytes from the repository metadata (`?blobs=true` on the Hugging Face API) for the chosen quantization files plus tokenizer.
3. Append an entry to the `models` array in `web/strategist/models.json` with:
   - `id`, `name`, `model`, `version`
   - `runtime` (`"transformers.js"` or `"wllama"`) and pinned `runtimeVersion`
   - `source` (Hugging Face repo ID or URL) and pinned `revision` (40-char commit SHA)
   - `license` and `licenseUrl`
   - `downloadBytes` (and optional `downloadBytesCpu` if CPU uses a different dtype)
   - `needs` (`webgpu`, `wasm`, `worker`, `minRamMb`, `coopCoepForThreads`)
   - `promptFormat` (`chatTemplate`, `enableThinking`, `outputMode`, `maxNewTokens`, `dtypeWebgpu`, `dtypeCpu`, etc.)
4. Run `node --test web/strategist/*.test.js` to validate the manifest schema, and run a 20+ trial CPU or WebGPU check before changing `"defaultModelId"` in `models.json`.

### Adding a new runtime (manifest entry + one small adapter file)

1. Add a single adapter module under `web/strategist/adapters/<runtime>.js` exporting:
   - `load(modelEntry, { onProgress, signal })` -> returns an initialized handle
   - `generate(handle, { messages, jsonSchema, maxNewTokens, signal })` -> returns raw text output (treated as untrusted by the core validator)
   - `dispose(handle)`
2. Register the adapter's runtime key in `web/strategist/adapters/index.js` and add a corresponding model entry in `web/strategist/models.json` with its pinned `runtimeVersion`.
3. Never bypass `web/strategist/schema.js` validation: every adapter's output passes through the same strict code checker before returning actions to the page.

---

## Measured CPU Baseline (20 Trials)

Measured on an 8-core x86_64 machine (Linux, Node.js `v22.23.4`, CPU only via `onnxruntime-node@1.31.1`) using the actual strategist code (`web/strategist/adapters/transformers.js`, `prompt.js`, `schema.js`) against `onnx-community/Qwen3-0.6B-ONNX-OPT` at revision `4799e655597b49210adb5c1ebe5b9d3bd04005a0` (`dtype: "q4"`, `max_new_tokens: 128`, `enable_thinking: false`, `StructuredOutputProcessor` JSON Schema):

- **Cached model load + grammar warmup:** `2,314 ms` (cold download + load: `14,080 ms` for ~412.5 MB of `q4` weights + tokenizer, stored outside the repo).
- **Valid outputs (strict `parseModelOutput` + `validateActions`):** **20 / 20 (100%)**.
- **Per-decision CPU latency (20 diverse colony states):** min `14,249 ms`, median `27,965 ms`, mean `33,715 ms`, max `78,165 ms`.
- **Honest limits observed:**
  - On CPU without WebGPU, each decision takes tens of seconds — suitable only for slow colony-level steering (never per-ant control), and the page must remain non-blocking while waiting.
  - With greedy decoding (`do_sample: false`) and thinking disabled, `Qwen3-0.6B` produced 100% schema-valid actions but repeatedly chose conservative midpoint values (`set_foragers=0.5`, `set_scent=2`, `set_brood_feed=0.5`) across varied states. We make **no claim** that this model plays better than the scripted strategist; measuring actual colony performance requires recording decisions and running Arena matches.

## Default model: CPU failure and replacement check

*2026-12-28. Published files only. The replacement's weights were not downloaded and it has not been run.*

### What failed

In headless Chrome 156, `Qwen3-0.6B-ONNX-OPT` `q4` could not create a session on `device: "wasm"` with `onnxruntime-web@1.31.1`: `Could not find an implementation for GatherBlockQuantized(1) node with name '/model/embed_tokens/Gather_Quant'`. The default entry is therefore WebGPU-only, and needs `shader-f16` for `q4f16`.

### Size per precision (bytes, graph plus external weights)

| Precision | Qwen3-0.6B-ONNX-OPT `4799e655` | Qwen3.5-0.8B-ONNX-OPT `9a4c21d8`, text only | of which embeddings | of which decoder | Vision encoder (not needed for text) |
|---|---|---|---|---|---|
| `q4f16` | 355,513,265 | 583,481,873 | 147,006,504 | 436,475,369 | 62,132,862 |
| `q4` | 403,377,123 | 647,131,078 | 162,898,777 | 484,232,301 | 68,452,286 |
| `q8f16` | 662,817,772 | not published | | | |
| `quantized` | 710,686,403 | 1,165,944,144 | 294,011,759 | 871,932,385 | 122,994,542 |
| `fp16` | 1,202,838,228 | 2,014,047,250 | 508,559,997 | 1,505,487,253 | 204,985,940 |
| `fp32` | 2,405,422,743 | 4,027,159,638 | 1,017,119,155 | 3,010,040,483 | 402,531,268 |

Tokenizer and settings files come on top: about 9.1 MB for Qwen3 and 19.2 MB for Qwen3.5. At `q4f16` the replacement is about 603 MB in total against 365 MB now.

### Operators, from the `.onnx` graph files (which hold no weights)

| Custom (`com.microsoft`) operator | Qwen3 | Qwen3.5 | WebGPU kernel in 1.31.1 | CPU kernel in 1.31.1 source |
|---|---|---|---|---|
| `GatherBlockQuantized` | `q4`, `q4f16` | embeddings `q4`, `q4f16`, `quantized` (not `fp16`) | yes | yes, **but missing from the browser build** |
| `MatMulNBits` | `q4`, `q4f16` | decoder `q4`, `q4f16`, `quantized` | yes | yes |
| `GroupQueryAttention` | yes | yes | yes | yes |
| `SkipSimplifiedLayerNormalization` | yes | yes | yes | yes |
| `RotaryEmbedding` | no | yes | yes | yes |
| `LinearAttention` | no | yes | yes | yes |
| `CausalConvWithState` | no | yes | yes | yes |

- **With WebGPU:** every custom operator of both models has a kernel. Some standard ONNX operators have no entry in the WebGPU provider file; ONNX Runtime can place those on the CPU. Only Qwen3 `q4` has actually loaded and generated (on software WebGPU).
- **Without WebGPU:** a kernel in the source does not prove it is in the browser build, as `GatherBlockQuantized` shows. Expect the replacement's `q4`, `q4f16` and `quantized` embeddings to fail the same way. `fp16` embeddings with a `q4` decoder (992,792,298 bytes) avoid that operator, but the other custom operators are untested there.
- **Loading:** the pinned `transformers.js@4.4.0` maps `qwen3_5` to `Qwen3_5ForCausalLM`, so the `text-generation` pipeline should load it without the vision encoder. Not run. The model card's own example uses `Qwen3_5ForConditionalGeneration` with images.

Sources: [WebGPU provider](https://github.com/microsoft/onnxruntime/blob/v1.31.1/onnxruntime/core/providers/webgpu/webgpu_execution_provider.cc), [WebGPU custom kernels](https://github.com/microsoft/onnxruntime/blob/v1.31.1/onnxruntime/contrib_ops/webgpu/webgpu_contrib_kernels.cc), [CPU custom kernels](https://github.com/microsoft/onnxruntime/blob/v1.31.1/onnxruntime/contrib_ops/cpu/cpu_contrib_kernels.cc), [current model files](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX-OPT/tree/4799e655597b49210adb5c1ebe5b9d3bd04005a0), [replacement files](https://huggingface.co/onnx-community/Qwen3.5-0.8B-ONNX-OPT/tree/9a4c21d8f724176b0a7edaaed36303044451886e).

### Licence

| Repository | Licence in the model card | `LICENSE` file |
|---|---|---|
| `onnx-community/Qwen3-0.6B-ONNX-OPT` | **none** (only `base_model: Qwen/Qwen3-0.6B`) | none |
| `Qwen/Qwen3-0.6B` (base) | `apache-2.0` | Apache License 2.0, `Copyright 2024 Alibaba Cloud` |
| `onnx-community/Qwen3.5-0.8B-ONNX-OPT` | `apache-2.0`, linking the base `LICENSE` | none |
| `Qwen/Qwen3.5-0.8B` (base) | `apache-2.0` | Apache License 2.0, `Copyright 2026 Alibaba Cloud` |

The two base `LICENSE` files differ only in the copyright year. The replacement states its licence; the current ONNX repository does not. The replacement's model card also says: "In light of its parameter scale, the intended use cases are prototyping, task-specific fine-tuning, and other research or development purposes."

### Not decided

The default is unchanged. Before switching, run `web/strategist/bench.html?model=qwen3.5-candidate` on a computer with a real GPU and compare load time, time per decision and valid answers.

## Decisions are one letter, not JSON

*2026-12-28.* On a real graphics card (reported by the reviewer: AMD `gcn-4`, Chrome 159) the JSON prompt gave 1 valid answer in 5. The strategist now describes the colony in words, offers six lettered choices and takes one token. Every token except the offered letters is removed, and the letter scores for a neutral prompt are subtracted to offset the model's favourite letter. The structured-output package described above is no longer loaded. Whether the choices are sensible is not yet measured: run `web/strategist/bench.html`.

## Which way of asking: not yet measured

*2026-12-28.* Real-card results (AMD `gcn-4`, Chrome 159, reported by the reviewer):

- `q4f16` passes short questions but answers noise to decision-length prompts, so it is broken on that card. `q4` is numerically healthy. The health check now asks real decision prompts, and the strategist offers `q4` (a further 412,494,159 bytes) only after an explicit yes.
- With `q4` and the six-letter list, the choices are poor: `B B B B B`, or `B C C C C` with the neutral baseline subtracted.

`web/strategist/sensible.js` holds ten situations with accepted and never-acceptable letters, written before any model was run on them. On that set the plain rule-based advisor scores **7 of 10** (with two never-answers), and always answering one letter scores at most 5. The advisor changes up to three settings at once, so its score is not a like-for-like comparison with a single letter.

`web/strategist/bench.html` compares four ways of asking: six letters with and without the baseline, one yes/no question per action, and two-way comparisons in both orders. **No result yet for this set.** Until a method scores above the rule-based advisor, treat Scripted as the better choice. The default method is unchanged (`promptFormat.method` in `models.json`).

