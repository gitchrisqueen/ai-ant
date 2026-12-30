# The Arena's four worlds: pass test (2026-12-30)

The pass test of [issue 80](https://github.com/gitchrisqueen/ai-ant/issues/80). Run it with:

```bash
./dev wasm
node docs/research/arena-worlds-pass.mjs        # or with a first seed: ... 80101
```

The output of the run is [arena-worlds-pass.txt](arena-worlds-pass.txt). It names the engine by its SHA-256. The seeds,
80101 to 80110, were not used while the worlds were built. No number of a world was changed after the run, and no
world was dropped.

## What the clauses were read as

The issue leaves some points open. The script reads them like this.

- **"Scores"** in clause 1 is `food^0.4 × size^0.4 × lives^0.2`. "On average" in Meadow is the mean left score divided by
  the mean right score.
- **A setup against itself** plays the same match in rounds 1 and 2, so the draw in clause 1 is certain by
  construction. It says nothing about the worlds.
- **A load "through" a gap** is one that an ant of the left colony carries over the wall line and puts down at its nest.
- **"Within 120 s"** in clause 2: some 20 seconds that end within 120 s of the closing bring at least half as many loads
  through the far gap as came home in the 20 s before it.

## What the issue did not fix, and what was chosen

- Far gap: 50 wide, at the very end of the wall.
- Heaps near the nest in Two routes: 35 to 60 from it, mirrored.
- Feast and famine: the 50 to 80 s are counted from when the food goes. Crumbs lie on the ring, mirrored.

## Clause 6, speed, by hand

Measured in headless Chrome on a Linux server with one processor, not on a laptop. Time from the button to the results,
with the two example setups and seed 1155. The longest gap between two drawn frames stands for whether the page stays
usable.

| World | Four rounds and the comparison round | Longest gap between frames |
|---|---|---|
| Meadow | 22.4 s | 411 ms |
| Far side | 14.5 s | 46 ms |
| Two routes | 21.8 s | 50 ms |
| Feast and famine | 17.9 s | 184 ms |

All four worlds with one button took 66.55 s, in the same browser at phone size. Not measured: a laptop, a phone,
Firefox and Safari.
