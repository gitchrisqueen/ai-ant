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

This is a prototype. The Arena page and `arena/cli.mjs` do not use it yet.
