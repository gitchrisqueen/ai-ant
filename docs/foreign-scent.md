# Foreign scent

Results for [issue 83](https://github.com/gitchrisqueen/ai-ant/issues/83). It belongs to question 1 in
[`scope.md`](scope.md). The biology is in [`research/ants.md`](research/ants.md), section 3.

## The reaction to foreign scent (gene 67). Built, passed

**The rule.** A searching ant that sees no food smells the other colony's food scent at its own left and right
sensing points. Gene 67 says what it does: below 0 it turns away, at 0 it ignores the scent, above 0 it turns towards
it. The exact rule is in [`contract.md`](contract.md). It works after the decision of either brain. This was the
smallest form and the first one tried: two reads of the scent field. Foreign home scent was not needed.

**The test.** `foreign-scent` in [`../scenarios/README.md`](../scenarios/README.md), written before the rule. No limit
was moved. The short version passes all 7 clauses, and the full map passes all 5 that it has to. The numbers in this
section are from the engine in which ants turn at their own rate at edges and walls
([issue 82](https://github.com/gitchrisqueen/ai-ant/issues/82)). Before that change the trait passed the same test.

| Both colonies | Short version: shared ground | Full map: shared ground | Full map: food per colony | Full map: points of colony 0 |
|---|---|---|---|---|
| Avoid (-1) | 7.5% | 16.7% | 3,233 | 13 of 20 |
| Ignore (0) | 12.0% | 24.4% | 3,202 | 7 of 20 |
| Approach (1) | 39.9% | 51.0% | 3,078 | 11 of 20 |

[Short version](https://github.com/gitchrisqueen/ai-ant/actions/runs/52674505855): 640 x 400, 3,600 ticks, 20 worlds,
1301 to 1310 and 1401 to 1410. [Full map](https://github.com/gitchrisqueen/ai-ant/actions/runs/52674532811):
1024 x 640, 10,800 ticks, worlds 1501 to 1520. Shared ground was lower with avoid in 16 of 20 short worlds and in 19
of 20 full ones. It was higher with approach in all 40. Every colony ended with 50 ants or more.

**One avoids, the other ignores.** Full map, the same 20 worlds, once on each side. Shared ground was 21.6%. The
avoiding colony brought home 3,066 food and the ignoring one 3,392. That is 95.8% and 105.9% of what a colony gets when
both ignore. The avoiding colony delivered less food than its ignoring neighbour in 30 of 40 mixed matches.

When both avoided, the two delivered 1.0% more food on average than when both ignored, which is within chance. When
both approached, they delivered 3.9% less.

**The network brain** reacts in the same way in a small check: 4 short worlds, 2201 to 2204, shared ground 6.2%, 12.7%
and 21.5%.

**The starting value stays 0** for every founder. This is decided, and the mixed matches are the reason: a colony that
avoids must not lose to its neighbour by default. So default worlds, replays and Arena entries stay as they are.
Workers never breed, so a colony that starts at 0 stays at 0 until a caller sets the gene. Values between -1, 0 and 1
were not measured.

## Two scents that weaken each other. Tried, failed, not added

**The rule.** Where both colonies have scent in the same cell, each loses a share that grows with the other's scent.
At the strongest setting the loss is at most 2% per tick.

**The result.** The pass test, `scents-weaken`, was written before the rule. It passes 6 of 7 clauses and fails the one that matters.

| 20 equal worlds, 10,800 ticks, 1101 to 1110 and 1201 to 1210 | Rule off | Rule on, strongest |
|---|---|---|
| Ground both colonies' ants use | 14.9% | 15.3% (at most 11.9% needed) |
| Worlds where that is lower | | 8 of 20 (14 needed) |
| Food per colony | 3,234 | 3,252 |
| Points of colony 0, always on the left | 14 of 20 | 13 of 20 |

All 80 colonies in the 40 worlds of the test had 50 ants or more at the end, with the rule and without it.

Three strengths on worlds 2001 to 2004:

| Setting | Ground both colonies' ants use | Cells where both scents lie | Food scent on foreign ground |
|---|---|---|---|
| 0 | 14.9% | 28.9% | 16.6% |
| 0.1 | 15.4% | 19.1% | 11.5% |
| 0.4 | 18.0% | 9.9% | 6.8% |
| 1 | 14.9% | 5.6% | 4.4% |

**What it means.** The rule cleans the scent map, and the ants walk where they walked before. No ant could smell
foreign scent then, so nothing told it to turn away. Ants that carry food also lay their trail again within seconds
([issue 74](https://github.com/gitchrisqueen/ai-ant/issues/74)).

**Does it help the stronger colony?** Perhaps a little. With 140 ants against 60, the small colony's share of the
food went from 48.3% to 45.4%. The mean change is 2.9 points with a standard error of 1.3 over 10 seeds. That is
weak evidence.

The rule and its test are not in the engine. They stay as a record on the branches `test/scents-weaken` and
`feat/scents-weaken`.
