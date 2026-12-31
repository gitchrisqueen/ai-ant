# Arena league standings

Made by `node arena/league/league.mjs standings`. Do not edit by hand.

Made on 2026-12-31 (UTC). League rules 3 (every match with rules 2), engine defaults 4, module `39acf5011897e2d8fbd7b72437f8c4865afd846768641364b58e3f8ab4e0e886`.
Every setup played every other: 150 matches, seeds 101, 202, 303, 404, 505, 606, 707, 808, 909, 1010. A match is 4 worlds, each on both sides. More worlds won wins it.

| Rank | Range (95%) | Entry | Rating (95% interval) | Won-drawn-lost | Mean food | Made with (self-reported) |
|---|---|---|---|---|---|---|
| 1 | 1 to 1 | house/cautious-keepers | 1184 (1086 to 1318) | 46-4-0 | 1342 | not said |
| 2 | 2 to 2 | house/default-rules | 1000 (1000 to 1000) | 40-4-6 | 1386 | not said |
| 3 | 3 to 3 | house/default-network | 642 (609 to 672) | 30-0-20 | 1277 | not said |
| 4 | 4 to 4 | house/trail-harvesters | 340 (307 to 369) | 20-0-30 | 1154 | not said |
| 5 | 5 to 5 | house/fast-scouts | 21 (-12 to 50) | 10-0-40 | 1232 | not said |
| 6 | 6 to 6 | house/everything-at-maximum | -364 (-396 to -335) | 0-0-50 | 707 | not said |

The range is the places a setup cannot be told apart from, pair by pair. `house/` setups ship with the Arena.

## Five tasks, each ranked by time

Each setup played alone, on seeds 101, 202, 303, 404, 505, 606, 707, 808, 909, 1010. Seconds are the mean over the seeds, and less is better. A time not reached counts as all the time there was.
The five times are never added up, and they decide no match.

### Haul

Seconds until 300 loads are home, in the world Far side.

| Place | Entry | Seconds | Reached |
|---|---|---|---|
| 1 (fastest) | house/fast-scouts | 39.9 | 10 of 10 |
| 2 | house/trail-harvesters | 59.5 | 10 of 10 |
| 3 | house/cautious-keepers | 74.1 | 10 of 10 |
| 3 | house/default-rules | 76.2 | 10 of 10 |
| 3 | house/everything-at-maximum | 91.1 | 7 of 10 |
| 3 | house/default-network | 97.9 | 7 of 10 |

### Gather

Seconds until 1,100 loads are home, in the world Meadow.

| Place | Entry | Seconds | Reached |
|---|---|---|---|
| 1 (fastest) | house/fast-scouts | 125 | 10 of 10 |
| 2 | house/cautious-keepers | 144 | 10 of 10 |
| 2 | house/default-rules | 145.3 | 10 of 10 |
| 2 | house/trail-harvesters | 146.1 | 10 of 10 |
| 5 | house/default-network | 156.3 | 10 of 10 |
| 6 | house/everything-at-maximum | not in time | 0 of 10 |

### Grow

Seconds until 210 ants are alive, in the world Meadow.

| Place | Entry | Seconds | Reached |
|---|---|---|---|
| 1 (fastest) | house/cautious-keepers | 137.6 | 10 of 10 |
| 2 | house/default-rules | 145.4 | 10 of 10 |
| 3 | house/default-network | 150 | 10 of 10 |
| 4 | house/everything-at-maximum | not in time | 0 of 10 |
| 4 | house/fast-scouts | not in time | 0 of 10 |
| 4 | house/trail-harvesters | not in time | 0 of 10 |

### New way

In Two routes, seconds from the near gap closing until 100 loads came through the far gap.

| Place | Entry | Seconds | Reached |
|---|---|---|---|
| 1 (shared fastest) | house/default-rules | 78.6 | 10 of 10 |
| 1 (shared fastest) | house/default-network | 91 | 9 of 10 |
| 3 | house/trail-harvesters | 100.3 | 9 of 10 |
| 3 | house/cautious-keepers | 102.5 | 10 of 10 |
| 5 | house/everything-at-maximum | not in time | 0 of 10 |
| 5 | house/fast-scouts | not in time | 0 of 10 |

### Lean times

Seconds until 690 loads are home, in the world Feast and famine.

| Place | Entry | Seconds | Reached |
|---|---|---|---|
| 1 (fastest) | house/fast-scouts | 108.2 | 10 of 10 |
| 2 | house/trail-harvesters | 138.6 | 10 of 10 |
| 2 | house/cautious-keepers | 139.1 | 10 of 10 |
| 2 | house/default-rules | 150.3 | 10 of 10 |
| 5 | house/default-network | 176.8 | 10 of 10 |
| 6 | house/everything-at-maximum | not in time | 0 of 10 |

Setups share a place when the difference is smaller than the noise between the seeds (95% range of the difference from the leader of the group, paired by seed).
A shared place does not mean equally fast: these seeds can't tell the setups apart. The leader is picked by its own mean, and nothing is corrected for the number of setups or tasks, so some small gaps are chance. The seeds are public and fixed, and other seeds can give another order.
