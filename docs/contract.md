# Prototype contract

This is the agreement between the parts of the first prototype. Each part has one owner. Change only your own files, and raise a contract problem in your report instead of working around it.

## Goal of the prototype

A living ant colony in one page. Ants search, lay scent, follow scent, carry food home, age and die. Food becomes eggs, eggs become ants, and new ants inherit genes with small changes. A visitor changes the world and watches the colony respond. Two colonies can run side by side with different brains.

It has to run fast, and it has to be good enough to react to. It doesn't have to be finished.

## Parts

| Part | Files | Job |
|---|---|---|
| Engine | `core/` except the brain files | World, ants, scent, life cycle, exports |
| Brain | `core/brain.blood`, `core/brain_tests.blood` | Decisions, starting genes, inheritance |
| Page | `web/` except `web/strategist/`, plus `dev` and `play` | Drawing, controls, charts, build |
| Strategist | `web/strategist/` | Optional AI model that steers one colony |
| Scenarios | `scenarios/` | Emergence tests and speed measurements |
| Arena | `arena/` | Entries, matches, scores and the results file |
| Research | `docs/research/` | Sourced notes that set the numbers |

## Rules for everyone

- Blood is pinned to v0.0.25. The WebAssembly module has no imports and no `unsafe`.
- Every random number comes from the seed. The same seed and inputs give the same `ant_hash`.
- No memory allocation inside a step after start-up. Fixed-size arrays, one array per field.
- No network requests from the page, except a model download the visitor asks for.
- Numbers in text are measured or have a source. Speed numbers below are targets.

## Brain (Blood)

`namespace antcore`, file `core/brain.blood`. Pure functions, no state.

```
pub const GENES: u64 = 72
pub const OBS: u64 = 10
pub const ACT: u64 = 3

pub fn decide(kind: u32, genes: [f32], obs: [f32], mut act: [f32])
pub fn founder(kind: u32, mut genes: [f32], rand: u32) -> u32
pub fn inherit(mother: [f32], father: [f32], rate: f32, mut child: [f32], rand: u32) -> u32
```

`founder` and `inherit` take a random state and return the next one. Each slice is exactly as long as its constant.

**Kinds:** 0 is hand-written rules shaped by the trait genes. 1 is a small neural network, 10 inputs, 4 hidden, 3 outputs, tanh, whose weights are genes.

**Genes:**

| Index | Meaning, each from 0 to 1 |
|---|---|
| 0 | Speed |
| 1 | Sensing distance |
| 2 | Sensing angle |
| 3 | Turn rate |
| 4 | Wander |
| 5 | Scent laid |
| 6 | Pull toward scent |
| 7 | Chance to leave a trail |
| 8 to 66 | Network weights and biases, from -4 to 4: 40 + 4, then 12 + 3 |
| 67 to 71 | Unused, 0 |

**Inputs (`obs`):**

| Index | Meaning |
|---|---|
| 0, 1, 2 | Scent to the left, ahead, right, 0 to 1. Food scent when searching, home scent when carrying |
| 3, 4 | Direction to the nest, sine and cosine relative to heading |
| 5, 6 | Direction to visible food, sine and cosine. Both 0 when none |
| 7 | Carrying food: 0 or 1 |
| 8 | Energy, 0 to 1 |
| 9 | Crowding, 0 to 1 |

**Outputs (`act`):** 0 is turn from -1 to 1, 1 is speed from 0 to 1, 2 is scent laid from 0 to 1.

The network may start from weights that roughly copy the rules, so the first colony survives.

## Engine exports

All in `core/main.blood`. A Blood `u64` is a `BigInt` in JavaScript. A `mut [f32]` is a pointer and an element count.

```
ant_new(seed: u32, width: u32, height: u32, max_ants: u32, colonies: u32, brain0: u32, brain1: u32) -> u64
ant_free(handle: u64) -> bool
ant_step(handle: u64, ticks: u32) -> u32
ant_read_ants(handle: u64, mut out: [f32]) -> u32
ant_read_things(handle: u64, mut out: [f32]) -> u32
ant_read_field(handle: u64, colony: u32, channel: u32, mut out: [u8]) -> u32
ant_read_stats(handle: u64, colony: u32, mut out: [f32]) -> u32
ant_read_genes(handle: u64, ant_id: u32, mut out: [f32]) -> u32
ant_input(handle: u64, kind: u32, x: f32, y: f32, value: f32) -> bool
ant_set(handle: u64, colony: u32, key: u32, value: f32) -> bool
ant_set_founder(handle: u64, colony: u32, genes: [f32]) -> bool
ant_hash(handle: u64) -> u64
```

- `ant_new`: 0 means it failed. Default world is 1024 × 640 with 1 or 2 colonies.
- `ant_step`: returns the total tick count. 30 ticks are one simulated second.
- `ant_set_founder`: gives every ant and brood of one colony these 72 genes. It works only before the first step. It returns false and changes nothing if the count is not 72 or a value is not finite. Values are clamped to each gene's range.
- Each `read` returns how many records it wrote, or 0 for a bad handle. It never writes past the slice.

**Ant record, 8 floats:** x, y, heading in radians, state, colony, age 0 to 1, energy 0 to 1, id. States: 0 searching, 1 carrying, 2 inside the nest.

**Thing record, 5 floats:** kind, x, y, size, colony. Kinds: 1 food, 2 wall, 3 nest. Colony is -1 for none.

**Field:** one byte per 4 × 4 cell, row by row, so 256 × 160 by default. Channel 0 is food scent, 1 is home scent.

**Stats, 20 floats:** 0 tick, 1 ants alive, 2 eggs, 3 larvae, 4 pupae, 5 food stored, 6 total births, 7 total deaths, 8 mean generation, 9 highest generation, 10 total food delivered, 11 to 18 mean of genes 0 to 7, 19 ants carrying.

**Inputs from the visitor (`kind`):** 1 add food (value is amount), 2 add wall (value is radius), 3 erase walls and food (radius), 4 remove ants (radius), 5 wipe scent (radius).

**Settings (`key`):**

| Key | Meaning | Range |
|---|---|---|
| 1 | Scent fading, whole world | 0 to 1 |
| 2 | New food appearing, whole world | 0 to 1 |
| 3 | Mutation rate, whole world | 0 to 1 |
| 4 | Temperature, whole world: cold slows ants and brood | 0 to 1 |
| 5 | Share of ants outside the nest, per colony | 0 to 1 |
| 6 | Scent strength, per colony | 0 to 2 |
| 7 | Share of food fed to brood, per colony | 0 to 1 |

## Life cycle in the prototype

Egg, larva, pupa, adult, death by age or hunger. Times are shortened so a generation passes in about a minute at normal speed.

**A shortcut, and the page must say so:** each egg's parents are picked from the ants that brought home the most food lately. Real workers rarely breed. Real colonies evolve through new queens and males, and that comes after the prototype. Ants inherit genes, not memories.

Compare against a control with random parents before claiming that anything evolved.

## Strategist (JavaScript)

`web/strategist/index.js`:

```js
export const info   // { name, model, version, license, source, downloadBytes, runtime, revision }
export async function createStrategist({ onStatus })
// returns { load(), decide(stats, history), dispose() }
// decide resolves to [{ tool, value, reason }], with at most 3 entries
```

Tools: `set_foragers` (key 5), `set_scent` (key 6), `set_brood_feed` (key 7). The page checks every value, applies it to colony 0 only, and ignores anything else. It calls at most once every 5 seconds and never waits for the answer. With no model loaded, nothing else changes.

## Page

- Opens straight into a running colony. No start screen.
- Controls: pause, speed (1, 4, 16), restart, seed, brain for each colony, tools to add food, wall, erase, remove ants, wipe scent, and sliders for keys 1 to 4.
- Shows population, food, generation, and mean genes over time. Click an ant to see its genes.
- Mode menu: **Living Colony** opens by default. One Brain, Build a Brain, Break the Colony and Arena are listed as coming next. If `arena/index.js` is present, Arena opens a simple page: pick two entries or paste one, run the match, see the score.
- `./dev site` builds `build/site/` and one self-contained file, `build/ai-ant.html`, with the module inside it. `./play` opens it.
- Until the engine lands, build against a JavaScript stand-in with these same exports.

## Arena (JavaScript)

People enter a colony, and colonies play each other. The same code runs in Node and in the page.

**Entry**, one JSON file: `{ "format": 1, "name", "author", "brain": 0 or 1, "genes": [72 numbers], "settings": { "5", "6", "7" }, "notes" }`. `genes` and `settings` are optional; without them the engine's defaults apply. An entry is data only. No entry runs code in this version.

**Match:** two colonies in one world, sharing the food, for a fixed number of ticks. Each pair plays every seed twice, with sides swapped. World settings and mutation rate are the same for both.

**Score:** a colony that is alive beats one that has died out. If both live, more total food delivered (stats 10) wins. A win is 1 point, a draw is half.

**Results file:** format version, module SHA-256, match settings, seeds, entry hashes, the score and `ant_hash` of every match, and a ranking with its uncertainty. Anyone can run it again and get the same hashes.

- Baselines ship with it: default rules, default network, and at least two more with a clear idea behind each.
- AI strategists are not ranked yet. Their answers differ between runs, so their actions must be recorded first.
- `arena/index.js` exports `checkEntry(json)`, `playMatch(module, a, b, options)` and `runTournament(module, entries, options)`.

## Speed targets

| What | Target |
|---|---|
| One tick with 5,000 ants, laptop | under 4 ms |
| Drawing 5,000 ants, laptop | 60 frames per second |
| Module size, compressed | under 100 KB |
