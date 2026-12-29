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
