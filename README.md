# AI_ANT

**An ant colony you can poke, in your browser.** Ants find food and leave scent, others follow it, and you
change the world under them.

**[Open AI_ANT](https://gitchrisqueen.github.io/ai-ant/)** or go straight to the
**[simulation](https://gitchrisqueen.github.io/ai-ant/simulation/)**. No sign-up.

[![ci](https://img.shields.io/github/actions/workflow/status/gitchrisqueen/ai-ant/ci.yml?branch=main&label=ci)](https://github.com/gitchrisqueen/ai-ant/actions/workflows/ci.yml)
[![JavaScript coverage](https://img.shields.io/codecov/c/github/gitchrisqueen/ai-ant?label=JavaScript%20coverage)](https://codecov.io/gh/gitchrisqueen/ai-ant)
[![release](https://img.shields.io/github/v/release/gitchrisqueen/ai-ant?label=release)](https://github.com/gitchrisqueen/ai-ant/releases)
[![live site](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fgitchrisqueen.github.io%2Fai-ant%2Fsimulation%2Fversion.json&query=%24.version&label=live%20site&prefix=v)](https://gitchrisqueen.github.io/ai-ant/simulation/)
[![arena entries](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fgitchrisqueen%2Fai-ant%2Fmain%2Farena%2Fleague%2Fstandings.json&query=%24.rows.length&label=arena%20entries)](arena/league/STANDINGS.md)
[![league matches](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fgitchrisqueen%2Fai-ant%2Fmain%2Farena%2Fleague%2Fstandings.json&query=%24.match.played&label=league%20matches)](arena/league/STANDINGS.md)
[![league leader](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fgitchrisqueen%2Fai-ant%2Fmain%2Farena%2Fleague%2Fstandings.json&query=%24.rows%5B0%5D.entry&label=league%20leader)](arena/league/STANDINGS.md)
[![open issues](https://img.shields.io/github/issues/gitchrisqueen/ai-ant?label=open%20issues)](https://github.com/gitchrisqueen/ai-ant/issues)
[![last commit](https://img.shields.io/github/last-commit/gitchrisqueen/ai-ant/main?label=last%20commit)](https://github.com/gitchrisqueen/ai-ant/commits/main)
[![licence](https://img.shields.io/github/license/gitchrisqueen/ai-ant?label=licence)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/colony-light.webp">
  <img src="docs/images/colony-dark.webp" alt="The field seen from above. Nest A has orange scent trails and nest B has blue dashed ones. Ants walk along them to yellow heaps of seeds. A short wall of fitted grey rocks stands between the two nests.">
</picture>

Prototype. The engine is written in [Blood](https://github.com/anomalyco/blood), a pre-alpha language, and runs as
WebAssembly. Read [what is tested](#tests-and-checks), [what it cannot do](#limits) and
[how to contribute](CONTRIBUTING.md).

**Testers wanted.** Play with it on your own phone or computer. If something breaks, looks wrong or is missing,
[open an issue](https://github.com/gitchrisqueen/ai-ant/issues/new/choose). You need no code for that.

## What you can do

- Add food and walls, erase them, remove ants and wipe scent. Click an ant to see its genes.
- Run one colony or two, each with hand-written rules or a small neural network.
- Live with spiders: one comes by itself after 3 minutes, then every 4. You can also release a spider or a beetle.
- Live with caterpillars: one comes every 3 minutes, eats the food, grows longer and blocks the way. When it dies, the ants
  eat its body.
- Live with rain: a shower comes every 4 minutes. It can kill ants outside, wipes out scent and runs into nests.
- Look inside a nest, flat or in 3D, and watch the tunnels the ants dig. Food falls down them. The ground above shows
  what is near the entrance: food, creatures, ants and rain. On the field, a ring shows how far the tunnels reach.
- Turn on, in Settings, **A strong nest splits** (new nests, with a family tree), **Colonies at war** or
  **Two harvests** (one of two foods makes the colony ill). Each of them works at once in the running colony.
- Watch two colony setups play in the Arena, over four rounds or in four worlds. The
  [league table](arena/league/STANDINGS.md) shows which one wins most. It also times each one at five tasks:
  haul, gather, grow, find a new way, and get through lean times.
  You can [send your own setup to the league](CONTRIBUTING.md#arena-entries).
- Copy a link that gives somebody else the same colony.
- Let a scripted strategist steer a colony, save the recording and replay it.

The page has a glossary. [What every setting does](docs/settings.md) starts with five to try first. An AI agent in the browser can use a few
[page tools](docs/webmcp.md); few agents can today.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/nest-light.webp">
  <img src="docs/images/nest-dark.webp" alt="One nest shown twice. Left: a flat cut through the soil, with branching tunnels, ants in them and yellow seeds in the upper room. Right: the same nest in 3D, as a slab of soil in a frame.">
</picture>

One nest, flat and in 3D. The ants dug every tunnel beyond the shaft and the first room.

## What is measured and what is chosen

The rules and numbers of this model are choices, not measurements of real ants. What we measured, we measured on
the model:

- [Behaviour tests](#tests-and-checks) ask whether a colony does something, over several seeds.
- [Hungry ants slow down](docs/research/hunger.md), [war and the beetle](docs/research/fights.md) and
  [Two harvests](docs/research/two-harvests.md) each had pass lines written before the run. Each note says which
  engine it ran on and what was not tested.
- [How long a match lasts](docs/research/match-length.md) and [how long an ant lives and how fast it walks](docs/research/life-speed.md)
  were compared over thousands of runs. In the second, another choice passed our lines and we
  still kept the old values. The note says why.
- [All features of the world together](docs/research/bundle.md) did not make it hard enough to win with high numbers
  alone. That test missed its main line, so the Arena keeps its worlds.
- [Can a language model write a colony's rules in advance?](docs/research/main-run.md) Four models gave 240 answers,
  scored on worlds that were kept secret. We had written down three claims first, and none holds for all four models.
  No model's first answers were shown to come close to a simple search. The report has every reply. It is no ranking of
  models.
- The [settings guide](docs/settings.md) says what was not measured.
- Where real ants are known, the [research notes](docs/research/ants.md) give sources.

## Where to start

| You are | Start here |
|---|---|
| Curious | [Start the simulation](https://gitchrisqueen.github.io/ai-ant/simulation/) |
| A teacher or student | [Three experiments for a class](docs/classroom.md) and the [notes on real ants](docs/research/ants.md) |
| A developer | [CONTRIBUTING.md](CONTRIBUTING.md), [the specification](docs/contract.md), [the engine](core/README.md) and [the Arena](arena/README.md) |
| An AI agent | [AGENTS.md](AGENTS.md) |

## Run it yourself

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

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/images/colony-close-light.webp">
  <img src="docs/images/colony-close-dark.webp" alt="Single ants at nest A, close enough to see their legs. Some bring a yellow seed home.">
</picture>

```mermaid
flowchart TB
  core["core/ (Blood)<br>engine and brains"] --> wasm["ant.wasm<br>no imports"]
  wasm --> host["scenarios/host.mjs<br>the only loader"]
  host --> page["web/<br>page"]
  host --> arena["arena/<br>matches and ratings"]
  host --> tests["scenarios/<br>behaviour tests"]
  strategist["web/strategist/<br>scripted strategist"] --> page
```

- The engine holds the world, the ants, two scent fields for each nest and the life cycle. Each ant decides with hand-written rules or a small neural network.
- Each nest has one queen. She lays every egg, and workers never breed.
- The same seed and the same inputs give the same world.
- The [Arena](arena/README.md) runs two setups against each other over many seeds and writes a results file that anyone can replay.
- The [league](arena/league/README.md#five-tasks) also times each setup at five tasks, such as bringing 300 loads home. Each task has its own ranking, because [no setup we measured was the fastest at all of them](docs/research/thesis.md).
- The [contract](docs/contract.md) is the specification for all the parts. The [research notes](docs/research/ants.md) give the sources for the numbers.
- [The list of documents](docs/README.md) says which designs are built and which are ideas.

## Take part

Read [CONTRIBUTING.md](CONTRIBUTING.md). You can also [write an Arena setup](arena/README.md) without writing code
for the engine.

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
| dig-size | Do larger groups dig larger nests, and then stop? |
| dig-branches | Do many ants dig side tunnels, where a few do not? |
| spider-group | Can 40 ants kill a spider, where 6 seldom can? |
| full-map | Does new food still appear when walls fill the map? |
| turn-at-edges | Do ants turn at edges and walls, and never get stuck? |
| foreign-scent | Can a colony inherit whether to avoid a rival's scent? |
| nurses | Does a colony do best with some ants inside and some outside? |
| nest-walk | Can ants walk in and out of the nest without a large loss? |
| nest-room | Does a dug nest hold food in its cells, and feed more ants? |
| body-price | Does the best walking speed depend on how far the food is? |

The [home page](https://gitchrisqueen.github.io/ai-ant/) shows which tests pass, with the date, the number of Blood
tests and the size of the engine. [`baseline.json`](scenarios/baseline.json) holds the result CI expects from each
behaviour test. The saved full run in [`launch-results-v9.json`](scenarios/launch-results-v9.json) is from an older
engine, in which workers still bred.

CI builds the engine when its inputs changed, runs the tests and checks the built pages in a browser. When the
engine, the scenarios or the Arena change, and on every push to `main`, it also runs all behaviour tests and compares
them with the baseline. The required checks are
`blood` and `behaviour`. [CONTRIBUTING.md](CONTRIBUTING.md) says how pull
requests are handled.

## Limits

- It is a prototype. Blood is a pre-alpha language.
- In each nest one queen lays every egg, and workers never breed. With new nests on, new queens take over or start
  nests. Nothing here shows that colonies change over generations. A queen founding alone is not built.
- Spiders are on in the Living Colony. New nests, war and Two harvests are off until you turn them on. The nest view shows one nest at a time, and you pick which.
- In the nest view, the ants dig the tunnels, walk their food down them and put it in cells. The walk takes time and a cell holds only so much, so digging changes what the colony does. The rooms for brood and the queen are drawings made from the live counts.
- The automatic checks test the phone layout in browser emulation, not on a real phone. By hand, version 0.20.0
  passed [three checks on a real iPhone](https://github.com/gitchrisqueen/ai-ant/issues/3#issuecomment-8241265303) on
  2026-12-31. Nobody has told us about an Android phone yet.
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

## How it was made, and how to cite it

AI tools wrote most of the code, directed by a person: [who did what](docs/how-it-was-made.md). To cite the project, use
"Cite this repository" on GitHub, or [CITATION.cff](CITATION.cff).

## Licence

[MIT](LICENSE).

The engine module includes parts of the Blood library, under its MIT licence: see
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). The Blood toolchain is downloaded at build time.

## Security

See [SECURITY.md](SECURITY.md).
