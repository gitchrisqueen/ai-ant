# Why colonies die out, and the rule that fixes it

Status on 2027-01-01: built. The rule in section 2 is in the engine, and section 1 describes the engine before it. The Arena default is now 5,000 ants.

2026-12-28, engine `9169076`. All numbers are measured, in a throwaway copy of the engine.

## 1. Cause: the world stops making food

Laying isn't the cause. New heaps have fractional sizes and ants take whole loads, so eaten heaps leave a crumb below 1. The engine removes a heap only at exactly 0 (`core/step.blood:470`, `:487`), and adds none while 16 exist (`:913`). Once all 16 are crumbs, food never appears again. Seeds 1155, 7, 99, 101 and 102 all had 16 crumbs in 16 heaps by minute 6.

Seed 101, default settings, per 40 seconds:

| Time | Ants | Store | World food | Brood | Laid | Brought home | Died of age | Starved outside |
|---|---|---|---|---|---|---|---|---|
| 280 s | 706 | 756 | 320 | 295 | 295 | 362 | 186 | 0 |
| 360 s | 805 | 480 | **9** | 205 | 205 | 165 | 220 | 54 |
| 400 s | 727 | 269 | 9 | 148 | 148 | **3** | 235 | 48 |
| 600 s | 58 | 9 | 9 | 5 | 5 | 0 | 31 | 18 |

Deliveries stop with 480 food still stored. Then the store and laying shrink, and most ants die of age unreplaced. None starved inside the nest.

Fixing crumbs exposes two more faults:

- **"At most 10 eggs per second" is a hidden population cap:** 10 × 120 s of life is 1,200 ants. The colony sat there while its store passed 7,000.
- **Unfed larvae never die.** With key 7 no longer changing laying, a colony that feeds no brood would fill with them and count as alive forever.

## 2. The rule

1. **Crumbs:** after a load is taken, remove the heap if its size is below 1. `ant_input` kind 1 refuses a value below 1.
2. **Laying:** each tick `lay_timer += store / 100 / 30`, with no upper limit, while the store is 10 or more, an adult is alive and there is room. Remove `lay_scale`, `brood_temp_rate` and both `brood_feed > 0` tests from laying.
3. **Hungry larvae:** new array `brood_hunger`, 0 at laying. A larva that isn't full and gets no food this tick adds 1; any food resets it. At 1,800 (60 s) the larva dies. Move the value when brood is compacted, and cover it in `ant_hash`.

**Why it works:** the store is the reserve. A new ant costs about 1.25 food, so the store settles near 80 seconds of income, and laying follows it up and down.

**Real ants:** starving colonies gradually eat their brood ([Paul 2016](https://doi.org/10.1038/srep36166), citing Wilson; [Lőrincz 2025](https://doi.org/10.1002/ece3.72253)). Ours lose that food. In fire ants, laying reportedly follows the number of larvae (Tschinkel 1988, unverified); laying by store is a simpler stand-in.

**Rejected as unneeded:** a separate reserve, laying per worker, a queen restarting alone.

### Text for `docs/contract.md`

Key 4: "Temperature, whole world: cold slows ants and brood, not laying". *Inputs*: add "Food below 1 is refused."

| What | Value |
|---|---|
| Queen | Lays `store / 100` eggs per second while the store holds 10 or more, there is room, and an adult is alive. There is no other limit, so the colony grows and shrinks with the food it brings home. Keys 4 and 7 never change laying, only how fast brood is fed and develops. At exactly 10 the first egg comes after 10 seconds |
| Egg, larva, pupa | 10 s, 18 s, 12 s. A larva needs 1 food in total, and the store pays exactly that much. Once fed, it keeps developing without more food. An unfed larva that gets no food for 60 s dies |

## 3. Scenario `survive`

Seeds 101 to 110, 1024 × 640, `maxAnts` 5000, one colony, defaults. Count every 60 s. Any heap below 1 fails.

| Check | Steps | Passes when | Result |
|---|---|---|---|
| **Lives** | 30 minutes | 50 ants or more at the end, 9 of 10 | 10 of 10: 1,469 to 1,883 |
| **Dies without food** | Key 2 = 0 and all food erased at the start, 15 minutes | No adults or brood, 10 of 10 | 10 of 10, adults gone by minute 7 |
| **Follows food** | Minute 8: key 2 = 0, erase food. Minute 11: key 2 = 0.4. Stop at 18 | Lowest of minutes 8 to 14 is at most half of minute 8, and the end is at least twice the lowest, 9 of 10 | 10 of 10: from 1,433–2,086 to 204–264, then 894–1,704 |

I set the last check's limits after seeing seed 101 only. Food sets the size: about 620 ants at key 2 = 0.15, about 1,600 at 0.4. At 1, the 5,000 places may run out (untested).

## 4. The seven scenarios

No verdict changes. The other four still pass.

| | Before | After |
|---|---|---|
| growth, fed / starved | 1,146 / 35 | 1,780 / 35, passes |
| shock, end | 1,199 | 1,519, passes |
| inherit | 0.016 | 0.017, still fails |

The `inherit` test (`inherit-selection`) has since been removed: it never passed, and one queen replaces that rule.

- Hashes change, so old recordings won't replay.
- The Arena gives two colonies 1,000 places together, which they will now fill. Raise `maxAnts` to 5,000, or the ceiling decides matches.
- The test at `core/engine_tests.blood:416` adds 0.125 food and must expect a refusal.
