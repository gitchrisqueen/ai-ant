# Why colonies die out, and the rule that fixes it

2026-12-28, engine `9169076`. Everything here is measured. The rule was tried in a throwaway copy of the engine.

## 1. Cause: the world stops making food

It isn't laying. New heaps have fractional sizes (80 to 160), and ants take whole loads, so each eaten heap leaves a crumb below 1. The engine removes a heap only at exactly 0 (`core/step.blood:470` and `:487`). No new heap appears while 16 exist (`:913`). Once all 16 are crumbs, no food appears again. The contract already says such a heap disappears.

On the unmodified engine, seeds 1155, 7, 99, 101 and 102 all had 16 crumbs out of 16 heaps by minute 6. Seed 101, default settings, per 40 seconds:

| Time | Ants | Store | Food in world | Brood | Eggs laid | Brought home | Died of age | Starved outside |
|---|---|---|---|---|---|---|---|---|
| 280 s | 706 | 756 | 320 | 295 | 295 | 362 | 186 | 0 |
| 360 s | 805 | 480 | 9 | 205 | 205 | 165 | 220 | 54 |
| 400 s | 727 | 269 | **9** | 148 | 148 | **3** | 235 | 48 |
| 480 s | 331 | 75 | 9 | 43 | 43 | 0 | 148 | 112 |
| 600 s | 58 | 9 | 9 | 5 | 5 | 0 | 31 | 18 |

Deliveries stop while 480 food is still stored. Laying then falls with the store, and most ants die of age unreplaced. No ant starved inside the nest.

Two more faults appear once crumbs are gone:

- **"At most 10 eggs per second" is a hidden population cap.** Ten eggs × 120 s of life is 1,200 ants. The colony sat at 1,170 to 1,220 while its store passed 7,000.
- **Unfed larvae never die.** Once key 7 stops changing laying, a colony that feeds no brood would fill with larvae and count as alive forever.

## 2. The rule

1. **Crumbs:** after a load is taken, remove the heap if its size is below 1. `ant_input` kind 1 returns false for a value below 1.
2. **Laying:** `eggs per second = store / 100`, with no upper limit, while the store is 10 or more, an adult is alive and there is room. Each tick, `lay_timer += store / 100 / 30`. Remove `lay_scale`, `brood_temp_rate` and the two `brood_feed > 0` tests from laying.
3. **Hungry larvae:** new array `brood_hunger`, 0 when the egg is laid. Each tick, a larva that is not yet full and gets no food, because key 7 or the store is 0, adds 1. Any food sets it to 0. At 1,800 ticks (60 s) the larva dies and is removed that tick. Move the value when brood is compacted, and cover it in `ant_hash`.

**Why this is enough.** The store is the reserve. Each new ant costs about 1.25 food, so the store settles near 80 seconds of income, and laying follows it up and down. No separate reserve or worker count is needed.

**Real ants.** Pending: sources being checked.

**Rejected:** a separate reserve, laying per worker, and a queen who restarts alone. None was needed to pass, so each would be an extra rule. A real queen does have a top laying rate; add one later only if it sits well above what the food allows.

### Text for `docs/contract.md`

*Settings*, key 4: "Temperature, whole world: cold slows ants and brood, not laying".

*Inputs from the visitor*, add: "Food below 1 is refused."

*Starting world and life cycle*, replace two rows:

| What | Value |
|---|---|
| Queen | Lays `store / 100` eggs per second while the store holds 10 or more, there is room, and an adult is alive. There is no other limit, so the colony grows and shrinks with the food it brings home. Keys 4 and 7 never change laying: they change how fast brood is fed and develops. At exactly 10 the first egg comes after 10 seconds |
| Egg, larva, pupa | 10 s, 18 s, 12 s. A larva needs 1 food in total, and the store pays exactly that much. Once fed, it keeps developing without more food. A larva that is not yet fed and gets no food for 60 s dies |

## 3. Scenario `survive`

Seeds 101 to 110, 1024 × 640, `maxAnts` 5000, one colony, default settings.

| Check | Steps | Passes when |
|---|---|---|
| **Lives** | 30 minutes | At least 50 ants at the end in at least 9 of 10 |
| **Dies without food** | At the start set key 2 to 0 and erase all food. 15 minutes | No adults and no brood in 10 of 10 |
| **Follows food** | At minute 8 set key 2 to 0 and erase all food. At minute 11 set key 2 to 0.4. Stop at minute 18 | Lowest count from minute 8 to 14 is at most half of minute 8, and the end is at least twice the lowest, in at least 9 of 10 |

The third check's limits were chosen after seeing seed 101 only. Count ants every 60 seconds. Also fail if any food heap is below 1.

Pending: the ten-seed runs of the rule are still going. One seed (101) passed all three checks on an early build.

## 4. Effect on the seven scenarios

Pending: being measured on the changed engine.
