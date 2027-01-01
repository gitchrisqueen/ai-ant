Status on 2027-01-01: the benchmark went on to [its main run](main-run.md), which is done.

# The benchmark pilot: do answers differ enough?

2026-12-31 (UTC). **Yes. The best and the worst of 30 answers differ by 16.5%. The line was 10%.** So the benchmark goes on
to [its main run](https://github.com/gitchrisqueen/ai-ant/issues/105).

Three language models read [a text about the world](../../web/strategy-rules.txt). Each wrote ten setups for an ant colony:
three body numbers, a share of ants outside, and up to four if-then rules. Then each colony ran alone. No model saw a
result, and none could steer.

![Thirty dots, ten for each model. Claude Opus 5.5 lies from 973 to 1,048, Claude Sonnet 5.6 from 1,048 to 1,094 and GPT-6.1 Sol from 913 to 962. Dashed lines mark the default colony at 994 and the best fixed setup of a search at 1,069.](pilot/scores.svg)

| Model | Answers | Mean score | Lowest | Highest | Gap |
|---|---|---|---|---|---|
| Claude Opus 5.5 | 10 | 1,004.5 | 972.6 | 1,047.8 | 7.2% |
| Claude Sonnet 5.6 | 10 | 1,068.9 | 1,047.6 | 1,093.8 | 4.2% |
| GPT-6.1 Sol | 10 | 933.0 | 913.3 | 961.9 | 5.1% |
| **All** | 30 | | 913.3 | 1,093.8 | **16.5%** |

The score counts food, colony size and long lives ([the formula](../arena-scoring.md)). The entry checker accepted all 30
answers.

## Beside setups that no model wrote

| Setup | Score |
|---|---|
| Everything at maximum | 289.4 |
| Random, the middle of 50 | 708.6 |
| Default colony | 994.0 |
| Best fixed setup of a search | 1,069.1 |
| Best rule list of a search | 1,103.2 |

These played on the same 48 worlds, after the answers were scored. They were not part of the rule. The
[search](strategies.md) had 500 trials for each kind of setup, on other seeds. All 30 answers score more than the middle random setup.
Whether a blind answer comes close to the search is claim 1 of [the plan](benchmark-plan.md). The main run tests it, with
new worlds and new answers.

## Is the gap luck?

Hardly. The highest and the lowest of 30 are always a bit lucky and unlucky. So best and worst were picked on half of the
worlds, and their gap was measured on the other half, 2,000 times. It is 15.8% on average and never below 10.4%. This
check was added after the result.

**But the gap is between the models, not inside them.** No model's own ten answers differ by 10%. With one model alone,
the pilot would have stopped. The rule did not ask for this, so it changes nothing here. The main run has to say it.

## What the answers have in common

This was looked at after the scores, so it is an idea and not a result.

| Body number | Claude Opus 5.5 | Claude Sonnet 5.6 | GPT-6.1 Sol |
|---|---|---|---|
| Speed | 0.4 to 0.6 | 0.38 to 0.45 | 0.65 to 0.75 |
| Scent | 0.8 to 1.2 | 0.75 to 1.1 | 0.55 to 0.7 |
| Sense distance | 0.6 to 0.8 | 0.4 to 0.45 | 0.65 to 0.9 |
| Seconds until 210 ants are alive | 149.4 | 127.7 | 198.8 |

In these worlds ants pay for their body with food. The setups with the faster, farther-sensing ants needed longer to grow.
At the four other tasks of [the Arena](thesis.md) the three models are much closer: their means are at most 7 seconds
apart. All the times are in [report.txt](pilot/report.txt). They decided nothing here.

## This is no ranking of models

- **One text, one day, one task.** Another text could turn the order around.
- **The text was tried on Claude models before**, and on no others ([test 4](strategies.md#test-4-can-an-assistant-write-one-from-the-rules-text)).
  It may suit them better. This project is also [built with Claude](../how-it-was-made.md).
- **Two of the three models are from one maker.**
- **The settings of the service were left alone.** How long each model thinks was not set.
- **A model may have read this repository.** It is public, with the formulas and the setups that earlier searches found.
- It says nothing about real ants.

## What was changed on the way

The rule, the text, the engine, the hidden worlds and the spending limit were
[announced](https://github.com/gitchrisqueen/ai-ant/issues/104) before the first answer. They stayed. The models did not:

| Model | What happened |
|---|---|
| `openai/gpt-6.2-sol`, `google/gemini-4-hydrogen` | Never answered. This account only allows services that keep no copy of the text, and none offered them |
| `x-ai/grok-4.7` | Out after one answer: it used 19,705 tokens, and the limit was 16,000. Its answer [scores 878.4](pilot/not-counted-scores.json). It is [kept](pilot/not-counted), and does not count |
| `openai/gpt-6.1-sol`, `anthropic/claude-opus-5.5` | Took the free places |

One call to Claude Sonnet 5.6 was cut off when the pilot was paused. No reply was saved, so the question was asked again.
Each new model was named on the issue before it was asked, and before anything was scored. With Grok's answer the gap would
be larger (19.7%), so leaving it out did not help the pilot to pass.

The 30 answers cost $0.43, and Grok's one answer $0.12, by `usage.cost` in the replies. The limit was $8.

## Repeat it

The 48 worlds were secret until the scores were done. Now [their key](pilot/world-key.txt) is public. It fits the
fingerprint on the issue.

```bash
node docs/research/pilot.mjs report | diff - docs/research/pilot/report.txt     # the tables, from the saved files
node arena/bench/worlds.mjs verify --key "$(cat docs/research/pilot/world-key.txt)" --fingerprint 17aff463e7796d04035a052a391da27f423a82a60571610cdeed1a719a9a7d25
./dev wasm
node arena/bench/ask.mjs score --dir docs/research/pilot/answers --key-file docs/research/pilot/world-key.txt --hours 6 --out build/pilot-scores.json   # about 3 processor hours
diff build/pilot-scores.json docs/research/pilot/scores.json
node arena/bench/compare.mjs --key-file docs/research/pilot/world-key.txt --hours 8 --out build/pilot-compare.json   # about 5 processor hours
diff build/pilot-compare.json docs/research/pilot/compare.json
node docs/research/pilot.mjs times > build/pilot-times.json                      # plays the five tasks again
diff build/pilot-times.json docs/research/pilot/times.json
```

[`pilot/answers`](pilot/answers) holds every reply, with the date, tokens and price. One thing was cut: each service adds a
block of encrypted text about the model's thinking, and nobody here can read it. A note gives its length and SHA-256.
Everything else in a reply is as it came.
