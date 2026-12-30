# Room in the nest: food, brood, nurses

For [issue 29](https://github.com/gitchrisqueen/ai-ant/issues/29). These notes were written before the code. **Built since then, off by
default** ([pull request 120](https://github.com/gitchrisqueen/ai-ant/pull/120)): walking (key 31) and places for food (key 32). Both pass their
tests in the engine: [`nest-walk`](../../scenarios/README.md#nest-walk) and [`nest-room`](../../scenarios/README.md#nest-room). A simple
rule for nurses is built too (key 24, off by default): resting ants care for larvae, and nobody carries food to them. The
[specification](../contract.md) says what the code does. Numbers below come from a model in
JavaScript, unless they name the engine.

First round: worlds
2001 to 2010 / 3001 to 3010. Second round: 4001 to 4010 / 5001 to 5010. Third round: 6001 to 6010 / 7001 to 7010.

**Corrected on 2026-12-30.** The first two rounds gave the model 0.072 food a tick and called it half the default. It
is an eighth. The engine gives 0.288 at key 2 = 0.2 and 0.576 at 0.4, on average: key 2 times 0.012 heaps a tick, each
of 80 to 160 food (`core/step.blood:1008` and `1047` at `a704e35`). With the engine's food, places for **food and
brood** fail in 20 of 20 worlds, and places for **food only** pass in 20 of 20. So `nest-room` is now food only.
Everything else from the first two rounds, also nurses and stages, holds only for a very poor world. The tests of
tunnels use no food, so they stand.

| The owner's question | Advice | **Model result, not confirmed by the engine** |
|---|---|---|
| Does tunnel size limit food, brood and ants? | **Yes, for food:** `nest-walk`, then `nest-room`. Built | Third round, food only: 1,190 / 1,158 ants with digging, 213 / 214 without, 1,136 / 1,118 for walking alone. |
| How does an ant notice, locally? | **Add nothing.** The crowding it already feels is enough | Feeling full cells as well gained nothing |
| What does it then do more of? | **Add no rule.** It digs, and carriers wait | Without digging: 324 ticks to find a place, not 11, and 922 food brought home, not 1,569. Sending crowded ants out failed |
| Food carried to larvae by nurses? | **Park** | Enough ants in 9, then only 7 of 10 worlds. 8 needed |
| Other room for each stage of brood? | **Do not add** | Only other weights per stage in one cell were tried: no steady effect. Separate rooms are untested |
| Tunnels that meet? | **Do not add** this rule | Loops in 2 of 10 nests, 8 needed. The rule compares steps to the entrance, so it misses branches of similar depth. Another rule is untested |

## The rules (all numbers ours)

1. **On foot** (`nest-walk`). An ant enters through the entrance, waits outside while its cell there holds 2 ants,
   and leaves by the count of steps that digging keeps.
2. **Places for food** (`nest-room`). A cell holds up to 8 loads, and nothing lies less than 5 steps from the entrance.
   A carrier wanders and drops its load in the first cell with room. The nest starts with a room of 15 by 5 cells
   under the shaft.

No ant reads a total. Walking costs only time, which already ages an ant. A price for each bite of soil changed
nothing (194 ants, not 189), so there is none.

## What the engine did before

Read at `a704e35`, before either step.

| Then | Where |
|---|---|
| An ant wants to dig when it felt more than about 3.8 others, averaged over about 512 moves | `core/dig.blood:41`, `42`, `361` to `363` |
| An ant without a grain does not enter a cell with 2 ants. One with a grain does | `core/dig.blood:53`, `430`, `391` |
| Each open cell keeps a count of steps to the entrance, corrected by passing ants | `core/dig.blood:204`, `366` to `381` |
| An ant leaves at once, from any depth | `core/dig.blood:272` to `283` |
| Food counts as stored when the carrier is within the nest's radius | `core/step.blood:524` to `529` |
| The store alone sets laying: store / 100 eggs a second, from 10 food up | `core/step.blood:711` to `743` |
| All larvae eat from one store | `core/step.blood:768` to `785` |
| Key 5 sets the share outside, 0.35 by default | `core/step.blood:628`, `684`, `696`; `core/world.blood:347` |
| The nest never changes energy, food, laying or foraging. **Both steps change this line first** | `docs/contract.md:156` |

## Third round: the engine's food

Key 2 = 0.2, and the room behind the door of `nest-walk`. Lines committed first (`b85debb`), after practice on worlds
1 to 7, where food only was chosen from four versions ("Practice worlds" in the [results](nest-space-results.txt)). The
model is now near the engine, with about 14% more ants and 4% less food: 1,169 / 1,159 ants and 5,197 / 5,204 food for
today, against 1,021 and 5,389 in the engine (worlds 101 to 110; "Engine, nest-walk" in the results).

| Pass line, 8 of 10 worlds needed | 6001 to 6010 | 7001 to 7010 |
|---|---|---|
| Food only: 10% more ants than without digging | pass, 10 (1,190 against 213) | pass, 10 (1,158 against 214) |
| Food only: 80% of the ants and 90% of the food of walking alone | pass, 10 | pass, 10 |
| Food and brood, as first proposed: the same line | **fail, 0** (435 against 1,136 ants) | **fail, 0** (415 against 1,118) |
| Food only: everyone outside brings home 10% less food than 35% | pass, 10 (4,495 against 5,177) | pass, 9 (4,498 against 5,143) |

Why food and brood fail: the queen's tries fail 73 to 77% of the time while cells elsewhere stand empty, because she
walks among cells that she has just filled. Letting food and brood share a cell helped, but reached 80% of the ants
in only 3 of the 7 practice worlds.

## Second round: the proposed rules, in a very poor world

The first round did not test what is proposed. Its arm `walk` also had the first room, stored food and the walking
queen, and its room also had ants that feel full cells. So both were run again on new worlds, with the pass lines
committed first (`8596434`). Needed: 8 of 10 worlds in each set.

| Pass line | 4001 to 4010 | 5001 to 5010 |
|---|---|---|
| Walking alone: 80% of today's ants and 90% of its food | pass, 10 (172 against 172 ants) | pass, 10 (171 against 171) |
| Plain room: 10% more ants than the same room without digging | pass, 10 (241 against 63) | pass, 10 (222 against 77) |
| Plain room: 80% of the ants and 90% of the food of walking alone | pass, 10 (241 against 172) | pass, 10 (222 against 171) |

**The pass line for the room changed.** The first plan also asked that "everyone outside" does worse than the best share.
That was only run with ants that feel full cells, which is not proposed, so it is gone, and digging against no digging
at 35% outside took its place. The food line is weak: every colony with enough room brings home nearly all the food there is.

## First round

The model ports `core/dig.blood`. Its nests equal the engine's in every cell (50 to 400 ants, 2 worlds, 2 moments;
"Engine, port" in the [results](nest-space-results.txt)). The field above ground is four numbers fitted to 6 of 9 engine
runs; a typical error is a factor of 1.32 ("Engine, field" in the results). Runs last 10 minutes with an eighth of the
default food (not half, as first written) and 35% outside. "Ants" is the average of the last 100 seconds. The tests were
written before the first colony ran, but tests and results came in one commit (`0352b21`), so the repository can't show
that order. One number, the chance to start nursing, was chosen on worlds 1 to 4.

| Test, 8 of 10 worlds needed | First | Second |
|---|---|---|
| First room and places without limits (arm `walk`): at least 80% of today's 173 ants | pass, 170 | pass, 170 |
| Places: at least 80% of today's ants | pass, 189 | pass, 191 |
| Digging gives at least 10% more ants. Control, ants sense nobody: at least 5% fewer | pass, 10 | pass, 10 |
| Space follows the colony, slope 0.7 to 1.3 over three food supplies | pass, 8 | pass, 8 |
| Poor world: digging stops, and at least 50 ants live | pass, 10 | pass, 10 |
| Everyone outside: at least 10% fewer ants than the best share | pass, 10 | pass, 10 |
| Cells do as well as limits on colony totals (95%) | pass, 10 | pass, 10 |
| Food adds up and no cell is above its limit, in every version | **fail** | **fail** |
| Control, ants don't feel full cells: at least 5% fewer | **fail**, 1 | **fail**, 2 |
| Crowded ants go out: at least 5% more | **fail**, 3 | **fail**, 5 |
| Tunnels meet when 12, 20 or 40 steps apart | **fail**, 2, 0, 0 | **fail**, 2, 0, 0 |
| Carrying: at least 80% of the ants without it | pass, 9 | **fail**, 7 |
| Carrying: no larva grows up if nobody fetches; 90% outside rears fewer | pass, 10 | pass, 10 |
| Carrying: step counts beat wandering by 5% | **fail**, 2 | **fail**, 2 |
| Own room for each stage changes the ants by 5% | **fail** | **fail** |

**Checked after the results were seen, so not a test:** each limit alone, with nobody digging. Resting ants only 182,
brood only 246, food only 197, food and brood sharing cells **68** (first worlds). So food and brood are one step.

**Nurses (#71).** Food brought home, first worlds, by share outside:

| | 0.1 | 0.35 | 0.5 | 0.7 | 0.9 | 1 |
|---|---|---|---|---|---|---|
| Today | 609 | 1582 | 1578 | 1594 | 1602 | **1615** |
| Room | 519 | 1569 | 1578 | 1554 | 988 | 829 |
| Room and #71 | 520 | 1574 | 1570 | 1028 | 292 | 263 |
| Room and carrying | 435 | 1560 | 1565 | 1531 | 879 | 262 |

Today "everyone outside" brings home the most, in the engine too: 10,593 food against 8,105 at 0.35 (3 worlds, 10
minutes, default food; "Engine, field" in the [results](nest-space-results.txt)). With room it is a bad choice, because nobody at home digs. So #71 is not needed for that: food only does the same in the third round.

## Limits

- **Noisy average.** Ant numbers rise and fall in waves, and the last 100 seconds catch one point of a wave.
- **Two overfull versions.** Those with 2 and 4 food per cell start with 8, so they break their own limit. Their test,
  "less room, more digging", passed but proves nothing. The third version in the failed sum, with limits on totals,
  mixes food and brood on purpose. The rules above never broke a limit.
- **In the first round, "room" had ants that also feel full cells.** The table by share outside is for them. The plain
  room was only run at 35% outside.
- **The model walks hungry ants home.** The engine's rules brain does not steer them there.
- The field has no scent, walls or rival. The default food (key 2 = 0.4) was never run.

## Real ants

- Ants dug a median of 21.5 cm³ beside brood and 9.7 cm³ at an empty site. The authors suggest crowding, untested
  ([Römer and Roces 2014](https://doi.org/10.1371/journal.pone.0097872), article read through a page reader).
- More workers dug more, then almost stopped ([Buhl 2004](https://doi.org/10.1007/s00114-004-0577-x), abstract).
- **Against our brood limit:** ten times the density did not change the mass of pupae
  ([Cassill 2002](https://www.bio.fsu.edu/~tschink/publications/2002-1.pdf), abstract and crowding results).
- How fast a forager unloads sets how often it goes out again. That is about hunger, not about room ([Baltiansky 2023](https://doi.org/10.7554/eLife.77659), abstract).
- Workers feed larvae small equal meals, hungry ones more often
  ([Cassill and Tschinkel 1995](https://www.bio.fsu.edu/~tschink/publications/1995-1.pdf), abstract).
- Brood sorting by stage ([Franks and Sendova-Franks 1992](https://doi.org/10.1007/BF00173947)): only the title
  was checked at the source, so no rule rests on it. The walking queen is ours.

## Build plan

Both keys: whole world, before the first step, off by default with unchanged hashes. The commits named above are on the
branch `research/nest-space`, which is kept for them.

| Step | Key | Passes when, in 8 of 10 new worlds | Stop |
|---|---|---|---|
| 1. `nest-walk` | 31, needs 21 | [Its test](../../scenarios/README.md#nest-walk). **Built, passes** | Fails: drop both |
| 2. `nest-room`, food only | 32, needs 31 | [Its test](../../scenarios/README.md#nest-room). **Built, passes** | Fails: drop both |
| 3. One line on the page | none | "No room for food" while an ant with a load searches more than 100 ticks on average. **Built** on the page, which also waits until half of the places are taken ([contract](../contract.md), Places for food) | |

Run again, after `./dev wasm`: `node docs/research/nest-space-fit.mjs port` (or `field`), then
`node docs/research/nest-space-run.mjs 4001 again out.json` (or `scale,scaleControl` for the third round; all groups: `GROUPS` in that file), then
`node docs/research/nest-space-run.mjs report out.json`. All tables: [`nest-space-results.txt`](nest-space-results.txt).
