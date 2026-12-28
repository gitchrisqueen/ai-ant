---
name: arena-setup
description: Make, check, play and tune an Arena colony setup (an entry JSON). Use when asked for a new setup, a comparison of setups, or a tuned one.
---

# Arena setups

The entry format and scoring are in `arena/README.md`. Read it for field limits.

```bash
./dev wasm
cp arena/entries/default-rules.json my-colony.json        # then edit "name", "genes", "settings"
node arena/cli.mjs check my-colony.json
node arena/cli.mjs run --seeds 101,102 --ticks 1800 --out results.json my-colony.json arena/entries/fast-scouts.json   # quick look, seconds
node arena/cli.mjs run --report --out results.json my-colony.json arena/entries/*.json                                 # a ranking: 25 seeds, slow
node arena/cli.mjs verify results.json
```

Tune, starting small:

```bash
node arena/tune.mjs --brain 0 --steps 1 --train-seeds 11 --test-seeds 101,202 --ticks 600 --out tuned.json   # under a minute
node arena/tune.mjs --brain 0 --base my-colony.json --out tuned.json                                          # full defaults: long
```

With default seeds and ticks even `--steps 2` ran for more than 9 minutes on one machine.

## Reading results

- Claim one setup is better only when the 95% interval of the difference excludes 0.
- Report the held-out test result from the tuner, never the training score.
- Short matches reward colonies that stop raising brood. Use the default length for a verdict.
- Keep `results.json` and scratch entries out of commits unless they are a new baseline.
