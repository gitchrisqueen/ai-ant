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

**Pass: every world took under 30 s on a laptop.** Measured on 2026-12-30 in headless Chrome 159.0.8154.113 on a laptop
with an Intel Core i9-9880H, with the engine named in the output file, the two example setups and seed 1155. The time
runs from the button to the results. The longest gap between two drawn frames stands for "the page stays usable".

| World | Four rounds and the comparison round | Longest gap between frames |
|---|---|---|
| Meadow | 17.4 s | 32 ms |
| Far side | 16.9 s | 32 ms |
| Two routes | 22.4 s | 31 ms |
| Feast and famine | 16.3 s | 31 ms |

All four worlds with one button took 76.4 s, with a longest gap of 32 ms. Each number is one run.

On a Linux server with one processor and no graphics card, an earlier run took 14.5 to 22.4 s for each world, and the
longest gap was 411 ms, in Meadow. Not measured: a phone, Firefox and Safari.
