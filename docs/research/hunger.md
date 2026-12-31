# Hungry ants slow down

## Problem

A famine stopped births but never made an ant weak or slow
([issue 156](https://github.com/gitchrisqueen/ai-ant/issues/156)).
A full meal cost only 0.25 food. Every ant filled up until the store was empty.

## Rule

The rule is ours and simplified. It is not measured on ants. It is engine key 37, off by default, and the
exact text is in [`../contract.md`](../contract.md) (Hunger).

- While the store holds one full meal for each grown ant, meals are full. Below that, every meal shrinks by
  the same share, and larvae grow at that share of their speed.
- Under 70% energy an ant walks and digs more slowly, down to 10% of its speed at no energy.
- The energy an ant needs to leave the nest falls with the share.

The page starts new colonies with this rule on and with the meal price (key 25) at 1.

## Pass lines

Fixed before the first run on the test seeds, and judged on colony A. The start is the page's own: two
colonies, rules against network, nest on, 30 simulated minutes. In the famine run no food appears from
minute 10 to 13, and every heap is taken away at minute 10.

- **Famine:** in at least 16 of 20 seeds, the mean work speed falls by 15% or more before half of the ants
  of minute 10 are dead, and at minute 30 the colony is at least half as large again as its smallest after
  minute 13.
- **Normal:** alive at minute 30 in at least 19 of 20 seeds.

## Numbers

Seeds 1 to 20, run once. Script: [`hunger-run.mjs`](hunger-run.mjs).
Every seed: [`hunger-results.txt`](hunger-results.txt).

| | New rule | Today's rules |
|---|---|---|
| Famine: slowed before half had died | 19 of 20 | 0 of 20 |
| Famine: grew again | 19 of 20 | 20 of 20 |
| Famine: both (needs 16) | **18 of 20, pass** | 0 of 20 |
| Normal: alive at minute 30 (needs 19) | **20 of 20, pass** | 20 of 20 |
| Normal, median ants at minute 30 | 585 | 1081 |
| Normal, median food brought home | 16468 | 18973 |
| Normal, median share of eaten food that grown ants ate | 0.45 | 0.19 |

The share that grown ants ate is an estimate. The script explains it.

## Tuning

The first numbers were a reserve of half a meal for each ant and a slowest speed of 40%. With them the ants
slowed too late. Only seeds 101 to 120 were used to change them, mostly the first 150 seconds of a famine.
Pairs tried (reserve, slowest speed): 0.5 and 0.4, 0.15 or 0; 0.75 and 0.1; 1 and 0.4, 0.15, 0.1 or 0; 1.25
and 0.2; 2 and 0.4. The pair used is 1 and 0.1. The other two numbers, 0.9 and 0.15 for leaving the nest,
were not changed.

## What the page says

"Well fed" from a share of 0.95, "Meals are a little smaller" from 0.75, "Short of food: ants are slowing
down" from 0.3, and "Starving" below that. The limit of 0.75 was measured: in the key 37 runs on seeds 101 to
105, the mean energy of the grown ants was 0.687 at a share of 0.70 to 0.75 and 0.710 at 0.75 to 0.80. Ants
slow down under 0.70. Energy follows the share with a delay, and these numbers mix a falling and a rising share.

Script for this and for the colony sizes: [`hunger-split-run.mjs`](hunger-split-run.mjs). All numbers:
[`hunger-split.txt`](hunger-split.txt).

## Limits

- Colonies are smaller than before. On seeds 101 to 105 with no famine, colony A had a mean of 1056 ants at
  minute 30 under today's rules, 599 with a meal price of 1 alone, and 521 with key 37 too. So the meal price
  takes 457 ants and the new rule 78. Single seeds differ much: seed 105 had 329 with the price alone and 699
  with both.
- The share is often under 1 with no famine. So the page can say "Meals are a little smaller" in a normal run.
- Half of the ants of minute 10 die in about a minute, under today's rules too. So the 15% line leaves
  little time, and it was met with a slowest speed of 10%, not the 40% first planned.
- Seed 12 slowed no sooner than half had died. Seed 19 did not grow again: 53 ants at minute 30, after a low of 51.
- A scripted famine with every heap taken away is one kind of famine. Others were not tried.
