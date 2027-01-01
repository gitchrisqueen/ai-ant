# The benchmark: can a model write the rules in advance?

Status on 2027-01-01 (UTC): **[the main run](main-run.md) is done. None of the three claims holds for all four models.**
Claim 1 passes for none, claim 2 for three, and claim 3 for two. [Its plan](main-run-plan.md) was written before its first
answer. Before it, [the pilot](pilot.md) passed: the best and the worst of 30 answers differ by 16.5%, and the line was 10%.
What the Arena measures is settled: see [the thesis](thesis.md). The [guide](../../arena/bench/README.md) has the commands.
The work is in the issues of the milestone [Benchmark](https://github.com/gitchrisqueen/ai-ant/milestone/3).

## The question

**Can a language model write rules in advance for a colony that it cannot steer?**

The model reads a text about the world. It answers once, with a few numbers and up to four if-then rules. Then the
colony runs alone. No ant asks the model anything, and the model sees no result.

This serves question 3 of [the scope](../scope.md): which brain or setup does better in the same world? It says
nothing about evolution. This project has no evidence that its colonies evolve or adapt.

## What changed after the first measurement

The first plan had a rule in [issue 101](https://github.com/gitchrisqueen/ai-ant/issues/101), written before the runs:
the best setup for each world must beat the best single setup by at least 5%, on 12 new seeds. At most two costs could
be tried. If both failed, the plan for the main run was dropped.

| Cost in the engine | Best setup for each world, against one setup for all | Rule: at least 5% |
|---|---|---|
| Ants pay for their body and need nurses (keys 23 and 24) | +4.8% (95% range 3.2 to 6.3) | **fail** |
| The same, and a full meal costs four times as much (key 25 at 1) | +2.2% (0.6 to 3.8) | **fail** |

The numbers are `perWorld.average` in [strategies-meal-0.25.json](strategies-meal-0.25.json) and
[strategies-meal-1.json](strategies-meal-1.json).

Both failed, so **that plan is dropped**. Its first claim was that a blind answer beats the best fixed setup that a
search found. The [same measurement](strategies.md) shows why this is a poor claim: even the best rules from 500 trials
are only 4.2% (2.4 to 6.0) better than that fixed setup. There is almost no room above it.

Two results speak for a smaller question:

- Turning everything up no longer wins. It scores 290, and the default colony scores 994.
- Rules can pay. The best rules lose 5.5% when they are taken away.

The claims below are new. They were written after these results were seen.

**There was one more look.** For issue 72, ten answers by three Claude models were
[scored](strategies.md#test-4-can-an-assistant-write-one-from-the-rules-text). All ten were readable. The middle one
beat all 50 random strategies, and the best and the worst differed by 9.1%. That is not the pilot: the models are of
one maker, and nothing was compared with a search. But it was seen, and it is a warning. The pilot stops below 10%.
That rule stays, with one word added on 2026-12-31 (UTC), before any answer of the pilot: it counts accepted answers.
A refused reply scores 0 and would pass the line alone. Refused replies are counted and reported beside it.

## The claims, and what would prove each one wrong

| Claim | It fails if |
|---|---|
| **1. Close to a search.** A model's blind answers score, on average, at most 5% less than the best fixed setup that a search of 500 trials found | The 95% range of the difference goes below -5% |
| **2. The rules matter.** An answer loses at least 3% when its rules are removed and its numbers stay | The loss is smaller, or its range includes 0 |
| **3. Trying helps.** The same model scores higher when it sees its score and may answer three more times | The 95% range of the difference includes 0 or lies below it |

A claim that fails is reported the same way as one that passes. All other numbers are labelled "also seen".

**No claim about a ranking of models.** The room between a good setup and the best one is small, so close models will
often be "not separated". The table says so where it is true.

## How it is measured

- **Worlds.** Meadow, Far side, Two routes and Feast, 12 hidden seeds each. Each colony plays alone, so no result
  depends on who else enters. Keys 23, 24 and 25 are at 1.
  The [main run](main-run-plan.md#how-many-answers-and-seeds) uses 36 hidden seeds each. This was decided on 2026-12-31
  (UTC), before its first answer. A simulation showed that with 12 the seeds hide too much of claim 1.
- **Hidden seeds.** They come from a secret key. Its SHA-256 is published before the run and the key after it, so
  anyone can rebuild the worlds ([issue 102](https://github.com/gitchrisqueen/ai-ant/issues/102)).
- **Answers.** Same text for every model, no tools, no web. Every reply is kept as it came. A reply that the checker
  refuses counts as 0 and is not repaired ([issue 104](https://github.com/gitchrisqueen/ai-ant/issues/104)).
- **Score.** The formula of [arena-scoring.md](../arena-scoring.md), averaged over the worlds.
- **Compared with** 50 random valid setups, the default colony, everything at maximum, the best fixed setup and the
  best rule list. Both searches get the same number of trials, on seeds that the test never uses
  ([issue 103](https://github.com/gitchrisqueen/ai-ant/issues/103)).
- **The unit is the answer, not the seed.** More seeds make the score of one answer sharper. They don't say what the
  model would answer next time. Ranges come from drawing whole answers and whole seeds again.
- **How many answers.** The pilot decides: 3 models with 10 answers each. It measures the spread and the cost. The
  number, the tests and the correction for many comparisons are committed before the first answer of the main run
  ([issue 105](https://github.com/gitchrisqueen/ai-ant/issues/105)).

## Stages

| Stage | Work | Go on if | Otherwise |
|---|---|---|---|
| 1. Compare | Issues 102 and 103 | A second run gives the same files, byte for byte | Fix that first |
| 2. Pilot | Issue 104 | The best and the worst accepted answer differ by at least 10%, and the cost is known | Publish the pilot, and stop |
| 3. Main run | Issue 105 | Each claim has an answer, either way | If the plan changes after a result was seen: new seeds and a new run |
| 4. Release | An archived version with a DOI, when version 1.0 is out | One person outside the project repeats a number | Fix that before anything else |

## Limits

- **Models may have read this repository.** The formulas are public. Hidden seeds help only in part. So the report says
  which models had web access, and one repeat uses changed constants.
- **The search is not the best possible.** It finds a good setup in 500 trials.
- **Ants here are simple.** A result is about this program, not about real ants.
- **No person is compared.** It would be good to have, and the first release does not need it.

## What exists already

The general idea is not new. These were looked at on 2026-12-30 and 2027-01-01, most of them only by their abstract.

| Work | What it does | What is different here |
|---|---|---|
| [Compiled Agency](https://arxiv.org/abs/2609.18996) | An agent writes a program that plays games without calling a model | One crowd, steered by a short list that a person can read |
| [CATArena](https://arxiv.org/abs/2510.26852) | Models write programs for games and improve them over rounds | A crowd, and one blind answer as the main case |
| [Will Systems of LLM Agents Cooperate](https://arxiv.org/abs/2501.16173) | Models write a whole strategy for a repeated prisoner's dilemma | Space, and hundreds of ants |
| [SwarmBench](https://arxiv.org/abs/2505.04364) | Models act as the single agents of a swarm | The model decides once, not at every step |
| [LLM-Foraging](https://arxiv.org/abs/2605.01461) | A model makes choices for each robot of a swarm that collects things, while it runs | The model decides once, before the start |
| [Multi-Agent Systems Powered by LLMs](https://arxiv.org/abs/2503.03800) | Prompts to a model take the place of the program of simulated ants | No ant asks a model anything |
| [Evolving Interpretable Constitutions](https://arxiv.org/abs/2602.00755) | A model writes rules for agents in a grid world, once or in a long search | The agents are not models, and the first blind answer is the main case |

We found no benchmark in which a model writes a small readable rule list for a whole simulated colony, once and blind.
That is the result of two searches, not proof. The second one was on 2027-01-01, before the main run was published. It added the
last three rows.

Why seeds, ranges and paired rounds are used the way they are is in [benchmark.md](benchmark.md).
