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
| `valleys.mjs` | The Valleys experiment: choosing whole colonies, with a random-parent control |
| `valleys.test.mjs` | Repeatability and control tests for `valleys.mjs` |
| `bench.mjs` | Tick time at several colony sizes |
| `fit/fit_founder.py` | Recreates the starting network weights in `core/brain.blood` |

From the repository root, after `./dev wasm`:

```bash
node scenarios/run.mjs --no-bench                 # all tests, 10 seeds (minutes)
node scenarios/run.mjs --only trail --no-bench    # one test
node scenarios/run.mjs --quick                    # smoke run, 3 seeds and a small world
node scenarios/valleys.mjs --jobs 3               # Valleys, 20 lines, writes valleys-results.json
```

Results go to `build/scenarios.json` and `build/bench.json`. The command exits 1 if a test fails.
The page, the Arena and CI depend on `host.mjs`.

## Valleys (`valleys.mjs`)

Ten small colonies live one season. The three with the most stored food found the next ten. The control uses the
same worlds, seeds and breeding draws, with the three parents drawn by lot. Each colony gets the same food to raise
its first ants, so faster ants mean fewer ants. The settings come from [`docs/design.md`](../docs/design.md); the
rest are listed as `CHOICES` in [`valleys.mjs`](valleys.mjs). The pass rule is `PASS_RULE` there: in both near and
far worlds, the speed gene differs from the control in the same direction in at least 16 of 20 lines. "Adapted to
this place" also needs each line to do best at home, in at least 16 of 20 lines in each world.

**No result is published yet.** It has to be run again on the engine where a queen lays every egg. An earlier run,
on the engine where workers breed, **failed** the "each line does best at home" check.

Even a pass would not be natural selection: we pick the winners, as a breeder does.
