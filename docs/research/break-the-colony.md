# Break the colony: how much is drift

Measured 2026-12-29 with [`break-the-colony-drift.mjs`](break-the-colony-drift.mjs): seeds 1 to 10, cut at 60 and at 150 simulated seconds, the page's default world. Each number is the food brought home in the 3 minutes after the cut, against an untouched copy of the same world.

| Removed | Runs at 90% or more of the copy's total |
|---|---|
| Half of each colony's ants outside | 17 of 20 |
| One ant | 19 of 20 |

- Two copies of a world drift apart after any change, even one ant. One run cannot say what the cut did.
- Removing half of the ants outside usually cost less than a tenth of the food over 3 minutes.
- A 30-second rate against the copy swung as much after one ant as after half, so the page does not use it.

The engine changes these numbers. Run the script again after a change in `core/`.
