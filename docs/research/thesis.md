# What the Arena should claim

2026-12-31 (UTC). Measured on tuning seeds first. Then tested once on 20 new seeds: **all seven lines passed.**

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
| Foragers taken away, [Gordon 2013](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0063363) | Ants that come back per second, before and after 3 minutes of removal. No recovery time is given | The rate is the basic number, and a recovery time is not standard |
| Success of colonies, [Gordon 2013](https://doi.org/10.1038/nature12137) (abstract) | Daughter colonies. The successful ones forage less on dry days | More work is not always better |

Outside biology, [a benchmark for search programs](https://numbbo.github.io/coco-doc/perf-assessment/) prefers the time to a
target over the result at a fixed time, because "twice as fast" is easy to understand. It counts the time of failed runs too.

**Not opened:** the double-bridge paper (Goss 1989) and a study of removed foragers (Pinter-Wollman 2013). Both came as files
that we could not read, so nothing here rests on them. The three abstracts were read as abstracts only.

## What was measured

The candidates and six lines were [committed before the first match](thesis/criteria.md). Then 58 setups each played alone:
14 strong ones, 30 random ones and 14 others, in the four worlds of the Arena on 8 seeds. "Told apart" means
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

**Five tasks, five different winners:**

| Task | Fastest of the 14 | Time | The end-score winner, `best-rules` |
|---|---|---|---|
| Haul | `opus-2` | 69 s | 75 s (7th) |
| Gather | `best-fixed` | 141 s | 150 s (11th) |
| Grow | `best-rules` | 65 s | 65 s (1st) |
| New way | `sonnet-1` | 72 s | 136 s (14th) |
| Lean times | `opus-1` | 108 s | 162 s (14th) |

The seeds are new, but the setups are not. The test shows that the trade-off holds for these 14 setups in new worlds. It
does not show how other setups behave. Line 6 is close for the new way: about one match in seven does not reach that goal.

## What changes

This is the plan. The five rankings are not on the page yet.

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
  fastest first, and its fastest setup gets a title, such as "fastest grower". If the noise is larger than the lead, the
  place is shared. The times are never added up.
- **The match stays.** When two colonies meet on one field, food, size and long lives decide the winner of a world, and
  more worlds won wins the match.
- **Entries stay as they are.** Both formats, the same checker, no new field.
- **The league** opens on 13 January 2027 with today's rules (number 3). The five rankings change no match result, so they
  can be added before or after that day. They cost about 2 processor minutes for each entry (40 matches of 2.9 s).
- **The benchmark.** [Issue 104](https://github.com/gitchrisqueen/ai-ant/issues/104): the pilot stays as planned, with its
  10% line on the end score. The runner is to save the loads and ants of each second too, so that the clocks can be read.
  [Issue 105](https://github.com/gitchrisqueen/ai-ant/issues/105): the three claims stay. The clocks are "also seen", and
  no model is called faster than another.

**This replaces:** "who writes the best setup in advance" as the main claim (it is now how one takes part, not what we claim),
the hope that each world needs its own plan ([it failed](strategies.md#what-follows)), and a recovery time as a score.
**This stays:** the formula, the four worlds, rules 2, 7,200 ticks, both entry formats, and the benchmark's claims.

## The test

Written before anyone played seeds 991001 to 991020. The owner was sent these lines before the test. The 14 strong setups and "everything
at maximum" played alone in the four worlds. That is 1,200 matches.

1. The five setups that grew fastest here need, on average, at least 5% more time than the five slowest to haul and in lean
   times, and both 95% ranges are above zero. The ten names are fixed in the script.
2. No strong setup is the fastest at more than two of the five tasks.
3. The setup with the best end score is in the slower half in at least two of the five tasks.
4. Everything at maximum is slower than the default colony in at least four of the five tasks, and has the lower end score in
   at least 18 of 20 seeds.
5. The end score tells at least 60% of the strong pairs apart.
6. The strong setups reach each goal in at least 85% of their matches.
7. Each clock ranks steadily: two halves of the seeds give the 14 strong setups nearly the same order, with a rank
   correlation of at least 0.7 for every clock.

**What then.** Lines 1 to 3 are the thesis. If one of them fails, the thesis is dropped, and the Arena claims only that it ranks
setups by the end score. If line 4 fails, high numbers win too much, and the worlds need another look. If line 5 fails, the
end score is too weak. If line 6 or 7 fails for a clock, that task gets no ranking. Nothing is tuned afterwards. The same
seven lines pass on the tuning seeds, which they were written from, so that is no evidence.

```bash
./dev wasm
node docs/research/thesis.mjs --final --out build/thesis/final.jsonl           # goes on after a stop
node docs/research/thesis.mjs --final --report build/thesis/final.jsonl
```

## Limits

- **The thesis came from looking at the tuning data.** The new seeds tested it once. Only the end-score comparison was planned. The clocks' targets for haul and
  new way were lowered after the first report, because too few colonies reached them.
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
```
