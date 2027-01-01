# A patch that regrows more slowly the harder it is used

A plan, 2026-12-31. **Stopped by its first check, the same day: the best share of ants outside did not move.** The rule is not built. It is idea 2 of [gene-logic.md](gene-logic.md).

**The rule.** *Every second each heap grows by a share of what is left in it, up to its first size.*

**Why.** Today one more ant outside never spoils the food for the rest. With this rule a heap that is half eaten grows back half as fast, and an empty
one never comes back. So the best share of ants outside should depend on how rich the world is, and on speed and scent, which decide how fast a
patch is emptied. It serves question 3 of [the scope](../scope.md). It changes the world and tells no ant what to do.

## The smallest change

- **Key 46**, whole world, only before the first step: the share a heap grows by in a second, 0 to 0.1. Default 0: off, with today's `ant_hash`.
- **State:** the first size of each heap, 4 bytes. `ant_hash` covers it while the key is on.
- **Limits:** loads dropped by dead ants do not grow. A heap below 1 is gone, as today. Growth counts as new food in the food count.
- **Cost in time:** once a second, for at most 256 heaps. Not measured.

## First, a check that can stop it: 80 matches, no engine change

A script plays the rule from outside: once a second it reads the heaps, erases them and puts them back, grown, with the ordinary inputs.

- **Two worlds:** six patches at the same places, 110 units from the nest. Rich: 400 food each. Poor: 60 each. Growth is 1% a second. So the patches
  can give at most 24 and 3.6 food a second (calculated). The default colony brought home 8.4 a second in Meadow, the mean of 15 matches of the first study.
- **Matches:** share outside 0.20, 0.35, 0.50, 0.65 and 0.80, in both worlds, with growth and without, on maps 930201 to 930204.
- **Stop if** the best share outside, by the mean of the 4 maps, moves by less than 0.15 between rich and poor. **Stop too if** it moves as much without
  growth: then the amount of food does it, and no new rule is needed.

**Fixed before the first match** ([script](patch-regrowth-check.mjs)): hunger is on (key 37 = 1), in the hunger engine that is still under test (`c19655209b4a`). One
colony alone, rules version 2, 7,200 ticks. The other numbers are those of the first study's best setup. The patches stand 60 degrees apart, turned by the seed. A patch
below 1 is gone. Without growth each patch is erased and put back too, at the size it had. Each score is divided by the mean of the five shares on its map. "As much" means
as many steps or more. One practice match of each kind on map 930299 gave the time only: 2.4 to 2.8 CPU seconds.

One step of the shares is 0.15, so luck can pass this check. It can only stop the idea, never prove it.

### Result (measured): stop

80 matches, 0.06 CPU hours ([tables](patch-regrowth-check.txt)). 100 is the mean of the five shares on the same map.

| Share outside | 0.20 | 0.35 | 0.50 | 0.65 | 0.80 |
|---|---|---|---|---|---|
| Rich, growth | **130.8** | 118.3 | 100.2 | 84.4 | 66.4 |
| Poor, growth | **135.9** | 113.5 | 98.8 | 83.2 | 68.6 |
| Rich, no growth | **136.0** | 114.7 | 95.8 | 81.8 | 71.7 |
| Poor, no growth | **123.3** | 113.8 | 102.3 | 87.4 | 73.3 |

0.20 was best on all 4 maps in all four rows, so the best share moved by 0.00. The rule itself did work: in the poor world 156 food grew back with 0.20 outside and 26
with 0.80. But fewer ants outside already won without it, so it rewards what wins anyway.

**What it can't say.** 0.20 is the lowest share tried. The best may lie below it and move there. One distance (110 units), one body and one growth speed were
played. By our rule we do not look for a setting that passes.

## The main test, not run: the check stopped it

Status on 2027-01-01: hunger (key 37) is on `main`, and the plan stopped at its first check.

It waited until hunger ([issue 156](https://github.com/gitchrisqueen/ai-ant/issues/156), key 37) had passed its own test and was on `main`. Key 37 is 1 in every match below.

- **Four worlds:** rich and poor patches, each near the nest and far from it. Search and proof as in the [first study](gene-logic-plan.md), 8 new proof maps.
- **Run A, growth on:** about 2.1 CPU hours. If a pass line fails, stop.
- **Run B, growth off,** the same worlds and search: about 2.1 more. Without it, distance or hunger could earn the pass.

| Line, fixed before the first match | Passes when |
|---|---|
| **Main 1.** Numbers need each other | The best setup beats every number at its best single value by at least 10%, 95% range above 0 |
| **Main 2.** Worlds need their own setup | The best setup of one world loses at least 10% in another, average of the 12 moves, 95% range above 0 |
| It is the new rule that does it | Main 1 or Main 2 is at least 5 points higher in run A than in run B |
| Nothing breaks | The default colony is alive at the end in at least 19 of 20 maps. Key 46 at 0 gives today's hash |

**Does hunger make it stronger?** Not a pass line. On the proof maps the best setup plays against itself with 0.3 more ants outside, with each rule alone, both and
neither. That is 256 matches, about 0.3 CPU hours. Hunger multiplies it if the 0.3 cost at least 5 points more with both than the two rules cost alone, added up.

## What speaks against it

- **It may only make every world poorer.** Then all setups lose alike, as with the pressures in [world-pressure.md](world-pressure.md).
- **It may repeat hunger:** both punish sending too many ants out.
- **In a match a rival can empty your patch.** Then saving it does not pay, and the hungrier colony may win. This plan tests one colony alone.
- **The cost is 4.5 CPU hours, not the 2.1 first named.** That number left out run B and the hunger check.
