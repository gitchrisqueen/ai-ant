# How long should an ant live, and how fast should it walk?

**As today.** An adult lives 90 to 150 seconds, 120 on average. Its top speed is 0.55 to 2.3 units a tick, set by its speed gene.

A life three times as long passes the three lines below. It was still not taken, because in a match of 4 minutes hardly any ant
would then die of old age. That reason was found after the run, so it is a judgement and not a line.

## Lines, fixed before the run

They are those of [issue 183](https://github.com/gitchrisqueen/ai-ant/issues/183). Another choice may replace today's only when all three hold:

1. An average ant brings home at least 8 loads in its life.
2. At least 16 of 20 colonies are alive after 10 minutes.
3. Variety does not fall: no fewer different entries are best in one of the league's four worlds.

If two choices pass, the one closest to today's goes first.

## Result

Lines 1 and 2 come from the default colony by itself for 10 minutes: 16 pairs, 20 seeds, under the page's rules and under the league's,
640 runs. Both rules must pass. All 640 colonies were alive at the end.

| Life | Speed | Loads a life, page / league | The same, only ants born in the first 2.5 minutes |
|---|---|---|---|
| 0.5 | 1 | 1.5 / 3.9 | 3.4 / 4.2 |
| **1** | **1** | **1.6 / 3.5** | **4.8 / 6.0** |
| 1 | 1.5 | 1.5 / 3.0 | 4.9 / 8.2 |
| 2 | 1 | 2.1 / 4.2 | 7.1 / 9.6 |
| 3 | 0.75 | 8.9 / 13.4 | 8.9 / 13.4 |
| 3 | 1 | 8.0 / 13.1 | 8.0 / 13.1 |
| 3 | 1.25 | 7.1 / 12.3 | 7.1 / 12.3 |

Life and speed are times today's. [alone.txt](life-speed/alone.txt) has all 16 pairs. Only the two pairs that pass line 1 went on to line 3,
next to today's: 1,536 league games of 7,200 ticks, 8 seeds.

| Life | Speed | Entries that are best somewhere | Deaths a side in a game | Of old age |
|---|---|---|---|---|
| **1** | **1** | **2** | **244** | **221** |
| 3 | 1 | 3 | 54 | 6 |
| 3 | 0.75 | 2 | 65 | 5 |

[variety.txt](life-speed/variety.txt) names them. By the lines alone, a life of 3 at today's speed would go first.

## Why today's numbers stay

- **Generations.** This simulation is about colonies whose ants are born, work, age and die. At a life of 3 the shortest life is 270 seconds,
  and a match lasts 240. Only ants that start with a part of their life behind them can die of old age in it.
- **The score.** The share of deaths that are of old age is one of the three parts of a league score, with the power 0.2. With 6 such deaths a side,
  that part is mostly chance.
- **Longer matches would not help.** A match that covers two lives, as today's does, would take 12 minutes instead of 4.
- **Line 1 is not a fair comparison.** For a life of 3 it can only count ants born in the first 2.5 minutes of a 10-minute run, when
  food is near and the colony small. Ants born then bring home 4.8 loads today, not 1.6. The gain is real, but not five times.
- **It barely passes.** 8.0 against a line of 8, with 20 seeds.
- **Twice the ants.** Under the page's rules the colony grows to about 4,500 adults instead of 2,250. All of them have to be computed and drawn.

Speed has no better value either. At today's life every speed fails line 1. A faster colony grows higher and then shrinks more: under the league's
rules it has 1,499 adults after 7 minutes and 227 after 10 at 1.5 times the speed, against 910 and 685 today.

## Limits

- **Variety is noisy.** Each half of the 8 seeds names other winners, at every pair, today's too. Line 3 can only catch a large loss.
- **One plan alone.** Lines 1 and 2 were measured with the default colony only.
- **Four values each.** Nothing between 2 and 3 times today's life was tried.
- **Engine.** Module `041e83c8b7a2`: main at #181 plus keys 47 and 48, which multiply life span and speed. It has no hunger, founding, war or
  second harvest. Those two keys are not in main. They are on the branch
  [`exp/life-speed`](https://github.com/gitchrisqueen/ai-ant/tree/adc099e30821b019e6d9afc902f503a8521bc1a9).

## Do it again

The saved runs are in [runs.jsonl.gz](life-speed/runs.jsonl.gz), one line each. With any `build/ant.wasm`, these make both tables again in seconds:

```bash
node docs/research/life-speed.mjs --alone --seeds 1-20 --join --dir docs/research/life-speed
node docs/research/life-speed.mjs --pairs 1:1,3:1,3:0.75 --seeds 1-8 --join --dir docs/research/life-speed
```

To play them again, build the engine of `exp/life-speed` and give its file. Run each line for shards 0/8 to 7/8, and again after a stop:

```bash
node docs/research/life-speed.mjs --alone --seeds 1-20 --shard 0/8 --module <ant.wasm of exp/life-speed>
node docs/research/life-speed.mjs --pairs 1:1,3:1,3:0.75 --seeds 1-8 --shard 0/8 --module <ant.wasm of exp/life-speed>
```
