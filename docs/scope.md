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
- It has a pass test, written first. The owner reads each pass line as one plain sentence before the run.
- The mechanism before it is finished. Since 2026-12-31 two may be built side by side, when they touch different rules.

## How a feature of the world is judged

Set by the owner on 2026-12-31 (UTC). Before, each feature had to improve something alone, or it was removed.

1. **It works.** Alone, it only has to do what it says and break nothing. A broken feature is repaired, not judged.
2. **Then all of them together.** The question: is the world now hard to win with high numbers alone?
3. **Then one is taken out at a time.** A feature stays if taking it out moves the main result by 5 points or more.

The details are in [the study behind this](research/world-pressure.md#how-to-judge-a-bundle). A change that is not a feature of
the world, such as a new sense or a rule inside the ant, still has to pass its own test alone.

## Order

The owner changed the order on 2026-12-29: every open issue is worked on, the parked ones too, and digging comes first. The rules did not change then, so there was still one mechanism at a time, each with its own pass test. A mechanism that failed its test was not added, and its issue closed with the result.

1. **Inheritance.** One queen lays every egg. The older rule, which made the best food carriers into parents, never passed its test, `inherit-selection`: it needed a change of 0.05 and reached 0.0189 ([saved result](../scenarios/launch-results-v9.json), seeds 101 to 110). It was removed.
2. **The underground nest.** Ants dig their own tunnels ([issue 28](https://github.com/gitchrisqueen/ai-ant/issues/28)), then places for brood and food ([issue 29](https://github.com/gitchrisqueen/ai-ant/issues/29)), then water ([issue 30](https://github.com/gitchrisqueen/ai-ant/issues/30)). Only food got places. Water came later, with the rain (9, below). Falling tunnels are not built: see [`nest-water.md`](nest-water.md).
3. **Jobs.** Each ant decides when to leave the nest ([issue 22](https://github.com/gitchrisqueen/ai-ant/issues/22)). Built and tested on 2026-12-29. It failed its test and was not added: see [`jobs.md`](jobs.md).
4. **One predator** ([issue 18](https://github.com/gitchrisqueen/ai-ant/issues/18)). The spider came first, then the beetle. Both are built: see [`defence.md`](defence.md).
5. **Rain and leaves** ([issue 23](https://github.com/gitchrisqueen/ai-ant/issues/23)). Leaves and puddles were built and measured on 2026-12-30. They failed their test and were not added: see [`rain-and-litter.md`](rain-and-litter.md). Rain itself came later (9, below).

6. **Pressures of the world, chosen on 2026-12-31.** [Two harvests](research/world-pressure.md#the-design-two-harvests): one of two foods harms the colony, and ants find out by eating it ([issue 169](https://github.com/gitchrisqueen/ai-ant/issues/169)). Beside it, fights between colonies and one more predator ([issue 18](https://github.com/gitchrisqueen/ai-ant/issues/18)). Then the bundle test ([issue 170](https://github.com/gitchrisqueen/ai-ant/issues/170)) with hunger ([issue 156](https://github.com/gitchrisqueen/ai-ant/issues/156)) and spiders. All of them are built. In the engine each is off until you turn it on. Living Colony turns spiders on, and the page has no switch for hunger. [The bundle test](research/bundle.md) missed its main line: only prices earned a place in the Arena.
7. **The benchmark** has had [its main run](research/main-run.md): none of its three claims holds for all four models. The Arena ranks each of five tasks by time, and a match by the end score: see [the thesis](research/thesis.md). The Arena league opens with today's worlds.
8. **Asked for by the owner on 2027-01-02.** Caterpillars eat the ants' food, block the way, and leave a body that the
   ants carry home ([issue 223](https://github.com/gitchrisqueen/ai-ant/issues/223)). Built and measured: see [the eight lines](research/caterpillar.md). In the
   engine they are off until you turn them on. Next are ants that carry bad food out
   ([issue 235](https://github.com/gitchrisqueen/ai-ant/issues/235)). Each has its own pass lines, written down before the first run.
9. **Food that falls in the nest** ([issue 226](https://github.com/gitchrisqueen/ai-ant/issues/226)), asked for by the owner. It helps with question 1: does a nest still work when food has a place that the ants have to reach? Built as key 50, off by default. [Its seven lines, measured](research/food-falls.txt).
10. **Rain** ([issue 227](https://github.com/gitchrisqueen/ai-ant/issues/227)), asked for by the owner as a feature of the world. So it is judged as one: first it has to work. Drops kill ants on the field and wash scent away, and water floods nests. Built as key 51 and input 12, off by default. [Its eleven lines, measured](research/rain.txt).

Pages, the Arena and the documentation add no rule to the engine, so they can be worked on at the same time.
