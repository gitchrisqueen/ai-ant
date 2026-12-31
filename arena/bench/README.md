# The benchmark

Three commands for testing how well a model writes an ant colony setup:

- `worlds.mjs` makes the test worlds from a key.
- `compare.mjs` scores the setups that every model answer is compared with.
- `ask.mjs` asks the models, keeps their answers and scores them.

The question and the rules are in [the plan](../../docs/research/benchmark-plan.md). [The
pilot](../../docs/research/pilot.md) passed its line; the main run comes next.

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

## Ask a model once

`ask.mjs` asks each model for a setup, once for each answer, and keeps what comes back. It sends the text of
[`web/strategy-rules.txt`](../../web/strategy-rules.txt) as one user message. It sends no tools, no system message and
no follow-up.

The model list is a JSON file. Keep it outside the repository. Take the model ID, the address and both prices from
the service's own pages on the day of the run.

```json
[{ "name": "model-a", "id": "exact-model-id", "url": "https://service.example/v1/chat/completions",
   "keyEnv": "MODEL_A_KEY", "priceInPerMillion": 1, "priceOutPerMillion": 5 }]
```

`keyEnv` is the name of the environment variable that holds the key, never the key. Prices are dollars for each
million tokens. A service that wants `max_completion_tokens` in place of `max_tokens` needs
`"limitField": "max_completion_tokens"`.
Check each `url` and `keyEnv` before a run: the command sends that key to that address. Keep the answers folder out
of any repository.

```bash
node arena/bench/ask.mjs run --models ~/models.json --answers 10 --dir ~/pilot --max-usd 5 --dry-run
node arena/bench/ask.mjs run --models ~/models.json --answers 10 --dir ~/pilot --max-usd 5
node arena/bench/ask.mjs score --dir ~/pilot --key-file ~/bench.key --hours 4.5 --out ~/pilot-scores.json
```

The `5` is an example. There is no default for `--max-usd`. The dry run calls nothing and writes nothing.

### What it costs at most

One call costs at most this many dollars:

`((bytes of the text + 1000) x price in + output limit x price out) / 1,000,000`

The text is 4,648 bytes on 2026-12-31. A token holds at least one byte, so the input is at most 5,648 tokens. The
1,000 is room for what a service adds around a message. The output limit is `--max-output`, 8,000 if not given.
The pilot is 3 models with 10 answers each. With one call for each answer, it costs at most the sum over the 3 models of
`10 x (5,648 x price in + 8,000 x price out) / 1,000,000`. With both retries on every answer it is 3 times that.

Before each call the command adds what the folder already counts as spent to the most this call can cost. If that is
above `--max-usd`, it stops with exit code 4. A call with no token count is counted at its most. So is a call that
failed, except when the service refused the request (most HTTP 4xx codes). Then it counts 0 and the run stops.

### What is stored

One file for each answer, `<name>-001.json` and so on. It holds the reply body as it came, the model ID asked for and
the one the service reports, the date in UTC, the request settings, tokens, prices, cost, duration, the SHA-256 of the
text, and the checker's verdict and message. Each try also has a `.sent.json` file, written before the call, and an
`.end.json` file. No file is written over. If a reply holds the key, `[key removed]` takes its place and `keyRemoved`
is true.

The setup is the whole text of `choices[0].message.content`, without the white space at both ends. Nothing is cut out
of it. A reply with a code fence or one word around the JSON object is refused. It scores 0, is kept and is never
repaired. `fenced` marks a reply that began with a code fence.

A retry happens only when no answer came back: a network error, a timeout, an empty body, or HTTP 408, 429 or 5xx.
There are at most 2 for each answer, counted over all runs.

`score` plays each accepted setup on the 12 seeds of each of the 4 worlds, as `compare.mjs` does, with the same
`--key`, `--key-file`, `--shard` and `--hours`. It prints the best answer, the worst, and their gap in percent of the
best. It prints this twice: with the refused replies as 0, and without them. Without a key it uses the practice seeds,
and the result is marked as practice.

### What could go wrong

- One refused reply scores 0. Then the gap with all answers is 100%, which passes the plan's 10% line by itself. So
  the gap of the accepted answers decides if the pilot goes on. The number of refused replies is reported beside it.
- An answer with no reply after 3 tries is saved as `no-answer`. It is left out of the gap and is not asked for again.
- A low output limit can cut a reply short, or leave it empty when a model thinks for long. It scores 0. See
  `finishReason`.
- The services reported may differ from what was asked, for example a dated version of a short name. The file says
  `modelMismatch`, and the answer is still counted.
- A service can bill more than the limit says, for example for thinking tokens. The command stops when the reported
  tokens are above the limit, but that call is already paid. Set a spending limit at the service too.
- The command sends no tools. It can't stop a service that searches the web on its own side. Choose models without that.
- A run that was killed can leave a `lock` file in the folder. Delete it only if no run uses the folder.
- A folder takes one text and one output limit. A new one needs a new `--dir`, and `--max-usd` does not see the old one.

### What a model may already know

This repository is public. A model may have learned from it during training: the formulas, the worlds, and also the
best rule lists that the search found and the answers of other models. Such a model is not blind. Hidden seeds change
where the food lies, not which setup is strong, so they help only in part.

[The plan](../../docs/research/benchmark-plan.md) says that the report names which models had web access, and that one
repeat uses changed constants. It does not say which constants, by how much, or how the result is judged. It does not
mention the saved setups in the repository, and it has no test of whether a model has seen them. The runner does
nothing about this.

## Practice numbers

Without `--key` or `--key-file`, the public practice key is used. Practice numbers are not a benchmark result.

| Setup | Score | Place |
|---|---|---|
| Everything at maximum | 292.5 | -1.047 |
| Random, the middle of 50 | 706.2 | 0 |
| Default colony | 994.3 | 0.729 |
| Best fixed setup of the search | 1052.9 | 0.878 |
| Best rule list of the search | 1101.3 | 1 |

The full result is in [`benchmark-practice.json`](../../docs/research/benchmark-practice.json): 2,592 matches. It was
made again on engine `39acf501…` on 2026-12-31 (UTC). Only the engine's SHA-256 in the file changed, no score. The
command prints the processor time at the end. To make the file again: `node arena/bench/compare.mjs --out check.json`, then `cmp` the two files.

## Limits

- Hidden seeds do not help against a model that has read the formulas in this repository.
- Say for every model answer whether the model had web access.
- The searched setups come from a limited search. They are not the best possible ones.
