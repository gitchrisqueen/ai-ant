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

`inherit-selection` was removed: it never passed, and one queen replaces that rule. Key 9 = 0 and 1 (workers
breed) still work in the engine, but no scenario now checks that they give different results.

## resting-ants

Resting ants replace lost foragers. It tests engine key 18, job switching, from [`docs/jobs.md`](../docs/jobs.md)
(section 5). Each clause must hold in at least 8 of 10 seeds unless it says every seed.

| Clause | Passes when |
|---|---|
| `engineTakesKey` | Every seed: `ant_set` accepts key 18 before the first step |
| `layingOff` | Every seed: no ant is born in a recovery run |
| `recoversOnlyWithKey` | 1,000 ants, half of the outside ants removed after 60 s: the outside count is back to 70% of the old number within 20 s with key 18 on, and not with it off |
| `outsideOlder` | Page defaults, 10 minutes, second half: outside ants are older than resting ants by at least 0.08 of a life span, key 18 on |
| `noAgeGapWithoutKey` | The same difference is under 0.04 with key 18 off |
| `noHarm` | Page defaults, 10 minutes: food delivered with key 18 on is at least 90% of off |

Laying has no key. The recovery runs hold it at zero with an ant limit of 1,000, the number of ants: there is no free
place for an egg until an ant is gone, and an egg laid after the removal takes 40 s to hatch, longer than the 20 s window.
The same removals with a limit of 5,000 are run and counted in the summary, not judged.

Page defaults are two colonies of 100 ants, rules brain and network brain, in one world.

With key 18 off, the colony setting for the share outside (key 5, 0.35) fills the gap itself: by its own arithmetic
it puts about 82% of the old number outside again. So `recoversOnlyWithKey` is expected to fail for as long as that
setting works this way.

