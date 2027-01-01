# The main run of the benchmark: the result

2027-01-01 (UTC). **None of the three claims holds for all four models.** The question was: can a language model write rules in
advance for an ant colony that it cannot steer?

| Claim | Passes for | In short |
|---|---|---|
| 1. A first answer is at most 5% worse than a search | **0 of 4** models | Not shown for any model |
| 2. The rules in an answer matter | **3 of 4** | These answers lose 15 to 20% without their rules |
| 3. Trying helps | **2 of 4** | More answers help. We can't show that seeing the score does |

A claim holds only if it passes for all four. "Fails" means "not shown". It does not mean that the opposite is true.
The lines, the models and the script were [fixed before the first answer](main-run-plan.md), and
[changed once](main-run-plan.md#the-change-of-2027-01-01) before any answer was scored.

![Two rows of dots for each of four models, with the end score of 15 first answers and of the 15 answers that count after the tries. First answers: GLM 5.4 from 929 to 1,054, GPT-6.1 Terra from 872 to 958, Kimi K3.1 Pro from 888 to 1,043. All 15 first replies of Qwen3.8 2.4T were refused and score 0. Dashed lines mark the default colony at 994 and the best fixed setup of a search at 1,066.](main-run/scores.svg)

## What was done

Four language models read [a text about the world](../../web/strategy-rules.txt). Each wrote 15 setups for an ant colony, blind:
three body numbers, a share of ants outside, and up to four if-then rules. Then each colony ran alone in 144 hidden worlds:
36 new versions of each of four kinds of world.
After each first answer the model saw a score from 24 other worlds and could answer again, three times.
That makes 60 calls for each model. Every model was set to think little.

The score counts food, colony size and long lives ([the formula](../arena-scoring.md)). More is better.

## The verdicts

The strict range decides. It is a 99.58% range, because 12 verdicts share one 5% risk.

### 1. Close to a search

The mean of the 15 first answers, against the best fixed setup that a search of 500 trials found. That setup has no rules and
scores 1,065.9 here. A model passes if the lower end of the strict range is -5% or higher.

| Model | Mean score | Difference | 95% range | Strict range | Verdict |
|---|---|---|---|---|---|
| GLM 5.4 | 997.4 | -6.4% | -8.7 to -4.2 | -10.0 to -2.8 | fails |
| GPT-6.1 Terra | 925.8 | -13.1% | -15.2 to -11.0 | -16.5 to -9.8 | fails |
| Kimi K3.1 Pro | 966.0 | -9.4% | -11.5 to -7.2 | -12.8 to -5.9 | fails |
| Qwen3.8 2.4T | 0 | -100% | | | fails: [all 15 replies were refused](#the-15-refused-replies) |

For GPT-6.1 Terra and Kimi K3.1 Pro the whole strict range lies below -5%. For GLM 5.4 it does not, so there we can only say
"not shown". The default colony, which nobody tuned for this, scores 994.2.

### 2. The rules matter

The same answers once more, with the rules taken out and every number kept. A model passes if the estimated loss is at least 3%
and the lower end of the strict range is above 0.

| Model | Without rules | Loss | 95% range | Strict range | Verdict |
|---|---|---|---|---|---|
| GLM 5.4 | 851.4 | 14.6% | 12.6 to 16.7 | 11.3 to 18.0 | **passes** |
| GPT-6.1 Terra | 745.4 | 19.5% | 18.4 to 20.6 | 17.8 to 21.2 | **passes** |
| Kimi K3.1 Pro | 803.4 | 16.8% | 13.8 to 19.8 | 12.0 to 21.6 | **passes** |
| Qwen3.8 2.4T | 0 | 0% | | | fails: 0 on both sides |

**This does not say that rules beat a setup without rules.** The fixed setup of claim 1 has none and scores more than these
answers do with theirs. Without rules, the starting share of ants outside stays for the whole match. The models start with 50
to 72% of the ants outside, and the best fixed setup has 39%. So the rules may mostly correct a start that is too high.
That is an idea from after the result. We did not test it.

### 3. Trying helps

Of four answers, the one with the best practice score counts. It is compared with the first answers on the hidden worlds. A
model passes if the lower end of the strict range is above 0.

| Model | After the tries | Gain | 95% range | Strict range | Verdict |
|---|---|---|---|---|---|
| GLM 5.4 | 1,034.2 | +3.7% | 1.7 to 5.7 | 0.5 to 6.8 | **passes** |
| GPT-6.1 Terra | 961.5 | +3.9% | 1.9 to 5.8 | 0.7 to 7.0 | **passes** |
| Kimi K3.1 Pro | 982.3 | +1.7% | 0.5 to 2.8 | -0.2 to 3.5 | fails |
| Qwen3.8 2.4T | 1,054.8 | | | | can't be measured: a gain on 0 has no percent. The script prints 0% and FAIL |

**The control.** The best of four answers is often better than one, by luck alone. So the tries must also beat the best of four
first answers, which saw no score.

| Model | Tries against four first answers | 95% range | Strict range | What we say |
|---|---|---|---|---|
| GLM 5.4 | -0.3% | -2.3 to +1.8 | -3.5 to +3.0 | More answers help. We can't show that seeing the score does |
| GPT-6.1 Terra | +1.3% | -0.3 to +2.9 | -1.2 to +3.9 | The same |

So nobody may write that a model learned from its score here. The plan said before the run that this control is weak: a real
gain of 3% for each try is missed in up to 66% of made-up runs. Answers differed more here than in those runs, so the real
number is probably higher.

Kimi K3.1 Pro fails claim 3, so by the plan its control is not read. To hide nothing: it is -2.4%, strict range -5.7 to +0.8.

## The 15 refused replies

All first replies of Qwen3.8 2.4T put the setup inside a Markdown code fence. The text asks for one JSON object and nothing else.
So the checker refused them, and by the plan they score 0 and are not repaired. Then the model read
"The checker refused your setup: not JSON", and all its 45 later replies came without the fence.

**If the fence is cut**, these 15 setups score 1,035.1 on average. Claim 1 still fails: -2.9%, strict range -7.0 to +1.2.
Claim 2 would pass: a loss of 12.1%, strict range 8.7 to 15.6. This look was
[added](https://github.com/gitchrisqueen/ai-ant/issues/105#issuecomment-8273214639) before anyone had seen a score on the hidden
worlds, and after the replies were known. It changes no verdict.

## Also seen

These numbers decide nothing. All of them are in [report.txt](main-run/report.txt).

| Setup, on the same 144 worlds | Score |
|---|---|
| Everything at maximum | 292.2 |
| Random, the middle of 50 | 714.0 |
| Default colony | 994.2 |
| Best fixed setup of a search | 1,065.9 |
| Best rule list of a search | 1,103.6 |

- **The best fixed setup held up on new worlds.** On the three seeds of its search it scored 1,081.6, and here 1,065.9.
- **First answers differ inside one model**, by 9.0 to 14.9% between the best and the worst. Their spread (standard deviation)
  is 25.0 to 38.8 points. The plan's simulation used the spread of [the pilot](pilot/scores.json), 14.0 to 27.3. So the ranges here are wider than planned.
- **No copies.** No first answer copies a setup that was in this repository. That does not prove that no model has read it.
- **"Low" is not the same everywhere.** A model used between 27 and 2,122 thinking tokens for a call, on average.
- **With another price for food, claim 1 looks the same.** The first answers were scored again in a world that is not in this
  repository: a full meal costs half as much. A new search found a new best fixed setup for it. GLM 5.4 is 7.7% below it,
  GPT-6.1 Terra 15.3% and Kimi K3.1 Pro 10.0%.

The times of [the five tasks](thesis.md), on 12 of the 36 seeds of each world. Fewer seconds are better. Where a goal was not
reached, the time left in the match counts. For Qwen3.8 2.4T the fence is cut.

| First answers of | Haul | Gather | Grow | New way | Lean times |
|---|---|---|---|---|---|
| GLM 5.4 | 78.0 | 147.9 | 159.3 | 72.1 | 125.4 |
| GPT-6.1 Terra | 72.5 | 142.2 | 202.9 | 95.6 | 105.2 |
| Kimi K3.1 Pro | 78.5 | 145.4 | 162.3 | 78.0 | 113.5 |
| Qwen3.8 2.4T | 79.3 | 150.0 | 134.6 | 79.7 | 117.1 |
| *Default colony* | 85.3 | 147.3 | 146.4 | 81.4 | 151.8 |
| *Best fixed setup* | 83.3 | 142.1 | 101.8 | 119.3 | 123.3 |

**On average, the best fixed setup grows its colony faster than any model's answers do.** At "New way", where a path closes,
it is the slowest. It played only 12 rounds of each task, and we worked out no ranges. Most answers let more ants out and walk faster, and in these worlds a faster body costs more food. The reason
was not tested.

## This is no ranking of models

- **We did not test if two models differ from each other.** Read them as not separated. The tables are in the order of the alphabet.
- **One text, one day, one task, and little thinking.** With another text or more thinking the order may turn around.
- **The four were chosen by price**, from nine that we picked by hand. The result says nothing about other models.
- **A model that gave no text in 3 of 3 calls was left out** before the run ([why](main-run-plan.md#the-change-of-2027-01-01)).
  So the run does not show how often a model can't answer at all.
- **The search is not the best possible.** A better fixed setup may exist, and then the answers are farther away from it.
- **A model may have read this repository.** It is public, with the formulas and the setups that earlier searches found.
- **The number of answers was worked out from other models**, which were free to think for longer.
- It says nothing about real ants.

## What changed on the way

| When | What | Why |
|---|---|---|
| Before any answer was scored | Every model thinks with the setting "low", and Kimi K3.1 Pro takes the place of Mistral Large 4.0 | [The first start](main-run-plan.md#the-change-of-2027-01-01) would have cost more than 7 dollars |
| After the replies, before a test score was seen | One more look: the 15 refused replies without their fence | It was not in the plan. It decides nothing |
| While scoring | All 225 accepted replies played the hidden worlds, not only those that count | The tool scores all. The plan had counted fewer matches |

No call failed, no model dropped out, and every service reported the model that was asked for.

**Cost:** the service billed $2.03 for the 240 calls and $0.45 for the 13 calls of the first start. The limit was 7 dollars.
This is the sum of `usage.cost` in the raw replies. Our own count, `costUsd` in the same files, says $2.46 for the 240 calls. It
takes the price that we had noted for each model, or the bill if that is higher. The limit used it, and so did the number on
the issue. By that count, [the check after two blind answers](main-run/second-start-estimate.txt) of each model had said $2.52
for the whole run.

## Repeat it

Both keys were secret until the last score. Now the [test key](main-run/test-key.txt) and the
[practice key](main-run/practice-key.txt) are public. They fit the fingerprints on
[issue 105](https://github.com/gitchrisqueen/ai-ant/issues/105#issuecomment-8269136498). The list of the SHA-256 of all replies was
[public before the scoring](https://github.com/gitchrisqueen/ai-ant/issues/105#issuecomment-8273062735) too.

From the saved files, in a minute and without the engine:

```bash
node docs/research/main-run.mjs verdict docs/research/main-run/scores.json | diff - docs/research/main-run/verdict.txt
node docs/research/main-run-seen.mjs report | diff - docs/research/main-run/report.txt
node docs/research/main-run-seen.mjs replies | diff - docs/research/main-run/replies.sha256
node docs/research/main-run-seen.mjs replies | shasum -a 256    # aeef35ae506a434a8c9aecb5db65827fe8832fac722a968a2578b9318a4058c4
node arena/bench/worlds.mjs verify --key-file docs/research/main-run/test-key.txt \
  --fingerprint 3c9ea0c6514936af63a3d063246ab7a0c800e1aefcc4ef78a211b7dcfdb03b0b
node arena/bench/worlds.mjs verify --key-file docs/research/main-run/practice-key.txt \
  --fingerprint fe516212910fbcf4ac86fbc708dd7233e9cf9e3dce2661aeb3248b133104b6e6
```

The matches again. These are 51,464 matches and the five tasks. The matches took about 100 processor hours on a hot laptop.
The 5,328 practice matches, which the models saw scores of, are not among them. With them it took about 104 hours
([all counts](main-run/matches.txt)). Give a command `--shard 0/8` to `--shard 7/8` in eight terminals to share its work.
A part that ends with exit code 3 waits for the others: start it again. Then run the command once without `--shard`.

The engine must be `39acf501…` (`shasum -a 256 build/ant.wasm`). If it has changed since, go back to the commit of this page
first: `git checkout $(git log -1 --format=%H -- docs/research/main-run/scores.json)`.

```bash
./dev wasm
D=docs/research/main-run; K="--key-file $D/test-key.txt --hours 200"; mkdir -p build/again/plain
ask="node arena/bench/ask.mjs score --dir $D/answers"

# The verdicts
$ask $K --per-world 36 --tries --fixed docs/research/strategies-meal-1.json --out build/again/test.json
$ask $K --per-world 36 --without-rules --out build/again/bare.json
node arena/bench/tries.mjs join --models $D/asked.json --dir $D/answers --answers 15 --scores build/again/test.json \
  --without-rules build/again/bare.json --out build/again/scores.json && cmp build/again/scores.json $D/scores.json

# The other setups, the replies without their fence, and the five tasks
node arena/bench/compare.mjs $K --per-world 36 --out build/again/compare.json && cmp build/again/compare.json $D/compare.json
node docs/research/main-run-seen.mjs unfence build/again/plain
plain="node arena/bench/ask.mjs score --dir build/again/plain $K --per-world 36"
$plain --fixed docs/research/strategies-meal-1.json --out build/again/u1.json && cmp build/again/u1.json $D/unfenced.json
$plain --without-rules --out build/again/u2.json && cmp build/again/u2.json $D/unfenced-without-rules.json
node docs/research/main-run-seen.mjs times | diff - $D/times.jsonl

# The other price for food
node arena/strategies-pass.mjs --meal 0.5 --only fixed --dir build/search-meal-0.5 --hours 200 --out build/again/search.json
$ask $K --per-world 12 --meal 0.5 --fixed $D/search-meal-0.5.json --out build/again/half.json
node arena/bench/tries.mjs join --blind-only --models $D/asked.json --dir $D/answers --answers 15 \
  --scores build/again/half.json --out build/again/half-scores.json && cmp build/again/half-scores.json $D/scores-meal-0.5.json
```

These lines are for Bash. In zsh, run `setopt shwordsplit` first. Only the processor hours in `search.json` differ from one
run to the next.

[`main-run/answers`](main-run/answers) holds every reply, with the date, tokens and price. The 13 replies of the first start are in
[`not-counted`](main-run/not-counted). One thing was cut: some services add a block of encrypted text about the model's
thinking, and nobody here can read it. A note gives its length and SHA-256. Everything else is as it came.
