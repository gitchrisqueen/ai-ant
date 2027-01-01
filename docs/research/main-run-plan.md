# The main run of the benchmark: the plan

**The run is done. [The result](main-run.md).** This plan stays as it was before the scores.

Written on 2026-12-31 (UTC), before the first answer of the main run. It is the plan for
[issue 105](https://github.com/gitchrisqueen/ai-ant/issues/105). The three claims and their lines are those of
[the benchmark plan](benchmark-plan.md). They are not changed here.

If this plan changes after a score was seen, the run starts again with new keys and new answers.

**Changed on 2027-01-01 (UTC), before any answer was scored:** the thinking setting, and one of the four models.
[What happened and what changed](#the-change-of-2027-01-01).

## In short

| Point | Decision |
|---|---|
| Models | Four, from four makers, chosen by price and not by score |
| Answers | 15 blind answers of each model. Each one then gets three more tries |
| Calls | 60 for each model, 240 in all |
| Worlds | 144 hidden test worlds (36 seeds for each of the four), and 24 other hidden worlds for practice |
| Decision | Each claim for each model: 12 verdicts that share one 5% risk |
| Thinking | The setting "low" for every model |
| Cost | About 2 to 6 dollars. It stops at 7, with the stopped first start. The scoring takes about 37 processor hours |
| Script | [`main-run.mjs`](main-run.mjs), tested before the run |
| Start | The owner released the money on 2027-01-01 (UTC). The first start was stopped after eight answers |

## The change of 2027-01-01

The run started with four models and no thinking setting, so each service used its own. After two blind answers of each
model, [the check of the cost](main-run/first-start-estimate.txt) gave about 11.33 dollars for 15 answers and about 7.55
for 10. Both are above the limit of 7.

The reason is long thinking. Three of the eight replies used all 16,000 tokens and held no text. Two were the two replies
of `mistralai/mistral-large-4-0`, and one was of `qwen/qwen3.8-2.4t-a95b`. We then sent the text once more to each of five
models with the setting "low". [All 13 calls](main-run/first-start.json), and the settings that the service lists:

| Model | Output tokens, no setting | Output tokens, "low" | Does the service list "low"? |
|---|---|---|---|
| `mistralai/mistral-large-4-0` | 16,000 and 16,000, no text | 16,000, no text | no: only "high" and "none" |
| `z-ai/glm-5.4` | 8,480 and 12,365 | 332 | yes |
| `openai/gpt-6.1-terra` | 829 and 810 | 493 | yes |
| `qwen/qwen3.8-2.4t-a95b` | 15,579, and 16,000 with no text | 4,888 | yes |
| `moonshotai/kimi-k3.1-pro` | not asked | 907 | yes |

So two things change:

1. **Every model is asked with the setting "low"**, in the blind answers and in the tries.
2. **A model runs only if the service lists "low" for it.** That leaves out `mistralai/mistral-large-4-0`. The next model in
   the order takes its place. We also tried to turn its thinking off. Mistral refused that, and its message said that the
   model takes "low". But with "low" it used all 16,000 tokens, as before. The refused calls are in the same file.

**What the second change does to the result.** Under the first plan, a reply that is cut at the limit stays and scores 0.
So the empty replies of `mistralai/mistral-large-4-0` would have counted as 0. Now the model is out, and it gave no text in
3 of 3 calls. So the run covers only models that take the setting "low" and can answer with it. It says nothing about how
often a model can't answer at all. The rule itself stays: if one of the four now sends an empty reply, it scores 0.

Nothing else changes: the claims, their lines, the numbers of answers and seeds, the worlds and both keys. All answers start
again in a new folder. The 13 replies are published with the result and don't count. Their SHA-256 are in the file now, before
any score.

**What was known when this was decided:** tokens, cost, and if the checker accepted a reply. No reply had played a match.
The change has a price: the result is about these models with little thinking. With more thinking they may do better.

## The models

1. **The candidates are picked by hand.** They are nine large models of seven makers. We drew them up for the pilot, from the
   models that a service offers without keeping a copy of the text. This pick is a judgement and not a rule: that list has
   far more models.
2. One of the nine is left out, because it went past the output limit [in the pilot](pilot.md#what-was-changed-on-the-way):
   `x-ai/grok-4.7`.
3. The other eight are ordered by the price of output on 2026-12-31 (UTC). Equal prices: by the input price, then by the ID.
4. A model is left out if the service does not list the thinking setting "low" for it. That is `mistralai/mistral-large-4-0`.
   This step was [added on 2027-01-01](#the-change-of-2027-01-01).
5. The first model of each maker runs, until there are four.

From step 3 on, only makers, prices and that setting count. No score plays a part.

| Order | Model | Dollars for a million tokens, in and out | Part |
|---|---|---|---|
| 1 | `mistralai/mistral-large-4-0` | 0.70 and 2.10 | out: no setting "low" |
| 2 | `z-ai/glm-5.4` | 1.40 and 4.40 | runs |
| 3 | `openai/gpt-6.1-terra` | 1 and 5 | runs |
| 4 | `qwen/qwen3.8-2.4t-a95b` | 2 and 6 | runs |
| 5 | `moonshotai/kimi-k3.1-pro` | 0.30 and 8 | runs |
| 6 | `anthropic/claude-sonnet-5.6` | 2 and 10 | first reserve |
| 7 | `openai/gpt-6.1-sol` | 2 and 10 | reserve, only if no other OpenAI model is in |
| 8 | `anthropic/claude-opus-5.5` | 4 and 20 | reserve, only if no other Anthropic model is in |

The prices are from the service's [public list](https://openrouter.ai/api/v1/models). That list changes, so the
[prices of that day](main-run/models.json) are saved. The order stays, even if a price changes. Several services offer most
of these models, some for less and some for more than this price. The [stop line](#calls-and-cost) counts the real cost.

The first reserve was in the pilot. None of the four was, so nobody has seen a score of theirs.
The rule has a price: the result is about cheaper models. It says nothing about the dearer ones.

No Claude model is among the four. That is a second, good effect of the rule, and not its reason: the text was
[tried on Claude models before](strategies.md#test-4-can-an-assistant-write-one-from-the-rules-text), and this project is
[built with Claude](../how-it-was-made.md).

## The worlds

Two new secret keys are made with [`worlds.mjs`](../../arena/bench/worlds.mjs) `new-key`.
The pilot's world key is public now, so it is not used again.

| Key | Worlds | Who sees the scores |
|---|---|---|
| Test key | 36 seeds for each of the four worlds | Nobody, until every call of every model is done |
| Practice key | The first 6 seeds for each of the four worlds | The model, after each of its answers |

Both fingerprints go on issue 105 before the first call. So do the SHA-256 of the text and of the engine.
Until the last score, both keys are in the maintainer's password store, and in a file only while a command needs them.
If the test key gets out before, the run starts again with new keys and new answers. The API key that pays for the
calls is the pilot's. It was made for this benchmark only, has its own limit, and is deleted after the run.

No seed may be in both sets. If one is, a new practice key is made before the first call.

## How many answers and seeds

**15 blind answers for each model, on 36 test seeds for each world, with 6 practice seeds for each world.** This comes from a
[simulation](main-run/power.txt), which is a model and not a result. It makes up runs with the spread of the pilot's three
models and judges them with the real script. The table shows how often a claim passes, for the least and the most
favourable spread. All columns have 6 practice seeds. The last one is the fallback if the money is short.

| What is true in the made-up runs | 15 answers, 12 seeds | 15 answers, 24 seeds | **15 answers, 36 seeds** | 10 answers, 36 seeds |
|---|---|---|---|---|
| Claim 1: 5% worse than the search, just at the line | 0% | 0% | 0% | 0% |
| Claim 1: 2% worse | 11 to 56% | 29 to 90% | 45 to 98% | 27 to 88% |
| Claim 1: as good as the search | 51 to 100% | 90 to 100% | 98 to 100% | 87 to 100% |
| Claim 2: nothing is lost without rules | 0% | 0% | 0% | 0% |
| Claim 2: 5% is lost | 70 to 100% | 79 to 100% | 80 to 100% | 50 to 100% |
| Claim 2: 6% is lost | 84 to 100% | 94 to 100% | 96 to 100% | 76 to 100% |
| Claim 3: tries are no better than the first answer | 18 to 50% | 31 to 61% | 39 to 67% | 13 to 20% |
| Claim 3: each try is 2% better | 93 to 99% | 96 to 100% | 97 to 100% | 70 to 93% |
| Claim 3 and its control: tries are no better | 0 to 1% | 0 to 1% | 0 to 1% | 1% |
| Claim 3 and its control: each try is 3% better | 22 to 76% | 28 to 84% | 34 to 87% | 20 to 65% |
| Claim 3 and its control: each try is 4% better | 54 to 97% | 52 to 97% | 59 to 99% | 33 to 85% |

- **36 seeds, because seeds cost no money and claim 1 needs them.** With 12, a model as good as the search misses claim 1
  in up to half of the runs. With 36 it misses in at most 2%.
- **More answers would not do that.** 20 answers on 12 seeds still miss it in up to 36% of the runs, for a third more money.
- **15 answers and not 10.** Even with 36 seeds, 10 answers miss a real loss of 6% in up to 24% of the runs.
- **6 practice seeds and not 3.** For a gain of 1%, claim 3 then passes in 88 to 93% of the runs, not 80 to 87%.
  The control gains 4 points at most. Each answer waits about 67 processor seconds for its score, not 34.

Two things stay weak:

- **Claim 1 between the line and the search.** A model that is really 2% worse is inside the line. It still fails in up to
  55% of the runs. So a fail of claim 1 does not show that a model is more than 5% worse.
- **The control.** If each try is 3% better, it can miss that in 66% of the runs. The answers of one model differ too much,
  and more seeds do not change that. So "not shown" is weak evidence there.

The row "tries are no better" shows why the control is needed. Claim 3 alone then passes by luck in up to 67% of the runs.

The simulated runs use normal numbers. A refused reply, which scores 0, is not simulated, and it would widen the ranges.
**The spread with the setting "low" is not known.** The pilot's models used the setting of their service, and so the
simulation did too. With little thinking, answers may differ more or less, and tries may help more or less. Then the
numbers of this table change, for claim 3 most of all, and so does the gap between 15 and 10 answers. We don't measure it
first, because this plan is fixed before any score is seen. The report shows the spread that was found.
The spread without rules comes from five answers of each model on 8 worlds, played for this plan
([data](main-run/pilot-extra.json)). It is a rough number. The simulation makes each try a new, independent answer.

```bash
node docs/research/main-run-power.mjs play      # 216 matches, 10 processor minutes. Needs ./dev wasm
node docs/research/main-run-power.mjs simulate  # about 10 processor minutes. --shard 0/3, 1/3 and 2/3 share the work
node docs/research/main-run-power.mjs table     # prints power.txt from these parts, and simulates those that are missing
```

`play` stops if the engine is not the pilot's. The parts are kept in `build/main-run-power`. Delete that folder after a change
to the script or to its data.

## Claim 1: close to a search

- **Compared with:** the best fixed setup of a search. It is `search.fixed.winner.file` in
  [`strategies-meal-1.json`](strategies-meal-1.json): speed 0.47, scent 0.43, sense distance 0.31, share outside 0.39, no
  rules. The scores come from [`compare.mjs`](../../arena/bench/compare.mjs), where it is called `best-fixed`.
- **How it was found:** [500 trials](strategies.md) on seeds 72001 to 72003. The keys never give these seeds: `worlds.mjs`
  skips them.
- **What it is not:** the best setup there is. It won on 3 seeds, so part of its lead there was luck. On the test worlds a
  better fixed setup may exist. A pass means "at most 5% worse than this reference", and nothing more.
- **Number:** the model's mean score over all blind answers and 144 worlds, against the setup's mean on the same worlds.
- **It passes** if the lower end of the strict range is -5% or higher.

## Claim 2: the rules matter

- Each blind answer plays the same 144 worlds again with `"nest": []`. Its body and its starting share stay.
- **Number:** the mean loss in percent of the mean score with rules. Each answer is compared with itself.
- **It passes** if the loss is at least 3% and the lower end of the strict range is above 0.
- **An answer without rules** stays in. It loses exactly 0. A model that writes no rules can't show that they matter.
- **A refused reply** also stays in, with 0 on both sides.

## Claim 3: trying helps

Each blind answer starts a chain in the same conversation. After each answer the model gets this message:

```text
Your setup played 24 practice rounds, six in each world. A default colony gets about 1,000. More is better.
Meadow: 1012. Far side: 980. Two routes: 950. Feast and famine: 1044. Average: 996.
You may answer again. Of all your answers, the one with the best average counts.
Reply with one JSON object and nothing else.
```

The numbers are only an example. After a refused reply, the first two lines are
`The checker refused your setup: <its message>. It scores 0.` There are three such messages, so four answers.

- **Which answer counts:** the one with the best mean on the practice worlds. Among equals it is the earliest. Its score on
  the test worlds is used, and that score is never shown to the model.
- **Number:** the mean of the answers that count, against the mean of the blind answers that started the chains.
- **It passes** if the lower end of the strict range is above 0.

**The control.** The best of four tries is often better than one, by luck alone. So there is a second number. Four of the
model's blind answers are drawn, and the best on the same practice worlds is taken. The script works out the mean over
all possible sets of four. The tries must beat that too.

| Claim 3 | Control | What we will say |
|---|---|---|
| passes | the tries are better | "Trying helps, and seeing the score helps" |
| passes | not shown to be better | "More answers help. We can't show that seeing the score does" |
| fails | not read | "We can't show that trying helps" |

In the second case nobody may write that a model learned from its score.

## The ranges, and many comparisons

- **The unit is the answer**, with its version without rules and its chain. Whole answers and whole seeds are drawn again
  10,000 times. Each world keeps its 36 seeds. The spread of these draws is the standard error.
- **The range** is the value, plus and minus that error times Student's t for 14 degrees of freedom (9 with 10 answers).
  A small sample needs this wider range.
- **Each claim is decided for each model.** That is 12 verdicts.
- **The strict range:** the 5% risk is divided by 12 (Bonferroni). So it is a 99.58% range. It decides.
  The plain 95% range is printed beside it and decides nothing. Only the lower end decides, so the real risk is about half
  of the 5%. That is on purpose.
- **The control adds no test.** It is read only for a model that has passed claim 3, with the same strict range.
  It can take words away from a passed claim, and it can't make a failed one pass.
- **For all together:** "the claim holds" is said only if it passes for all four models. Otherwise the report says for how
  many it passes. "Fail" means not shown. It does not mean that the opposite is true.
- The number 12 stays, even if a model drops out.

## What is left out, and when

All of this is decided before any test score exists.

| Case | What happens |
|---|---|
| The checker refuses a reply | It scores 0 and stays. It is not repaired |
| The reply is cut at the output limit of 16,000 tokens | The same. What came back goes to the checker |
| A model reports more tokens than the limit | The model is out at once, as in [the pilot](pilot.md#what-was-changed-on-the-way) |
| A blind call fails three times | It is no answer. One more is asked, with the next free number |
| A try fails three times | It counts as a refused reply, which scores 0 |
| More than 5 calls of one model fail like this, blind answers and tries counted together | The model is out, for all three claims |
| The model is no longer offered, or its service would keep the text | The model is out |
| The service reports another model ID | The answer stays, and the report says so |

If a model is out, the first reserve whose maker is not in the run takes its place. It gives all its answers anew.
The change is named on issue 105 before the new model is asked. Everything the old model sent is published and not counted.
If no reserve is left, the run goes on with fewer models.

## The repeat with changed constants

[The benchmark plan](benchmark-plan.md#limits) asks for it, because a model may remember setups from this public repository.

**What is done:** the same 60 blind answers are scored again with the meal price (key 25) at 0.5 in place of 1. The text
gives no price, so no word of it changes and no model is asked. The best fixed setup is searched again for this price,
with the same 500 trials. Then the number of claim 1 is worked out once more, on
the first 12 test seeds of each world. It decides nothing.

**What it can show:** if the answers stay as close to a search in a world that is not in the repository.
**What it can't show:** if a model remembered a setup. The two published searches, at 0.25 and at 1, found similar bodies:

| Meal price | Speed | Scent | Sense distance | Outside |
|---|---|---|---|---|
| [0.25](strategies-meal-0.25.json) | 0.43 | 0.66 | 0.22 | 0.36 |
| [1](strategies-meal-1.json) | 0.47 | 0.43 | 0.31 | 0.39 |

So a remembered setup may still be good at 0.5.

**What a real test needs:** an engine change. The prices of speed, scent and sense are fixed in the
[contract](../contract.md#body-price-key-23). With a key for each, the best body could be moved far away, and the text
could say so. That is not part of this run.

**One cheap look instead:** the report counts the answers that copy a published setup. A copy has the same rules, and every
number within 2% of its range ([copy rule](../arena-scoring.md)). No copy does not prove that a model has not read them.

## Calls and cost

Each model: 15 blind answers and 45 tries, 60 calls. Four models: 240 calls. Retries come on top.

The input is worked out from the pilot: 1,761 tokens for the text (the highest count there), and 500 more for each earlier
answer with its message. The 500 is an estimate. The output is the open question, because a model may think for long.

| Mean output of a call | Kimi | GLM | GPT | Qwen | All |
|---|---|---|---|---|---|
| 794 tokens, the pilot's mean | $0.43 | $0.42 | $0.39 | $0.59 | **$1.82** |
| 3,000 tokens | $1.49 | $1.00 | $1.05 | $1.38 | **$4.92** |
| 5,000 tokens | $2.45 | $1.53 | $1.65 | $2.10 | **$7.73** |
| 16,000 tokens, the limit | $7.73 | $4.43 | $4.95 | $6.06 | $23.17 |

These are list prices. A service can charge more: the one Kimi reply cost 1.4 cents, and its list price gives 0.8.
So the tool counts the cost that the service reports, if that is higher.

- **The stop line is 7 dollars** for all calls of this run together. The 13 calls of the first start cost 0.45 of them, so
  6.55 are left. The pilot's API key pays for them. Its limit
  is 8 dollars, and the pilot used 0.56 of it. That is the sum of `usage.cost` in its [31 saved replies](pilot/).
- **A check after two blind answers of each model:** their mean cost, and 500 more input tokens for each earlier answer,
  give the cost of the whole run. If that is above 6.55 dollars, every model gets 10 blind answers and 30 tries, not 15 and 45. No score is looked at for this.
- **If the line is reached later,** the run stops. The calls go round by answer number, so all models are about even. Then
  the first 10 chains of each model count, if they are complete. If they are not, there is no verdict until there is money.
- **Processor time:** about 37 hours in all, at 2.8 seconds for a match, as in the 216 matches above. A busy laptop needs
  longer: the pilot's `compare.mjs` took about [5 hours for 2,592 matches](pilot.md#repeat-it), or 7 seconds each. That
  would be about 90 hours. The work can be split over many processors.

| Scoring | Matches, at most | Processor hours |
|---|---|---|
| The three claims, with practice | 31,992 | 24.9 |
| `compare.mjs`: the reference, and the random setups | 7,776 | 6.0 |
| The repeat with the other meal price, with its search | 5,188 | 4.0 |
| The times of the five tasks, on the first 12 seeds | 2,880 | 2.2 |

- **31,992** = 60 blind answers x 144 test worlds x 3 (with rules, without rules, and the answer that counts in each chain) +
  240 answers x 24 practice worlds + the default colony and the reference x 144 + the default colony x 24.
- **7,776** = 54 setups x 144. These are 50 random ones and 4 others. 288 of these matches are also in the first row.
- **5,188** = 60 answers x 48 worlds + the default colony and the new reference x 48 + 2,212 for
  [the search](../../arena/strategies-pass.mjs): 500 trials x 4 worlds, 25 finalists x 4 worlds x 2 more seeds, and the
  default colony x 4 worlds x 3 seeds.
- **2,880** = 60 blind answers x 48 worlds.

The claims are scored first. The other three rows decide nothing.

## What is published, whatever happens

- Every reply as it came, also those that don't count. Only encrypted blocks are cut, with their length and SHA-256.
- Both keys, after the last score.
- All scores, and the verdict of each claim for each model with both ranges, also if every claim fails.
- What changed on the way, with its date.
- The sentence "This is no ranking of models". No table is sorted by score.

## Also seen

These numbers are shown and decide nothing:

- the times of [the five tasks](thesis.md) on the first 12 test seeds, and the body numbers of the answers;
- the reference on its 3 search seeds, beside its score on the test worlds;
- the place of each answer between 50 random setups and the best searched one (`compare.mjs`);
- the best rule list of the search, on the same worlds;
- the gap between the best and the worst answer, for each model;
- the practice scores of try 1, 2, 3 and 4;
- the number of refused replies, of answers without rules, and of copies;
- the repeat with the other meal price;
- tokens, cost and the service that answered.

## The script

```bash
node --test docs/research/main-run.test.mjs                  # made-up answers with a known verdict
node docs/research/main-run.mjs example                      # the pilot's answers. Not a result
node docs/research/main-run.mjs verdict <scores.json>        # the main run
```

The tests hold clear passes, clear fails, and cases just at each line. The file format is at the top of the script.
The [example](main-run/example.txt) is **not a result**. The pilot had no tries, so claim 3 is not measured there. Claim 2
has five answers of each model on 8 worlds.

## The tools

The commands of the run, in order, are in [the guide of the benchmark](../../arena/bench/README.md#the-main-run).
[`ask.mjs`](../../arena/bench/ask.mjs) asks and scores the blind answers. [`tries.mjs`](../../arena/bench/tries.mjs) does the
tries, the check of the cost, the file for `verdict`, and the copy for the repository. Three details:

- **A failed blind call** is replaced only with `--replace-failed`.
- **A try that fails three times** adds nothing to the conversation. The next try sends the same message again.
- **A model that is no longer offered**, or a service that would keep the text, is not noticed by the tools. The maintainer
  takes the model out by hand, and names the reserve on issue 105.

The numbers under [Also seen](#also-seen) come from `compare.mjs` and, since the result, from [`main-run-seen.mjs`](main-run-seen.mjs).
They decide nothing.

The file for `verdict`, shortened:

```json
{ "engineSha256": "…", "fingerprint": "…", "practiceFingerprint": "…",
  "reference": { "meadow": [1100.1], "far-side": [], "two-routes": [], "feast": [] },
  "answers": [{ "name": "model-a", "answer": 1, "accepted": true, "practice": 1010.5,
    "scores": { "meadow": [1050.2] }, "withoutRules": { "meadow": [1001.3] },
    "tries": [{ "accepted": true, "practice": 1020.1, "scores": { "meadow": [1060.4] } }] }] }
```

Each list has 36 numbers in the real file, and `tries` has three entries. A refused reply has `"accepted": false`,
`"practice": 0`, and `null` for its scores.

## Limits

- The reference of claim 1 won 500 trials on 3 seeds. It is probably below the best fixed setup for the 144 test worlds, so
  claim 1 is easier to pass than "close to the best" sounds.
- The nine candidates were picked by hand.
- Scores are averaged over the four worlds as they are. A world with higher scores weighs a little more.
- The number of answers was worked out from three models that are not in this run, with the thinking setting of their service.
  Others may vary more, and so may answers with little thinking.
- A model that gave no text in 3 of 3 calls was left out before the run. The result covers models that take the setting "low"
  and can answer with it.
- One text, one task, one engine. A result says nothing about real ants, and nothing about a model in general.
- Every model thinks with the setting "low". What that means differs from maker to maker. Their other settings are left alone.
- A model may have read this repository. Hidden seeds do not change that.
