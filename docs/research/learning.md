# Learning, Evolution, and Brain Contract v2

Research notes on decision methods, multilevel selection, experimental controls, and the version 2 brain contract.

**Number labels used throughout:** `[measured]` = timed on an 8-core x86_64 machine (Node.js v22.23.4, single-threaded JS `Float32Array`, 5,000 ants); `[quoted]` = taken directly from an opened source; `[contract]` = taken from `docs/contract.md`; `[derived]` = arithmetic from architecture dimensions. Unmarked sizes, budgets, and thresholds in Sections 2–4 are proposed design constants. Actual compiled Blood v0.0.25 WebAssembly timings are **unverified** because `core/brain.blood` is not on this branch yet.

---

## 1. Learning and Evolution Methods

The prototype targets `< 4 ms` per tick for `5,000` ants on a laptop and `< 100 KB` compressed WebAssembly (`[contract]`). That puts a hard ceiling of roughly `800 ns/ant` total across physics, sensing, pheromone diffusion, and brain decisions—leaving at most `~200–400 ns/ant` for the brain itself (`[derived]`).

### Microbenchmark of per-step inference cost (`5,000` ants)

All timings below are `[measured]` in single-threaded Node.js v22 `Float32Array` loops (200 ticks = 1,000,000 ant-steps; 40 ticks for the 64×64 RL net; 5 ticks for the full NCA grid). No memory is allocated inside the step loop.

| Architecture | Multiply-adds `[derived]` | `ms / tick` (5k ants) `[measured]` | `ns / ant` `[measured]` | Fits `< 4 ms` tick budget? |
|---|---:|---:|---:|---|
| Evolved rules (8 genes, 10 obs → 3 act) | ~12 ops | 0.118 ms | 23.5 ns | Yes (trivial) |
| Tiny MLP 10→4→3 (`Math.tanh`, per-ant weights) | 52 MACs | 1.625 ms | 325.0 ns | Borderline (tight with physics) |
| Tiny MLP 10→4→3 (rational `fastTanh`, per-ant) | 52 MACs | 1.441 ms | 288.3 ns | Yes (marginal) |
| NEAT sparse graph (30 nodes, 64 edges, `tanh`) | 64 MACs | 3.098 ms | 619.7 ns | Tight (leaves `< 1 ms` for world) |
| Medium MLP 16→16→6 (`fastTanh`, shared weights) | 352 MACs | 5.619 ms | 1,123.7 ns | No (needs smaller net or stride) |
| Elman RNN 16+8→12→6+8 (`fastTanh`, shared) | 456 MACs | 5.211 ms | 1,042.2 ns | No (unless run every 2–4 ticks) |
| Shared RL MLP 16→64→64→6 (ReLU + `fastTanh`) | 5,504 MACs | 47.591 ms | 9,518.2 ns | No (12× over total budget) |
| NCA grid 256×160 (8 ch, 3×3 Sobel, 24→16→8) | 512 MACs/cell × 40,960 | 29.840 ms | 5,968.0 ns equiv. | No on CPU (needs WebGPU or coarse grid) |
| NCA grid 64×40 (8 ch, 3×3 Sobel, 24→16→8) | 512 MACs/cell × 2,560 | 1.776 ms | 355.2 ns equiv. | Borderline (coarse field only) |

*(Note: Blood→WASM compiled with LLVM may run faster than V8 JS for tight loops, especially with `fastTanh` instead of libm `tanh`, which WebAssembly lacks as a native opcode. Until benchmarked in Blood v0.0.25, treat these JS timings as an upper-bound architecture filter.)*

### Method-by-method comparison

| Method | Cost / ant / step | Training mode | Known foraging / swarm results | Usable code & verified licence | What a visitor sees |
|---|---|---|---|---|---|
| **Evolved rule parameters** (e.g., CPFA / Braitenberg traits) | ~12 ops `[derived]`; **23.5 ns** `[measured]` | **Live in browser** (continuous Darwinian or colony selection) | Deneubourg et al. (1990) showed local pheromone rules produce trail formation and shortest-path selection; Hecker & Moses (2015) evolved ant-inspired Central-Place Foraging Algorithm (CPFA) parameters with a GA to adapt dispersal, memory, and communication to resource clustering (full text paywalled; findings **unverified** beyond metadata/secondary summary). | Implement directly in Blood (~50 lines, zero deps). | Immediate, legible shifts in trait sliders: faster ants in sparse maps, stronger scent pull on clustered food, higher wander when food moves. |
| **Neuroevolution: GA (fixed topology)** | 52 MACs for 10→4→3 `[derived]`; **288–325 ns** `[measured]` | **Live in browser** (for tiny nets ≤ 100 params) or offline | Waibel, Floreano & Keller (2011) evolved neural controllers in simulated foraging robots and quantitatively validated Hamilton's rule (`rb > c`) for altruistic food sharing `[quoted]`. | Implement directly in Blood; offline reference: `evosax` (`Apache-2.0`, updated 2026-12-27). | Starts chaotic if unseeded; from rule-imitating founder weights, gradually invents wall-hugging, sharper turns, or loop-breaking. |
| **Neuroevolution: Evolution Strategies (OpenAI-ES)** | Same as network size (52–456 MACs `[derived]`) | **Offline** (parallel episode rollouts across seeds); colony-level live only at fast-forward | Salimans et al. (2017) showed black-box ES scales across parallel workers and matches RL on control tasks without backpropagation `[quoted]`. Well suited to noisy, long-horizon colony scores. | `RobertTLange/evosax` (`Apache-2.0`, pushed 2026-12-27). | Visitor loads pre-evolved colony checkpoints across training epochs (gen 0, 50, 200) and watches distinct foraging strategies compete. |
| **Neuroevolution: CMA-ES** | Same inference cost; update is `O(d²)` to `O(d³)` per generation `[derived]` | **Offline** (or live colony-level optimizer in JS for `d ≤ 100` parameters) | Hansen (2016/2023) established CMA-ES as a leading derivative-free optimizer for non-convex continuous spaces up to a few hundred dimensions `[quoted]`. Ideal for tuning the 8–72 gene vector or tiny MLPs over colony-level fitness. | `CMA-ES/pycma` (`BSD-3-Clause`, verified in `LICENSE`, pushed 2026-12-21); `evosax` (`Apache-2.0`). | Fast convergence from weak rules to crisp, coordinated foraging within tens of colony generations; strong Arena baseline generator. |
| **Neuroevolution: NEAT** | Sparse graph; **619.7 ns** at 30 nodes / 64 edges `[measured]` | **Live (small pops)** or **Offline** (speciation needs global innovation table) | Stanley & Miikkulainen (2002) introduced historical markings and speciation so topologies grow from minimal networks `[quoted]`. Avoids paying for unused hidden units early on. | `CodeReclaimers/neat-python` (`BSD-3-Clause`, pushed 2026-05-23). | Visually appealing "brain graph" inspector: colonies start with direct sensor→motor links and sprout new hidden/recurrent nodes over generations. |
| **Quality Diversity (MAP-Elites)** | Same inference as underlying brain; archive update is `O(1)` `[derived]` | **Offline** or **Background worker** evaluating colony variants into a 2D map | Mouret & Clune (2015) showed illuminating a behavioral archive (e.g., *scent reliance* × *spatial dispersion*) avoids deceptive local optima and yields diverse high-performing strategies `[quoted]`. | `icaros-usc/pyribs` (`MIT`, pushed 2026-11-23); `adaptive-intelligent-robotics/QDax` (`MIT`, pushed 2025-10-30). | A clickable 2D heatmap of colony "species" (e.g. lone scouts vs. dense highway builders). Visitors click any cell to drop that colony into the world. |
| **Shared-policy MARL (MAPPO / PPO)** | 5,504 MACs for 64×64 MLP `[derived]`; **9,518 ns** `[measured]` (must distill to ≤16 hidden to run at 5k ants) | **Offline only** (needs thousands of GPU/CPU rollout episodes) | Yu et al. (2022) showed parameter-sharing MAPPO is surprisingly effective across cooperative multi-agent games `[quoted]`. PufferLib and JaxMARL enable high-throughput vectorized many-agent training. | `zoeyuchao/mappo` (`MIT`), `PufferAI/PufferLib` (`MIT`, pushed 2026-12-09), `bold-lab-ai/JaxMARL` (`Apache-2.0`, pushed 2026-11-30), `facebookresearch/BenchMARL` (`MIT`). | Polished, superhuman-looking baselines in the Arena; no live learning in the browser, so visitors inspect trained checkpoints or distillations. |
| **Neural Cellular Automata (NCA)** | **29.8 ms/tick** on 256×160 `[measured]` (unviable on CPU); **1.78 ms** on 64×40 `[measured]` | **Offline** (backprop through time) or GPU/WebGPU | Mordvintsev et al. (2020) trained ~8,000-parameter local rules that grow and regenerate shapes from local 3×3 perception `[quoted]`. Gala et al. (2023) extended NCA to E(n)-equivariant graphs for irregular multi-agent neighborhoods `[quoted]`. | `google-research/self-organising-systems` (`Apache-2.0`, pushed 2026-01-09). | Best as an **alternative pheromone-field physics mode** (self-repairing trail fields on a coarse grid or WebGPU), not a per-ant CPU brain. |
| **2025–2026: LLM-written programs as policies & evolutionary code search** | Compiled rule/program runs at rule speed (**~25–100 ns/ant** `[derived]`); live per-ant LLM calls are infeasible at 5k ants | **Offline evolutionary code loop** (or slow colony-level tactical hooks) | AlphaEvolve (Jun 2025) and ShinkaEvolve (Sep 2025) pair LLMs with evolutionary archives to evolve executable algorithms `[quoted]`. EvoControl (Jan 2026) evolves compact, inspectable control programs competitive with RL `[quoted]`. LLM-Foraging (May 2026) places decentralized LLM hooks at 3 CPFA state-machine junctions across 36 swarm configs (`4–10` robots), outperforming single-config GA-tuned CPFA on transfer `[quoted]`. Jimenez-Romero et al. (Mar 2025) tested prompt-driven ant foraging in NetLogo `[quoted]`. ASAL (Dec 2024 / May 2025) uses foundation models to search ALife simulations `[quoted]`. | `algorithmicsuperintelligence/openevolve` (`Apache-2.0`, pushed 2026-12-28); `SakanaAI/ShinkaEvolve` (`Apache-2.0`, pushed 2026-12-28); `pgg3/EvoControl` (`MIT`, pushed 2026-01-13); `SakanaAI/asal` (`Apache-2.0`). *(LLM model selection is covered by another worker.)* | Visitors watch readable, evolved code strategies (compiled to WASM or bytecode) mutate across generations—bridging interpretable rules and modern AI. |

### Key engineering takeaways

1. **For live in-browser evolution at 5,000 ants:** only **evolved rule parameters** (`23.5 ns/ant`) and **tiny fixed/sparse networks** (`~288–620 ns/ant` with `fastTanh`) fit inside a `4 ms` single-threaded tick.
2. **Per-ant weights vs. shared colony weights:** storing `5,638` floats per ant for 5,000 ants consumes `112.8 MB` (`[derived]`) and destroys L1/L2 cache locality. Larger networks (trained via CMA-ES, ES, MAPPO, or MAP-Elites) should be stored **once per colony** (or per caste/lineage), not duplicated per ant.
3. **Recurrent memory (`8` floats/ant) costs ~5.2 ms at 5k ants in JS (`[measured]`):** feasible only if the brain is smaller (e.g., `16+4 → 8 → 6+4`, ~240 MACs) or runs on a **decision stride** (e.g., every 2nd or 3rd tick with steering interpolated in between).
4. **Best modern hook for "latest AI":** offline **LLM-guided program evolution** (OpenEvolve / ShinkaEvolve / EvoControl style) that compiles candidate ant policies into tiny deterministic WebAssembly brains, plus **MAP-Elites** archives so visitors can explore behavioral diversity live.

---

## 2. Selection at the Right Level and Controls

### Why the prototype's worker-breeding shortcut biases evolution

One queen lays every egg and workers do not breed. This section is about the earlier worker-breeding rule, which has been removed from the engine.

Under that rule, each egg's parents were chosen from the workers that had brought home the most food lately ([the contract at v0.1.0](https://github.com/gitchrisqueen/ai-ant/blob/v0.1.0/docs/contract.md)). That was **individual (ant-level) selection inside a genetically heterogeneous colony**.

Waibel, Keller & Floreano (2009, DOI `10.1109/tevc.2008.2011741`; full text paywalled, verified via metadata and their open-access 2011 follow-up) and Waibel, Floreano & Keller (2011, PLOS Biology `10.1371/journal.pbio.1000615`) proved in simulated foraging robots that **selection level and genetic relatedness dictate whether cooperation evolves** `[quoted]`:

- **Ant-level selection (heterogeneous workers):** selects for *selfish* foragers. An ant that lays expensive pheromone trails or scouts unexplored territory helps nestmates deliver food while lowering its own delivery count. Under individual selection, trail-laying and scouting are vulnerable to free-riders unless relatedness is high (`rb > c` `[quoted]`).
- **Colony-level selection (homogeneous or clonal worker teams, queen/alate reproduction):** matches real eusocial ants. Workers share a queen's genotype; colonies that gather more food produce more reproductive **alates (new queens/males)** or survive longer and split/found daughter colonies. Altruistic traits—laying pheromone trails, clearing bottlenecks, sacrificing energy to scout—evolve cleanly because selection acts on the colony's total output.
- **Lineage / sub-colony selection (multi-colony or spatial demes):** running `4–16` small colonies (or a fast-forward lineage pool) where successful colonies bud off mutated daughter colonies gives visitors real Darwinian evolution *at the right biological level* without waiting hours.

### Avoiding "hiding the answer in the score"

A common trap in ALife demos is **tautological fitness shaping**—for example, awarding fitness points for laying scent, following scent, or walking fast. That only proves the optimizer can climb a hand-built gradient.

- **Use distal, ecological fitness only:** colony survival and reproductive output (food converted into new queens/colonies, or total food delivered in fixed-horizon Arena matches). Never put pheromone usage, turning patterns, or trail following into the fitness function.
- **Let costs be physical, not scored:** if faster speed burns more energy and laying scent costs a tiny energy or cooldown budget, then efficient trails emerge because they beat random walk under real energy limits.

### Controls required before claiming "they evolved"

Before any UI badge, chart, or write-up claims that a colony evolved an adaptation, run four controls (all deterministic via the engine seed):

| Control | Setup | What it rules out |
|---|---|---|
| **1. No-selection control (neutral drift)** | Identical mutation rate, population cap, and starting genome, but parents (or surviving colonies) are chosen **uniformly at random** (`docs/contract.md` already mandates this `[contract]`). | Random genetic drift, boundary clamping bias (genes drifting toward 0.5), and demographic luck. |
| **2. Zero-mutation control (fixed ecology)** | Mutation rate = `0`, identical founder genome and seeds. | Pure ecological dynamics (population boom-bust, pheromone saturation, food depletion) masquerading as evolutionary improvement. |
| **3. Many independent seeds** | At least `20–30` independent evolutionary seeds per condition; report **median and interquartile range (IQR)** or bootstrapped 95% CI, never a single cherry-picked run. | One lucky mutation or favorable food spawn. |
| **4. Held-out / new environments** | Freeze evolved genomes from training worlds and test them (with mutation = `0`) on unseen worlds: shifted food clustering (uniform vs. patchy), maze walls, seasonal food droughts, and mid-run perturbations. | Overfitting to one static map layout or fixed nest-to-food distance. |

**Rule of thumb:** claim adaptation only when the selected lineages beat *both* the no-selection and zero-mutation controls across `>= 20` seeds (`95%` bootstrap CI of the median difference strictly above `0`) *and* retain a statistically significant advantage on held-out environments.

---

## 3. Draft of Brain Contract v2

### What to change from v1 (`docs/contract.md`) and why

| Area | Current v1 (`docs/contract.md`) `[contract]` | Proposed v2 | Why change |
|---|---|---|---|
| **Versioning & discovery** | None (`kind: u32`, 0 or 1) | `BrainHeader` with `abi_version: u32 = 2`, `brain_kind`, capability `flags`, sizes | Lets engine reject incompatible brains cleanly and support future methods without breaking v1 entries. |
| **Inputs (`obs`)** | `10` floats; scent channels swapped by carrying state (`obs[0..2]` is food scent *or* home scent) | `16` floats (`64 B`); exposes **both** food and home scent simultaneously, plus obstacle feeler, nest/food distance, and colony broadcast signal | Swapping scent channels in the engine hard-codes the state machine ("search → food scent, carry → home scent"). Learned policies (RL, NEAT, evolved code) need both channels to invent novel recruitment or wall-following. |
| **Outputs (`act`)** | `3` floats (turn, speed, single scent) | `6` floats (`24 B`): turn, speed, `scent_food`, `scent_home`, `signal_out` (local recruit/alarm), `action_flags` (grab/drop/rest) | Separates food vs. home pheromone laying and allows signaling/forage-mode choices without engine hard-coding. |
| **Memory** | None (pure stateless function) | Per-ant `mem: [f32]` (`8` floats = `32 B`, zeroed at birth) + optional `colony_mem: [f32]` (`16` floats = `64 B`) | Enables recurrent nets, path integration, site fidelity (key in Hecker & Moses 2015), and colony-level strategist/blackboard state while preserving "inherit genes, not memories." |
| **Genome storage & size** | Fixed `72` floats copied into every ant | Two-tier: `ANT_GENES = 96` floats (`384 B`) per ant for traits/tiny nets **plus** optional `colony_weights: [f32]` (up to `16,384` floats = `64 KB` per colony) | Keeps per-ant evolution fast (`96 × 4 B × 5k = 1.92 MB`) while allowing shared-policy RL, NEAT graphs, or CMA-ES nets without blowing L2 cache or 100 KB WASM limits. |
| **Inheritance hooks** | `founder` and `inherit(mother, father, rate, child, rand)` only | Add `colony_inherit` (queen/lineage budding), `lineage_id: u32`, `species_id: u32`, and `selection_mode: u32` (`0` = random control, `1` = worker shortcut, `2` = colony/alate) | Enables true colony-level selection and the no-selection control directly inside the deterministic engine. |
| **External brains & replay** | Strategist runs async in JS; "not ranked yet" | Deterministic `ActionTape` recording + `ant_apply_tape_tick` replay hook | Allows any slow/non-deterministic brain (JS strategist, LLM, remote server) to be recorded once and replayed bit-for-bit in the WASM engine with a verified `ant_hash`. |
| **Time budget & fallback** | None (trusts built-in Blood functions) | Per-tick `fuel_budget: u32`, strict finite/range sanitization, deterministic fallback action + `fault_count` stat | Required before loading untrusted user WASM brains or external controllers in the Arena. |

### Proposed v2 Blood interface and byte layout

Zero heap allocation inside a step; all buffers are pre-allocated SoA slices owned by the engine.

```blood
namespace antcore

pub const BRAIN_ABI_VERSION: u32 = 2
pub const OBS_V2: u64 = 16           // 64 bytes per ant
pub const ACT_V2: u64 = 6            // 24 bytes per ant
pub const ANT_MEM_V2: u64 = 8        // 32 bytes per ant (zeroed on birth)
pub const COLONY_MEM_V2: u64 = 16    // 64 bytes per colony (shared blackboard)
pub const ANT_GENES_V2: u64 = 96     // 384 bytes per ant (traits + tiny net / lineage)
pub const MAX_COLONY_WEIGHTS: u64 = 16384 // 64 KB cap per colony for shared RL/NEAT/WASM

// Brain kinds (u32):
// 0 = rules_v1 (compat), 1 = mlp_10_4_3_v1 (compat), 2 = rules_v2,
// 3 = mlp_shared_v2, 4 = rnn_shared_v2, 5 = neat_sparse_v2, 6 = external_wasm_v2

// Capability flags bitmask (u32):
// bit 0: uses_ant_mem      bit 1: uses_colony_mem
// bit 2: uses_shared_weights  bit 3: external_async_tape
pub struct BrainHeader {
    pub abi_version: u32,     // 4 B — must equal BRAIN_ABI_VERSION (2)
    pub brain_kind: u32,      // 4 B — selects built-in or external brain
    pub flags: u32,           // 4 B — capability bitmask
    pub decision_stride: u32, // 4 B — run brain every k ticks (1..8), default 1
    pub obs_len: u32,         // 4 B — <= OBS_V2 (16)
    pub act_len: u32,         // 4 B — <= ACT_V2 (6)
    pub ant_mem_len: u32,     // 4 B — <= ANT_MEM_V2 (8)
    pub colony_mem_len: u32,  // 4 B — <= COLONY_MEM_V2 (16)
    pub ant_genes_len: u32,   // 4 B — <= ANT_GENES_V2 (96)
    pub weights_len: u32,     // 4 B — <= MAX_COLONY_WEIGHTS (16384)
    pub fuel_budget: u32,     // 4 B — max Wasm fuel per colony tick (0 = built-in)
    pub fallback_kind: u32,   // 4 B — deterministic fallback (0 = safe cruise, 1 = rules_v1)
} // Total: 48 bytes

// Pure per-ant decision (built-in kinds 0..5); engine invokes in stride loop.
pub fn decide_v2(
    hdr: BrainHeader,
    ant_genes: [f32],         // len == ANT_GENES_V2
    colony_weights: [f32],    // len == hdr.weights_len (shared across colony)
    obs: [f32],               // len == OBS_V2
    mut ant_mem: [f32],       // len == ANT_MEM_V2 (in/out)
    colony_mem: [f32],        // len == COLONY_MEM_V2 (read-only during ant loop)
    mut act: [f32],           // len == ACT_V2 (out)
)

// Optional once-per-tick colony hook (updates colony_mem from colony stats/signals).
pub fn colony_tick_v2(
    hdr: BrainHeader,
    colony_weights: [f32],
    stats: [f32],             // len == 20 (same as ant_read_stats)
    mut colony_mem: [f32],    // len == COLONY_MEM_V2
)

// Initialization & inheritance hooks (deterministic PRNG threaded through rand: u32).
pub fn founder_v2(hdr: BrainHeader, mut genes: [f32], mut weights: [f32], rand: u32) -> u32
pub fn inherit_ant_v2(
    hdr: BrainHeader, mother: [f32], father: [f32], rate: f32,
    mut child: [f32], rand: u32,
) -> u32
pub fn inherit_colony_v2(
    hdr: BrainHeader, parent_weights: [f32], rate: f32,
    mut child_weights: [f32], rand: u32,
) -> u32
```

#### Field layouts (`obs`, `act`, `ant_genes`)

| Slice | Index | Field name | Type & range | Size |
|---|---|---|---|---|
| `obs` (`16` × `f32` = `64 B`) | 0, 1, 2 | `food_scent_l`, `food_scent_f`, `food_scent_r` | `f32`, `[0, 1]` | 12 B |
| | 3, 4, 5 | `home_scent_l`, `home_scent_f`, `home_scent_r` | `f32`, `[0, 1]` | 12 B |
| | 6, 7 | `nest_sin`, `nest_cos` (relative to heading) | `f32`, `[-1, 1]` | 8 B |
| | 8 | `nest_dist` (normalized by world diagonal) | `f32`, `[0, 1]` | 4 B |
| | 9, 10 | `food_sin`, `food_cos` (`0, 0` when none visible) | `f32`, `[-1, 1]` | 8 B |
| | 11 | `wall_ahead` (distance/feeler to wall) | `f32`, `[0, 1]` | 4 B |
| | 12 | `carrying` (`0` or `1`) | `f32`, `{0, 1}` | 4 B |
| | 13 | `energy` | `f32`, `[0, 1]` | 4 B |
| | 14 | `crowding` (local density, same vs. rival sign or total) | `f32`, `[0, 1]` | 4 B |
| | 15 | `colony_signal` (broadcast from `colony_mem[0]` / local peers) | `f32`, `[-1, 1]` | 4 B |
| `act` (`6` × `f32` = `24 B`) | 0 | `turn` | `f32`, `[-1, 1]` | 4 B |
| | 1 | `speed` | `f32`, `[0, 1]` | 4 B |
| | 2 | `lay_food_scent` | `f32`, `[0, 1]` | 4 B |
| | 3 | `lay_home_scent` | `f32`, `[0, 1]` | 4 B |
| | 4 | `signal_out` (accumulated into next-tick local/colony signal) | `f32`, `[-1, 1]` | 4 B |
| | 5 | `action_mode` (`< 0` drop/yield, `>= 0` normal/pickup) | `f32`, `[-1, 1]` | 4 B |
| `ant_genes` (`96` × `f32` = `384 B`) | 0..7 | v1 physical & rule traits (preserved for backwards compat) | `f32`, `[0, 1]` | 32 B |
| | 8..66 | v1 tiny MLP weights (preserved for `kind = 1`) | `f32`, `[-4, 4]` | 236 B |
| | 67..71 | `67` is the reaction to foreign scent, -1 to 1 ([#83](https://github.com/gitchrisqueen/ai-ant/issues/83)). The others are spare, always 0. `68` is a candidate for how far an ant wanders from the nest, only if [#82](https://github.com/gitchrisqueen/ai-ant/issues/82) shows it is needed. `69` is a candidate for the reaction to danger, only if a later step of [#18](https://github.com/gitchrisqueen/ai-ant/issues/18) needs it. `70` and `71` have no plan. A spare gene gets a meaning only when its rule has passed a pass test. | `f32` | 20 B |
| | 72..93 | Reserved for small per-ant extensions / biases | `f32`, `[-4, 4]` | 88 B |
| | 94, 95 | `lineage_id`, `species_id` (bitcast `u32` tags, not mutated continuously) | `u32` in `f32` slot (or parallel `u32` engine array) | 8 B |

*(Implementation note: storing `lineage_id: u32` and `species_id: u32` in parallel `u32` SoA arrays in the engine is cleaner than bitcasting inside `f32`; keep `ant_genes` strictly `f32` if Blood `f32` NaN canonicalization could alter bitcast payloads.)*

### External brain replay format (`ActionTape`)

When a brain runs outside the Blood WASM module (e.g., a JS strategist, an LLM tactical controller, or a remote process), the Arena records an **action tape** JSON/binary artifact:

```json
{
  "tape_version": 1,
  "brain_abi": 2,
  "module_sha256": "<hex>",
  "world_seed": 12345,
  "colony": 0,
  "cadence_ticks": 150,
  "events": [
    { "tick": 150, "kind": "set_key", "key": 5, "value": 0.7 },
    { "tick": 300, "kind": "set_colony_mem", "offset": 0, "values": [0.25, -0.5] }
  ],
  "final_ant_hash": "<u64 hex>"
}
```

During verification, the host feeds `events` into the WASM engine at the exact `tick` stamps without calling the external model, then checks `ant_hash() == final_ant_hash`. If the tape contains out-of-order ticks, non-finite values, or illegal keys, verification fails immediately.

### Time budget, sanitization, and fallback

- **Built-in brains (kinds 0–5):** deterministic by construction; outputs are sanitized (`!is_finite(x) -> 0.0`, then clamped to each action's range).
- **Custom WASM brains (`kind = 6`):** executed in a batched tick call `decide_batch(count: u32, obs_ptr, mem_ptr, colony_mem_ptr, act_ptr) -> u32` to avoid 5,000 host↔guest call boundaries per tick. Enforced via a fixed **fuel budget** per colony tick (starting recommendation: `500` fuel/ant = `2,500,000` fuel for 5,000 ants, tuned after Blood/Wasmtime measurements).
- **On trap, fuel exhaustion, or timeout:** the host does **not** retry. It increments `colony_fault_count` (new stat slot), skips remaining ants in that colony for the tick, and applies the deterministic fallback (`fallback_kind = 0`: `turn = 0`, `speed = 0.5`, `scent = 0`; or `fallback_kind = 1`: built-in default rules). After `N_max` consecutive faults (e.g. `10` ticks), the colony is forfeited in Arena matches.

---

## 4. What to Build First, Second, and Third

| Priority | Build step | Why | Stop rule (when to halt or pivot) |
|---|---|---|---|
| **1st** | **Colony-level selection + controls on v1 rules & tiny MLP** (add `selection_mode` with random-parent control, zero-mutation control, and colony/alate budding; replace `tanh` with rational `fastTanh`; run `>= 20` seeds across 3 map families). | Proves real, scientifically defensible evolution inside the `< 4 ms` budget before adding complex brains or UI. Fixing the worker-breeding shortcut early avoids building on a biologically broken evolutionary loop. | **Stop and fix physics/costs** if, after 20 seeds × 200 generations, colony-selected rules do not beat both the random-parent control and zero-mutation baseline on held-out maps (95% bootstrap CI > 0), **or** if 5,000-ant tick time exceeds `4 ms` in Blood WASM. |
| **2nd** | **Brain Contract v2 + offline CMA-ES & MAP-Elites generator** (upgrade `obs` to 16, `act` to 6, add `ant_mem[8]` + `colony_mem[16]` + `colony_weights`; run offline `pycma`/`pyribs` against the headless WASM engine to generate a 2D gallery of diverse colony archives and strong Arena baselines). | Gives visitors an instant, visual "species map" (MAP-Elites) and tests whether memory + both scent channels genuinely outperform v1 rules—all without risking browser frame rate or untrusted code execution yet. | **Stop** adding brain complexity (e.g., skip NEAT/MARL in-engine) if v2 shared MLP/RNN + CMA-ES fails to beat v1 evolved rules by at least `+50` Bradley-Terry Elo across held-out worlds, or if `ant_mem` + 16-input inference pushes 5k-ant ticks past `4 ms` even at `decision_stride = 2`. |
| **3rd** | **Sandboxed custom WASM brain slot (`kind = 6`) + `ActionTape` replay + offline LLM-evolved programmatic policies** (batched WASM brain ABI with fuel metering + NaN canonicalization, plus an OpenEvolve/ShinkaEvolve-style harness that compiles LLM-written Blood/Rust/AssemblyScript policies into entries). | Unlocks the owner's long-term goal: plugging in new AI paradigms (MARL exports, NEAT, LLM-written code, visitor bots) into a fair, reproducible Arena without bloating the core engine. | **Stop** enabling browser-side untrusted WASM execution if instrumented gas metering adds `> 2×` overhead or breaks cross-browser determinism (`ant_hash` mismatch between Chrome/Firefox/Node); in that case, restrict custom WASM verification to server-side Wasmtime and ship verified `ActionTape` replays to the browser. |

---

## 5. Sources

All sources below were opened directly on `2026-12-28` unless explicitly marked **unverified**.

- **Deneubourg et al. (1990):** *The self-organizing exploratory pattern of the argentine ant*, J. Insect Behavior (Mar 1990). Verified via Crossref metadata: <https://api.crossref.org/works/10.1007/BF01417909> (full text paywalled — internal numbers unverified).
- **Stanley & Miikkulainen (2002):** *Evolving Neural Networks through Augmenting Topologies*, Evolutionary Computation (Jun 2002). Verified via Crossref <https://api.crossref.org/works/10.1162/106365602320169811> and PDF <https://nn.cs.utexas.edu/downloads/papers/stanley.ec02.pdf>. Code: `neat-python` (`BSD-3-Clause`), <https://github.com/CodeReclaimers/neat-python>.
- **Waibel, Keller & Floreano (2009):** *Genetic Team Composition and Level of Selection in the Evolution of Cooperation*, IEEE Trans. Evolutionary Computation (Jun 2009). Verified via Crossref <https://api.crossref.org/works/10.1109/tevc.2008.2011741> (IEEE full text paywalled and EPFL mirror failed to load — internal numbers unverified).
- **Waibel, Floreano & Keller (2011):** *A Quantitative Test of Hamilton's Rule for the Evolution of Altruism*, PLOS Biology (May 3, 2011). Opened: <https://journals.plos.org/plosbiology/article?id=10.1371/journal.pbio.1000615>.
- **Hecker & Moses (2015):** *Beyond pheromones: evolving error-tolerant, flexible, and scalable ant-inspired robot swarms*, Swarm Intelligence (Feb 15, 2015). Verified via Crossref <https://api.crossref.org/works/10.1007/s11721-015-0104-z> (Springer full text paywalled; UNM PDF redirected to lab homepage — internal numbers unverified).
- **Mouret & Clune (2015):** *Illuminating search spaces by mapping elites*, arXiv:1504.04909 (Apr 20, 2015). Opened: <https://arxiv.org/abs/1504.04909>. Code: `pyribs` (`MIT`) <https://github.com/icaros-usc/pyribs>; `QDax` (`MIT`) <https://github.com/adaptive-intelligent-robotics/QDax>.
- **Hansen (2016, rev. 2023):** *The CMA Evolution Strategy: A Tutorial*, arXiv:1604.00772 (Apr 4, 2016; v2 Mar 10, 2023). Opened: <https://arxiv.org/abs/1604.00772>. Code: `pycma` (`BSD-3-Clause`, checked in `LICENSE`) <https://github.com/CMA-ES/pycma>.
- **Salimans et al. (2017):** *Evolution Strategies as a Scalable Alternative to Reinforcement Learning*, arXiv:1703.03864 (Mar 10, 2017). Opened: <https://arxiv.org/abs/1703.03864>. Code: `evosax` (`Apache-2.0`) <https://github.com/RobertTLange/evosax>.
- **Mordvintsev et al. (2020):** *Growing Neural Cellular Automata*, Distill (Feb 11, 2020), DOI `10.23915/distill.00023`. Opened: <https://distill.pub/2020/growing-ca/>. Code: `self-organising-systems` (`Apache-2.0`) <https://github.com/google-research/self-organising-systems>.
- **Yu et al. (2022):** *The Surprising Effectiveness of PPO in Cooperative, Multi-Agent Games*, arXiv:2103.01955 (v4 Nov 4, 2022). Opened: <https://arxiv.org/abs/2103.01955>. Code: `mappo` (`MIT`) <https://github.com/zoeyuchao/mappo>; `PufferLib` (`MIT`) <https://github.com/PufferAI/PufferLib>; `JaxMARL` (`Apache-2.0`) <https://github.com/bold-lab-ai/JaxMARL>; `BenchMARL` (`MIT`) <https://github.com/facebookresearch/BenchMARL>.
- **Gala, Grattarola & Quaeghebeur (2023):** *E(n)-equivariant Graph Neural Cellular Automata*, arXiv:2301.10497 (Jan 25, 2023). Opened: <https://arxiv.org/abs/2301.10497>.
- **Kumar et al. (2024, rev. 2025):** *Automating the Search for Artificial Life with Foundation Models (ASAL)*, arXiv:2412.17799 (v1 Dec 23, 2024; v2 May 16, 2025). Opened: <https://arxiv.org/abs/2412.17799>. Code: `asal` (`Apache-2.0`) <https://github.com/SakanaAI/asal>.
- **Jimenez-Romero, Yegenoglu & Blum (2025):** *Multi-Agent Systems Powered by Large Language Models: Applications in Swarm Intelligence*, arXiv:2503.03800 (Mar 5, 2025). Opened: <https://arxiv.org/abs/2503.03800>.
- **Novikov et al. (2025):** *AlphaEvolve: A coding agent for scientific and algorithmic discovery*, arXiv:2506.13131 (Jun 16, 2025). Opened: <https://arxiv.org/abs/2506.13131>. Open reimplementation: `openevolve` (`Apache-2.0`) <https://github.com/algorithmicsuperintelligence/openevolve>.
- **Lange, Imajuku & Cetin (2025):** *ShinkaEvolve: Towards Open-Ended And Sample-Efficient Program Evolution*, arXiv:2509.19349 (Sep 17, 2025). Opened: <https://arxiv.org/abs/2509.19349>. Code: `ShinkaEvolve` (`Apache-2.0`) <https://github.com/SakanaAI/ShinkaEvolve>.
- **Guo et al. (2026):** *Code Evolution for Control: Synthesizing Policies via LLM-Driven Evolutionary Search (EvoControl)*, arXiv:2601.06845 (Jan 11, 2026). Opened: <https://arxiv.org/abs/2601.06845>. Code: `EvoControl` (`MIT`) <https://github.com/pgg3/EvoControl>.
- **Li et al. (2026):** *LLM-Foraging: Large Language Models for Decentralized Swarm Robot Foraging*, arXiv:2605.01461 (May 2, 2026). Opened: <https://arxiv.org/abs/2605.01461>.
