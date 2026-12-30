# Wipe a trail, drop a wall: is there a recovery to time?

[Issue 7](https://github.com/gitchrisqueen/ai-ant/issues/7) asks for two more ready disturbances in "break the
colony": wipe a trail, and drop a wall. Each needs a measured recovery first. This file has the plan, written
before the test seeds were run, and then the results. No page or engine change comes with it.

## Plan

**World.** The page's own new world: 1024 by 640, two colonies (rules and network), 100 starting adults each,
digging on. Food is what both colonies bring home, as on the page.

**Tick.** The disturbance is made at 120 simulated seconds (tick 3600).

**Wipe.** All scent on the whole field, with one "wipe scent" input. It is the largest wipe there is.

**Wall.** One for each colony, across its busiest trail. The rule:

1. For each food heap, count the colony's loaded ants within 20 units of the straight line from its nest to the heap.
2. The busiest trail is the line with the most. Of equals, the nearest heap.
3. The wall crosses that line at a right angle, 0.35 of the way from the nest to the heap. It is 160 units long:
   circles of radius 10, one every 14 units. The engine refuses a circle that would cover a nest.

The place and the length were chosen with seeds 201 to 206, not with the test seeds. Of 3 places (0.35, 0.5, 0.65)
and 3 lengths (80, 160, 240), this one had the most seeds with a drop (3 of 6, as did 0.5 with 160) and the lower
middle value of food in the first 30 seconds.

**Measure.** [`web/recovery.js`](../../web/recovery.js) counts food per 30 seconds and compares the colony with a
copy of itself that was left alone, with 90% as the line. It has no recovery time, so this note defines one with
those parts:

- **Drop:** in the first 30 seconds after the disturbance, the colony brings home less than 90% of what the copy does.
- **Recovery time:** the first second, after a drop, from which the last 30 seconds' food stays at 90% of the
  copy's or more for 30 seconds in a row. It counts if it is 180 or less.

**Controls.**

- Nothing done: a copy left alone. It must show no drop. The same seed is also run again in a world made new, and
  must give the same food at every second.
- One ant removed. Two copies drift apart after any change ([how much](break-the-colony.md)), so this shows how
  often drift alone looks like a drop. It was not asked for.

**Test seeds.** 301 to 320.

**Pass rule, for each disturbance.** At least 16 of the 20 seeds show a drop that the control does not show, and
more than half of those recover within 180 seconds. If removing one ant meets the same rule, the measure cannot
tell a disturbance from drift, and nothing passes.

**Also reported, not part of the rule:** food in the 180 seconds after, as a share of the copy's (the page's own
verdict for the ants it removes), and how often the first 30 seconds fall below 90% of the pace just before.

## Results

**Neither passes. Neither is worth a button.**

The test seeds were run with [`recovery-run.mjs`](recovery-run.mjs), for the engine with SHA-256
`04d510daf6bdf1e8e7bf54d17413a9f19c313f763ce774090215ada0f2f008ab`. The plan above was committed first
(`c5f0ffa`) and its rule was not changed. Everything the two commands below print is in
[`recovery.txt`](recovery.txt). Another engine build can give other numbers: the first line it prints is the build's
SHA-256.

```bash
./dev wasm
node docs/research/recovery-run.mjs           # the test seeds, about 15 minutes
node docs/research/recovery-run.mjs --train   # how the wall was chosen, about 7 minutes
```

| Disturbance | Seeds with a drop (16 needed) | Recovered within 180 s | Middle recovery time | Food in 180 s, middle share of the copy's | Seeds below 90% in 180 s | Verdict |
|---|---|---|---|---|---|---|
| Nothing done | 0 of 20 | none to recover | none | 100% | 0 of 20 | control |
| One ant removed | 2 of 20 | 2 of 2 | 45.5 s | 100% | 2 of 20 | noise check |
| Wipe all scent | 0 of 20 | none to recover | none | 99% | 2 of 20 | **fail** |
| Wall across each busiest trail | 5 of 20 | 5 of 5 | 99 s | 93% | 6 of 20 | **fail** |

A world made new with the same seed gave the same food at every second in 20 of 20 seeds.

Each cell below is the food in the first 30 seconds after, as a share of the untouched copy's, then the recovery
time in seconds. A dot means no drop. "Before" is the food brought home in the 30 seconds before.

| seed | before | nothing done | one ant removed | wipe all scent | wall across each busiest trail |
|---|---|---|---|---|---|
| 301 | 336 | 100% . | 115% . | 132% . | 108% . |
| 302 | 453 | 100% . | 101% . | 112% . | 92% . |
| 303 | 348 | 100% . | 87% 60 | 102% . | 84% 99 |
| 304 | 374 | 100% . | 113% . | 109% . | 126% . |
| 305 | 311 | 100% . | 91% . | 104% . | 97% . |
| 306 | 382 | 100% . | 124% . | 108% . | 112% . |
| 307 | 463 | 100% . | 103% . | 129% . | 105% . |
| 308 | 489 | 100% . | 90% . | 104% . | 99% . |
| 309 | 394 | 100% . | 98% . | 103% . | 81% 167 |
| 310 | 411 | 100% . | 112% . | 122% . | 112% . |
| 311 | 440 | 100% . | 101% . | 110% . | 89% 71 |
| 312 | 413 | 100% . | 120% . | 101% . | 90% . |
| 313 | 606 | 100% . | 92% . | 120% . | 101% . |
| 314 | 544 | 100% . | 103% . | 95% . | 109% . |
| 315 | 585 | 100% . | 116% . | 127% . | 97% . |
| 316 | 331 | 100% . | 98% . | 106% . | 120% . |
| 317 | 538 | 100% . | 105% . | 96% . | 80% 114 |
| 318 | 472 | 100% . | 173% . | 108% . | 126% . |
| 319 | 529 | 100% . | 102% . | 114% . | 96% . |
| 320 | 286 | 100% . | 89% 31 | 100% . | 76% 84 |

The engine placed all 24 wall circles in 19 seeds and 22 of 24 in one.

## What it means

- **Wiping the scent does not slow the colony in the first 30 seconds.** No seed fell below 90% of its copy, though
  the whole field was wiped. A visitor who saw nothing happen saw it right. Ants that carry food lay scent again at
  once; that is the likely reason, but this script does not test it.
- **A wall does something, but too seldom to promise it.** 5 of 20 seeds dropped. Over 180 seconds the middle share
  was 93%. A visitor who presses the button would usually see no clear drop.
- **The pace just before is a poor yardstick.** With nothing done, 4 of 20 seeds fell below 90% of it. The untouched
  copy does not have this fault.

## Limits

- One tick (120 s), one world setup, one wall shape. A longer wall, or one nearer the nest, was not tried beyond the
  9 choices on the training seeds. A wall that closes a nest in was not tried.
- A drop is judged on the first 30 seconds only, as the plan says. A later dip does not count.
- "Nothing done" equals the copy by construction. It checks that the engine repeats, not how large drift is. The
  one-ant run is the better guide to drift.
