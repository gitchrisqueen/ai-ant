# Break the colony: how much is drift

Measured 2026-12-30, for the engine of commit `3a8fbfe` (ants turn at their own rate at edges and walls, #95), with [`break-the-colony-drift.mjs`](break-the-colony-drift.mjs): seeds 1 to 10, cut at 60 and at 150 simulated seconds, the page's default world. Each number is the food brought home in the 3 minutes after the cut, as a share of an untouched copy of the same world. The runs were repeated with the engine of commit `ab83662` (the spider, #111): all 40 numbers are the same (its output is [below](#output-of-the-repeat-run)).

| Seed | Half removed, 60 s | Half removed, 150 s | One ant removed, 60 s | One ant removed, 150 s |
|---|---|---|---|---|
| 1 | 104% | 91% | 99% | 100% |
| 2 | 114% | 109% | 115% | 112% |
| 3 | 89% | 106% | 93% | 102% |
| 4 | 107% | 98% | 104% | 103% |
| 5 | 94% | 93% | 105% | 92% |
| 6 | 86% | 98% | 95% | 101% |
| 7 | 92% | 92% | 97% | 100% |
| 8 | 96% | 100% | 93% | 100% |
| 9 | 88% | 89% | 96% | 89% |
| 10 | 98% | 104% | 99% | 98% |

| Removed | Runs at 90% or more of the copy's total |
|---|---|
| About half of the ants outside (50% in each of these runs) | 16 of 20 |
| One ant | 19 of 20 |

- Two copies of a world drift apart after any change, even one ant. One run cannot say what the cut did.
- Removing about half of the ants outside usually cost less than a tenth of the food over 3 minutes, and in some runs the cut colony brought home more than its copy.
- The page does not use a 30-second rate against the copy. On an earlier engine it swung as much after one ant as after half; this script does not measure it, and it was not measured again.

The engine changes these numbers. Run the script again after a change in `core/`.

## Output of the repeat run

The script on the engine of commit `ab83662`. The numbers stand in the order of seeds 1 to 10.

```text
about half of the ants outside, cut at 60 s: 104% 114% 89% 107% 94% 86% 92% 96% 88% 98%
  share of the ants outside removed: 50% 50% 50% 50% 50% 50% 50% 50% 50% 50%
about half of the ants outside, cut at 150 s: 91% 109% 106% 98% 93% 98% 92% 100% 89% 104%
  share of the ants outside removed: 50% 50% 50% 50% 50% 50% 50% 50% 50% 50%
about half of the ants outside: 16 of 20 runs at 90% or more
one ant, cut at 60 s: 99% 115% 93% 104% 105% 95% 97% 93% 96% 99%
  share of the ants outside removed: 2% 1% 1% 1% 1% 1% 1% 1% 1% 1%
one ant, cut at 150 s: 100% 112% 102% 103% 92% 101% 100% 100% 89% 98%
  share of the ants outside removed: 0% 0% 0% 0% 0% 0% 1% 0% 0% 0%
one ant: 19 of 20 runs at 90% or more
```
