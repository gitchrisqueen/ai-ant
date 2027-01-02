# Rain, falling food and the view of the nest

## Question

Which of the three questions in [`docs/scope.md`](../scope.md) it helps with: the first. Does a nest still work when its
food lies deep ([issue 226](https://github.com/gitchrisqueen/ai-ant/issues/226))? Rain was asked for by the owner as a
feature of the world, so it has to do what it says and break nothing
([issue 227](https://github.com/gitchrisqueen/ai-ant/issues/227)).

## Result

Both issues hold pass lines that were written down before the first run. Seeds 1 to 20 each.

- **Falling food, key 50: 7 of 7 lines pass** ([`food-falls.txt`](food-falls.txt), by [`food-falls-run.mjs`](food-falls-run.mjs)).
  A tick takes 105.0% of the time it takes without the rule. The limit is 115%.
- **Rain, key 51 and input 12: 11 of 11 lines pass** ([`rain.txt`](rain.txt), by [`rain-run.mjs`](rain-run.mjs)).
  While it rains or water stands, a tick takes 102.0% of the time it takes in a copy without the shower. The limit is 115%.

**The open question of issue 227: food deep in the nest was not safer.** In the same 20 worlds water spoiled 19,730 loads
with falling food and 13,361 without it, and more in each of the 20 worlds. Water also runs down. That is a likely
reason, and we did not test it.

**Scent comes back.** At least 90% of the scent that lay under the path of a shower was gone in 20 of 20 worlds. If the
scent that ants lay while it still rains is counted too, that holds in 10 of 20.

## The engine that was measured, and this one

The lines were measured before caterpillars were part of the engine. So three modules were compared, state by state:

| Compared | Worlds | States compared | Different |
|---|---|---|---|
| Rain on, half of the worlds with falling food, no new nests: the measured module and this one | 64 | 15,360 | 0 |
| Both off, no caterpillar: the module with caterpillars and this one | 128 | 30,720 | 0 |

Every world ran for 7,200 ticks, and the state was compared every 30 ticks. The worlds mix one and two colonies, war,
two harvests and visits of spiders and beetles. New nests are left out of the first row: the rule for new queens was
changed between the two modules ([issue 240](https://github.com/gitchrisqueen/ai-ant/issues/240)), so those worlds
differ on purpose. The pass lines have no new nests in them.

- The measured module: SHA-256 `f78216f1f66d4ce5f6a01de5042dc60d837495c10abc43e0769100b0c819ab3b`.
- The module with caterpillars: `82ced96e831a5e0e3466fc893c7b97353927667c67193a3894c9f2d13f1cc9a0`.
- This module: `b15cfe114b6fcb23b98c6f1d90e373778659b5eba3a75bca68f8b2b592d8f0e1`.

## The page

Frame times in Chrome on a MacBook Pro (MacBookPro15,1) at 1440 × 900, with 740 ants at tick 6,000. Rain and falling food
were off on both pages, so that both showed the same world. The pages took turns, four rounds each:

| Nest view | Work for a frame before, middle | With this change, middle | Ratio |
|---|---|---|---|
| Closed | 0.375 ms | 0.365 ms | 97.3% |
| Open | 0.390 ms | 0.400 ms | 102.6% |

The limit of [issue 233](https://github.com/gitchrisqueen/ai-ant/issues/233) is 105%. Both pages ran at 60 frames a second.

## Limits

- All numbers of the rain are choices of the model. They were not measured on real rain or on real nests.
- Brood and queen have no place in the nest. Brood dies by the share of the nest that is under water, and water does not
  harm the queen.
- The page was looked at in Chrome only.
