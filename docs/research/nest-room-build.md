# Build text: `nest-room`

Second step of [`nest-space.md`](nest-space.md), on top of [`nest-walk`](nest-walk-build.md). Not built. Food lies in the
cells of the nest, so a colony must dig to store more. Lines are those of `feat/nest-walk` at `d04f4d0`.

**Changed on 2026-12-30: only food has places.** The first plan also gave eggs places and let the queen walk. That was
tested with 4 times too little food. With the food that the engine really gives, it fails in 20 of 20 worlds: the queen
walks among cells she has just filled. So eggs, brood and the queen stay as they are. Fewer rules, and it works:

| Model, key 2 = 0.2, mean of 10 worlds | Ants, worlds 6001 to 6010 / 7001 to 7010 | Food brought home |
|---|---|---|
| Walking alone (key 31) | 1,136 / 1,118 | 5,109 / 5,049 |
| **Food has places (this text)** | **1,190 / 1,158** | **5,177 / 5,143** |
| The same, nobody digs | 213 / 214 | 1,786 / 1,775 |
| Food and brood have places (first plan) | 435 / 415 | 3,538 / 3,353 |

## What happens

1. **One cell** holds 0 to 8 loads. New per colony: `food`, one byte per cell. Ants walk over food as over an empty cell.
2. **At the start** the nest also has a first room: rows 49 to 53, columns 89 to 103, 75 open cells under the shaft. The
   step count of a cell there is `4 + max(row - 48, |column - 96| - 1)`. The 200 loads of the store lie in columns 89
   to 93, 8 in each cell. The room doesn't count as dug and gives no grains (`dug_at` stays 0).
3. **An ant with a load** walks as with key 31. It unloads in the first cell with a step count of 5 or more and under 8
   loads: that cell gets 1 more, and the rest is as now (`core/dig.blood:504`). This replaces the test at `:412`. Use
   `own` from `:394`. If the cell has no place, the ant walks on (`:457`), for as long as it lives.
4. **Eating** stays as it is: any ant inside and any larva eats from the store (`core/step.blood:595`, `:722`), wherever it
   is, because ants pass food from mouth to mouth. Then, at the start of `dig_step`, each colony takes loads away while
   it has more loads than `ceil(food_stored)`. Each time it draws one of its cells with food, all with the same chance,
   from the nest's random numbers: draw `k`, then scan the rows from 44 down to the `k`-th cell with food.
5. **An ant that dies or is removed inside with a load** drops it on the field at the nest, as an ant outside does
   (`core/world.blood:759`). It isn't stored and doesn't count as delivered.
6. **The queen, eggs, brood and newborn ants:** no change. Laying follows the store (`core/step.blood:662`), and now the
   store needs room.
7. **Digging:** no change and no new sense. Ants with a load that search crowd the nest, and crowding already makes ants
   dig. A dug cell starts empty. An open cell is never filled again: the heap only covers air (`core/dig.blood:261`).
   A later change of a cell's step count doesn't move food that lies there.

## Setting

**Key 32**, whole world, 0 or 1, default **0**, only before the first step, refused while key 31 is 0.

- Every accepted call of key 31 or 32 first runs `dig_start` with the same key 21 (`core/dig.blood:118`), then sets the
  keys (key 31 stays 1 in a call of key 32) and, for key 32 = 1, makes the first room. So key 21 or 31 set again puts key 32 back to 0, without a trace.
- **Off:** `ant_hash`, all reads and all random draws are bit for bit those of `d04f4d0`, with key 31 at 0 and at 1.
- **On:** the hash adds the number 32 after the 31 (`core/dig.blood:532`), then `food` of every cell.
- **Page and recordings:** the page doesn't set key 32. `web/recording.js:58` already refuses a file that names it, and the
  Arena doesn't accept it. If the page uses it later, a file stores it, it is set after key 31, and a missing key means 0.

## Reads

One new read: `ant_read_nest_food(handle, colony, out) -> u32`, 24,576 bytes, 0 to 8 loads per cell, in the order of
`ant_read_nest`. It returns that count, or 0 and writes nothing if key 32 is 0, or the handle, colony or length is wrong.

- **"No room for food"** needs no read. The page counts ants with flag 4 in `ant_read_nest_ants` and divides by the loads
  delivered per tick (stats 10, over 300 ticks): the ticks an ant searches. Over 100, or no delivery while ants carry
  inside: show it. In the model it is 33 / 41 with digging, and over 700 with everyone outside.
- **"No room for eggs"** is dropped, because eggs need no room. So is a read for brood per cell.

## Pass test, frozen

**Nobody digs** needs no new setting: with key 21 = 3 no ant senses another, so its memory stays 0 and it never wants to
dig (`core/dig.blood:380`, `:391`). In the engine the shaft kept its 15 cells for 9,000 ticks (2 worlds, without key 31).

Scenario `nest-room`: one colony, 1024 x 640, `maxAnts` 5000, 18,000 ticks, key 2 = 0.2, key 5 = 0.35. It adds 200 to the
seed: worlds **301 to 310**. In each world: **room** (keys 21 = 1, 31 = 1, 32 = 1), **no digging** (21 = 3, 31 = 1, 32 = 1) and
**walking** (21 = 1, 31 = 1, 32 = 0). Adults are the mean over the last 3,000 ticks (stats 21 and 22), food is stats 10.

1. In at least 8 of 10 worlds: *room* has at least 10% more adults than *no digging*.
2. In at least 8 of 10 worlds, both: *room* has at least 80% of the adults and 90% of the food of *walking*.
3. In all 10, *room*: the same `ant_hash` twice. Every 100 ticks no cell above 8, food only in open cells, and the loads
   in the cells minus the store (stats 5) between -0.001 and 1.001.

**The lines still make sense, so they stay as planned.** Decided before any engine run of `nest-room`:

- `nest-walk` kept 90.0 to 98.3% of the food in the engine. With the right food supply, the model loses some too: 2 to 3%,
  and 10% in its worst world. Line 2 compares with *walking*, so that loss isn't counted twice.
- Single worlds differ by about 2% in food, so a further loss of 5% passes and one of 10% or more fails. Together
  with `nest-walk`, a colony may bring home about 14% less than today. The report also gives food against today.
- Adults come in waves: `nest-walk` had 71 to 118% of the control. That is why the line is 80%, in 8 of 10 worlds.
- The food line does catch a bad rule: the first plan kept 52 to 85% of the food.

**Unit tests**, with random seeds: with key 2 = 0, food on the field, in jaws, in store, eaten and lost always adds up; a load
goes only into a cell with 5 or more steps and under 8 loads; a load of an ant that dies inside lies on the field; keys 21, 31
and 32 in any order give the hash of the last accepted set. `dig_sound` expects 15 open cells at the start
(`core/dig_tests.blood:41`), here it is 90: write a new helper in the new test file, don't change the old one.

**Cost:** at most 0.5 ms more per tick for keys 21, 31 and 32 together than for none, measured as for `nest-walk`.

**Stop:** if 1, 2 or 3 fails, or the cost is too high, `nest-room` and `nest-walk` are both dropped. Fix bugs, but
tune no number on these worlds.

## The spider

With key 31 at 1, a spider spares exactly the ants with `NEST_IN_GRID`, whatever their state, so a waiting ant is not
spared; with key 31 at 0 it spares the state *nest*, as now (`core/spider.blood:195`, `:278`, `:337` at `91c997e`).

## Biggest risk, and what is left out

**Biggest risk:** ants with a load find no place fast enough. They count as outside, so fewer ants forage and the
colony shrinks. The model's ants find food by chance, without scent, so it can't show what waiting does to a trail.

**Left out:** places for eggs and brood, a walking queen, nurses, rooms per stage, tunnels that meet, a sense for full
cells, and any line on the page.

**What else changes:** in `docs/contract.md` the key table (`:161`), "Food, brood and the queen are only counted" (`:171`),
unloading and dropped loads (`:188`, `:193`, `:240`), reads and hash (`:197`, `:199`). The scenario comes first, as a known
failure in its own pull request, as for `nest-walk`.
