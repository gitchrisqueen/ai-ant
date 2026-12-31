# Do if-then rules earn more than one fixed setup?

[Issue 72](https://github.com/gitchrisqueen/ai-ant/issues/72) asks if a short plan with up to four if-then rules
does better than the best setup that never changes. This was measured in the real engine on 2026-12-30 (UTC). The
plan and the pass rules stand at the top of [`strategies-pass.mjs`](../../arena/strategies-pass.mjs).

**Answer: yes, a little, when a colony plays alone and a full meal costs an ant 1 food (key 25). Side by side
against the best fixed setup, not clearly.**

## How it was measured

- **Search, the same for both sides.** 500 trials each: 300 random ones, then 200 changed copies of the best. The
  best 25 played two more seeds, and the best mean of three seeds won.
- **Proof.** The two winners played 12 seeds that the search never saw, alone, in four worlds. Hunter was left out.
- **Score.** The formula of [arena-scoring.md](../arena-scoring.md), with the default colony in the same world and
  seed as the reference.
- **Twice.** Once with the usual meal of 0.25 food, and once with key 25 at 1, because the issue asks if the dearer
  meal is needed.

## Results

| Test | Meal 0.25 (default) | Meal 1 |
|---|---|---|
| 1. At least 3% over the best fixed setup | **fail**: +0.7% (-0.9 to 2.3) | **pass**: +4.2% (2.4 to 6.0) |
| 2. Everything at maximum scores under half of the default | pass: 279 against 994 | pass: 290 against 994 |
| 3. Each part counts | **fail**: one scent strength is best in all four worlds | pass: 5.5% is lost without the rule |
| 5. The same `ant_hash` twice | pass | pass |
| 6. The strategy wins at least 60% of 48 pairs of rounds | **fail**: 24 (13 lost, 11 draws) | **fail**: 21 (16 lost, 11 draws) |

The numbers in brackets are 95% ranges over the 12 seeds. Test 4 asks whether assistants can write a strategy from
the rules text alone. It has its own section below: one half passes, the other fails.

At a meal of 1, the gain differs by world:

| World | Gain over the best fixed setup | 95% range |
|---|---|---|
| Meadow | +8.3% | 6.4 to 10.1 |
| Far side | +10.3% | 5.6 to 15.0 |
| Two routes | -4.4% | -8.8 to 0.1 |
| Feast | +1.6% | -2.4 to 5.7 |

The winning strategy has one rule. When more than 37% of the larvae wait for a nurse, it lets only 15% of the ants
out, for at least 20 seconds. Otherwise 47% are out. The best fixed setup keeps 39% out all the time.

## Test 4: can an assistant write one from the rules text?

Ten fresh assistants each read only [`strategy-rules.txt`](../../web/strategy-rules.txt) (SHA-256 `318b7364…`), the text
that the page copies, and gave one answer. No web, no second try, no repair. The split was fixed before the first
answer: 3 Claude Haiku 5.5, 4 Claude Sonnet 5.5, 3 Claude Opus 5.6. Each answer played alone in the four worlds on 12
seeds that nothing else used, and so did 50 random strategies. About 1,000 points is what the standard colony gets.

| Part of the test | Result |
|---|---|
| The middle answer beats at least 80% of 50 random strategies | **pass**: 1,040 points, more than all 50 |
| The best and the worst answer differ by at least 10% | **fail**: 1,091 and 992, which is 9.1% of the best |

The page could read all ten answers. Nine beat every random strategy, and the tenth beat 49. The random ones got 216 to
993 points, with 776 in the middle.

So an assistant can write a good strategy from the text alone. But the ten answers are much alike: nearly all keep
ants home when many die or larvae wait, and send more out when little food is stored. The scores are too close to say
which assistant is better, so nothing may rank assistants by one answer each. All ten came from models of one maker.

The answers are in [`strategy-answers/`](strategy-answers/), the full output in
[`strategy-answers.txt`](strategy-answers.txt). To score them again (about an hour and a half):
`node arena/score-answers.mjs docs/research/strategy-answers`

## What follows

- The rules stay, because test 1 passes. Key 25 stays, because test 1 fails without it. Strategies are meant to be
  played with key 25 at 1.
- Nothing may say that a strategy beats a fixed setup side by side: test 6 failed at both prices.
- A plan made for one world earns 2.2% (0.6 to 3.8) more than one plan for all four. That is under the 5% the issue
  asks for, so nothing may say that each world needs its own plan.

## Limits

- 500 trials do not find the best possible setup, on either side.
- The winner was chosen for playing alone. A search that plays against others could do better in test 6.
- In test 3, "the best value differs between worlds" can be one step on three seeds, so it can be noise.
- At a meal of 0.25 the winner loses 42% without its rules. Most of that is its start share of 0.09, which only
  makes sense together with the rules.

## Run it again

```bash
./dev wasm
node arena/strategies-pass.mjs --meal 1 --dir build/strategies-meal-1
node arena/strategies-pass.mjs --dir build/strategies-meal-0.25
```

The processor time depends on the computer. It is `cpuHours` in each result file: 8.2 hours for the newest search,
which ran in ten parts at once. Every match is saved in `--dir`, so a run that was stopped goes on where it was. Each
engine and each meal price needs its own folder.

- **Exit 3:** time is up, or the other process is not done. Run the same command again.
- **Exit 4:** the limit of 4.5 CPU hours is used up. Run it again with a higher `--hours`, such as `--hours 12`.
- **Two cores:** `--only fixed` beside `--only rules` in one folder, then `--shard 0/2` beside `--shard 1/2`.

Every number above is in the two result files.

- [`strategies-meal-1.json`](strategies-meal-1.json) has the engine with SHA-256 `39acf501…`. The search was played
  again on this engine on 2026-12-31 (UTC). Both winners and every score are the same as before, up to rounding.
- [`strategies-meal-0.25.json`](strategies-meal-0.25.json) has the engine `04d510da…`, from before key 25 was there. The
  second command above plays today's engine. That is a new measurement, and its numbers can differ. To repeat the old
  one, run `./dev wasm` at commit `9de61c8`, keep `build/ant.wasm`, and give its path in `AI_ANT_WASM`.
