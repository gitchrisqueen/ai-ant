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

## Order after the launch

1. Inheritance that measurably changes behaviour. This is question 2. Its behaviour test, `inherit-selection`, never passed. It has since been removed, because [one queen](contract.md) replaces that rule (see the [behaviour tests](../scenarios/README.md)).
2. Job switching ([issue 22](https://github.com/gitchrisqueen/ai-ant/issues/22)).
3. One predator ([issue 18](https://github.com/gitchrisqueen/ai-ant/issues/18)).

## Parked

These are parked until those three are done. Designs may be written; nothing is built.

- Body sizes ([issue 22](https://github.com/gitchrisqueen/ai-ant/issues/22))
- More predators and wars ([issue 18](https://github.com/gitchrisqueen/ai-ant/issues/18))
- Rain and litter ([issue 23](https://github.com/gitchrisqueen/ai-ant/issues/23))
- Automatic league ([issue 14](https://github.com/gitchrisqueen/ai-ant/issues/14))
- Exact 2009 replay ([issue 12](https://github.com/gitchrisqueen/ai-ant/issues/12))
