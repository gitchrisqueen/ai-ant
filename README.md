# AI_ANT

An ant colony simulator in Blood and WebAssembly, for watching colonies live, breed and compete in a web page.

**Status (2026-12-28): prototype.** It runs. The last full behaviour run, 6 of 7 passing, was on an older engine (`52630b4`).

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/colony-light.png">
  <img src="docs/images/colony-dark.png" alt="Two ant colonies in the browser page. Ants follow glowing scent trails between their nests and patches of food, beside controls for brains, world tools and environment settings.">
</picture>

The screenshot is a headless browser capture of an earlier prototype build (`529f875`).

## Why

A colony finds short paths, shares work and adapts to change, although no ant has a plan.
This project is a place to watch that happen, to disturb it, and to compare colony setups with tests that can be run again.

## Quick start

You need Bash, Docker and Node.js 22. The pinned Blood toolchain is a Linux x86-64 build that runs inside Docker.

```bash
./dev all   # check, test, build the WebAssembly module, smoke test, build the page
./play      # serve build/site/ on 127.0.0.1 and open it; Ctrl+C stops
```

`./dev all` ends by writing `build/site/` and the single file `build/ai-ant.html`, which opens from disk.

## How it works

```mermaid
flowchart LR
  core["core/ (Blood)<br>engine and brains"] --> wasm["ant.wasm<br>no imports"]
  wasm --> host["scenarios/host.mjs<br>the only loader"]
  host --> page["web/<br>page"]
  host --> arena["arena/<br>matches and ratings"]
  host --> tests["scenarios/<br>behaviour tests"]
  strategist["web/strategist/<br>optional AI model"] --> page
```

- The engine holds the world, the ants, two scent fields and the life cycle. Each ant decides with hand-written rules or a small neural network.
- The same seed and the same inputs give the same world hash.
- The page draws the colony and lets you add food and walls, remove ants and change the environment.
- The [Arena](arena/README.md) plays two setups against each other over many seeds and writes a results file that anyone can replay.
- The [contract](docs/contract.md) is the specification for all the parts, and [the research notes](docs/research/ants.md) set the numbers.
- What comes next is designed in [docs/design.md](docs/design.md) and [docs/arena-league.md](docs/arena-league.md). None of that is built yet.

## Tests and checks

```bash
./dev test                                # Blood unit tests
node scenarios/run.mjs --no-bench         # behaviour tests, 10 seeds (minutes)
node .github/scripts/run-tests.mjs         # JavaScript tests, after ./dev wasm
```

Behaviour tests (pass rules version 5, 10 seeds) on the older engine at commit `52630b4`: **6 of 7 pass.**
The pass rules are in [scenarios/scenarios.mjs](scenarios/scenarios.mjs).

| Test | What it asks | Result |
|---|---|---|
| determinism | Same seed, same world | pass |
| trail | Do ants gather on the scented path to food? | pass |
| reroute | Do they find a way round a new wall? | pass |
| switch | Do they move to a new food source? | pass |
| growth | Does a fed colony grow and a starved one shrink? | pass |
| shock | Does a colony recover after losing ants? | pass |
| inherit | Do genes shift when the best carriers breed? | **fail** (shift 0.016, needs 0.05) |

Since that run the engine has changed, including the survival fix, merged in `38495aa`.
The full run on the merged engine is still to come.

At `52630b4`, colonies with default settings died out by about 16 simulated minutes, because eaten food
heaps left crumbs that stopped new food ([issue 16](https://github.com/gitchrisqueen/ai-ant/issues/16)).

CI runs the build, the unit tests and the determinism test. It reports a quick run of the other behaviour tests and does not enforce them.

## Limits

- It is a prototype. Blood is a pre-alpha language, pinned to v0.0.25.
- Long-run survival and the behaviour tests are not yet confirmed on the merged engine.
- Inherit failed on the last full run. Do not claim that colonies evolve.
- The parents of each egg are picked from the workers that carried the most food. That is a shortcut, not how ant colonies breed.
- Some modes in the page are listed as coming next.
- The optional AI strategist works when the page is served, as `./play` does, not when `ai-ant.html` is opened from disk. Its AI model needs WebGPU.
- The 2009 Java original this grew from is coming in a later change.

## Decisions and trade-offs

- **Blood for the engine.** It builds a WebAssembly module with no imports. The cost is a young language and toolchain.
- **One loader.** Only `scenarios/host.mjs` touches WebAssembly memory, so the page, the tests and the Arena run the same engine the same way.
- **Determinism first.** Results can be replayed and checked. The cost is that every random draw must come from the world's seed.
- **Pass rules are written before the run.** A failing behaviour test stays failing until the engine improves.

## Licence

[MIT](LICENSE).

The optional AI strategist downloads models and runtimes only when a visitor asks. They are not in this repository and keep their own licences:

| Part | Licence |
|---|---|
| Models listed in [web/strategist/models.json](web/strategist/models.json) (Qwen3, Qwen2.5, SmolLM2) | Apache-2.0, as recorded in that file |
| `@huggingface/transformers` and `@huggingface/transformers-structured-output` | Apache-2.0 |
| `onnxruntime-web`, `@wllama/wllama` | MIT |

The Blood toolchain is downloaded at build time under its own licence.

## Security

See [SECURITY.md](SECURITY.md).
