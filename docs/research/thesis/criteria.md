# How the thesis is chosen: written before the first match

2026-12-31 (UTC). This file was committed before any match of the study was played. The result is in
[thesis.md](../thesis.md).

## The candidates

| | In one sentence | It is wrong if |
|---|---|---|
| A. End score (today) | A better setup ends the match with more food, a bigger colony and more long lives | It can't tell strong setups apart |
| B. Time to goals (the owner's idea) | A better setup reaches fixed goals sooner | The times tell strong setups apart no better than A |
| C. Change only | A better setup loses less time when its world changes | The same, or a weak colony looks good because it had little to lose |
| D. Right choice | A better setup sends more of its ants the better way | Nearly every setup chooses alike |

## The matches

- **Rules.** One colony alone on the left, rules 2 (prices on), 7,200 ticks (240 seconds), the Arena's four worlds.
- **Seeds.** 985001 to 985012. The first four set the targets. The other eight judge. 991001 to 991020 are not played.
- **Strong group, fixed now:** the 10 saved answers of AI models, the best fixed setup and the best rule list of the
  500-trial searches, `cautious-keepers` and `default-rules`. 14 setups, 91 pairs.
- **Others:** the other shipped setups, the three example strategies, 30 random valid setups (15 with rules), and plans
  with one number at its highest or lowest.

## The goals of B

Each is a time in seconds. A goal that is not reached counts as all the time there was. The time of a setup is the sum.

| Goal | World | Time from | Until |
|---|---|---|---|
| Find | Far side | start | the first load is home |
| Haul | Far side | start | a number of loads is home |
| Gather | Meadow | start | a number of loads is home |
| Grow | Meadow | start | a number of adults is alive |
| New way | Two routes | the near gap closes | a number of loads came home through the far gap |
| Lean times | Feast and famine | start | a number of loads is home |

**The targets** are not picked by hand. Each is what the default colony has, in the middle of the first four seeds,
when 60% of the time is over. It is rounded to two digits.

C is the sum of "New way" and the time from the second feast to a target set in the same way. D is the share of loads
through the near gap of Two routes before it closes. "Back at the earlier rate" is reported too: the time from the
closing until 30 seconds bring at least half of what the 30 seconds before the closing brought.

## What a good measure must do

| | Question | Line |
|---|---|---|
| 1 | Does it tell strong setups apart? A pair is told apart when the 95% range of the difference, paired by seed, leaves out zero | At least 10 points (of 100) more pairs than A |
| 2 | Is the order another one, for a reason we can explain? | Rank correlation with A in the strong group at most 0.9, and at least one pair that both tell apart in opposite order |
| 3 | Do high numbers alone lose? | Everything at maximum is behind the default colony in 8 of 8 seeds, and no plan with one number at its end is first |
| 4 | Is "not reached" clear? | One rule for all. In the strong group each goal is reached in at least 80% of matches |
| 5 | Can a visitor follow it? | One unit, one sentence, and it can be shown live from numbers the page already reads |
| 6 | Does each goal add something? | No two goals have a rank correlation above 0.9 over all setups. Else one of them goes |

**The decision.** A candidate must pass lines 1, 3, 4 and 5. If several do, the one that tells most pairs apart wins.
If none does, that is said, and the best one is chosen with the failed line named. Lines are not changed afterwards.
