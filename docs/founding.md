# New colonies on the same map

**Status:** partly built. Founding with workers, queen replacement and the family tree are built.
[`contract.md`](contract.md#founding-key-45) says what the code does.

2026-12-28. **Measured** means a throwaway engine with the survival rule. **Model** means a small calculation outside it. Other numbers are design choices. The gene rules are in [`inheritance-and-lab.md`](inheritance-and-lab.md).

## Decisions

1. A colony raises new queens once it has **300 adults and 150 stored food**, and is 4 minutes old.
2. Two ways to found: **with workers** and **alone**. The visitor chooses. The default is with workers first, and both once both are built.
3. A queen settles away from nests, busy trails, walls and danger.
4. **At most 8 nests.** Scent is refreshed every 4th tick, which makes 8 affordable.
5. Each colony has one queen and her mate, and every egg comes from them. The best carriers no longer breed.
6. **A strong colony replaces a dead queen.** Without this rule the map empties again.
7. Parent and daughter start friendly and grow apart, as in `docs/defence.md`.

## 1. When, how many, what it costs

| Condition | Value | Real ants |
|---|---|---|
| Size | 300 adults | Real, but it varies widely. Harvester ants start at about 10,000 workers and 5 years ([Gordon 2013](https://doi.org/10.1007/s00442-013-2690-z)). In Florida harvester ants, a nest of 726 had young queens or males and one of 554 had none ([Smith & Tschinkel 2006](https://academic.oup.com/jinsectscience/article/6/1/32/870651)). In *Cardiocondyla*, age decided, not size ([Kramer 2015](https://doi.org/10.1371/journal.pone.0137969)) |
| Store | 150 food | Our choice: raising queens must not starve the colony |
| Age | 4 minutes, then 3 minutes between rounds | Harvester ants: 5 years, then once a year |
| Season | None yet. Later, after the first rain of the warm season | Florida harvester ants fly in early summer, usually after heavy rain (same 2006 study) |

A queen costs 10 food and a male 2. A Florida harvester queen holds 4.6 times the energy of a male; the price against a worker (1 food) is a guess.

- **With workers:** 1 queen.
- **Alone:** 4 queens and 8 males, 56 food.

They grow for 40 s in the nest, where the visitor can see them.

## 2. Two ways to found

| | With workers | Alone |
|---|---|---|
| Real species | *Cataglyphis cursor*: a nest splits into about 4 very uneven nests ([Chéron 2011](https://doi.org/10.1890/10-2347.1), abstract) | *Lasius niger*: the queen seals herself in and raises her first brood from her wing muscles and fat ([Aron 2020](https://doi.org/10.1038/s41598-020-70497-x)) |
| Steps | The queen walks out. A fifth of the adults, at least 40, follow her with 1 food each. They dig in and forage at once | Queens fly to random places, land, look for a spot and dig in. Sealed for 40 s, each raises 6 small workers from her own reserves and opens with 12 food |
| Parent | Shrinks by exactly that number | Loses only the food |
| Risk | Low | High: aim for 1 queen in 8. In nature about 1 in 100 survives the first year (Gordon 2013) |

One species does both: *Myrmecina graminicola*. In the lab, 59% of its lone queens survived against 78% with two workers ([preprint, 2023](https://www.biorxiv.org/content/10.1101/2023.06.20.545674.full)). It is our model for "both", where each round is an even draw.

**The danger must come before the first workers.** Measured: 5 workers with 10 food survived 8 minutes in 20 of 20 runs. Beside a colony of 1,000, 6 workers with 12 food survived in 10 of 10. So a lone queen dies in one of three ways: an ant of another colony or a predator catches her in the open, she finds no spot in 60 s, or she fails while sealed. The last is a seeded draw, tuned to reach 1 in 8 overall, and the page says so.

**When a queen dies** (after 10 to 15 minutes, about 6 worker lives): a colony with 100 adults and 50 food raises a daughter from its brood, who takes over. A weaker colony lays no more and fades. *Aphaenogaster senilis* replaces lost queens this way ([Cronin & Monnin 2009](https://doi.org/10.1186/1742-9994-6-24)). Model, 60 minutes, both ways of founding, 100 runs: the map ended empty in **46** without replacement and in **0** with it.

## 3. Choosing a place

One queen, one test every 2 seconds as she walks away from home. Built for founding with workers:

| Time on the walk | She digs when |
|---|---|
| Under 30 s | The place is good, and food is within 150 or this is her third good place |
| From 30 s | No nest within 200, no wall or edge within 40, no spider within 100. Scent does not count |
| From 45 s | The same, with no nest within 100 |
| At 60 s | Where she stands |

A good place has no nest within 200, no wall or edge within 40, no spider within 100 and no scent above 0.05 of any colony.

Every walk ends in a nest, unless the whole group dies. An ant lives 90 to 150 s, and the old walk took up to 120 s: after 60 s without a good place, the group walked back to its mother.

The design for a lone queen is not built: with no good place after 60 s, she dies.

Young *Messor* queens avoid ground visited by workers of their species ([Kawecki 1992](https://doi.org/10.1007/BF01240535), search extract only). I found no evidence that queens look for food; that rule is ours.

## 4. Many nests

**Scent.** Today every nest's scent fades and spreads every tick. Instead, each nest takes its turn every 4th tick, with `keep⁴` and a spread of 0.108 instead of 0.03.

| Measured | Every tick | Every 4th tick |
|---|---|---|
| Each extra nest | 0.22 to 0.28 ms | **0.13 ms** |
| One nest, 5,000 ants | 0.90 ms | 0.62 ms |
| `trail`: ants on the path | 77.7% | 76.0%, passes |
| `switch`: ants on the new path | 78.4% | 78.1%, passes |

Eight nests with 5,000 ants should take about 1.5 ms here (calculated; not run with 8). Sixteen would add about 1 ms. I still choose 8: there is room to space them, 8 colours stay readable, and `docs/defence.md` uses one bit per colony.

- **Statistics:** `ant_read_stats` works for slots 0 to 7. An empty slot returns 0.
- **Colours:** 8 colours, each with a number on the nest. Never colour alone.
- **Ant limit:** one shared limit, 5,000. Food decides the sizes: at default food about 1,600 ants in one nest (measured), and about the same shared between many (model).
- **Map full:** colonies stop raising queens until a place is free.
- **A nest dies** when it has no adults and no brood. Its store becomes a food heap, its scent is cleared, and the slot can be used again. Colony numbers are never reused.
- **Arena:** founding stays off.

## 5. Inheritance

Genes follow rules 1 to 6 in [`inheritance-and-lab.md`](inheritance-and-lab.md). Her mate is a male of another colony, drawn by number of adults. If there is none, he is a stranger from beyond the map, with founder genes. This replaces stage 7 of `docs/design.md`.

**Family tree:** time runs left to right. Each colony is a bar, as thick as its number of adults, branching where a daughter leaves. A ring marks a new queen, and a cross marks the end, with its cause.

**No one picks winners, but don't promise visible evolution.** In the model, colonies with a better inherited foraging skill ended ahead of a control where the skill did nothing in 58 of 100 hours. Chance is 50. Winter did not change this in the model.

## 6. Relations

As in `docs/defence.md`: an **odour gap** of 0 for a daughter founded with workers, 0.5 for a lone queen's, 1 for strangers, rising 0.2 a minute to 1. By default nobody fights. A replacement queen doesn't change her colony's odour.

This fits *Aphaenogaster senilis*: after a split, hostility grew step by step until day 20, when the halves could no longer be reunited ([Ichinose 2009](https://doi.org/10.2108/zsj.26.681), abstract).

## 7. First step: a nest splits

Founding with workers, queen replacement, 8 slots, scent in turns. No flights, no tree, no fights. The visitor sees a queen walk out with a column behind her, and a second nest begin.

Seeds 101 to 110, default settings, fixed now:

| Test | Passes when |
|---|---|
| **Splits**, 12 minutes | In 9 of 10 a daughter digs in by minute 7 and has 50 adults 4 minutes later |
| **Honest count** | At each split, the parent loses exactly the adults that left, and food adds up. 10 of 10 |
| **Off means off** | With founding off, no split in 10 of 10 |
| **Never empty**, 60 minutes | Someone is alive in 10 of 10, and at least one queen was replaced in each |
| **Speed** | 8 nests and 5,000 ants under 4 ms per tick on a laptop |

**Result, 2026-12-31 (UTC).** Seeds 101 to 110 with the rules that the page switches on, engine module `bcf7bd5dfd0f…`. The runs are in [`founding-results.txt`](research/founding-results.txt), made by [`founding-run.mjs`](research/founding-run.mjs).

| Test | Result | Needed | Verdict |
|---|---|---|---|
| Splits | 10 of 10 | 9 | pass |
| Honest count | 10 of 10 | 10 | pass |
| Off means off | 10 of 10 | 10 | pass |
| Never empty | 10 of 10 | 10 | pass |
| Speed, seed 101 only | 1.82 ms per tick, worst 1.84 ms, with 8 nests and at least 5,914 ants | under 4 ms | pass |

After the hour, 741 to 1,211 ants lived in 5 to 8 nests, and 14 to 21 queens had been replaced. The speed test starts with 7,000 ants and food beside every nest, because the default start never reaches 5,000 ants.

**Then:** (2) lone queens: of at least 200, 5 to 20% raise workers. (3) The family tree: built, checked by [`family-run.mjs`](research/family-run.mjs).

## Contract changes for the first step

The first step is built with **key 45** (14 was taken) and longer records. [`contract.md`](contract.md#founding-key-45) says what the engine does; the list below is the design as written.

1. **Setting, key 14**, whole world: founding. 0 off, 1 alone, 2 with workers, 3 both. Built as key 45 instead of key 14 ([`contract.md`](contract.md#founding-key-45)). Engine default 0; the page leaves it off until the visitor ticks the founding box. (`docs/defence.md` uses 10 to 13.)
2. **Colonies:** `ant_new` still starts 1 or 2. The world has 8 slots.
3. **One tick, step 4:** "Each colony's scent fades and spreads every 4th tick, when `(tick + slot) mod 4 = 0`: `keep⁴`, and 0.108 to each neighbour. New scent is added every tick." Hashes change.
4. **Ant state 3:** moving to a new nest.
5. **New exports:**

```
ant_read_nests(handle: u64, mut out: [f32]) -> u32
  // per used slot: slot, colony number, mother number (0 none), x, y,
  // queen stage (0 none, 1 laying, 2 walking, 3 sealed), queen x, queen y, founded tick
ant_read_family(handle: u64, mut out: [f32]) -> u32
  // per colony ever, oldest first, at most 256: number, mother, mate's colony (0 stranger),
  // founded tick, ended tick (-1 alive), way (0 start, 1 alone, 2 with workers),
  // queens so far, most adults
```

The order of work is at the end of `inheritance-and-lab.md`.

## Least sure

- Whether nests that share trails and food stay apart. The model has no map.
- 300 adults, the 1 in 8, and queen life are choices for watching, not biology.
