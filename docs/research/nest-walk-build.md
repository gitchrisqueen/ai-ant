# Build text: `nest-walk`

First step of [`nest-space.md`](nest-space.md). Built on `feat/nest-walk`, and passed in 9 of 10 worlds. Ants enter and leave the nest on foot. Nothing else changes:
the same shaft, with food and brood as counts. Lines are those of `main` at `c8f2a94`.

**Expect no gain.** In the engine the colony kept 95% of its food (median). In the model, with the engine's
food, it kept 97 to 98%. It is the base for
`nest-room`. If that fails later, take this out too.

## What one ant does

*Inside* means its flag `NEST_IN_GRID` is set. The state (searching, carrying, nest) keeps its meaning, so no new
array is needed. One new flag, `NEST_WAIT` = 16. All new draws come from the nest's own random numbers.

1. **Arrives.** Within the nest's circle, a carrying ant wants in. So does a searching ant with energy under 0.7, or
   when too many are outside; its state becomes *nest*, as at `core/step.blood:697`. Food no longer counts on
   arrival (`:527`), and nobody eats from the field (`:649`).
2. **Enters or waits.** At the end of the tick it draws one of the three top cells (row 44, columns 95 to 97). With
   under 2 ants there and under 2,000 in the nest, it steps in, facing down, with an empty memory. Else it sets
   `NEST_WAIT`, stands still on the field, and draws again next tick.
3. **Walks in with a load.** It moves by the walk of `core/dig.blood:423`, but may enter a full cell. It never digs.
4. **Unloads** in the first cell with a step count of 4 or more: store and food delivered go up by 1. Its state is then
   *nest* if too many are outside, else *searching*.
5. **Walks out.** A *searching* ant inside takes the way of an ant with a grain (`core/dig.blood:383` to `391`). From
   row 44 its next move puts it on the field at the nest, with a random heading and freshness 1.
6. **Is sent out** as at `core/step.blood:684`, but only if inside, without a grain and not on the heap. The instant exit at
   `core/dig.blood:444` does not run.

- **Moves** every second tick, to one of the 8 neighbouring cells. On the field an ant inside or waiting is handled
  as a *nest* ant is now (`core/step.blood:184`): no scent, no pick-up.
- **Energy:** the inside rate and eating need *inside*. A waiting ant pays the outside rate. **Age** runs everywhere.
- **Dies or is removed inside with a load:** the load is unloaded into the store. Outside it is dropped, as now.
- **Newborn ants and the first crew** appear in the shaft as today (`core/dig.blood:255`), also in a full cell.
- **What counts:** laying needs an adult alive, wherever it is. Key 5 counts by state, so ants walking in with a load or
  out count as outside. Only ants inside with state *nest* dig. `ant_read_ants` reports state 2 for every ant inside.
  `ant_read_nest_ants` adds flag 4, has food.

## Setting

**Key 31**, whole world, 0 or 1, default **0**, only before the first step, refused while key 21 is 0. Setting key 21
again puts it back to 0.

- **Off:** `ant_hash`, all reads and all random draws are bit for bit as before.
- **On:** the hash adds the key. Places, flags and nest random numbers are already in it (`core/dig.blood:459`).
- **Recordings:** the page doesn't set key 31, so files and links stay as they are. `web/recording.js:58` refuses a file
  with an unknown key. Before the page uses key 31, a file must store it and set it after key 21; a file without it
  means 0. The Arena doesn't accept the key.

## Limits

- An ant without a task never steps into a cell with 2 ants, and no ant enters from the field into one. Ants with a
  grain, with a load or on the way out squeeze past, and births ignore it, both as today. A strict limit could jam the
  shaft, because ants pass each other in it.
- At most 2,000 ants of a colony inside.
- At most 0.5 ms more per tick for keys 21 and 31 together than for neither: two colonies of 200 ants, 6 worlds, 12,000
  ticks, the median of 3 runs. Report it in the pull request. It is no CI test, because CI machines differ.

## Pass test, frozen

Scenario `nest-walk`: one colony, 1024 x 640, `maxAnts` 5000, worlds 101 to 110, 18,000 ticks, key 2 = 0.2, key 5 =
0.35, key 21 = 1. Key 31 = 1 against 0 in the same world.

1. In at least 8 of 10 worlds, both: at least 80% of the mean adults over the last 3,000 ticks (stats 21 and 22), and
   at least 90% of the food delivered (stats 10).
2. In all 10: the same `ant_hash` twice; no ant that stays in the slab moves more than one cell per tick; every ant
   inside grows older every tick.

Two checks move to unit tests with random seeds, because no read shows them: an ant from the field enters only a cell
with under 2 ants, else it waits; and with key 2 = 0, food on the field, in jaws, in store and eaten always adds up.

**Stop:** if 1 or 2 fails, it is not added. Fix bugs, but tune no number on these worlds.

**Biggest risk:** the model walks every hungry ant home. The rules brain does not steer a hungry ant home
(`core/brain.blood`, `decide_rules`). Today such an ant eats while passing; with key 31 it has to go in first.

## What else changes

- `docs/contract.md`: the key table (`:149`), "never changes energy, food, laying or foraging" (`:156`, true only with
  key 31 at 0), who is in the nest (`:160`), reads and hash (`:173`, `:175`), steps 2 and 5 of a tick, the row Adult
  (`:212`), dropped loads.
- No existing test changes. `core/dig_tests.blood:91` (same field with digging on and off) stays as it is, for key 31
  at 0. New: the scenario, its line in `scenarios/parts.mjs` and `scenarios/baseline.json`, first as a known failure in
  its own pull request, and the unit tests.
