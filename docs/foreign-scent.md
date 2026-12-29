# Foreign scent

Result and design for [issue 83](https://github.com/gitchrisqueen/ai-ant/issues/83). It belongs to question 1 in
[`scope.md`](scope.md). The biology is in [`research/ants.md`](research/ants.md), section 3.

## Part 1: two scents weaken each other. Built, tested, failed

**The rule.** Where both colonies have scent in the same cell, each loses a share that grows with the other's scent.
At the strongest setting the loss is at most 2% per tick.

**The result.** The pass test is `scents-weaken` in [`../scenarios/README.md`](../scenarios/README.md). It was
written before the rule. It passes 6 of 7 clauses and fails the one that matters.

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

**What it means.** The rule cleans the scent map, and the ants walk where they walked before. An ant cannot smell
foreign scent, so nothing tells it to turn away. Ants that carry food also lay their trail again within seconds
([issue 74](https://github.com/gitchrisqueen/ai-ant/issues/74)).

**Does it help the stronger colony?** Perhaps a little. With 140 ants against 60, the small colony's share of the
food went from 48.3% to 45.4%. The mean change is 2.9 points with a standard error of 1.3 over 10 seeds. That is
weak evidence.

## Part 2: an inherited reaction to foreign scent. A design, not built

**The gene.** Gene 67, from -1 to 1. Below 0 the ant avoids foreign scent, at 0 it ignores it, above 0 it
approaches it. The engine applies it, like genes 0 to 5. The brain gets no new input.

**The rule.** It works in step 1 of a tick, after the brain has decided and before walls and edges steer the ant.
It works only for a searching ant that sees no food, in a world with two colonies, if gene 67 is not 0.

1. `F(p)` is the other colony's food scent and home scent together at point `p`, at most 1, as the last tick left it.
2. `L` and `R` are the left and right points where the ant already senses its own scent.
3. `turn = clamp(turn + 2.5 × gene 67 × (F(R) - F(L)), -1, 1)`.

2.5 is the number the rules brain uses for its own scent. A carrying ant is left alone, so that a load gets home.

**The cost.** Four more reads of the scent field for each ant the rule works on, and none if the gene is 0. The time
is not measured.

**How founders start.** Every founder has exactly 0, and 0 inherits as exactly 0. No random number is drawn for it,
so `ant_hash` stays the same. A gene that is not 0 changes like genes 0 to 7, with random numbers from a stream of
its own.

**A limit of this start.** Workers never breed and the queen never changes, so a colony that starts at 0 stays at 0.
The trait does something only in a colony whose founder genes set it: an Arena setup, or an experiment that chooses
between whole colonies. `ant_set_founder` and the entry check must then accept gene 67 from -1 to 1.

**Part 1 should stay off for it.** Part 1 removes the scent that part 2 has to sense.

**The pass test, to be written first.** Two equal colonies, both with the default founder centres and the same gene
67: -1, 0 or 1. 1024 x 640, 10,800 ticks, 20 worlds not used before, key 30 at 0. Ground is measured as in
`scents-weaken`.

| Clause | Holds when |
|---|---|
| Avoid | Shared ground at -1 is at most 80% of that at 0, and lower in at least 14 of 20 worlds |
| Approach | Shared ground at 1 is at least 120% of that at 0, and higher in at least 14 of 20 worlds |
| Fair | In each arm, colony 0 scores 5 to 15 of 20 points |
| Survival | In each arm, at most one fewer colony with 50 ants or more than at 0 |
| Food | In the avoid arm, both colonies together bring home at least 90% of the food at 0 |
| Off | Gene 67 at 0 gives the `ant_hash` of the engine before it, in 10 of 10 |
| One colony | Same places, food and births at -1, 0 and 1, in 10 of 10. The hash covers the genes, so it differs |

The food in the approach arm is reported and has no limit, because walking into foreign ground may well cost food.
