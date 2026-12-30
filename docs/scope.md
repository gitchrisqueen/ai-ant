# Scope

The owner's rule, set on 2026-12-28 and recorded in [issue 10](https://github.com/gitchrisqueen/ai-ant/issues/10): do not over-complicate the simulation, its goals or its intentions.

## Goal

The simulation exists to answer three questions:

1. Can many ants with a few simple rules act like one colony?
2. Do later colonies behave differently because of what they inherit?
3. Which brain or setup does better in the same world?

## A new mechanism

It is built only if all of these are true:

- It helps to answer one of the three questions, and says which.
- It changes the world or a sense. It does not script a behaviour.
- It is off by default, and with it off the engine behaves exactly as before.
- It has a pass test, written first. If it fails, it is removed, not tuned until it passes.
- The mechanism before it is finished. One at a time.

## Order

The owner changed the order on 2026-12-29: every open issue is worked on, the parked ones too, and digging comes first. The rules above did not change, so there is still one mechanism at a time, each with its own pass test. A mechanism that fails its test is not added, and its issue closes with the result.

1. **Inheritance.** One queen lays every egg. The older rule, which made the best food carriers into parents, never passed its test, `inherit-selection`: it needed a change of 0.05 and reached 0.0189 ([saved result](../scenarios/launch-results-v9.json), seeds 101 to 110). It was removed.
2. **The underground nest.** Ants dig their own tunnels ([issue 28](https://github.com/gitchrisqueen/ai-ant/issues/28)), then places for brood and food ([issue 29](https://github.com/gitchrisqueen/ai-ant/issues/29)), then water ([issue 30](https://github.com/gitchrisqueen/ai-ant/issues/30)). Only food got places. Water and falling tunnels are not built: see [`nest-water.md`](nest-water.md).
3. **Jobs.** Each ant decides when to leave the nest ([issue 22](https://github.com/gitchrisqueen/ai-ant/issues/22)). Built and tested on 2026-12-29. It failed its test and was not added: see [`jobs.md`](jobs.md).
4. **One predator** ([issue 18](https://github.com/gitchrisqueen/ai-ant/issues/18)).
5. **Rain and leaves** ([issue 23](https://github.com/gitchrisqueen/ai-ant/issues/23)). Built and measured on 2026-12-30. It failed its test and was not added: see [`rain-and-litter.md`](rain-and-litter.md).

Pages, the Arena and the documentation add no rule to the engine, so they can be worked on at the same time.
