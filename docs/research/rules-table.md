# Which rule is needed for which behaviour

[Issue 107](https://github.com/gitchrisqueen/ai-ant/issues/107). This serves question 1 in [`scope.md`](../scope.md):
how do many ants with simple rules act like one colony?

**The claim, which can fail:** each of three rules is needed for at least one of three behaviours. The rules are laying
scent, scent fading and wandering.

**The limit of any answer here:** the table shows what this program needs, not what real ants need.

## Plan

This plan was committed before any run on the test seeds. The limits and seeds do not change after it.

### The colony

The engine's default rules brain and default settings, one colony. One change is made in every run, with and without
a rule: the queen's three gene sets are replaced by their average. This lets the test change one gene and nothing else.

### Switching a rule off

No engine change. Each row changes one thing.

| Rule | Setting | What it switches off, and what it does not |
|---|---|---|
| Laying scent | key 6 = 0 | No ant lays food scent or home scent. So the fields stay empty |
| Scent fading | key 1 = 0 | Scent no longer loses strength. It still spreads to the next cells, a cell still holds at most 1, and very small values still become 0 |
| Wandering | gene 4 = 0 in the queen's genes | **It cannot be switched off.** It is only made weaker |

Wandering is a random turn in each tick, of at most `0.04 + 0.20 × gene 4` radians either way. The default gene is
about 0.25, so about 0.09. At gene 4 = 0 it is still 0.04. Workers born later can differ from the queen by a small
mutation, so their gene 4 is at most 0.0126, and their turn at most 0.043. A "not shown" in this row says nothing
about a colony with no wandering at all.

### The three behaviours

Each gives one yes or no for each seed.

**A trail forms.** World of 1024 × 640, 200 adults, one heap of 20,000 at 200 units from the nest, no other food.
Look every 60 ticks from tick 1,350 to tick 2,700. Take the searching ants that are more than 40 units from both the
nest and the heap. **Yes** when at least 0.35 of them, over all looks, are within 30 units of the straight line from
nest to heap. Carrying ants are not counted: they know the way to the nest without scent.

**The nearer food is chosen.** The same world with two heaps of 20,000 on opposite sides, at 130 and 250 units. The
near one is right of the nest for odd seeds and left for even seeds. Count the loads brought home from tick 1,800 to
tick 3,600, and which heap each came from. **Yes** when at least 0.67 of them came from the near heap.

**A new route after the old one closes.** The Arena world "Two routes" ([`arena-worlds.md`](arena-worlds.md)), the
colony alone on the left. The near gap in the walls closes between 80 and 120 seconds. **Yes** needs both:

- An old route: in the 20 s before closing, at least 96 loads came through the near gap, and more than through the far
  gap.
- A new route: some 20 s that end within 120 s of closing bring through the far gap at least half as many loads as
  came through both gaps in the 20 s before closing, and at least 48.

So a colony with no old route gets a "no". The output shows the loads before closing and after, so the two cases can
be told apart.

### The rule for "needed"

20 test seeds, 10701 to 10720. Each seed is run with the full colony and with each rule switched off. A rule is
**needed** for a behaviour when in at least 17 of the 20 seeds the full colony says yes **and** the colony without the
rule says no. Else the cell reads **cannot tell** when the full colony itself said yes in fewer than 17 seeds, and
**not shown** when it said yes in 17 or more. "Not shown" does not mean "not needed".

We chose this yes-and-no pair over "worse by a fixed amount". It asks the question of the issue, whether the behaviour
is still there, and needs one limit for each behaviour and not a second one for the difference.

The claim **holds** when each of the three rows has at least one "needed". Else it **fails**.

### How the limits were set

On other seeds, 10751 to 10760, with the full colony only. No colony with a rule switched off was run before the
limits were fixed. Each limit is 0.9 times the full colony's lowest value on these seeds, rounded down.

| Measure | Lowest of the full colony | Limit |
|---|---|---|
| Share of searching ants on the line | 0.3970 | 0.35 |
| Share of loads from the near heap | 0.7522 | 0.67 |
| Loads through the near gap in the 20 s before closing | 107 | 96 |

Every tuning seed is in [`rules-table-tuning.txt`](rules-table-tuning.txt), made with
`node scenarios/rules-table.mjs --tune`. It lists each seed with two decimals and the lowest values with four.

The engine of these runs has SHA-256 `04d510daf6bdf1e8e7bf54d17413a9f19c313f763ce774090215ada0f2f008ab`, built from
commit `a82f681`.

## Result: the claim failed

Run on 2026-12-30 on the test seeds, after the plan (commit `abbb35e`) was pushed. Only laying scent was needed
for any behaviour.

| Switched off | A trail forms | The nearer food is chosen | A new route after the old one closes |
|---|---|---|---|
| Laying scent (key 6 = 0) | **needed**, 19 of 20 (yes: full 19, without 0) | **not shown**, 0 of 20 (yes: full 20, without 20) | **needed**, 20 of 20 (yes: full 20, without 0) |
| Scent fading (key 1 = 0) | **not shown**, 0 of 20 (yes: full 19, without 20) | **not shown**, 0 of 20 (yes: full 20, without 20) | **not shown**, 0 of 20 (yes: full 20, without 20) |
| Wandering, weakened only (gene 4 = 0) | **not shown**, 5 of 20 (yes: full 19, without 14) | **not shown**, 0 of 20 (yes: full 20, without 20) | **not shown**, 0 of 20 (yes: full 20, without 20) |

The number before "yes" counts the seeds where the full colony said yes and the colony without the rule said no.

| Switched off | Share of searching ants on the line | Share of loads from the near heap | Best 20 s of loads through the far gap |
|---|---|---|---|
| Nothing (full colony) | 0.45 | 0.79 | 148 |
| Laying scent | 0.08 | 0.92 | 11 |
| Scent fading | 0.55 | 0.77 | 160.50 |
| Wandering, weakened only | 0.38 | 0.79 | 141.50 |

These are medians over the 20 seeds.

Every seed is in [`rules-table.txt`](rules-table.txt). To make it again, from a checkout with the engine of commit
`a82f681`:

```bash
./dev wasm
node scenarios/rules-table.mjs
```

The script of the run is commit `d1cf46b`. It was run twice from nothing and gave the same output, byte for byte. Both
runs used `--resume`, which saves each seed, because they were run in parts.

## What it means

**Laying scent holds the trail up.** Without it, 0.05 to 0.13 of the searching ants were on the line. With it, the
median was 0.45.

**The "needed" for a new route says less than it seems.** Without scent, no seed had an old route to lose: 12 to 48
loads came through the near gap in the 20 s before closing, where the limit is 96. So the table shows that this colony
needs scent to have a busy route at all. It does not show that scent is what finds the second one.

**The nearer heap wins without scent too.** A nearer heap is found more often and the trip is shorter. Without scent
the share from the near heap was even higher. But the colony brought home fewer loads: the median of the per-seed
totals was 764.5, and 1347 with scent. This measure shows where the food came from, not that the colony compared the
two heaps.

**Scent fading was not shown to be needed for any of the three.** No seed had a yes with fading and a no without it.
Fading is slow at the default, and scent also thins because it
spreads. A guess, not tested: in runs this short, that is enough.

**Weaker wandering changed little.** The trail cell had 5 of 20 seeds, far from 17. This says nothing about a colony
with no wandering at all, which today's settings cannot make.

**Not tested:** longer runs, two rules off at once, other distances and other worlds, the network brain, and the page
with digging on.

The table shows what this program needs, not what real ants need.
