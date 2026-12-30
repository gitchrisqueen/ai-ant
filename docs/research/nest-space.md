# Room in the nest: food, brood, nurses

For [issue 29](https://github.com/gitchrisqueen/ai-ant/issues/29). Proposed, not built. Each result pair is worlds
2001 to 2010 / 3001 to 3010.

| The owner's question | Advice | **Model result, not confirmed by the engine** |
|---|---|---|
| Does tunnel size limit food, brood and ants? | **Add now:** `nest-walk`, then `nest-room` | 189 / 191 ants with digging, 68 / 69 without |
| How does an ant notice, locally? | **Add nothing.** The crowding it already feels is enough | Feeling full cells as well gained nothing |
| What does it then do more of? | **Add no rule.** It digs, and carriers wait | Without digging: 324 ticks to find a place, not 11, and 922 food brought home, not 1,569. Sending crowded ants out failed |
| Food carried to larvae by nurses? | **Park** | Enough ants in 9, then only 7 of 10 worlds. 8 needed |
| Other room for each stage of brood? | **Do not add** | No steady effect |
| Tunnels that meet? | **Do not add** this rule | Loops in 2 of 10 nests. 8 needed |

## The rules to build (all numbers ours)

1. **On foot** (`nest-walk`). An ant leaves by the count of steps that digging keeps, and comes in through the
   entrance. On its way out, or with a load, it squeezes past others, as an ant with a grain does. An ant without a
   load that finds 2 ants in its entrance cell waits outside, uses energy as if foraging, and can't eat there.
2. **Places** (`nest-room`). A cell holds up to 8 food **or** up to 2 brood, never both, and nothing lies less than
   5 steps from the entrance. A carrier wanders and drops its load in the first cell with room. The queen wanders
   and lays only where there is room. The nest starts with a room of 15 by 5 cells under the shaft, because the food
   at the start must lie somewhere. Eaten food leaves a random store cell: ants pass food from mouth to mouth.

No ant reads a total. Walking costs only time, which already ages an ant. A price for each bite of soil changed
nothing (194 ants, not 189), so there is none.

## What the engine does today

Read at `a704e35`.

| Today | Where |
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

## Results

The model ports `core/dig.blood`. Its nests equal the engine's in every cell (50 to 400 ants, 2 worlds, 2 moments). The
field above ground is four numbers fitted to 6 engine runs; a typical error is a factor of 1.32. Runs last 10 minutes
with half the default food and 35% outside. "Ants" is the average of the last 100 seconds. The tests were written
before the first colony ran. One number, the chance to start nursing, was chosen on worlds 1 to 4.

| Test, 8 of 10 worlds needed | First | Second |
|---|---|---|
| On foot: at least 80% of today's 173 ants | pass, 170 | pass, 170 |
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
| Today | 608 | 1582 | 1578 | 1594 | 1602 | **1615** |
| Room | 519 | 1568 | 1578 | 1554 | 988 | 829 |
| Room and #71 | 520 | 1574 | 1570 | 1028 | 292 | 262 |
| Room and carrying | 435 | 1560 | 1564 | 1531 | 878 | 262 |

Today "everyone outside" brings home the most, in the engine too: 10,593 food against 8,105 at 0.35 (3 worlds, 10
minutes, default food). With room it is a bad choice, because nobody at home digs. So #71 is not needed for that.
In this JavaScript model, room takes about 13% more time per tick than today, and carrying 28% more than room.

## Limits

- **Noisy average.** Ant numbers rise and fall in waves, and the last 100 seconds catch one point of a wave.
- **Two overfull versions.** Those with 2 and 4 food per cell start with 8, so they break their own limit. Their test,
  "less room, more digging", passed but proves nothing. The third version in the failed sum, with limits on totals,
  mixes food and brood on purpose. The rules above never broke a limit.
- **"Room" was run with ants that also feel full cells.** Without that, only the share of 35% was run: 227 / 222 ants.
- The field has no scent, walls or rival. With all of the default food, only "room" at 35% was run.

## Real ants

- Ants dug 21.5 cm³ beside brood and 9.7 cm³ at an empty site. The authors suggest crowding, untested
  ([Römer and Roces 2014](https://doi.org/10.1371/journal.pone.0097872), article read through a page reader).
- More workers dug more, then almost stopped ([Buhl 2004](https://doi.org/10.1007/s00114-004-0577-x), abstract).
- **Against our brood limit:** ten times the density did not change the mass of pupae
  ([Cassill 2002](https://www.bio.fsu.edu/~tschink/publications/2002-1.pdf), abstract and crowding results).
- Slow unloading means fewer trips ([Baltiansky 2023](https://doi.org/10.7554/eLife.77659), abstract).
- Workers feed larvae small equal meals, hungry ones more often
  ([Cassill and Tschinkel 1995](https://www.bio.fsu.edu/~tschink/publications/1995-1.pdf), abstract).
- Brood sorting by stage ([Franks and Sendova-Franks 1992](https://doi.org/10.1007/BF00173947)): only a search summary
  was read, so no rule rests on it. The walking queen is ours.

## Build plan

Both keys: whole world, before the first step, off by default with unchanged hashes. No branch, document or issue used
31 or 32 on 2026-12-30.

| Step | Key | Passes when, in 8 of 10 new worlds | Stop |
|---|---|---|---|
| 1. `nest-walk` | 31, needs 21 | At least 80% of the ants with key 31 off. `survive`, `dig-size` and `dig-branches` still pass | Fails: drop both |
| 2. `nest-room` | 32, needs 31 | At least 10% more ants than with digging stopped (the control needs a way to do that), and everyone outside brings home at least 10% less food than 0.35. In all worlds: grid equals store, no cell above its limit, at most 0.5 ms per tick | Fails: drop it |
| 3. One line on the page | none | "No room for food" while carriers search more than 100 ticks on average, "No room for eggs" while over 90% of the queen's tries fail | |

Run again, after `./dev wasm`: `node docs/research/nest-space-fit.mjs port` (or `field`), then
`node docs/research/nest-space-run.mjs 2001 steps,limits,shareToday out.json` (groups: `GROUPS` in that file), then
`node docs/research/nest-space-run.mjs report out.json`. All tables: [`nest-space-results.txt`](nest-space-results.txt).
