# AI_ANT

**An ant colony you can poke, in your browser.** Ants find food, leave scent, and others follow it.
Add a wall across a line of ants and see what they do.

**[Start the simulation](https://gitchrisqueen.github.io/ai-ant/simulation/)** · no sign-up

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/colony-light.webp">
  <img src="docs/images/colony-dark.webp" alt="The field seen from above. Nest A has orange scent trails and nest B has blue dashed ones. Ants walk along them to yellow heaps of seeds. A short grey wall stands near nest A.">
</picture>

Prototype. The engine is written in [Blood](https://github.com/anomalyco/blood), a pre-alpha language, and runs as
WebAssembly. [What is tested](#tests-and-checks) · [What it cannot do](#limits) · [Contribute](CONTRIBUTING.md) ·
[Home page](https://gitchrisqueen.github.io/ai-ant/)

[![ci](https://github.com/gitchrisqueen/ai-ant/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/gitchrisqueen/ai-ant/actions/workflows/ci.yml)

## Your first 30 seconds

- **Watch trails form.** On a first visit, the first simulated minute runs at `16×` (for up to 8 seconds), then drops to `1×` (or press **Go to 1× now**). No ant has a plan: simple local rules form the lines between nest and food.
- **Follow the three steps** above the field: **Add wall** across a line of ants, **Add food** in a new spot, then **Remove ants** to see if the colony recovers.
- **Look closer.** Scroll or pinch to zoom in, click an ant to see its genes in **Settings**, view **Inside the nest** beside the field, or open **Glossary** for any term.
- **Watch a match.** Open **Arena** and press **Watch match** to pit two setups against each other on the same map, or open **Change this colony** to tune three sliders first.
- **Change the world.** Open **Settings** (behind **Menu** on a phone) to switch between one or two colonies, pick **Rules** or **Neural network** brains, adjust sliders, turn on a scripted strategist, or save and replay a run.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/colony-close-light.webp">
  <img src="docs/images/colony-close-dark.webp" alt="A close view of ants walking a scent trail to a heap of yellow seeds, some of them carrying one.">
</picture>

## Where to start

| You are | Start here |
|---|---|
| Curious | [Start the simulation](https://gitchrisqueen.github.io/ai-ant/simulation/) |
| A teacher or student | [Three experiments for a class](docs/classroom.md) and the [notes on real ants](docs/research/ants.md) |
| Competing in the Arena | [Make and test a colony setup](arena/README.md) (plain JSON or browser sliders) |
| A developer | [CONTRIBUTING.md](CONTRIBUTING.md), [the specification](docs/contract.md), [the engine](core/README.md) and [the page](web/README.md) |
| An AI agent | [AGENTS.md](AGENTS.md) for the rules, folder map and commands; [CONTRIBUTING.md](CONTRIBUTING.md) for pull requests |

## Quick start

You need Bash, Docker and Node.js 22. The pinned Blood toolchain is a Linux x86-64 build that runs inside Docker.
`./dev all` and `./play` [ran on an Intel Mac](https://github.com/gitchrisqueen/ai-ant/issues/3#issuecomment-8187699278)
on 2026-12-29. On an Apple Silicon Mac, Docker has to run the toolchain by emulation, which is slower. Nobody has
tested that.

```bash
git clone https://github.com/gitchrisqueen/ai-ant
cd ai-ant
./dev all   # check, test, build the engine, smoke test, build the page
./play      # serve the page on 127.0.0.1 and open the simulation; Ctrl+C stops
```

`./dev all` writes `build/site/` (the home page, with the simulation under `simulation/`) and the single file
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
- The same seed and the same inputs give the same world.
- The [Arena](arena/README.md) runs two setups against each other over many seeds and writes a results file that anyone can replay.
- The [contract](docs/contract.md) is the specification for all the parts. The [research notes](docs/research/ants.md) give the sources for the numbers.
- [The list of documents](docs/README.md) says which designs are built and which are ideas.

## Tests and checks

```bash
./dev test                                # Blood unit tests
node scenarios/run.mjs --no-bench         # behaviour tests, 10 seeds (minutes)
node .github/scripts/run-tests.mjs        # JavaScript tests, after ./dev wasm
```

A behaviour test asks whether the colony does something, over several seeds. Its
[pass rule](scenarios/scenarios.mjs) is written before the run.

| Test | What it asks |
|---|---|
| determinism | Same seed, same world? |
| trail | Do ants gather on the scented path to food? |
| reroute | Do they find a way round a new wall? |
| switch | Do they move to a new food source? |
| growth | Does a fed colony grow and a starved one shrink? |
| shock | Does a colony recover after losing ants? |
| inherit-genes | Do children get their parents' genes, changed only by mutation? |
| survive | Does a colony live for 30 minutes, and die without food? |
| queen | Does one queen lay every egg, while workers never breed? |

The [home page](https://gitchrisqueen.github.io/ai-ant/) shows which tests pass, with the date, the number of Blood
tests and the size of the engine. [`baseline.json`](scenarios/baseline.json) holds the result CI expects from each
behaviour test, including two off-by-default digging tests (`dig-size` and `dig-branches`, marked `known-failure`).
The saved full run in [`launch-results-v9.json`](scenarios/launch-results-v9.json) is from an older
engine, in which workers still bred.

CI builds the engine, runs the unit tests and checks the built pages in a browser. When the engine, the scenarios or
the Arena change, it also runs all behaviour tests and compares them with the baseline. The required checks are
`blood` and `behaviour`. [CONTRIBUTING.md](CONTRIBUTING.md) says how pull
requests are handled.

## Limits

- It is a prototype. Blood is a pre-alpha language.
- One queen lays every egg and workers never breed. Genes do not change over generations inside a colony. New queens, new nests and males are not built.
- On the page, the nest view is a drawing made from the live counts and ants do not dig. Engine digging (`core/dig.blood`) is off by default.
- The phone layout was checked in browser emulation, not on a real phone.
- The AI model for the strategist is off in the published page. A local build turns it on with
  `AI_ANT_AI_MODELS=1 ./play --rebuild`. It needs WebGPU.
- This grew from a Java program of 2009. The simulation does not repeat [what that program did](docs/2009-behaviour.md).

## Built with Blood

The engine and the ant brains are written in Blood ([blood-lang.org](https://blood-lang.org)), pinned here to v0.0.25.

> Blood is early pre-alpha. Its authors say it will change a lot, with no backward compatibility before 1.0.

The engine compiles to one WebAssembly module with no imports. The loader refuses one that has any.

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
| `@huggingface/transformers` | Apache-2.0 |
| `onnxruntime-web`, `@wllama/wllama` | MIT |

The engine module includes parts of the Blood library, under its MIT licence: see
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). The Blood toolchain is downloaded at build time.

## Security

See [SECURITY.md](SECURITY.md).
