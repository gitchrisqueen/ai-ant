# Plan of the gene logic study

Written before the matches it speaks about. The one later change is marked at the end. The results are in [gene-logic.md](gene-logic.md).

## Plan, written before the first match

**Setting.** The four Arena worlds, 7,200 ticks, one colony alone on the left, keys 23, 24 and 25 at 1 (rules version 2).
A score is `food^0.4 x size^0.4 x lives^0.2`, over the same for the default colony in the same world and seed, times 1000.

**The numbers.** An entry may set 11. Under rules version 2 the brood share is ignored, and scent laid, trail and scent
strength are only ever multiplied. So 8 are left: speed, sense distance, sense angle, turn, wander, scent pull, scent, outside.

**Screen.** 192 setups spread evenly over the whole legal range (Latin hypercube), and 96 within 0.2 of the range around
the best fixed setup of [strategies.md](strategies.md). All play all four worlds. 48 and 32 of them play a second seed,
which gives the luck. A curve for each number and a product for each pair is fitted, and the variance is split.

**Search and proof.** One number at a time from the default colony, 4 other values, 2 seeds: this gives "every number at
its best single value". A search: the 96 setups, 64 changed copies, about 20 finalists on 2 more seeds. The winners play 8 new seeds.

| Question | Line, fixed now |
|---|---|
| One number wins | One number has a hand in at least 50% of the variance that the setup decides |
| Too independent | Near the best setup, pairs and the world together make under 20% of the variance that the setup decides |
| **Main 1.** Numbers need each other | The best setup beats every number at its best single value by at least 10%, 95% range above 0 |
| **Main 2.** Worlds need their own setup | The best setup of one world, played in another, loses at least 10%, average of all 12 moves, 95% range above 0 |

Seeds 930001 to 930018. A pilot of an idea uses the same search, the same seeds and the same two main lines. Its details are
fixed in this file before its first match.

## Plan of the pilot, written after the screen and before its first match

The screen is today's engine only. Its first look (correlations, before any proof) shows the share of ants outside as the
number that carries most of the score. So the inherited "if" goes there.

**The rule.** *If more hungry larvae wait without a nurse than I put up with, I stay in the nest, or go in when I pass it.*
Gene 71 is how much an ant puts up with, 0 to 1, as the share of hungry larvae without a nurse in the last tick. Each ant
adds up to 0.15 either way, fixed by its id, so sisters do not all turn at once. At 0 the rule is off, and founders have 0.
Key 5 stays as the largest share of ants outside. No other rule changes.

**Arm "home".** The same search and proof as for today's engine, with this gene as a ninth number. The same two main lines
decide. Two more, for the gene itself: the best setup with the gene scores at least 5% more than the best setup of today's
engine on the same 8 proof seeds, 95% range above 0; and with the gene at 0 the hash is that of today's engine.

**Guess, before the run:** Main 1 can pass, because the gene is worth little until more ants may go out. Main 2 will
probably miss, because a rule that adjusts itself should make one setup fit more worlds, not fewer.

**Change to the plan of the screen, made after its first table and before the search.** A second seed also makes a new map, so it can't show luck
alone. The 32 near setups play once more on the same map with other dice (930009). That is the luck; the rest is the map.
