# AI_ANT

Watch ant colonies find food, lay scent trails and compete, in a simulation you can poke at in a web page.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/colony-light.webp">
  <img src="docs/images/colony-dark.webp" alt="The simulation in a browser. Two nests labelled A and B have orange and blue scent trails that lead to yellow heaps of seeds, with the controls on the right.">
</picture>

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/colony-close-light.webp">
  <img src="docs/images/colony-close-dark.webp" alt="A close view of ants walking a scent trail beside a heap of yellow seeds, some of them carrying one.">
</picture>

**[Start it in your browser](https://gitchrisqueen.github.io/ai-ant/simulation/)** ·
**[Home page](https://gitchrisqueen.github.io/ai-ant/)** ·
[![ci](https://github.com/gitchrisqueen/ai-ant/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/gitchrisqueen/ai-ant/actions/workflows/ci.yml)

**Status (2026-12-28): prototype.** It runs. Not every behaviour test passes yet: see the [results](#tests-and-checks).

A colony finds short paths, shares work and adapts to change, although no ant has a plan.
This project is a place to watch that happen, to disturb it, and to compare colony setups with tests that can be run again.

## Where to start

| You are | Start here |
|---|---|
| Just curious | [Start the simulation](https://gitchrisqueen.github.io/ai-ant/simulation/) |
| A student or teacher | [What the behaviour tests show](#tests-and-checks) and the [notes on real ants](docs/research/ants.md) |
| An ant or simulation researcher | [The specification](docs/contract.md), the [limits](#limits) and [how to repeat a result](CONTRIBUTING.md#report-a-result) |
| An AI developer | The [brain interface](docs/contract.md#brain-blood) and the [Arena](arena/README.md) |
| A Blood developer | [The engine](core/README.md) and [how we build](AGENTS.md) |
| A contributor | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Anyone with a colony idea, AI agents included | [Send an Arena entry](CONTRIBUTING.md#arena-entries) |
| An AI agent | [AGENTS.md](AGENTS.md) |

## What you can do

- Watch one or two colonies forage, each with hand-written rules or a small neural network.
- Add food and walls, erase them, remove ants, wipe scent and change the environment.
- Click an ant to see its genes, and follow population and genes over time.
- Match two colony setups in the Arena and see which brings home more.
- Let a scripted strategist steer a colony, save the recording and replay it.

## Built with Blood

The engine and the ant brains are written in [Blood](https://github.com/anomalyco/blood)
([blood-lang.org](https://blood-lang.org)), pinned here to v0.0.25.

> Blood is early pre-alpha. Its authors say it will change a lot, with no backward compatibility before 1.0.

Checked on 2026-12-29, with the engine source at commit `640d7d5`:

- The engine compiles to one WebAssembly module of 151,503 bytes.
- The module has no imports. The loader refuses one that does.
- `./dev test` runs 66 Blood tests, and all pass.
- The first Blood code here is dated 2026-12-28 (commit `422aab4`).

One ant's decision, from [core/brain.blood](core/brain.blood). The fence says Rust only for the colours.

```rust
pub fn decide(kind: u32, genes: [f32], obs: [f32], mut act: [f32]) {
    if act.len() < ACT { return }
    if genes.len() < GENES || obs.len() < OBS {
        act[0] = 0.0
        act[1] = 0.0
        act[2] = 0.0
        return
    }
    if kind == 1u32 {
        decide_net(genes, obs, mut act)
    } else {
        decide_rules(genes, obs, mut act)
    }
}
```

## Quick start

You need Bash, Docker and Node.js 22. The pinned Blood toolchain is a Linux x86-64 build that runs inside Docker.
Docker on an Apple Silicon Mac has to run it by emulation, which is slower. Nobody has tested this on a Mac.

```bash
./dev all   # check, test, build the WebAssembly module, smoke test, build the page
./play      # serve build/site/ on 127.0.0.1 and open the simulation; Ctrl+C stops
```

`./dev all` ends by writing `build/site/` (home page, with the simulation under `simulation/`) and the single file
`build/ai-ant.html`, which opens from disk.

## How it works

```mermaid
flowchart TB
  core["core/ (Blood)<br>engine and brains"] --> wasm["ant.wasm<br>no imports"]
  wasm --> host["scenarios/host.mjs<br>the only loader"]
  host --> page["web/<br>page"]
  host --> arena["arena/<br>matches and ratings"]
  host --> tests["scenarios/<br>behaviour tests"]
  strategist["web/strategist/<br>optional AI model"] --> page
```

- The engine holds the world, the ants, two scent fields and the life cycle. Each ant decides with hand-written rules or a small neural network.
- Each colony has one queen. She lays every egg, and workers never breed.
- The same seed and the same inputs give the same world hash.
- The page draws the colony and lets you add food and walls, remove ants and change the environment.
- The [Arena](arena/README.md) runs two setups against each other over many seeds and writes a results file that anyone can replay.
- The [contract](docs/contract.md) is the specification for all the parts, and [the research notes](docs/research/ants.md) set the numbers.
- What comes next is designed in [docs/design.md](docs/design.md) and [docs/arena-league.md](docs/arena-league.md). None of that is built yet.

## Tests and checks

```bash
./dev test                                # Blood unit tests
node scenarios/run.mjs --no-bench         # behaviour tests, 10 seeds (minutes)
node .github/scripts/run-tests.mjs         # JavaScript tests, after ./dev wasm
```

<!-- behaviour-results: everything that changes with a new run is between these two lines -->

Behaviour tests, full run of 2026-12-29: **8 of 9 pass**
([results file](scenarios/launch-results-v9.json), [pass rules](scenarios/scenarios.mjs)).
Pass rules version 9, seeds 101 to 110, engine source `640d7d5a1e60df34af5dc3f254d4927496eee576`,
module SHA-256 `fc69f94cf694802e0029ba1b64447bfc41d318aad884c69f6674eb2caca07bc9`.

| Test | What it asks | Result |
|---|---|---|
| determinism | Same seed, same world | pass |
| trail | Do ants gather on the scented path to food? | pass |
| reroute | Do they find a way round a new wall? | pass |
| switch | Do they move to a new food source? | pass |
| growth | Does a fed colony grow and a starved one shrink? | pass |
| shock | Does a colony recover after losing ants? | pass |
| inherit-genes | Do children get their parents' genes, changed only by mutation? | pass |
| survive | Does a colony live for 30 minutes, and die without food? | pass |

That engine still let workers breed by default, so these results are not for the present default.

The ninth test of that run, `inherit-selection`, failed. It has since been removed, because one queen replaces that
rule. The `queen` test is newer than that run. Do not claim that colonies evolve.

<!-- /behaviour-results -->

CI runs the build, the unit tests and a browser check of the built pages. When the engine, the scenarios or the Arena change, it also runs all behaviour tests and compares them with [the baseline](scenarios/baseline.json). The required checks are `blood` and, from when the repository setting
is on, `behaviour`. A pull request from a fork is read and then made again by a maintainer on a branch, with
credit, never merged directly. While an issue labelled `stop` is open, only a pure revert merges; releases are
not yet halted by it.

## Limits

- It is a prototype. Blood is a pre-alpha language, pinned to v0.0.25.
- A failing behaviour test marks something not shown yet. The [results](#tests-and-checks) say which.
- One queen's daughters differ from each other, but they do not change over generations. Nothing evolves inside one colony. New queens, new nests and males are not built.
- Some modes in the page are listed as coming next.
- The AI model for the strategist is off everywhere unless you build with `AI_ANT_AI_MODELS=1`, as in
  `AI_ANT_AI_MODELS=1 ./play --rebuild`. It needs WebGPU.
- The 2009 Java original this grew from is coming in a later change.

## Decisions and trade-offs

- **Blood for the engine.** It builds a WebAssembly module with no imports. The cost is a young language and toolchain.
- **One loader.** Only `scenarios/host.mjs` touches WebAssembly memory, so the page, the tests and the Arena run the same engine the same way.
- **Determinism first.** Results can be replayed and checked. The cost is that every random draw must come from the world's seed.
- **Pass rules are written before the run.** A failing behaviour test stays failing until the engine improves.

## Licence

[MIT](LICENSE).

The optional AI strategist is switched off in the published page. A local build that turns it on downloads
models and runtimes only when you ask. They are not in this repository and keep their own licences:

| Part | Licence |
|---|---|
| Models listed in [web/strategist/models.json](web/strategist/models.json) (Qwen3, Qwen2.5, SmolLM2) | Apache-2.0, as recorded in that file |
| `@huggingface/transformers` and `@huggingface/transformers-structured-output` | Apache-2.0 |
| `onnxruntime-web`, `@wllama/wllama` | MIT |

The engine module includes parts of the Blood library, under its MIT licence: see
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). The Blood toolchain is downloaded at build time.

## Security

See [SECURITY.md](SECURITY.md).
