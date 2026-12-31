# Genes as small rules, and world rules that touch each other

Exploratory, 2026-12-31. Would small inherited rules make ants more dynamic and results more varied? Are the world's rules too rigid and too independent, so that
strong numbers win alone? **Answer:**

1. **One number decides most: the share of ants outside.** It is not "bigger wins": about 0.35 to 0.45 is best in most maps, more only when the food is far.
2. **The numbers hardly need each other.** Pairs of numbers make 1.8% of all variance near the best setup.
3. **The world does change the best share of ants outside, most clearly by how far the food is.** The main line for it was missed. Then
   distance alone was tested, and it passed.
4. **One inherited "if" was tried, and it missed its lines.** It helped by 4.9%, and 5% was needed. It is not merged.
5. **Near food and far food need different setups.** Each edge's best loses 39% and 25% at the other. It needs no new rule, but a fair duel cannot copy it (section 5).

## 1. What makes a score today (measured)

3,760 matches, 4.72 CPU hours ([plan](gene-logic-plan.md), [script](gene-logic-run.mjs), [every table](gene-logic.txt)). Share of the variance of the score, in percent:

| Number | Whole range: alone | in pairs | with the world | Near the best: alone | in pairs | with the world |
|---|---|---|---|---|---|---|
| **Share outside** | **45.4** | 0.1 | **12.7** | **15.5** | 1.5 | **25.3** |
| Speed | 5.5 | 0.3 | 4.2 | 3.3 | 1.5 | 0.8 |
| Scent | 1.1 | 0.2 | 0.1 | 1.3 | -0.2 | 2.8 |
| Scent pull | 1.2 | 0.3 | 1.2 | 0.1 | 0.1 | 1.7 |
| Turn | 1.6 | 0.3 | 0.2 | 0.4 | 0.5 | 1.6 |
| Wander | 1.4 | 0.3 | 2.8 | -0.1 | -0.2 | 0.3 |
| Sense distance; sense angle | 0.6; 0.1 | 0.4; -0.1 | 0.0; 0.2 | 0.2; -0.1 | 0.2; 0.2 | 0.8; 0.2 |
| **All numbers** | 56.9 | 1.0 | 26.5 | 20.7 | **1.8** | 31.5 |
| The world alone; luck; not explained | 8.4; 1.3; 6.0 | | | 43.0; 5.4; -2.4 | | |

A value just below 0 is an estimate of nothing. A pair counts in both its numbers, but once in "All numbers".

| Question | Result | Line | |
|---|---|---|---|
| One number wins | Share outside has a hand in 64.5% of what the setup decides, 82.1% near the best | 50% | **yes** |
| Too independent | Pairs and the world make 64.7% of what the setup decides | under 20% | **no**, but read below |
| **Main 1.** Best setup over every number at its best single value | 3.5% (0.5 to 6.6) | 10% | **MISS** |
| **Main 2.** Best setup of one world, moved to another, loses | 7.8% (7.0 to 8.6) | 10% | **MISS** |

**"Not too independent" is not good news.** The 64.7% is nearly all "with the world", and most of that is one number, the share outside. The numbers themselves *are*
too independent of each other: pairs make 1.8%, and Main 1 says the same. Our line put pairs and the world together, and so it hid this.

**Big numbers do not win by themselves.** "Everything at maximum" scored 290 where the default colony got 994, under the same rules ([strategies.md](strategies.md)).
From the default colony, a share outside of 0.10 / 0.35 / 0.60 / 0.85 gives 641 / 1000 / 831 / 606.

### Checked afterwards, not in the plan: Far side is two worlds

"With the world" was measured on one map for each world. On a second map, what was special to a world did not repeat: r = -0.02. Without Far side it did: r = 0.81.
The reason is distance. In Far side the seed puts the food at one edge. The nearest heap is 107 to 135 units from the nest, or 417 to 438. Few ants outside is best
for the near edge, many for the far edge. The best of 32 setups on a near map (0.30 outside) lost 44.6% on a far map. The best there (0.53) lost 19.6% on the near
map. Luck makes both too large.

So Main 2 averaged two opposite worlds as one. That may have hidden a real need for different setups. It stays a miss: this was seen after the proof. Also, one move,
from Meadow to Two routes, loses 33.8%. Without it Main 2 is 5.5%.

## 2. Which inherited "if" (question 2)

| | Real ants | Smallest change (judgement, except b) | In an Arena setup |
|---|---|---|---|
| **a. Reaction norm:** a trait shifts with what the ant feels | *Lasius niger* lays less trail when crowded: 5.6 times fewer ants marked it at the most crowded ([Czaczkes 2013](https://pmc.ncbi.nlm.nih.gov/articles/PMC3627113), read). Harvester ant colonies did *not* differ in how returning ants send others out ([Gordon 2013](https://doi.org/10.1371/journal.pone.0063363), read) | 1 spare gene for each slope, 0 bytes for each ant, about 15 lines. Energy, crowding, age and load are there already | One more number, -1 to 1 |
| **b. Threshold:** when to take up a task | Hungry *Lasius niger* scouts want 0.90 instead of 0.64 microlitres before they lay a trail ([Mailleux 2006](https://doi.org/10.1242/jeb.02461), read). In clonal raider ants, thresholds alone did not explain who does what ([Ulrich 2021](https://doi.org/10.1371/journal.pbio.3001269), read in large part) | **Built:** 1 gene, 0 bytes for each ant, 8 for each world, 29 lines | One more number, 0 to 1 |
| **c. One rule from a fixed list** | No source found | 3 genes (sense, limit, act), about 50 lines. A mutation jumps to another rule, so small steps mean nothing | A choice. Format 2 has this for the colony: +4.2% ([strategies.md](strategies.md)) |
| **d. Today's network** | No claim | None: 59 genes. It steers, but has no output for going out or staying in | 59 numbers. Not measured here |

**We chose b,** because it acts on the one number that matters. The world's own unmet need switches it, not a script.

**What failed before, and why this differs.** *Job switching* replaced the share outside, and its test could not show a gain ([jobs.md](../jobs.md)). This gene keeps
the share as an upper limit and only holds ants back. *Two types of ant* gained 2.7% (3% needed) and *the queen's choice* 0.1% ([list](world-pressure-features.md)).
Those changed who is born. This changes what a living ant does.

### The pilot (measured): a miss

| Line | Today | With the gene | Line | |
|---|---|---|---|---|
| Main 1 | 3.5% (0.5 to 6.6) | 8.0% (3.3 to 12.7) | 10% | **MISS** |
| Main 2 | 7.8% (7.0 to 8.6) | 7.5% (4.6 to 10.4) | 10% | **MISS** |
| Best with the gene over best of today, same 8 seeds | | 4.9% (1.7 to 8.0) | 5% | **MISS** |
| Gene at 0 gives today's hash | | 292 of 292 matches | all | **PASS** |

4.9% is a miss, and by our rule a mechanism that misses is not tuned until it passes. It gains about what the colony's own if-then rules gain (+4.2%, other seeds),
so it may add little to them. Before the run we expected Main 1 to pass. It did not.

**Not merged.** The engine part is commit [`3359a39`](https://github.com/gitchrisqueen/ai-ant/commit/3359a39d43129faecc16985b20e7e43aa2b148f2), and the arm `home` of
the script needs an engine built from it. It is a prototype: 2 of its 161 unit tests fail ([printed lines](gene-logic-tests.txt)), because they demand that gene 71 is 0, and `ant_hash` does not cover its
new state.

## 3. Which world rules change each other (question 3, read from the code)

- **They meet in one place, the food store.** Body price, nurses, meal price and laying all take from it or wait for it.
- **Nurses against foragers is the one strong pull.** An ant outside does not nurse. This is probably why one number decides (judgement).
- **Many do not touch.** Walking fast costs no extra energy: speed is paid once, by the larva. A heap does not notice how hard it is used. Scent draws no spider.
  Crowding only slows an ant by up to a fifth of its full speed setting.

So yes, on this reading the rules are too separate. The study measured the numbers of a setup, not the rules one by one.

## 4. Next, at most three

Designs only. Costs are calculated from this study's matches. One at a time, and after the three features now being built.

**1. Distance as a world of its own. Tested, and it passed:** section 5.

**2. A patch that regrows more slowly the harder it is used.** *Each second a heap grows by a share of what is left, up to its first size.* Why: today one more ant
outside never spoils the food for the rest. Then the best share outside would depend on how rich the world is, and on speed and scent, which decide how fast a patch
is emptied. **Passes when** Main 1 and Main 2 both reach 10%. **Stopped by its first check:** the best share outside was 0.20 in a rich and in
a poor world, with the rule and without ([result](patch-regrowth.md)).
Hunger was on in that check.

**3. Walking costs energy by speed.** *An ant outside uses more energy the faster it walks.* Why: speed with share outside is the largest pair today, and still only
1.3%. The cost would tie speed to distance, time outside and the meal price. In a harvester ant the energy used rises with speed ([Lighton
1993](https://doi.org/10.1242/jeb.181.1.49), abstract). **Passes when** Main 1 reaches 10% and pairs make at least 10% of what the setup decides near the best. About
2.5 CPU hours. *Already given?* Half. Hunger lets low energy slow an ant, but speed does not use energy up. The two would form a loop, so do this last. The body
price already charges for speed: the danger is that everybody only gets slower.

**Left out:** strong scent that draws a spider (scent carries little of the score), illness in a crowded nest (Two harvests brings illness first), a rule from a
list, more genes for slopes.

**The strongest argument against this:** a visitor sees none of it. Two worlds that need two numbers may be a better contest and still not a more lively colony. And
all of it is one colony alone: a rival may make the numbers need each other without any new rule.

**The engines.** `e73359358ee9`, today's, is `./dev wasm` at commit b7f249f. `c19655209b4a`, with hunger, is the same at commit f2a5a03 of pull request 182
(`git fetch origin pull/182/head`). Both were built again for this note and gave these files.

**Limits.** Eight proof seeds. A search of 160 setups, or 161 with the gene, does not find the best possible one; with the gene it had one number more to search. The gene was not switched
off inside its own best setup, so the 4.9% is the gain of the whole setup.

## 5. Idea 1 tested: near food and far food (measured)

790 matches, 1.6 CPU hours where 0.8 were planned ([plan](gene-logic-plan.md), [tables](gene-logic-edges.txt)). 8 new maps of each edge. Line: 10%, both ways.

| Setup | Its speed, share outside | Loses at the near edge | Loses at the far edge | |
|---|---|---|---|---|
| Near edge's best | 0.32, 0.30 | | **39.2%** (37.2 to 41.2) | **PASS** |
| Far edge's best | 0.58, 0.56 | **24.9%** (22.1 to 27.6) | | **PASS** |
| Default colony | 0.60, 0.35 | 14.9% (13.2 to 16.7) | 31.0% (29.9 to 32.2) | |

**The best single setup for both edges was not measured on the proof maps.** A hint from the search: of 97 setups, the most even one lost 13.8% near and 13.0% far,
but it was picked and scored on the same 2 maps of each edge.

**It does not show** which number does it (speed and share outside both differ), that a visitor sees it, that it holds against a rival, or that one plan with if-then
rules would not fit both.

### Proposal for the Arena (text only, for the bundle test of [issue 170](https://github.com/gitchrisqueen/ai-ant/issues/170))

**Splitting Far side by its edge would not help the league.** A match counts only the two rounds with both colonies, with sides changed. The food is then near one and
far from the other, whichever edge it is. Two such worlds would be the same duel twice. The result above is about a colony alone.

**So make two mirrored worlds in its place:** **"Close to home"**, big heaps behind each nest, and **"Far from home"**, big heaps far from both. With today's nests a
heap equally far from both is at most 256 units away (calculated), not the 417 to 438 tested. So these are **new worlds**: play the test above on them first.

**What changes:** `docs/contract.md` first. Then `web/arena-worlds.js` (new ids; `far-side` stays readable for old links), the texts in `web/arena-rounds.js`,
`web/strategy-rules.txt`, `web/settings.mjs`, `arena/README.md` and `docs/arena-league.md`, and the tests that pin the worlds. `LEAGUE_RULES` in `arena/league/league.mjs`
goes from 3 to 4, and all standings are played again once. Five worlds instead of four make a league run about a quarter longer (calculated).
