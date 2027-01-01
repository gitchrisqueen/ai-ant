Status on 2027-01-01: the pilot and the main run are done ([main-run.md](main-run.md)). The clocks are not part of their claims.

# What the Arena should claim

2026-12-31 (UTC). Measured on tuning seeds first. Then tested once on 20 new seeds: **all seven lines passed.** Two of them
pass easily, so read [what the lines are worth](#what-the-lines-are-worth).

> **The thesis.** No setup is best at everything. A colony that grows fast needs longer to bring food home. So the Arena
> ranks each task on its own, by the time a colony needs, and never adds the times up.

**The owner's question** was whether to rank colonies by the time they need to reach goals, and not by the end result.
**The answer: yes, one ranking for each task, but no sum.** Added up, the times tell strong setups apart much worse than
today's end score. One by one, they rank steadily and show something that the end score hides: the setup with the best end
score is the slowest of 14 at finding a new way. Two colonies on one field still need one winner, and there the end score
stays.

A **setup** is the file that a person or an AI writes before the match. The **end score** is
[today's formula](../arena-scoring.md#2-the-formula): food, colony size and long lives. We do not use the word
intelligence. We say how fast a colony reaches a goal, because that can be measured.

## How ant researchers measure a colony

| Work | What is timed or counted | What it means for us |
|---|---|---|
| Moving house, [Stroeymeyt 2010](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0013059) | Time to discovery, to the first carrying, and to the end of the move. Apart from that: how much of the colony is in the better nest | Several clocks, and quality is counted on its own |
| Speed against accuracy, [Franks 2003](https://doi.org/10.1098/rspb.2003.2527) (abstract) | Under harsh conditions colonies choose faster and choose worse | Fast alone is not good |
| Better food source, [Grüter 2012](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0044501) | Ants at each feeder every 2 minutes. Most ants had moved to the better one within 10 minutes on average, if the first was crowded | The time to switch can be measured. Our "new way" is close to it |
| Changed maze, [Reid 2011](https://doi.org/10.1242/jeb.048173) (abstract) | Whether colonies still solve a maze after paths are closed and opened | A change in the world is a fair task |
| Foragers taken away, [Gordon 2013](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0063363) | Ants that come back per second in the first 4 minutes. Then returning ants were held back for 3 minutes. No recovery time is given | The rate is the basic number, and a recovery time is not standard |
| Success of colonies, [Gordon 2013](https://doi.org/10.1038/nature12137) (abstract) | Daughter colonies. The successful ones forage less on dry days | More work is not always better |

Outside biology, [a benchmark for search programs](https://numbbo.github.io/coco-doc/perf-assessment/) prefers the time to a
target over the result at a fixed time, because "twice as fast" is easy to understand. It counts the time of failed runs too.

**Not opened:** the double-bridge paper (Goss 1989) and a study of removed foragers (Pinter-Wollman 2013). Both came as files
that we could not read, so nothing here rests on them. The three abstracts were read as abstracts only.

## What was measured

The candidates and six lines were [committed before the first match](thesis/criteria.md). Then 58 setups each played alone:
14 strong ones, 30 random ones and 14 others, in the four worlds of the Arena on 8 seeds. That is 1,856 matches. The default
colony played 16 more on 4 other seeds, to set the targets: 1,872 in all. "Told apart" means
that the difference of two setups is larger than the noise between seeds (95% range).

| Candidate | Strong pairs told apart | Random pairs | Rank correlation with the end score | Everything at maximum is behind |
|---|---|---|---|---|
| **A. End score (today)** | **68.1%** | 83.7% | 1 | 8 of 8 seeds |
| B. Time to six goals, added up (the owner's idea) | 17.6% | 76.6% | 0.75 | 8 of 8 |
| C. Time after a change only | 29.7% | 72.9% | 0.15 | 8 of 8 |
| D. Share of ants on the better way | 26.4% | 21.1% | 0.07 | 0 of 8 |

**B, C and D fail line 1.** They had to tell 10 points more pairs apart than A. No candidate passed, so A still decides a match.
B also failed two other lines. Two goals were reached in only 62.5% and 79.5% of the strong setups' matches (80% needed),
and no pair was clearly in the opposite order. "Back at the earlier rate" is a trap: a random setup that scores 338 came first.

## Why the sum fails, and what it hides

This part was found on the tuning seeds, **after** the lines were judged. That is why it got a test on new seeds.

- **The goals pull in opposite directions.** In the strong group, the rank correlation between growing fast and
  hauling fast is -0.61, and with lean times -0.71. In a sum they cancel out.
- **Fast growth has a price.** The five fastest growers need 25.8% (5.9 to 45.7) more time to haul food than the five
  slowest, and 18.0% (7.7 to 28.4) more in lean times.
- **The end score is mostly about size.** Colony size alone tells 89.0% of strong pairs apart, food alone 64.8%.
- **Time is not sharper in general.** For hauling it tells more pairs apart than the count at the end (49.5% against
  30.8%). For the new way it is worse (48.4% against 62.6%). For the other three it is level or a little worse.
- **Another way to add up does not help.** The five clocks as one number of ratios tell 30.8% apart.
- **One by one, the clocks rank steadily.** Two halves of the seeds give nearly the same order: the rank correlation is
  0.73 (haul), 0.78 (lean times), 0.83 (new way), 0.89 (gather) and 0.98 (grow). The end score has 0.91.
- **The choice of the strong group helps the end score a little.** Among the 10 AI answers alone, which nobody picked by
  score, it tells 53.3% of pairs apart. There the clocks for gathering (62.2%) and growing (97.8%) do better, and the
  other three do worse. The five times added up still do worst (22.2%).

| Setup | End score | Haul | Gather | Grow | New way | Lean times |
|---|---|---|---|---|---|---|
| `best-rules` | 1,122 (1st) | 68 s (7th) | 151 s (10th) | **66 s (1st)** | 135 s (**14th**) | 145 s (11th) |
| `haiku-3` | 1,078 (3rd) | 67 s (6th) | 154 s (13th) | 117 s (6th) | **63 s (1st)** | 126 s (7th) |
| `opus-1` | 1,042 (7th) | **63 s (1st)** | 144 s (4th) | 148 s (13th) | 90 s (10th) | **110 s (1st)** |
| `everything-at-maximum` | 289 | 105 s | never | never | 141 s | never |

Places are among the 14 strong setups. The likely reason is in the rules: larvae need nurses, so an ant that stays home to
nurse does not carry food. We built that rule. So this is a finding about our simulation, not about real ants.

## The result on new seeds

The lines [below](#the-test) were [frozen in public](https://github.com/gitchrisqueen/ai-ant/issues/196#issuecomment-8263124045)
before the first match. Then 1,200 matches were played on seeds 991001 to 991020.

| Line | Needed | Measured | |
|---|---|---|---|
| 1. Fast growers need more time to haul | 5%, range above zero | 18.4% (12.7 to 24.1) | pass |
| 1. The same in lean times | 5%, range above zero | 19.4% (12.6 to 26.2) | pass |
| 2. Most first places of one setup | at most 2 of 5 | 1 of 5 | pass |
| 3. The end-score winner is in the slower half | at least 2 tasks | 3 tasks | pass |
| 4. Everything at maximum is slower than the default | at least 4 tasks | 5 tasks | pass |
| 4. It has the lower end score | at least 18 of 20 seeds | 20 of 20 | pass |
| 5. Strong pairs told apart by the end score | 60% | 75.8% | pass |
| 6. Goals reached, the lowest of the five | 85% | 86.4% (new way) | pass |
| 7. Same order on both halves of the seeds, the lowest | 0.7 | 0.88 (gather and new way) | pass |

### What the lines are worth

The lines were written to catch one setup that wins everything. Two of them pass easily when no setup does. If all 14 setups
were equal and the tasks had nothing to do with each other, the chances would be:

- Line 2 (nobody is first in three or more tasks) passes 95.4% of the time.
- Line 3 (a given setup is in the slower half in two or more tasks) passes 81.3% of the time.
- Five different winners, as found here, come up 44.7% of the time. So that alone shows nothing.

**Line 1 carries the claim about growth.** For "no setup is best at everything" there is a better check. It was made after the
test, on the same matches. For each setup and task, the fastest rival was picked on one half of the seeds, and the two were
compared on the other half. **Each of the 14 setups is clearly slower than a rival in at least one task, in both halves.**

Only growing has a clear winner. In the other four tasks the first place is shared. The first and the second were picked on
the same 20 seeds, so the leads are a little too large:

| Task | Lowest mean | Lead over the next (95% range) | Not told apart from the first |
|---|---|---|---|
| Haul | `opus-2`, 69 s | 2.2 s (-1.7 to 6.1) | `haiku-1`, `haiku-2`, `haiku-3` |
| Gather | `best-fixed`, 141 s | 0.3 s (-2.2 to 2.7) | `opus-3`, `opus-1`, `opus-2`, `haiku-2` |
| Grow | `best-rules`, 65 s | 22.8 s (19.0 to 26.5) | nobody |
| New way | `sonnet-1`, 72 s | 1.5 s (-7.7 to 10.7) | `haiku-3`, `haiku-2`, `haiku-1`, `sonnet-4` |
| Lean times | `opus-1`, 108 s | 0.3 s (-0.4 to 0.9) | `opus-2`, `opus-3` |

`best-rules` has the best end score and grows fastest. It has the highest mean time of the 14 for the new way (136 s) and in
lean times (162 s).

Line 5 is easier with 20 seeds than with 8: more seeds tell more pairs apart. On the first 8 new seeds the end score tells
56.0% of the pairs apart, which is below the line. The numbers are in [weight-report.txt](thesis/weight-report.txt).

The seeds are new, but the setups are not. The test shows that the trade-off holds for these 14 setups in new worlds. It
does not show how other setups behave. Line 6 is close for the new way: about one match in seven does not reach that goal.

## What changes

The five rankings are in the [league's standings](../../arena/league/STANDINGS.md) and on the Arena page. The first ones
compare the six setups that ship with the Arena, on 10 seeds. `fast-scouts` is the fastest at three of the five tasks, but it
never grows to 210 ants and never finds the new way in time. In the matches it is fifth of six.

**Five tasks in the four worlds.** No world, no rule and no engine code changes.

| Task | World | The clock runs from | Until | A visitor sees |
|---|---|---|---|---|
| Haul | Far side | the start | 300 loads are home | A trail to big heaps at one edge |
| Gather | Meadow | the start | 1,100 loads are home | Many small heaps, found one by one |
| Grow | Meadow | the start | 210 ants are alive | The colony fills up |
| New way | Two routes | the near gap closes | 100 loads came home through the far gap | The trail breaks and a new one forms |
| Lean times | Feast and famine | the start | 690 loads are home | A rush, then crumbs |

- **Not reached.** The clock stops at the end of the match, and that time counts. The page says "not in time". The same
  holds for a colony that died out.
- **Five rankings by time.** Each setup plays the four worlds alone on 10 fixed seeds. Every task gets its own table, the
  fastest first, and its fastest setup is marked "fastest". If the noise is larger than the lead, the place is shared.
  The times are never added up.
- **The match stays.** When two colonies meet on one field, food, size and long lives decide the winner of a world, and
  more worlds won wins the match.
- **Entries stay as they are.** Both formats, the same checker, no new field.
- **The league** keeps its rules (number 3). The five rankings change no match result. They cost about 2 processor minutes for each entry (40 matches of 2.9 s).
- **The benchmark.** [Issue 104](https://github.com/gitchrisqueen/ai-ant/issues/104): the pilot stays as planned, with its
  10% line on the end score. The runner is to save the loads and ants of each second too, so that the clocks can be read.
  [Issue 105](https://github.com/gitchrisqueen/ai-ant/issues/105): the three claims stay. The clocks are "also seen", and
  no model is called faster than another.

**This replaces:** "who writes the best setup in advance" as the main claim (it is now how one takes part, not what we claim),
the hope that each world needs its own plan ([it failed](strategies.md#what-follows)), and a recovery time as a score.
**This stays:** the formula, the four worlds, rules 2, 7,200 ticks, both entry formats, and the benchmark's claims.

## The test

Written before anyone played seeds 991001 to 991020, and frozen in commit
[da09fbaa](https://github.com/gitchrisqueen/ai-ant/blob/da09fbaaec64c5cb53850839b0e295c89d93e271/docs/research/thesis.md#the-test).
The 14 strong setups and "everything at maximum" played alone in the four worlds, once: 1,200 matches. The script with the
clocks, the ten names and the lines is the frozen one. This prints nothing:

```bash
git fetch origin docs/thesis
git diff da09fbaaec64c5cb53850839b0e295c89d93e271 HEAD -- docs/research/thesis.mjs
```

1. The five setups that grew fastest here need, on average, at least 5% more time than the five slowest to haul and in lean
   times, and both 95% ranges are above zero. The ten names are fixed in the script.
2. No strong setup is the fastest at more than two of the five tasks. *(Added after the test: by chance this passes 95.4% of
   the time.)*
3. The setup with the best end score is in the slower half in at least two of the five tasks. *(Added after the test: by
   chance this passes 81.3% of the time.)*
4. Everything at maximum is slower than the default colony in at least four of the five tasks, and has the lower end score in
   at least 18 of 20 seeds.
5. The end score tells at least 60% of the strong pairs apart.
6. The strong setups reach each goal in at least 85% of their matches.
7. Each clock ranks steadily: two halves of the seeds give the 14 strong setups nearly the same order, with a rank
   correlation of at least 0.7 for every clock.

**What then.** The thesis rests on line 1 together with line 2. If one of them fails, the thesis is dropped, and the Arena
claims only that it ranks setups by the end score. If line 4 fails, high numbers win too much, and the worlds need another
look. If line 5 fails, the end score is too weak. If line 6 or 7 fails for a clock, that task gets no ranking. Nothing is
tuned afterwards. The same seven lines pass on the tuning seeds, which they were written from, so that is no evidence.

**Corrected after the test.** The frozen text also let line 3 drop the thesis. Line 3 is now only reported, because it passes so
often by chance that it is no independent evidence. The correction changes no result: all three lines passed. Line 2 is weak
evidence too, so line 1 carries the weight.

```bash
./dev wasm
node docs/research/thesis.mjs --final --out build/thesis/final.jsonl           # goes on after a stop
node docs/research/thesis.mjs --final --report build/thesis/final.jsonl
```

## Changes after the first report

[criteria.md](thesis/criteria.md) sets each target by a rule: what the default colony has after 60% of the time. The table of
candidates above uses those targets, also for the 62.5% (haul, 920 loads) and the 79.5% (new way, 170 loads). After that
report, the thesis changed three things. The report and the changes are both first in commit
[876820e7](https://github.com/gitchrisqueen/ai-ant/commit/876820e7539681a113e99e7872fb22ee440df486) of 2026-12-31, 18:05
UTC, before the test.

**Two of the five targets are set by hand from the tuning data, not by the 60% rule:** haul (300) and new way (100). Gather,
grow and lean times follow the rule. The section on why the sum fails and the test use the five clocks.

| Goal | By the rule | In the five clocks | Why |
|---|---|---|---|
| Find | 1 load | left out | it is over in 4 seconds |
| Haul | 920 loads | 300, by hand | only 62.5% of the strong matches reached 920 |
| Gather | 1,100 loads | 1,100 | |
| Grow | 210 ants | 210 | |
| New way | 170 loads | 100, by hand | only 79.5% of the strong matches reached 170 |
| Lean times | 690 loads | 690 | |

## Limits

- **The thesis came from looking at the tuning data.** The new seeds tested it once. Only the comparison
  with the end score was planned. The targets for haul and new way were lowered by hand after the first report (commit
  876820e7, 2026-12-31), as the table above says.
- **8 tuning seeds.** The tables above the result rest on them. The result rests on 20 new ones.
- **Colonies alone.** The league plays two colonies on one field. Its order is different, and no clock was measured there.
- **The strong group is narrow:** 10 answers of one maker's models, two searched setups and two shipped ones. The two searched
  ones were chosen for the end score, which can help the end score here.
- **Reached is not solved.** A clock says when, not how. Nothing here shows that colonies learn, adapt or evolve.
- **Not tested:** choosing between a good and a poor food source, and moving a nest. The Arena's worlds have neither.

## Do it again

The engine has the SHA-256 `39acf501…e0e886`. The 1,872 matches took 1.53 processor hours and are in
[matches.jsonl.gz](thesis/matches.jsonl.gz). Every number above is in [report.txt](thesis/report.txt), and this makes it again in seconds:

```bash
node docs/research/thesis.mjs --report docs/research/thesis/matches.jsonl.gz
```

The 1,200 test matches are in [final.jsonl.gz](thesis/final.jsonl.gz), and their report is in
[final-report.txt](thesis/final-report.txt):

```bash
node docs/research/thesis.mjs --final --report docs/research/thesis/final.jsonl.gz
node docs/research/thesis-weight.mjs                                            # weight-report.txt
```

The script reads the setups from the repository. If a shipped setup is renamed or added later, make the first report at the
commit that added this page.
