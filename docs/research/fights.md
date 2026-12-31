# War and the beetle: results

The full output of the seven pass lines is [`fights.txt`](fights.txt). The lines themselves are described in
[`../defence.md`](../defence.md).

## The seven pass lines, test seeds 1 to 20

Engine SHA-256 `43474a592f2a836fffb2c41df9eda7414adf5a8ccbdd8787d0942ec22af83ce7`, built before the join with new
nests (key 45) and hunger (key 37).

Command: `./dev wasm && node docs/research/fights-run.mjs --seeds 1-20`

| Line | Needed of 20 | Got | Result |
|---|---|---|---|
| The 40 win | 18 or more | 19 | pass |
| Left colony ends bigger | 5 to 15 | 8 | pass |
| Both colonies lose ants in fights | 16 or more | 20 | pass |
| Both colonies alive after 5 minutes | 18 or more | 20 | pass |
| Fight deaths under 30% of births | all | 20 | pass |
| Beetle: at most 5 brood lost fighting, at least 20 not | 16 or more | 20 | pass |
| Alive 10 minutes after the beetle | 19 or more | 20 | pass |

The first five lines were run again on the joined engine
(`e27e4b8bc33d085cc7abef5c93e40e814fd4557d37d5e016bdaa3f082b938c9f`), on the same seeds: all 40 rows are equal to
those above. Command: `./dev wasm && node docs/research/fights-run.mjs numbers --seeds 1-20`, then `war` in place of
`numbers`.

The two beetle lines were run again on the joined engine too, on seeds 1 to 20: both pass in 20 of 20, and all 20 rows
are equal to those above. Command: `./dev wasm && node docs/research/fights-run.mjs beetle --seeds 1-20`.

## Tick time in one large battle

Two colonies of 2,500, nests 64 apart, 600 ticks, median of 9 runs.

Engine SHA-256 `e27e4b8bc33d085cc7abef5c93e40e814fd4557d37d5e016bdaa3f082b938c9f`, the joined engine.

Command: `./dev wasm && node docs/research/fights-battle.mjs`

| Run | Mean tick | 99th percentile tick | Ants at the end | Fight deaths |
|---|---|---|---|---|
| War | 1.832 ms | 2.324 ms | 4,407 | 536 |
| Peace, same field | 0.461 ms | 0.639 ms | 5,000 | 0 |

The times depend on the machine and on what else it runs. These are from a shared Linux server, one core at low
priority. On the same server at a busier time, the same battle took 1.887 ms a tick on average and 5.866 ms at the
99th percentile. So the slowest ticks can be over 4 ms.

One change made the battle faster, with the same hash: an ant looks for rivals in its own cell first and skips cells
that are too far. In one paired run the mean went from 2.871 to 1.887 ms and the 99th percentile from 7.370 to
5.866 ms.
