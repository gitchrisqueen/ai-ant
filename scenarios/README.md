# scenarios

The behaviour tests, the speed benchmark, and the one WebAssembly loader.

| File | What it holds |
|---|---|
| `host.mjs` | `loadEngine(bytes)`. The only code that touches WebAssembly memory |
| `scenarios.mjs` | The behaviour tests and their pass rules |
| `lib.mjs` | Shared measurements and world setup |
| `run.mjs` | Runs the tests and the benchmark |
| `launch-results-v9.json` | The full run behind the root README's table: rules version 9, 10 seeds |
| `launch-bench.json` | The step-time run the home page quotes |
| `valleys.mjs` | The Valleys experiment: choosing whole colonies, with a random-parent control. CI does not run it |
| `valleys-results.json` | The full Valleys run on the one-queen engine: the rule failed |
| `foreign-scent.mjs` | The measurements of the `foreign-scent` test, and the same colonies on the full map. CI does not run the full map |
| `valleys.test.mjs` | Repeatability and control tests for `valleys.mjs` |
| `founding.mjs` | The five tests of a nest that splits (key 45, [`founding.md`](../docs/founding.md#7-first-step-a-nest-splits)). CI does not run it |
| `rules-table.mjs` | Which rule each behaviour needs: [the plan and the table](../docs/research/rules-table.md). CI does not run the table |
| `rules-table.test.mjs` | Tests of its counting and of the switched-off rules |
| `bench.mjs` | Tick time at several colony sizes |
| `fit/fit_founder.py` | Recreates the starting network weights in `core/brain.blood` |

From the repository root, after `./dev wasm`:

```bash
node scenarios/run.mjs --no-bench                 # all tests, 10 seeds (minutes)
node scenarios/valleys.mjs --jobs 3               # Valleys, 20 lines, 20 minutes, writes build/valleys-results.json
node scenarios/run.mjs --only trail --no-bench    # one test
node scenarios/run.mjs --quick                    # smoke run, 3 seeds and a small world
```

Results go to `build/scenarios.json` and `build/bench.json`. The command exits 1 if a test fails.
The page, the Arena and CI depend on `host.mjs`.

CI compares every scenario with [`baseline.json`](baseline.json). A scenario marked `pass` must pass, or nothing merges.
One marked `known-failure` is the test of a rule that is not in the engine yet, or that did not work. When it starts to
pass, CI prints a notice, and a separate pull request changes its mark to `pass`. If a `pass` scenario fails on `main`,
revert the change that broke it.

## `queen`: one queen, workers never breed

The test sets key 9 = 2 itself, before the first step. One colony per world, both brains (rules and network),
10 seeds, 10,800 ticks, default settings unless said. A smoke run uses 2,700 ticks. Each brain must pass all five:

- **Workers come from the queen.** With key 3 = 0, every gene of every sampled worker is exactly (A + M) / 2 or
  (B + M) / 2 in 32-bit floats, for all 72 genes. Living ants are sampled every 600 ticks. Every seed must
  sample at least 20 different ants born after the start, and at least one of them has genes from both.
- **Workers never breed.** The highest generation is 0 at every sample, with key 3 = 0 and at its default. The
  queen's daughters are generation 0; a worker's young would be 1.
- **The queen never changes.** Her 216 numbers are the same at every sample as at the start, in every seed,
  with key 3 = 0 and at its default.
- **Genes stay still.** At the default key 3, take each gene's average over the living ants at the end minus
  the start. The mean of that over the 10 seeds is at most 0.005 either way, for each of the 72 genes. A seed
  with no living ant fails this.
- **The colony lives.** At the default key 3, at least 50 ants are alive at the end in at least 90% of seeds.

`inherit-selection` was removed: it never passed, and one queen replaces that rule. The engine no longer has the
rule in which workers bred.

## Valleys (`valleys.mjs`)

Ten small colonies live one season. The three with the most stored food found the next ten. The control uses the
same worlds, seeds and breeding draws, with the three parents drawn by lot. Each colony gets the same food to raise
its first ants, so faster ants mean fewer ants. The settings come from [`docs/design.md`](../docs/design.md); the
rest are listed as `CHOICES` in [`valleys.mjs`](valleys.mjs). The pass rule is `PASS_RULE` there: in both near and
far worlds, the speed gene differs from the control in the same direction in at least 16 of 20 lines. "Adapted to
this place" also needs each line to do best at home, in at least 16 of 20 lines in each world.

A colony has one queen. All three of her gene sets are the colony's genes, so every worker carries them too.
Choosing colonies chooses queens. An earlier run, on the engine where workers bred, used line seeds 2001 to 2020.
It passed the main rule and failed the "best at home" check
([issue 20](https://github.com/gitchrisqueen/ai-ant/issues/20)). This run uses seeds 3001 to 3020 and the same rule.

### Result: failed

Run on 2026-12-29, 20 lines, 8 generations. The rule was committed and pushed before the run (`d8fd415`). Every
line's numbers are in [`valleys-results.json`](valleys-results.json).

| Check | Result | Needed | Verdict |
|---|---|---|---|
| Near food: speed gene, selected against random parents | lower in 20 of 20 lines (means 0.665 and 0.801) | 16 the same way | pass |
| Far food: the same | lower in 15 of 20, higher in 5 (means 0.703 and 0.784) | 16 the same way | **fail** |
| Near line beats far line on near food | 13 of 20 | 16 | **fail** |
| Far line beats near line on far food | 13 of 20 | 16 | **fail** |

The main rule needs both near and far food to pass, so it **failed**. We do not claim that the colonies evolved or
adapted to their place: this run gives no evidence that colonies adapt to their valley.

To repeat it, from the repository root:

```
./dev wasm
node scenarios/valleys.mjs --jobs 3
```

It writes `build/valleys-results.json`. The saved file is a copy of that output, with the engine commit and the
number of jobs added afterwards. The seeds and settings are fixed in the script, so on the same engine the numbers
should match; the time stamp and run time will differ.

- **Engine:** commit [`d8fd415`](https://github.com/gitchrisqueen/ai-ant/commit/d8fd415e997bed3a7669ad1d9e8cae26941a505a),
  which holds the rule and the engine of the run. The run used a module with SHA-256
  `b09320f8b6cff1e919ce96fe2a3e91028f40ca4f8a36659ff738556fb8c9d220` (`wasmSha256` in the results file). A later engine
  builds another module and may give other numbers.
- **Time:** 1151 seconds with `--jobs 3`. The number of jobs changes only the time.

Even a pass would not be natural selection: we pick the winners, as a breeder does.

## `dig-size` and `dig-branches`: ants dig a nest

Both rules are from [issue 28](https://github.com/gitchrisqueen/ai-ant/issues/28). One colony per world,
key 5 = 0 (no ant forages), key 22 = 1 (the crew is held), 24,000 ticks, default settings otherwise. The ten
fixed seeds 101 to 110 are the worlds 1001 to 1010. A smoke run uses 2,400 ticks. Cells dug do not count the
starter shaft. An engine that refuses key 21 fails both.

`dig-size` needs all four:

- **Size grows, then stops.** With 50, 100, 200 and 400 ants, the least-squares slope of ln(cells dug) on
  ln(ants) is 0.8 to 1.2, and the nest grows less than 5% from tick 18,000 to 24,000 at every ant count.
  At least 8 of 10 seeds pass both.
- **Control, no senses (key 21 = 3).** The same test passes in fewer than 8 seeds.
- **Control, always digging (key 21 = 2).** The same test passes in fewer than 8 seeds.
- **The population is held.** Every run ends with the ants it started with.

`dig-branches` needs all three. A nest is branched if it has at least 2 side arms. An arm is a dead end that you
walk back at least 10 cells from before you meet the way to a deeper dead end. Of equally deep dead ends,
one counts as the deeper, so the deepest dead end of a nest is never counted.

- At least 8 of 10 nests with 400 ants are branched.
- At most 3 of 10 nests with 50 ants are branched.
- Every run ends with the ants it started with.

## spider-group

One colony of rules ants, `maxAnts` equal to the start count, key 5 = 1, and one spider released with input 6
40 units from the nest. The run lasts until the spider is gone, at most 2,700 ticks. A spider counts as killed
only if the engine counts it: stats slot 23 (`ant_read_stats` with room for 24), the spiders killed in the world.

- 40 ants kill it in at least 9 of 10 seeds, and 6 ants in at most 1.
- With key 13 = 0 (ants may not fight), 40 ants kill it in none, and no ant is ever coming or biting.
- Only ants that can sense the spider fight it. After every tick, every ant whose mood byte
  (`ant_read_moods`) is coming or biting must be within 24 units of a spider (`ant_read_creatures`), and every
  40-ant run must have such an ant. This rests on the moods the engine reports.
- Paired, so that it is the ants nearby that count and not the colony. A colony of 200 goes to a heap 170 units
  away. The first forager 115 to 135 units from the nest with 19 others within 16 units on each axis is the subject,
  looked for every 150 ticks. A spider is released 20 units from it, and one tick later it comes or bites. In a
  second copy of the same world, every other ant within 72 units is removed just before the same spider arrives,
  and the subject flees. Every seed must have a subject.

The spider's numbers are choices of this model, not measurements. One idea has a source: in the ant *Lasius
niger*, an ant became more aggressive with more nestmates around it, and ants differed among themselves
([Sakata and Katayama 2001](https://doi.org/10.1046/j.1440-1703.2001.00404.x), abstract only, which is also in
[Crossref's record](https://api.crossref.org/works/10.1046/j.1440-1703.2001.00404.x)).

An engine without a spider refuses input 6, and every clause fails.

## full-map

The pass test of [issue 75](https://github.com/gitchrisqueen/ai-ant/issues/75), written before the fix. Two
colonies on the full map, worlds 601 to 610, walls of radius 8, six minutes.

| Clause | Holds when |
|---|---|
| `edgeWalls` | With 256 walls along the top and bottom edges, a new heap appears in every two minutes and both colonies are alive at the end, in at least 9 of 10 |
| `addByHand` | 256 walls still let food be added, and 256 heaps still let a wall be added, in 10 of 10 |
| `spreadWalls` | With walls spread over the map until no more are accepted, a new heap appears in every two minutes, in 10 of 10 |

The issue also asks that a world which never reaches a limit keeps its `ant_hash`. A scenario sees one engine
only, so the merge gate's default check and the pull request's hash comparison cover that.

## turn-at-edges

The pass test of [issue 82](https://github.com/gitchrisqueen/ai-ant/issues/82), written before the change. Two
colonies on the full map, one with the rules brain and one with the network, worlds 701 to 710. Each world runs
9,000 ticks without walls, then a new one runs 3,000 ticks with 68 walls asked for, some against the edge and in a
corner. The test follows every ant outside a nest on every tick.

| Clause | Holds when |
|---|---|
| `turnsInLimit` | No ant turns more in one tick than its own turn rate plus its wander, in 10 of 10. The tick on which it picks up or drops food is left out |
| `staysOnMap` | No ant is nearer than 2 units to the edge, or inside a wall, in 10 of 10 |
| `neverStuck` | No ant stays within 4 units of one place for more than 252 ticks: two full circles for the slowest turner |
| `edgeNotCrowded` | Without walls, ants are within 20 units of the edge for at most 5% of their time |
| `foodComesHome` | Without walls, the median food delivered by both colonies is at least 4,653 |
| `coloniesLive` | With and without walls, both colonies have at least 50 ants at the end, in at least 9 of 10 |

The limits come from the engine at `f3f6b38`, worlds 701 to 704: 2.46% of the time near the edge, where an even
spread is 9.91%, and 5,170 loads a world. The limit for the edge is about twice that share. The limit for food is
90% of that amount.

An ant still turns round in one tick when it picks up food and when it drops food in the nest. The test reports the
largest such turn and does not judge it. A version in which ants also turned slowly there was tried (branch
`exp/turn-at-food-and-nest`, commit `183ffc6`). In `growth`, seeds 101 to 110, the fed colony ended with a median of
1,275 ants instead of 1,806, about 29% fewer, and the clause `hungerKills` held in 6 of 10 seeds, where it needs 8.

## nurses

The pass test of [issue 71](https://github.com/gitchrisqueen/ai-ant/issues/71), written before the engine had
nurses, with the issue's limits. Keys 23 and 24 at 1, the default colony alone on
640 x 400 for 7,200 ticks, worlds 1601 to 1610, shares outside (key 5) of 0.1, 0.25, 0.35, 0.5, 0.7 and 1.
**Near**: six heaps of 40 on a ring of 70 to 135 and one more every 8 s. **Far**: one heap of 6,000, 230 units
left or right. A run is scored `food^0.4 x adults^0.4 x lives^0.2`; the best share is the one with the highest
mean score over the seeds.

| Clause | Holds when |
|---|---|
| `bestInside` | In both worlds the best share is neither 0.1 nor 1 |
| `farNotLower` | The best share is at least as high in Far as in Near |
| `allOutLoses` | In both worlds, share 1 scores at least 10% under the best share in 8 of 10 seeds |
| `defaultGrows` | At share 0.35, more adults at the end than at the start on average, in both worlds |
| `defaultLives` | At share 0.35, the colony is alive at the end in 10 of 10 |

An earlier version of this scenario left body price (key 23) off, on worlds 1101 to 1110, because the first body
price failed its own test. A second version, judged on speed and not on scent, later passed
([body-price](#body-price)), so key 23 is on, as the issue's test asks. The limits did not change.

The issue also asks that key 24 off keeps every `ant_hash`. The pull request's hash comparison covers that.

## foreign-scent

The pass test of part 2 of [issue 83](https://github.com/gitchrisqueen/ai-ant/issues/83), written before the trait.
Gene 67 is the inherited reaction to the other colony's scent: -1 avoids it, 0 ignores it, 1 approaches it. Two equal
colonies have the same founder genes, and only gene 67 changes. An engine without the trait fails every clause.

**The short version, in CI.** 640 x 400, 3,600 ticks, worlds 1301 to 1310 and 1401 to 1410. The starting heaps are
removed and new food appears at the normal rate all over the field, so the colonies meet early.

**The quick run** (`--quick`) uses three worlds, 1301 to 1303: one world for each of its three seeds, and not two.
The full run uses all 20. With three worlds, `noSideWins` asks for 1 or 2 points of 3, so equal colonies miss it by
chance in 1 of 4 cases at each of the three values. `avoid` needs all 3 worlds to be lower. It is a smoke run and no
verdict: only the 20 worlds judge the trait.

**The full map, by hand.** `node scenarios/foreign-scent.mjs`: 1024 x 640, 10,800 ticks, default food, worlds 1501
to 1520. The first five clauses must hold there too, or the trait has not passed.

Shared ground: squares of 16 units, and for each square the smaller of the two colonies' shares of their ants outside
the nest. The sum is 1 if both spread alike and 0 if they never use the same square. It is taken after tick 900 in
the short version and after tick 3,600 on the full map.

| Clause | Holds when |
|---|---|
| `avoid` | Mean shared ground at -1 is at most 80% of that at 0, and lower in at least 14 of 20 worlds |
| `approach` | Mean shared ground at 1 is at least 120% of that at 0, and higher in at least 14 of 20 worlds |
| `noSideWins` | At -1, 0 and 1, colony 0 (always on the left) scores 5 to 15 of 20 points |
| `survives` | At -1 and at 1, at most one colony fewer than at 0 has 50 ants or more at the end |
| `foodHolds` | At -1, both colonies together bring home at least 90% of the food at 0 |
| `zeroStays` | Without founder genes, gene 67 is exactly 0 in every living ant after 2,100 ticks, with key 3 at 1, in 10 of 10 |
| `oneColonySame` | One colony alone has the same ants and the same stats at -1, 0 and 1, in 10 of 10 |

**Why 80% and 120%.** On worlds 2001 to 2010, with these starting conditions, the ants shared 12.8% of the ground,
with a standard deviation of 3.7 points. Two means of 20 worlds then differ by chance by 1.2 points, which is 9% of
12.8%. A change of 20% is about two such steps, and the count of worlds must agree. These numbers are from the engine
before [issue 82](https://github.com/gitchrisqueen/ai-ant/issues/82) changed how ants turn, commit `c8f2a94`. With
today's engine the same ten worlds give 14.3% with a standard deviation of 5.4 points, so 20% is about 1.7 steps. The
limits did not move.

**Why the food may fall by 10%.** Ants that turn away from foreign scent leave some food to nobody, so a loss is
expected. On the same ten worlds and commit `c8f2a94`, the two means differ by chance by about 2.4% (standard
deviation 7.4% between worlds). With today's engine it is 4.4%. A loss above 10% would be a clear price for the whole
field, and too high for a trait that is about where ants walk. The food at 1 has no limit and is reported: walking
into foreign ground may well cost food.

**One avoids, the other ignores.** The full map also runs this pair, once on each side. It is not a clause.
The limit set before the run: avoiding may be proposed as the starting value only if the avoiding colony brings home at
least 90% of what a colony brings home when both ignore. The result comes with the trait.

That a value of 0 gives the `ant_hash` of the engine before the trait is checked by the merge gate's default check and
in the pull request, because a scenario sees one engine only.

## nest-walk

The pass test of the first step of [issue 29](https://github.com/gitchrisqueen/ai-ant/issues/29), written before
the engine had it: ants enter and leave the nest on foot (key 31). One colony on 1024 x 640, `maxAnts` 5000,
worlds 101 to 110, 18,000 ticks, key 2 at 0.2, key 5 at 0.35, key 21 at 1. Key 31 at 1 is compared with 0 in the
same world. It expects no gain, only no loss. It needs all four:

- **Keeps ants and food.** In at least 8 of 10 worlds, both: at least 80% of the mean adults over the last 3,000
  ticks, and at least 90% of the food delivered.
- **Repeatable.** In all 10, the same `ant_hash` twice.
- **One cell a tick.** In all 10, no ant that stays in the slab moves more than one cell in a tick. On the heap the
  row is where the heap ends, so only the column counts there.
- **Ages inside.** In all 10, every ant in the slab grows older every tick.

The last three are judged with key 31 at 1.

## nest-room

The pass test of the second step of [issue 29](https://github.com/gitchrisqueen/ai-ant/issues/29), written before
the engine had it: food lies in the cells of the nest (key 32). One colony on 1024 x 640, `maxAnts` 5000, worlds
301 to 310, 18,000 ticks, key 2 at 0.2, key 5 at 0.35. Each world is run as **room** (keys 21, 31 and 32 at 1),
**no digging** (21 at 3, so no ant senses another and none digs) and **walking** (21 and 31 at 1). Adults are the
mean over the last 3,000 ticks. It needs all four:

- **Digging gives ants.** In at least 8 of 10 worlds, room has at least 10% more adults than no digging.
- **Keeps ants and food.** In at least 8 of 10 worlds, both: room has at least 80% of the adults and 90% of the food
  delivered of walking.
- **Repeatable.** In all 10, room gives the same `ant_hash` twice.
- **Cells hold.** In all 10, room, every 100 ticks: no cell above 8 loads, food only in open cells, and the loads in
  the cells minus the store between -0.001 and 1.001.

A run with digging only (key 21 at 1) is reported beside them and not judged.

## body-price

The pass test of [issue 70](https://github.com/gitchrisqueen/ai-ant/issues/70). One colony on 640 x 400 for
7,200 ticks, worlds 811 to 820, key 23 = 1, no new food but what the world adds. **Near** is Meadow: six heaps of
40 on a ring of 70 to 135 and one more every 8 s. **Far** is one heap of 6,000, 230 units left or right. A run is
scored `food^0.4 x adults^0.4 x lives^0.2` (arena-scoring, section 2; the reference colony only scales the scores
of one world, so it is left out, and so is its cap). The best speed of a world is the one with the highest mean
score over the seeds.

| Clause | Holds when |
|---|---|
| `bestSpeedMoves` | The best speed (0, 0.2 ... 1) is higher in Far than in Near by at least 0.2 |
| `fastLosesNear` | In Near, speed 1 scores at least 5% under the best speed in 8 of 10 seeds |
| `fastLosesFar` | In Far, speed 1 scores under the best speed on average |
| `offIsSame` | Key 23 set and cleared before the first step gives the `ant_hash` of a world that never had it |
| `sameHashTwice` | The same seed and setup give the same `ant_hash` twice |

**The issue's test 3, on scent, is not a clause.** It asked that the best scent (0, 0.5, 1 or 2) be lower in Near
than in Far, and that 2 score at least 10% under the best in 8 of 10 seeds in both. It failed in two rounds of
trials: scent showed no clear best value that moves with the distance of the food, and we stopped after two tries.
The issue says what follows when only test 3 fails: the weight of scent goes back to 0.5. The scent numbers are
still measured and reported in the summary line.

The issue also asks that key 23 off keeps the `ant_hash` of the engine before the price. A scenario sees one engine
only, so the merge gate's default check and the pull request's hash comparison cover that.

## A nest splits (`founding.mjs`)

The pass lines are those of [`founding.md`](../docs/founding.md#7-first-step-a-nest-splits), for seeds 101 to 110. Each run of
one hour of the world is long, so split the work and join the parts:

```bash
./dev wasm
node scenarios/founding.mjs --shard 1/4 --out build/founding-1.json   # and 2/4, 3/4, 4/4
node scenarios/founding.mjs --join build/founding-*.json
```

The speed test does not use the default start, which never reaches 5,000 ants with 8 nests. It starts with 7,000 ants,
room for 8,000, and puts food beside every nest. It counts only the stretches with 8 nests and at least 5,000 live
ants:

```bash
node scenarios/founding.mjs --only speed --seeds 101
```

### Result

Seeds 101 to 110, scenario as at commit `c0ce281`, engine module SHA-256 `6418cbe59892…`, played by the maintainer
thread:

| Test | Result | Needed | Verdict |
|---|---|---|---|
| A nest splits | 10 of 10 | 9 | pass |
| Honest count | 10 of 10 | 10 | pass |
| Off means off | 10 of 10 | 10 | pass |
| Never empty | 10 of 10 | 10 | pass |

The speed line is not part of that run. One run of the speed command on seed 201, on a shared Linux server with one
processor, gave a median of 2.16 ms and a worst of 2.49 ms per tick, with 8 nests and at least 5,909 live ants. The
line is under 4 ms on a laptop, and no laptop was timed.
