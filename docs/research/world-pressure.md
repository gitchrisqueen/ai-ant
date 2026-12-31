# Do the world's pressures work together?

Exploratory. Written for the owner's question of 2026-12-31: features that failed or gained little alone may, together,
make a world that high numbers alone can't win.

## Plan, written before the first match

**"Hard to do well in by high numbers alone"** means four measures. A score is food^0.4 x size^0.4 x lives^0.2, as in
[arena-scoring.md](../arena-scoring.md). Each is compared inside the same world, place and seed.

| Measure | How | Line |
|---|---|---|
| 1. Numbers alone lose | The best of five one-number plans (everyone outside, fastest, most scent, most ants, all at maximum) against the best of eight balanced plans | At least 20% behind with all pressures on, and at least 10 points more than under any one pressure |
| 2. A plan does not travel | The best plain plan of an easier world, played with all pressures on, against the best plain plan found there | Loses at least 5%, range above 0, both from the world without pressures and from today's prices alone |
| 3. Rules pay | The best of four if-then plans against the best plain plan | At least 3% better with all on, and at least 3 points more than under prices alone |
| 4. More than the sum | What the five one-number plans score with all on, less what their losses under each pressure alone predict when multiplied | On average at least 10 points lower, range below 0 |

"Best" is always chosen on the other seeds, so luck in choosing does not count as a gain.

**Answer.** Yes: 1, 2 and 4 hold. Partly: one or two of them. No: none. Measure 3 speaks about the benchmark only.

**Pressures, all in the engine today:** prices (keys 23, 24 and 25 at 1), digging with food places (21, 31, 32), hunters
(a spider near the nest every 40 s), a rival (the best fixed setup on the other side), cold (two spells of 40 s, key 4 at
0.15). **Worlds:** none, each alone, all five, and all but one: 12. **Places:** Meadow and Two routes. **Plans:** 17.
**Seeds:** 910001 to 910003, unused before. A fourth, 910004, is added only if the first three cost under 1.5 CPU hours;
that is decided on cost, before any score is read. 7,200 ticks, the left colony counts.

**A pressure carries weight** if taking it out of the full world moves measure 1 or 2 by 5 points or more.

**What it can't show.** No removed or unbuilt feature is in it. Three or four seeds and 17 plans find big effects only.
The plans were not searched for the full world. A pass here is a reason to write a real test, not a result.
