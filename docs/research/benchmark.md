# Competitive Benchmark and Sandbox Design

Status on 2027-01-01: this is a design note of 2026-12-28. What runs today is in [arena-league.md](../arena-league.md) and [match-length.md](match-length.md). Section 3 is a plan, not the state.

Research notes on fair head-to-head evaluation, uncertainty-aware rating, anti-cheating, non-deterministic AI handling, and safe WebAssembly execution for user-submitted brains.

**Number labels used throughout:** `[measured]` = simulated on an 8-core x86_64 machine (Python 3.15.2); `[quoted]` = taken directly from an opened source; `[contract]` = taken from `docs/contract.md`; `[derived]` = arithmetic from match parameters. Unmarked caps, horizons, and thresholds in Sections 2–3 are proposed design constants.

---

## 1. Lessons from Public Competitive AI Arenas

| Platform & verified licence | What it got right | What went wrong / limitations |
|---|---|---|
| **Kaggle Simulations** (`Kaggle/kaggle-environments`, `Apache-2.0`, pushed 2026-12-23) | Simple single-entrypoint agent API, built-in replay serialization, explicit `actTimeout` (default `6 s` `[quoted]`) and `runTimeout` (default `1,200 s` `[quoted]`), accessible to ML and rule bots alike. | Wall-clock timeouts vary with host CPU load; continuous ladder matchmaking creates rating noise and requires an evaluation freeze; exact server-side matchmaking/rating parameters are closed-source (**unverified**). |
| **Halite III & IV** (`HaliteChallenge/Halite-III`, `MIT`; Halite IV in `kaggle-environments`, `Apache-2.0`) | Fast, visually legible resource-gathering matches (`400` steps, `21×21` board, `actTimeout: 3 s`, `60 s` overage pool in Halite IV `[quoted]`); deterministic seeded maps made local replay debugging easy. | 4-player free-for-all matches introduced kingmaking and high variance; heavy bots suffered wall-clock timeout forfeits when server load spiked. |
| **Lux AI Season 2 & 3** (`Lux-AI-Challenge/Lux-Design-S2/S3`, `Apache-2.0`) | Season 3 (`506` steps, `actTimeout: 3 s`, `runTimeout: 1,600 s` `[quoted]`) introduced **best-of-5 match series** on hidden randomized maps and game parameters `[quoted]`, forcing real-time adaptation instead of hard-coded build orders; symmetric maps removed spawn bias `[quoted]`. | Complex state/rules raised the entry barrier for simple baselines; GPU/RL policies and hand-tuned heuristics competed in one pool with asymmetric hardware budgets outside the runtime cap. |
| **MIT Battlecode** (`battlecode/battlecode26`, engine license `NONE` / scaffold `AGPL-3.0`) | Gold standard for **deterministic compute fairness**: enforces exact per-unit **bytecode limits** per round (e.g. `17,500` bytecodes for `BABY_RAT`, `20,000` for `RAT_KING`, `2,000` max rounds in Battlecode 2026 `[quoted]`), not wall-clock timers. Replays are 100% reproducible across machines. | JVM-specific bytecode instrumentation ties entrants to one runtime stack; annual map packs can still be over-tuned if hidden tournament maps share too much structure with public maps. |
| **Chatbot Arena / LMArena** (Chiang et al., Mar 2024, `arXiv:2403.04132`; audited by Singh et al., May 2025, `arXiv:2504.20879`) | Replaced order-dependent sequential Elo with **Bradley-Terry MLE** and bootstrapped confidence intervals across `>240K` pairwise votes `[quoted]`. | *The Leaderboard Illusion* (May 2025) documented how **undisclosed private pre-release testing** by select labs, uneven sampling rates, and selective score retraction distorted rankings and caused arena overfitting `[quoted]`. |
| **Kaggle Game Arena** (Doerschuk-Tiberi et al., Sep 2026, `arXiv:2609.31473`) | Ground-truth head-to-head games (Chess, Poker, Werewolf) prevent static benchmark saturation `[quoted]`; uses **Bradley-Terry Elo** (Chess, `40` games/pair), **mirrored hands** for variance reduction (Poker, `20,000` hands/pair), and **bootstrapped confidence intervals** `[quoted]`. | Large-scale LLM game play is expensive (`~31,500` Werewolf games; `900,000` Poker hands across 10 models `[quoted]`), highlighting why a browser ant arena must keep per-match runtime small and separate slow LLM entries. |

---

## 2. Recommended Benchmark Design

### Match format

Extend `docs/contract.md`'s Arena spec (`1v1`, shared food, swapped sides, survival beats extinction then total food delivered `stats[10]` `[contract]`):

- **Paired side-swapped matches:** every seed is played **twice** (`A` as colony 0 vs. `B` as colony 1, then swapped). Pair score is the average of both games (`0`, `0.5`, or `1`). This cancels any asymmetric spawn or tie-break bias.
- **Map suite, not one map:** group seeds into distinct world families (e.g., *Clustered Feast*, *Sparse Scatter*, *Maze/Walls*, *Drought/Variable Food*) so a specialist tuned to the default `1024×640` open map cannot dominate the overall leaderboard.
- **Draw margin:** declare a draw when both colonies survive and their delivered food differs by `< 1%` (or `< 5` units), preventing 1-crumb noise from flipping a full point.
- **Fixed horizon:** e.g. `18,000` ticks (`10` simulated minutes at `30` ticks/s `[contract]`), long enough for `~8–10` prototype generations to matter while taking `< 15–70 s` single-threaded if ticks stay under `4 ms` (`[derived]`).

### Rating method with uncertainty

| Method | Handles uncertainty? | Order-independent? | Non-transitivity & scalability | Licence / patent status | Verdict |
|---|---|---|---|---|---|
| **Round-robin points** (win rate) | Only via binomial CI per entry | Yes | Fails as soon as the tournament is incomplete (new entries added over time); weights beating weak and strong opponents equally. | Public domain | Good only for small fixed baseline suites (`≤ 8` entries). |
| **Elo** (sequential updates) | No native uncertainty | **No** (depends on match order) | Simple, familiar scale (`400`-point logistic). Volatile when match order changes. | Public domain | **Avoid** as primary estimator; use only as a display scale for Bradley-Terry. |
| **TrueSkill** (Herbrich et al., 2006) | Yes (`μ`, `σ`) | Partially (online factor graph depends slightly on order unless batch-iterated) | Native multiplayer/FFA support; fast convergence for matchmaking. | **Restricted:** Microsoft permits TrueSkill™ only for Xbox Live or non-commercial use (verified in `sublee/trueskill` `LICENSE` `[quoted]`). | **Avoid** due to Microsoft trademark/patent restriction. |
| **OpenSkill (Weng-Lin / Plackett-Luce)** (Weng & Lin, 2011) | Yes (`μ`, `σ`) | Partially (online; order-dependent unless batch re-solved) | Patent-free Bayesian approximation; scales cleanly to large open ladders and active matchmaking (`philihp/openskill.js`, `MIT` `[quoted]`). | **`MIT`** (`openskill.js`, `openskill.py`) | **Best for live matchmaking** (choosing which uncertain pair plays next) and >2-colony FFA modes. |
| **Bradley-Terry MLE + paired-seed cluster bootstrap** (Chiang et al., 2024; Kaggle Game Arena, 2026) | **Yes** (exact 95% CIs via bootstrap) | **Yes** (global MLE over all matches) | Supports incomplete graphs cleanly; easy to regularize with a small ridge/Laplace prior so undefeated bots stay finite. | Public domain math (~40 lines of JS) | **Recommended primary leaderboard rating.** |

#### Measured comparison (`16` entries, `10` paired seeds = `2,400` games)

Simulated in Python (`[measured]`) with 16 entries spaced 40 Elo apart (`1000..1600`):

- **Sequential Elo (`K = 32`):** RMSE `52.2` Elo; shuffling the exact same match results caused **`41.7` Elo standard deviation** in ratings `[measured]`.
- **Bradley-Terry MLE (with `0.5` pseudo-draw Laplace prior):** RMSE **`27.1` Elo**; order-dependent SD **`0.0` Elo**; solved in **`2.66 ms`**, with 200 bootstrap resamples in **`551.8 ms`** (mean 95% CI `±44.1` Elo) `[measured]`.

**Recommendation:** publish **Bradley-Terry MLE scores mapped to the Elo scale** (`1000` anchored to the default v1 rules baseline) with **95% confidence intervals computed via paired-seed cluster bootstrap** (resampling whole seeds so the two swapped games stay coupled). Use **OpenSkill (`MIT`)** only to schedule matches dynamically once the ladder grows beyond full round-robin (~25+ entries), keeping cross-tier anchor matches against shipped baselines to prevent rating bubbles.

### Number of seeds (statistical power)

Each seed yields `2` swapped games. Measured via 5,000-trial Monte Carlo (`[measured]`, worst-case binomial variance at two-sided `α = 0.05`):

| Paired seeds (`S`) | Games / pair (`2S`) `[derived]` | 95% CI half-width at 50% `[measured]` | Power to detect `p = 0.65` (~108 Elo) `[measured]` | Power to detect `p = 0.70` (~147 Elo) `[measured]` | Recommended use |
|---:|---:|---:|---:|---:|---|
| 5 | 10 | ±31.0% (±251.8 Elo) | 8.4% | 14.8% | Quick in-browser smoke match only |
| 10 | 20 | ±21.9% (±163.3 Elo) | 24.1% | 40.2% | Fast local development check |
| 15 | 30 | ±17.9% (±130.1 Elo) | 36.7% | 58.9% | Minimum for small round-robin previews |
| **25** | **50** | **±13.9% (±98.9 Elo)** | **62.1%** | **85.6%** | **Public leaderboard (across 5 map families × 5 seeds)** |
| **50** | **100** | **±9.8% (±69.0 Elo)** | **88.1%** | **98.7%** | **Official / final evaluation freeze** |

*(In a multi-entry round-robin, each entry plays `2S × (N − 1)` total games, tightening global Bradley-Terry CIs much faster than pairwise CIs—e.g. `±44.1` Elo at `N = 16, S = 10` `[measured]`.)*

### Hidden test worlds

To prevent memorizing map layouts or seed RNG sequences:

1. **Three seed tiers:**
   - **Public dev seeds** (shipped in repo, e.g. `10` fixed seeds across map families) for local debugging.
   - **Public validation seeds** (used for live leaderboard previews, rotated each season).
   - **Hidden test worlds** (held privately on the evaluator; revealed *with full `ant_hash` verification* only after a tournament freeze, or derived via a published commit-reveal salt).
2. **Parametric world families:** hidden worlds should vary food clumpiness, regeneration rate, wall layouts, temperature shifts, and colony starting distances—not just change one PRNG seed on the same empty rectangle.

### Compute classes (divisions)

Never mix a 72-float evolved rule with an offline-trained 5M-parameter RL model or a live LLM strategist on one unlabelled leaderboard. Publish **separate divisions** (entries may optionally cross-enter an "Open" exhibition ladder):

| Division | Allowed brain | Resource cap | Verification |
|---|---|---|---|
| **Class A: Genome / Data-only** | Built-in Blood brains (`kinds 0..5`: rules, tiny MLP, shared MLP/RNN, NEAT) | Fixed parameter cap (`≤ 96` ant genes; `≤ 16,384` shared weights) | 100% deterministic `ant_hash` in browser & Node |
| **Class B: Sandboxed WASM Brain** | User-compiled WASM module (`kind = 6`, zero imports) | Fixed linear memory (`≤ 4 MB`), fixed fuel/tick (e.g. `500` fuel/ant), binary size `≤ 256 KB` | 100% deterministic `ant_hash` under Wasmtime deterministic profile |
| **Class C: External / Strategist / Hybrid** | Off-engine JS, local or remote AI models, offline-trained pipelines using live external calls | Fixed wall-clock + call cadence (`≤ 1` call per `150` ticks `[contract]` equivalent), max tokens/bytes per call | Replay-verified via signed `ActionTape` (or live-bracket mean ± variance) |

### Stopping cheating and over-tuning

- **Zero ambient authority & deterministic hash:** entries cannot read wall-clock time, host randomness, opponent source, or network. Every official match publishes `{ module_sha256, entry_hashes, seed, score, ant_hash }` (`[contract]`) so anyone can re-run public matches and verify bit-identical hashes.
- **No private testing asymmetry:** following *The Leaderboard Illusion* (`arXiv:2504.20879` `[quoted]`), enforce equal public submission rate limits (e.g., max `3` scored submissions/day), disallow selective private pre-testing on hidden worlds, and log all evaluated versions publicly once frozen.
- **Anti-overfitting & clone hygiene:** score official ranks on **hidden worlds**; deduplicate byte-identical or near-identical submissions (hash of canonicalized genes/WASM) so spam clones cannot farm or distort Bradley-Terry ratings.
- **Strict input sanitization:** reject non-finite numbers (`NaN`, `±Inf`), clamp all outputs in the engine, and forfeit after repeated traps/fuel exhaustion.

### Handling AI models whose answers differ between runs

Even greedy decoding (`temperature = 0`) is **not deterministic** on modern LLM inference stacks. Thinking Machines Lab (Horace He et al., Sep 10, 2025) sampled `1,000` completions from `Qwen/Qwen3-235B-A22B-Instruct-2507` at `temperature = 0` and got **`80` unique completions** (the most common appeared only `78` times), diverging after token `102` because GPU kernels are not batch-invariant `[quoted]`.

Handle non-deterministic models in two explicit modes:

1. **Replay-verified mode (for the browser Arena & shareable benchmarks):** run the AI model once against a seed, record every emitted tool/signal command into an `ActionTape` (see `docs/research/learning.md` §3), and verify the match deterministically via `ant_hash`. Clearly label the entry as **Recorded Run** (not a deterministic policy) so nobody confuses one lucky roll with expected strength.
2. **Live stochastic evaluation mode (for official Class C rankings):** run `R ≥ 5` independent replicates per hidden seed (fresh model calls each time), pool all replicates into the Bradley-Terry fit, and publish **both** the rating 95% CI and the **within-seed run-to-run variance** (e.g., win-rate SD across replicates on the same seed). Keep Class C strictly separated from deterministic Classes A and B.

### Running a visitor's own brain safely as a WebAssembly module

WebAssembly gives linear-memory isolation and zero ambient authority by default, but the WebAssembly 3.0 specification still permits three sources of **cross-machine non-determinism** (`webassembly.github.io/spec/core/exec/numerics.html`, Wasmtime Deterministic Execution docs `[quoted]`):

1. **IEEE-754 `NaN` bit payloads** (hardware can return different `NaN` bit patterns; observable via bitcasts/memory stores).
2. **Relaxed SIMD instructions** (intentionally architecture-dependent).
3. **`memory.grow` / `table.grow`** (may non-deterministically fail depending on host RAM).

#### Recommended dual-target sandbox architecture

| Layer | Official evaluator (Node / server: **Wasmtime**, `Apache-2.0`) | Live browser preview (JS **Web Worker**) |
|---|---|---|
| **Imports** | **Zero imports** (no WASI, no clock, no RNG, no I/O). Host writes `obs`/`mem` into guest linear memory, calls `decide_batch`, reads `act`. | Same zero-import ABI inside a dedicated `Worker` (no DOM, no `fetch`, no `SharedArrayBuffer`). |
| **Memory cap** | Reject modules whose memory `min != max` or `max > 64` pages (`4 MB`) using `wasmparser`, and forbid `memory.grow` (`[quoted]` Wasmtime recommendation). | Same static validation before `WebAssembly.instantiate`; reject > `4 MB` or growable memory. |
| **Compute budget** | Enable `Config::consume_fuel(true)` and disable `memory_init_cow(false)` for cross-platform fuel determinism (`[quoted]`). Never use wall-clock epochs for official ranks. | Inject deterministic gas counters ahead of load via `wasm-instrument` (`Apache-2.0`, pushed 2026-10-20) **plus** a hard `Worker.terminate()` wall-clock timeout backstop (`20 ms`/tick) in case of engine bugs. |
| **Float determinism** | Enable `cranelift_nan_canonicalization(true)` and disable `wasm_relaxed_simd(false)` (`[quoted]`). | Static validator rejects `relaxed-simd` and `threads` opcodes; host clamps/canonicalizes all guest float outputs. *(Note: browsers do not expose a NaN-canonicalization flag, so official hashes are authoritative only from the server Wasmtime runner.)* |
| **Failure handling** | Trap or fuel-exhaustion → increment `fault_count`, apply deterministic fallback action, forfeit match after `10` faulted ticks. | Same deterministic fallback; terminate and respawn Worker on hard timeout. |

---

## 3. Benchmark Build Order (Aligned with Learning Roadmap)

1. **First (with Learning Step 1):** Ship **Class A (data-only)** Arena with paired side-swapped matches (`25` seeds across 4–5 map families), **Bradley-Terry MLE + paired-seed cluster bootstrap 95% CIs**, and `4+` clearly distinct baselines. *Stop rule:* halt leaderboard publication if any two runs of the same entry pair produce different `ant_hash` values across Node and Chrome, or if the default baselines cannot be statistically separated (overlapping 95% CIs) at `25` paired seeds.
2. **Second (with Learning Step 2):** Add **hidden holdout world families** (with post-freeze reveal) and **OpenSkill (`MIT`)** matchmaking for ladders above `25` entries, keeping anchor matches against baselines. *Stop rule:* increase seed count to `50` or widen map diversity if top-5 entries reorder by more than `2` ranks between public validation seeds and hidden holdout worlds.
3. **Third (with Learning Step 3):** Add **Class B (Sandboxed WASM Brains)** using Wasmtime deterministic fuel + NaN canonicalization on the evaluator (and `wasm-instrument` + Web Worker in browser) and **Class C (`ActionTape` replay + `R ≥ 5` live replicates)** for external/AI strategists. *Stop rule:* keep Class B server-evaluated only (delivering verified replays to the browser) if browser gas instrumentation adds `> 2×` tick latency or causes cross-engine `ant_hash` drift.

---

## 4. Sources

All sources below were opened directly on `2026-12-28`; closed-source details that could not be opened are marked **unverified**.

- **Herbrich, Minka & Graepel (2006):** *TrueSkill™: A Bayesian Skill Rating System*, NeurIPS 2006. Opened: <https://proceedings.neurips.cc/paper/2006/hash/f44ee263952e65b3610b8ba51229d1f9-Abstract.html>. Patent/commercial restriction verified in `sublee/trueskill` `LICENSE`: <https://raw.githubusercontent.com/sublee/trueskill/master/LICENSE>.
- **Weng & Lin (2011):** *A Bayesian Approximation Method for Online Ranking*, JMLR 12 (2011). Opened: <https://jmlr.org/papers/v12/weng11a.html>. Implementations: `philihp/openskill.js` (`MIT`, pushed 2026-12-27) <https://github.com/philihp/openskill.js>; `vivekjoshy/openskill.py` (`MIT`) <https://github.com/vivekjoshy/openskill.py>.
- **Kaggle Simulations (`kaggle-environments`):** `Apache-2.0`, pushed 2026-12-23. Opened: <https://github.com/Kaggle/kaggle-environments>, `schemas.json`, `halite.json`, `lux_ai_s3.json`. (Server-side ladder/matchmaking parameters: **unverified**.)
- **Halite III:** `MIT`, pushed 2026-12-17. Opened: <https://github.com/HaliteChallenge/Halite-III>.
- **Lux AI Season 2 & 3:** `Apache-2.0`. Opened: <https://github.com/Lux-AI-Challenge/Lux-Design-S3> (`README.md`, `docs/specs.md`) and <https://github.com/Lux-AI-Challenge/Lux-Design-S2>.
- **MIT Battlecode 2026:** Opened: <https://battlecode.org/>, <https://github.com/battlecode/battlecode26> (`GameConstants.java`, `UnitType.java`; repo root has no detected SPDX license), <https://github.com/battlecode/battlecode26-scaffold> (`AGPL-3.0`).
- **Chiang et al. (2024):** *Chatbot Arena: An Open Platform for Evaluating LLMs by Human Preference*, arXiv:2403.04132 (Mar 7, 2024). Opened: <https://arxiv.org/abs/2403.04132>.
- **Singh et al. (2025):** *The Leaderboard Illusion*, arXiv:2504.20879 (v1 Apr 29, 2025; v2 May 12, 2025). Opened: <https://arxiv.org/abs/2504.20879>.
- **He et al., Thinking Machines Lab (2025):** *Defeating Nondeterminism in LLM Inference* (Sep 10, 2025). Opened: <https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/>.
- **Doerschuk-Tiberi et al. (2026):** *Game Arena: Strategic LLM Evaluation in Competitive Environments*, arXiv:2609.31473 (Sep 25, 2026). Opened: <https://arxiv.org/abs/2609.31473> and HTML <https://arxiv.org/html/2609.31473v1>.
- **WebAssembly 3.0 Core Spec (2026-12-11):** *Numerics* (NaN nondeterminism & deterministic profile). Opened: <https://webassembly.github.io/spec/core/exec/numerics.html>.
- **Wasmtime (`bytecodealliance/wasmtime`, `Apache-2.0`, pushed 2026-12-28):** *Deterministic Wasm Execution* & *Security* docs. Opened: <https://raw.githubusercontent.com/bytecodealliance/wasmtime/main/docs/examples-deterministic-wasm-execution.md>, <https://docs.wasmtime.dev/security.html>, <https://docs.rs/wasmtime/latest/wasmtime/struct.Config.html>.
- **`paritytech/wasm-instrument`:** `Apache-2.0`, pushed 2026-10-20. Opened: <https://github.com/paritytech/wasm-instrument>.
