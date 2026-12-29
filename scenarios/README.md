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
| `valleys.test.mjs` | Repeatability and control tests for `valleys.mjs` |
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

An engine without a spider refuses input 6, and every clause fails.

## full-map

The pass test of [issue 75](https://github.com/gitchrisqueen/ai-ant/issues/75), written before the fix. Two
colonies on the full map, worlds 601 to 610, walls of radius 8, ten minutes.

| Clause | Holds when |
|---|---|
| `edgeWalls` | With 256 walls along the top and bottom edges, a new heap appears in every two minutes and both colonies are alive at the end, in at least 9 of 10 |
| `addByHand` | 256 walls still let food be added, and 256 heaps still let a wall be added, in 10 of 10 |
| `spreadWalls` | With walls spread over the map until no more are accepted, a new heap appears in every two minutes, in 10 of 10 |

The issue also asks that a world which never reaches a limit keeps its `ant_hash`. A scenario sees one engine
only, so the merge gate's default check and the pull request's hash comparison cover that.

## scents-weaken

The pass test of part 1 of [issue 83](https://github.com/gitchrisqueen/ai-ant/issues/83), written before the rule.
Two colonies on the full map, 10,800 ticks, key 30 at 1 against key 30 at 0. The worlds are 1101 to 1110 and
1201 to 1210. A smoke run uses 5,400 ticks. An engine that refuses key 30 fails every clause.

Shared ground is measured on the ants, not on the scent, because the rule removes scent by itself. The map is
divided into squares of 16 units. For each square, take the share of each colony's ants outside the nest that were
there, and keep the smaller share. The sum is 1 if both colonies spread alike and 0 if they never use the same
square. It is taken over windows of two minutes, without the first.

| Clause | Holds when |
|---|---|
| `lessShared` | The mean shared ground with 1 is at most 80% of that with 0, and it is lower in at least 14 of 20 worlds |
| `noSideWins` | Two equal colonies: colony 0, which is always on the left, scores 5 to 15 of 20 points |
| `mirrorIsFair` | 140 ants against 60: the large colony's score on the left and on the right differs by at most 4 of 10 points |
| `survives` | Colonies with 50 ants or more at the end: at most one fewer than with 0, over all worlds |
| `foodHolds` | Both colonies together bring home at least 90% of the food they bring home with 0 |
| `offIsOff` | Key 30 set to 1 and back to 0 gives the `ant_hash` of 0, and 1 gives another, in 10 of 10 |
| `oneColonySame` | A world with one colony has the same `ant_hash` with 0 and with 1, in 10 of 10 |

**Why 80%.** On worlds 2001 to 2004, at the length of this test, the engine without the rule shared 12% to 19% of
the ground, 15% on average, with a standard deviation of 3.2 points between worlds. Two means of 20 worlds then
differ by chance by about 1 point (one standard error). A fall of 20% is 3 points, three standard errors.

**Why 5 to 15.** A fair coin gives fewer than 5 or more than 15 heads in 20 throws in 1.2% of cases.

Side and colony number always change together here, because the engine puts colony 0 on the left. A unit test in
`core/` separates them. A scenario sees one engine only, so the comparison with the engine before the rule is made
by the merge gate's default check and in the pull request.
