Status on 2027-01-01: the bundle test kept only prices, and the Arena keeps today's worlds ([bundle.md](bundle.md)). Issues 104 to 106 are done ([pilot.md](pilot.md), [main-run.md](main-run.md)). Of the build order below, step 2 was not built.

# Do the world's pressures work together?

Exploratory, 2026-12-31 (UTC, as every date here). The owner's idea: features that failed or gained little alone may, together, make a world that
high numbers alone can't win. And behaviour should come from what ants find out by acting.

**Answer: not convinced for more pressures of the kind we have. The idea needs a hidden rule, not more hardship.**
All four lines below, written before the first match, failed. This says nothing about the failed features themselves:
none of them was in the pilot.

## What the pilot found

1,632 matches, 4 seeds, 2 places, 17 plans, 12 worlds ([script](world-pressure-run.mjs), [tables](world-pressure.txt),
[every match](world-pressure.csv)). 95% ranges in brackets.

| Measure | Prices alone | All five pressures | Line | |
|---|---|---|---|---|
| 1. One-number plans fall behind by | 9.4% (5.5 to 13.3) | 3.4% (1.3 to 5.4) | 20% | **fail** |
| 2. The best plan under prices, moved to the full world, loses | | 2.9% (-2.2 to 7.9) | 5% | **fail** |
| 3. Rules gain | 2.9% (-2.8 to 8.5) | 5.7% (5.2 to 6.2) | 3 points more than under prices | **fail**, by 0.2 |
| 4. Beyond the parts | | +0.7 points (-16.4 to 17.8) | -10 | **fail** |

- **Prices do the work.** "Everything at maximum" scores 273% of the best fixed plan with no pressures, 211% with all
  but prices, and 30% with all five.
- **One number still nearly wins.** "Most ants" (the cheapest body, all food to brood) gets 100% of the best fixed plan
  in the full world.
- **The others cost everyone alike.** Seen afterwards, not planned: digging, hunters, a rival and cold each take 10 to
  22% from the best fixed plan and 9 to 14% from "most ants". That lowers scores and hardly changes the order.
- **Taking one out** moved measure 1 or 2 by 5 points only for prices and cold. Cold works the wrong way: without it,
  numbers alone lose more (10.3%).

**Limits.** Four seeds find big effects only; measure 4 is too noisy to exclude a real one. The plans were not searched for the full world. One strength of each pressure.
Kept branches were left out: they are older than the prices or were built for another question. On `research/leaves` the code
shows that a leaf never changes an ant's step; only a puddle does. So leaves can't change a score, alone or together.

**What would change this answer:** the bundle test below, on new seeds, with interaction of 10 points or more. It was
played on 2026-12-31 and [did not reach that](bundle.md).
In real stress experiments the parts often don't add up, but they weaken each other about as often as they strengthen
each other ([Darling 2008](https://doi.org/10.1111/j.1461-0248.2008.01243.x), abstract).
In favour of the idea: a third stress doubled the cases where they strengthen each other ([Crain 2008](https://doi.org/10.1111/j.1461-0248.2008.01253.x), abstract).

## What ants can learn today

**Nothing about cause and effect.** An ant keeps its place, energy, age, scent freshness, a wall-following side and its
genes (`core/world.blood`). No field holds how something turned out. The 8 memory numbers in [design.md](../design.md) are not built.

- **The colony's scent** holds where food is. When the near gap closes in Two routes, colonies open the far one in 20 of 20
  seeds with scent, 0 of 20 without ([rules-table.md](rules-table.md)). It can't hold "this food is bad".
- **Wiping all scent** slowed the colony in 0 of 20 seeds ([recovery.md](recovery.md)). So what the trail remembers is cheap to replace.
- **The lineage** can't help inside a match: one queen lays every egg, and her genes don't change.
- **A life is short.** In 4-minute matches, ants born and dead inside the match had 3 meals (middle), with prices on or off.
  With prices on, the middle one picked up no load at all. Long lives are under-counted.

**A toy, not the engine** ([script](hidden-rule-model.mjs), [output](hidden-rule-model.txt)): two foods, one harms, nobody is told which.
All four lines were written first.

| Memory | Beats every fixed plan | Turns within 60 s of a swap | A wipe is felt |
|---|---|---|---|
| None | 0 of 20 | 0 of 20 | 0 of 20 |
| Slow (step 0.25) | 20 | **0** | 2 |
| Middle (0.5) | 20 | **3** | 15 |
| Last meal only (1) | 20 | 20, middle 38 s | 16 |

So one number per food can be enough, if it changes fast. The first column is partly built in: over both kinds of
world, a fixed plan in the toy gains exactly what it loses.

## The design: Two harvests

**One minute for a visitor.** "Two kinds of seed lie on the field. In this world one of them makes the colony ill. Nobody
tells the ants. They carry it home, eat it, and find out. Halfway, the two may change places."

**Real ants do this.** Leafcutter ants first accept a plant that harms their fungus, and avoid it later. They can learn
it from the waste in the nest ([2017 study](https://doi.org/10.1371/journal.pone.0171388), abstract). *Formica fusca* learns a smell in one lesson and keeps it for days
([Piqueret 2019](https://doi.org/10.1098/rsos.190778), abstract). Holding back pays too: harvester ant colonies that forage less on dry days have
more daughter colonies ([Gordon 2013](https://doi.org/10.1038/nature12137), abstract). *Lasius pallitarsis* weighs danger against growth ([Nonacs 1990](https://doi.org/10.2307/1937596), abstract).

**The theory.** *When a rule of the world is hidden and can change, a colony whose ants learn from their own meals does
better than any plan fixed in advance.* It serves questions 1 and 3 of [the scope](../scope.md).

| Test, 20 new seeds, engine | Passes when | The idea is wrong if |
|---|---|---|
| Learning on and off, same world | On scores at least 10% above off **and** above the best fixed plan, in 16 of 20 | It doesn't: then a good fixed plan is enough |
| Foods swap at half time | At least two thirds of the loads are good again within 60 s, in 16 of 20 | They stay with the old food, or the colony without learning turns as well |
| Every ant's memory is wiped, no swap | The good share falls by 10 points or more in the next 20 s, in 16 of 20 | Nothing falls: then the choice did not come from experience |
| Neither food harms | Learning on is within 3% of off, on average | It gains: then it helps for another reason |

**Smallest change to the engine.** A kind for each heap, load and stored food. Two numbers and one kind per ant: 9 bytes, 45 KB
for 5,000 ants. One world key (which food harms) that an event can change. Spare gene 68: how fast an ant changes its mind. After a meal,
the liking for that food moves towards how the meal felt; the liking sets the chance to pick it up. The work comes only at
meals and heaps. **Speed is not measured.** The limit is 4 ms a tick for 5,000 ants.

**Every feature, the other hidden rules and hunger** are judged one by one in [world-pressure-features.md](world-pressure-features.md).
In: prices and the hidden food. On trial: hunger, spiders that come by themselves, digging. The rest stays out for now.

## How to judge a bundle

The owner chose this on 2026-12-31. It replaces "each must pass alone" for features of the world ([scope](../scope.md)). Each is still off by default.

1. **Works.** Alone, a feature only has to do what it says and break nothing.
2. **One plain sentence.** The owner sees each pass line before the run, such as: "In 16 of 20 worlds, the best simple plan is at
   least 20% behind the best plan."
3. **Written first, new seeds, one run.** A failed bundle isn't tuned. At most two bundles are tried.
4. **Leave one out.** A feature stays only if taking it out moves the main measure by 5 points or more. Else it goes, even if it is liked.
5. **Kinds of failure stay apart:** broken, no effect alone, badly built test. Only the last two may enter a bundle, once any fault is fixed.

## What it gives the benchmark

- **It may not separate blind answers better.** In the toy the fastest memory always won, so every model could write the same line.
  Some good meals must feel bad, so that learning too fast costs something. Today the best and worst answers differ by 9.1% ([strategies.md](strategies.md)).
- **It should help most between rounds:** claim 3 of the [plan](benchmark-plan.md), "trying helps", gets something to find out.
- **Test:** 30 answers. The best and the worst differ by at least 15%. If not, keep today's four worlds.
- **Issues 102 and 103:** the hidden key also draws which food harms. A new engine needs new searches: the last took 3.8 CPU hours ([saved result](strategies-meal-1.json), `cpuHours`).
  **104 to 106** wait for step 3, or run on today's engine as version 1.

## Build order

The owner chose this order on 2026-12-31, with fights between colonies and one more predator built beside steps 1 and 2
([issue 18](https://github.com/gitchrisqueen/ai-ant/issues/18)). They join the bundle in step 3.

| Step | Useful alone because | CPU | Stop if |
|---|---|---|---|
| 1. Food that harms, no learning. **One day** | A new choice for visitors | 0.1 h | The best fixed plan loses under 20%, or the default colony dies in more than 1 of 20 |
| 2. Learning from meals, the four tests | Answers the theory | 0.3 h | Any of the first three fails: publish it, keep today's worlds |
| 3. Bundle with hunger and spiders, leave one out, pairs with hunger | Says what earns its place | 4 to 5 h | Interaction under 10 points: keep prices and hidden food only |
| 4. New searches, hidden key | A ranking | 4 h | |
| 5. Model pilot | The benchmark | 1.5 h | Spread under 15% |

CPU hours are calculated from 3.3 CPU seconds a match, the pilot's average.

**The strongest argument against this design:** we write the learning rule ourselves. An ant that avoids what made it ill may show only
that our rule works, not that behaviour appeared. The answer is the swap, the wipe and the world without harm; and the
claim is about when learning pays, not that ants discovered it.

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
