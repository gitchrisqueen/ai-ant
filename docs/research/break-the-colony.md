# Break the colony: how much is drift

Measured 2026-12-29 with [`break-the-colony-drift.mjs`](break-the-colony-drift.mjs): seeds 1 to 10, cut at 60 and at 150 simulated seconds, the page's default world. Each number is the food brought home in the 3 minutes after the cut, as a share of an untouched copy of the same world.

Run again on 2026-12-30, after the food limits changed (#79): the two 60 s columns came out the same. The two 150 s columns have not been run since that change.

| Seed | Half removed, 60 s | Half removed, 150 s | One ant removed, 60 s | One ant removed, 150 s |
|---|---|---|---|---|
| 1 | 96% | 99% | 113% | 94% |
| 2 | 126% | 102% | 118% | 117% |
| 3 | 114% | 100% | 107% | 93% |
| 4 | 112% | 97% | 97% | 102% |
| 5 | 89% | 93% | 88% | 96% |
| 6 | 97% | 89% | 97% | 98% |
| 7 | 93% | 92% | 90% | 94% |
| 8 | 118% | 97% | 110% | 98% |
| 9 | 76% | 99% | 90% | 91% |
| 10 | 114% | 99% | 109% | 95% |

| Removed | Runs at 90% or more of the copy's total |
|---|---|
| About half of the ants outside (50% in each of these runs) | 17 of 20 |
| One ant | 19 of 20 |

- Two copies of a world drift apart after any change, even one ant. One run cannot say what the cut did.
- Removing about half of the ants outside usually cost less than a tenth of the food over 3 minutes, and in some runs the cut colony brought home more than its copy.
- A 30-second rate against the copy swung as much after one ant as after half, so the page does not use it.

The engine changes these numbers. Run the script again after a change in `core/`.
