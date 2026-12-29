# scenarios

The behaviour tests, the speed benchmark, and the one WebAssembly loader.

| File | What it holds |
|---|---|
| `host.mjs` | `loadEngine(bytes)`. The only code that touches WebAssembly memory |
| `scenarios.mjs` | The behaviour tests and their pass rules |
| `lib.mjs` | Shared measurements and world setup |
| `run.mjs` | Runs the tests and the benchmark |
| `launch-results-v9.json` | The full run behind the root README's table: rules version 9, 10 seeds |
| `launch-bench.json` | The step-time run the home page quotes |
| `bench.mjs` | Tick time at several colony sizes |
| `fit/fit_founder.py` | Recreates the starting network weights in `core/brain.blood` |

From the repository root, after `./dev wasm`:

```bash
node scenarios/run.mjs --no-bench                 # all tests, 10 seeds (minutes)
node scenarios/run.mjs --only trail --no-bench    # one test
node scenarios/run.mjs --quick                    # smoke run, 3 seeds and a small world
```

Results go to `build/scenarios.json` and `build/bench.json`. The command exits 1 if a test fails.
The page, the Arena and CI depend on `host.mjs`.

## `queen`: one queen, workers never breed

The test sets key 9 = 2 itself, before the first step. One colony per world, both brains (rules and network),
10 seeds, 10,800 ticks, default settings unless said. A smoke run uses 2,700 ticks. Each brain must pass all five:

- **Workers come from the queen.** With key 3 = 0, every gene of every sampled worker is exactly (A + M) / 2 or
  (B + M) / 2 in 32-bit floats, for all 72 genes. Living ants are sampled every 600 ticks. Every seed must
  sample at least 20 different ants born after the start, and at least one of them has genes from both.
- **Workers never breed.** The highest generation is 0 at every sample, with key 3 = 0 and at its default. The
  queen's daughters are generation 0; a worker's young would be 1.
- **The queen never changes.** Her 216 numbers are the same at every sample as at the start, in every seed,
  with key 3 = 0 and at its default.
- **Genes stay still.** At the default key 3, take each gene's average over the living ants at the end minus
  the start. The mean of that over the 10 seeds is at most 0.005 either way, for each of the 72 genes. A seed
  with no living ant fails this.
- **The colony lives.** At the default key 3, at least 50 ants are alive at the end in at least 90% of seeds.

`inherit-selection` was removed: it never passed, and one queen replaces that rule. The engine no longer has the
rule in which workers bred.

## spider-group

One colony of rules ants, `maxAnts` equal to the start count, key 5 = 1, and one spider released with input 6
40 units from the nest. The run lasts until the spider is gone, at most 2,700 ticks. A spider counts as killed
if a food heap of more than 20 lies where it last stood.

- 40 ants kill it in at least 9 of 10 seeds, and 6 ants in at most 1.
- With key 13 = 0 (ants may not fight), 40 ants kill it in none.
- Only ants that can sense the spider fight it. After every tick, every ant whose mood byte
  (`ant_read_moods`) is coming or biting must be within 24 units of a spider (`ant_read_creatures`), and every
  40-ant run must have such an ant. This rests on the moods the engine reports.

An engine without a spider refuses input 6, and every clause fails.
