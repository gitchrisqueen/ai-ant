---
name: behaviour-tests
description: Run and read the ant behaviour scenarios. Use after an engine change, before reporting what the simulation can do, or when a scenario fails.
---

# Behaviour tests

```bash
./dev wasm                                         # always rebuild first
node scenarios/run.mjs --no-bench                  # verdict: 10 seeds, about 5 minutes
node scenarios/run.mjs --only reroute --no-bench   # one test
node scenarios/run.mjs --quick --no-bench          # smoke run, about 20 s
```

Names: `determinism`, `trail`, `reroute`, `switch`, `growth`, `shock`, `inherit-genes`, `survive`,
`queen`. (`inherit-selection` was removed: it never passed, and one queen replaces that rule.)

## Reading the result

- One line per test: `PASS` or `FAIL`, the measured numbers and the time. Exit code 1 means a failure.
- Details and per-seed values are in `build/scenarios.json`. The pass rules are in `scenarios/scenarios.mjs`.
- Without `--no-bench` it also times ticks and writes `build/bench.json`.

## Rules

- `--quick` is a smoke test, not a verdict. It uses 3 seeds and a smaller world, and it can disagree
  with the full run in both directions.
- A full run takes minutes of CPU. On a shared machine, check the load before you start one.
- Report results with the engine commit (`git log -1 --format=%h -- core`) and the seed count.
- Never loosen a pass rule or change seeds to make a test pass.
- A change in `determinism` is a bug: look for unseeded randomness or state missing from `ant_hash`.
