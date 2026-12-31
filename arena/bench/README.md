# Benchmark baselines

Two commands for testing how well a model writes an ant colony setup. One makes the test worlds from a key.
One scores the setups that every model answer is compared with. A model answer is not scored here yet.

## The idea

- The test uses 48 worlds: 12 of each of the four Arena worlds. A secret key decides their seeds.
- Before the test, publish the key's fingerprint. After it, publish the key. Then anyone can check both.
- A key is 32 random bytes as 64 hex characters. Its fingerprint is the SHA-256 of the 32 bytes, not of the text.

## Commands, in the order you use them

Run from the repository root. Build the engine first with `./dev wasm`.

```bash
node arena/bench/worlds.mjs new-key --out ~/bench.key          # prints the fingerprint; publish it
node arena/bench/compare.mjs --key-file ~/bench.key            # takes CPU hours
node arena/bench/worlds.mjs seeds --key-file ~/bench.key       # the 48 seeds
```

A stopped run goes on where it was: run the same command again. Use a new `--dir` for each key.
`--shard 0/2` and `--shard 1/2` share the work of one `--dir`. `--hours` limits the CPU time (4.5 if not given).
Exit codes: 1, the engine is not the one the searched setups are for; 2, an error; 3, the other shard is not done yet,
so run the same command again when it is; 4, the CPU limit is used up. After 4, run it again with a larger `--hours`:
the limit counts all the CPU time already saved in `--dir`.
The result file and the `--dir` folder name the seeds. Keep both private until the key is published. Until then use
`--key-file`, not `--key`: a key typed on the command line stays in the shell's history.

## Check a published key

```bash
node arena/bench/worlds.mjs verify --key <hex> --fingerprint <sha256>
node arena/bench/compare.mjs --key <hex> --dir build/check --out check.json
```

`verify` says if the key fits. The second file should equal the published result, byte for byte.
It needs the same engine; the result names the engine's SHA-256.

## What the result says

Each setup has a score per world and seed, an average and a place. Place 0 is the middle one of 50 random fixed
setups. Place 1 is the better of the two searched setups. A place can be below 0 or above 1.
The score is the one of [`strategies-pass.mjs`](../strategies-pass.mjs). The two searched setups come from
[`strategies-meal-1.json`](../../docs/research/strategies-meal-1.json); no new search is run.

## Practice numbers

Without `--key` or `--key-file`, the public practice key is used. Practice numbers are not a benchmark result.

| Setup | Score | Place |
|---|---|---|
| Everything at maximum | 292.5 | -1.047 |
| Random, the middle of 50 | 706.2 | 0 |
| Default colony | 994.3 | 0.729 |
| Best fixed setup of the search | 1052.9 | 0.878 |
| Best rule list of the search | 1101.3 | 1 |

The full result is in [`benchmark-practice.json`](../../docs/research/benchmark-practice.json): 2,592 matches, 2 to
4 CPU hours. To make it again: `node arena/bench/compare.mjs --out check.json`, then `cmp` the two files.

## Limits

- Hidden seeds do not help against a model that has read the formulas in this repository.
- Say for every model answer whether the model had web access.
- The searched setups come from a limited search. They are not the best possible ones.
