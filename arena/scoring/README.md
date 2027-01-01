# Refit the Arena score

The formula is explained in [`docs/arena-scoring.md`](../../docs/arena-scoring.md). Its shape is fixed. Its reference values and the match length depend on the engine, so they are measured again for each season's engine file.

```bash
node arena/scoring/refit.mjs --module build/ant.wasm --jobs 2 --out build/refit
```

It needs Node 22 or later, an engine file and nothing else. A stopped run continues where it left off. Results from two engine files are never mixed, because the file name holds the engine's hash.

| Option | Default | Meaning |
|---|---|---|
| `--module` | `build/ant.wasm` | The engine file |
| `--jobs` | 2 | Worker threads |
| `--seeds` | 10 | Seeds for each of the 7 kinds of world |
| `--out` | `build/refit` | Where the results go |
| `--quick` | off | Smoke test of the script. Its result never fits a season |

It writes `season.json` (the constants), `report.md` (checks, correlations, all scores) and the raw trials. Exit code 1 means a check failed: do not start a season with that engine.

| File | Job |
|---|---|
| `refit.mjs` | The command |
| `trial.mjs` | The worlds, one trial, and the formula |
| `rules.mjs` | Checker for entry format 2, and the interpreter for its nest rules |
| `examples/` | Three entries in format 2 |

The page and `arena/cli.mjs` use `rules.mjs`. The refit and trial scripts are a prototype that neither uses.

## Strategies (entry format 2)

A strategy is a JSON file of at most 16 KiB: one body, a share of ants outside, and up to 4 rules.
[`rules.mjs`](rules.mjs) checks and runs it, [`strategy.schema.json`](strategy.schema.json) describes it, and
[`examples/`](examples) holds three. A name that is there twice in one object is refused.
The schema cannot express that or the size limit, and `rules.mjs` also refuses control
characters in `name` and `author`.

| Name | Range | If not given |
|---|---|---|
| `body.speed` | 0 to 1 | 0.6 |
| `body.scent` | 0 to 2 | 1 |
| `body.sense_distance` | 0 to 1 | 0.55 |
| `start.outside` | 0 to 1 | required |
| `nest` | 0 to 4 rules | required |

A rule has 1 or 2 conditions in `if`, a share in `do.outside`, and `for`: the seconds it stays on after its
condition ends (0 to 60, 10 if not given). The rules are read every 5 s. The first rule from the top that is true,
or still on, wins. If none is, `start.outside` is used.

| A rule may test | Value | From `ant_read_stats` |
|---|---|---|
| `hungry_larvae` | Larvae that wait for a nurse, divided by all larvae | 24 (`readWaiting`) / 3 |
| `store_per_ant` | Stored food for each adult | 5 / 1 |
| `income_per_ant` | Loads for each adult in a minute, half new and half old value | rise of 10 |
| `losses` | Adults that died before old age in the last 10 s, per 100 adults | rise of 7 minus 20, per 100 of 1 |

The rules run as `set` commands between ticks, so the engine needs no change.
