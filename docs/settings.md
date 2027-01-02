# Settings

<!-- Made by arena/settings-doc.mjs from web/settings.mjs. Do not edit. -->

For anyone who wants to change how the ants live. You need no programming.
Every setting of AI_ANT, an ant simulator. Each entry says what a setting means, its range and what a run showed.

**In this file:** [Try this first](#try-this-first) · [World settings](#world-settings) · [Colony settings](#colony-settings) · [Starting values](#starting-values) · [Traits](#traits) · [Brains](#brains) · [Tools and threats](#tools-and-threats) · [The Arena](#the-arena) · [Looking around](#looking-around) · [Values a link can carry](#values-a-link-can-carry) ·
[How it was measured](#how-it-was-measured)

The same text is in the [Glossary of the simulation](https://gitchrisqueen.github.io/ai-ant/simulation/)
and, for AI assistants, in [settings.json](../web/settings.json).
Each word has its meaning in that Glossary.

## Try this first

1. **New food appearing.** How often a new heap appears, from 0 (never) to 1. No more appear while there are 16.
   - Turn it up: At 1: more ants alive, more food brought home and more deaths.
   - Turn it down: At 0: no adults were left.
2. **Share outside nest.** The share of living adults the colony tries to keep out looking for food, from 0 to 1. A tired ant rests only when it happens to reach the nest.
   - Turn it up: At 1: fewer ants alive.
   - Turn it down: At 0: no adults were left.
3. **Temperature.** From 0 to 1, starting at 0.65. Cold slows ants and young. Heat speeds ants a little and slows young. Egg laying does not change.
   - Turn it up: At 1: fewer deaths.
   - Turn it down: At 0: fewer ants alive, less food brought home and fewer deaths.
4. **Speed.** A gene for how fast the ant can walk. Walking faster costs no energy. With a price on bodies, a faster ant costs more food to raise.
   - Turn it up: At 1: more deaths.
   - Turn it down: At 0: fewer ants alive, less food brought home and fewer deaths.
5. **Food fed to brood.** From 0 to 1. At 0.5 or more larvae eat at full speed, below that more slowly, and at 0 they starve.
   - Turn it up: At 1: no clear effect.
   - Turn it down: At 0: no adults were left.

## World settings

### Scent fading

How fast scent disappears, from 0 (never) to 1. At the starting 0.04 it halves in about 29 seconds.

- **Id:** `scent-fade`, key 1
- **Range:** 0 to 1. It starts at 0.04.
- **Outside the range:** The simulation cuts it to the nearest end. Links and recordings refuse it.
- **Applies to:** The whole world. At any time.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how long the trails stay on the field.
- **Works together with:** Scent strength, New food appearing
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes. Real ant trails also fade. In one real ant species they stay for 40 minutes or more. Source: https://doi.org/10.1371/journal.pone.0044501

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1565.6 ± 61.4 | 10455.4 ± 321.2 | 5805 ± 207.4 |
| start (0.04) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (1) | 1544.7 ± 55.1 | 10307.8 ± 265.7 | 5801.7 ± 184.2 |

### New food appearing

How often a new heap appears, from 0 (never) to 1. No more appear while there are 16.

- **Id:** `new-food`, key 2
- **Range:** 0 to 1. It starts at 0.4.
- **Outside the range:** The simulation cuts it to the nearest end. Links and recordings refuse it.
- **Applies to:** The whole world. At any time.
- **Turn it up:** At 1: more ants alive, more food brought home and more deaths.
- **Turn it down:** At 0: no adults were left.
- **Costs:** At 1: more deaths.
- **Watch for:** Look at the heaps on the field and the stored food.
- **Works together with:** Scent fading
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 0 ± 0 | 400 ± 0 | 603.9 ± 3.3 |
| start (0.4) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (1) | 4292 ± 173.4 | 20001.1 ± 643.5 | 8960.4 ± 572.7 |

### Mutation rate

How much chance changes the genes a daughter gets, from 0 (not at all) to 1.

- **Id:** `mutation`, key 3
- **Range:** 0 to 1. It starts at 0.1.
- **Outside the range:** The simulation cuts it to the nearest end. Links and recordings refuse it.
- **Applies to:** The whole world. At any time.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at the gene chart. It shows the average of the colony.
- **Works together with:** Who breeds
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1585.3 ± 72.6 | 10162.7 ± 353.8 | 5611.1 ± 237.7 |
| start (0.1) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (1) | 1578.9 ± 53.6 | 10381.9 ± 289.7 | 5777.8 ± 211.2 |

### Temperature

From 0 to 1, starting at 0.65. Cold slows ants and young. Heat speeds ants a little and slows young. Egg laying does not change.

- **Id:** `temperature`, key 4
- **Range:** 0 to 1. It starts at 0.65.
- **Outside the range:** The simulation cuts it to the nearest end. Links and recordings refuse it.
- **Applies to:** The whole world. At any time.
- **Turn it up:** At 1: fewer deaths.
- **Turn it down:** At 0: fewer ants alive, less food brought home and fewer deaths.
- **Costs:** At 0: fewer ants alive and less food brought home.
- **Watch for:** Look at how fast the ants walk and how many young there are.
- **Works together with:** Speed
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes. Young of real ants also grow faster when it is warmer. Source: https://doi.org/10.1673/031.010.9701

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 12.1 ± 10.8 | 840.2 ± 138.5 | 470.7 ± 29.7 |
| start (0.65) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (1) | 1593.9 ± 138.3 | 10098.6 ± 261.2 | 5288.6 ± 251.6 |

### Who breeds

One queen in each colony lays every egg, and workers never breed. She is not one of the ants on the field. The JavaScript stand-in has no queen: there, workers breed. It is always 2, which means one queen.

- **Id:** `who-breeds`, key 9
- **Range:** Only 2. It starts at 2.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
- **How to set it:** It cannot be changed.
- **Watch for:** There is nothing to change.
- **Works together with:** Mutation rate
- **How we know:** Not measured.

### Digging

Whether ants dig their own nest. 0 is off and 1 is on. The page starts new colonies with it on. Matches and the measured runs have it off. 2 and 3 are only for tests.

- **Id:** `digging`, key 21
- **Range:** 0 to 3. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** It already starts at its lowest tested value.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look for new tunnels in the nest view. Its button restarts with digging on or off.
- **Works together with:** Hold the crew, Nest view
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| start (0) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (1) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |

### Hold the crew

Only for tests. At 1, no ant ages or eats, and no egg is laid or hatches.

- **Id:** `crew-hold`, key 22
- **Range:** 0 to 1. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
- **How to set it:** The page has no control for it. Only a program that runs the simulation can set it.
- **Turn it up:** At 1: fewer ants alive, less food brought home and fewer deaths.
- **Turn it down:** It already starts at its lowest tested value.
- **Costs:** At 1: fewer ants alive and less food brought home.
- **Watch for:** The number of ants stays the same.
- **Works together with:** Digging
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| start (0) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (1) | 100 ± 0 | 2803.3 ± 104.1 | 0 ± 0 |

### Price on bodies

At 1, a faster ant costs more food to raise. So do far senses and strong scent. A colony starts with fewer ants if its ants are costly. It is off at 0.

- **Id:** `body-price`, key 23
- **Range:** 0 to 1. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
- **How to set it:** The page has no control for it. Only a program that runs the simulation can set it.
- **Turn it up:** At 1: fewer ants alive and fewer deaths.
- **Turn it down:** It already starts at its lowest tested value.
- **Costs:** At 1: fewer ants alive.
- **Watch for:** Look at the number of ants and the food brought home.
- **Works together with:** Speed, Sensing distance, Scent strength
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| start (0) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (1) | 893.4 ± 103.5 | 10248.8 ± 238.4 | 3407.2 ± 168 |

### Nurses

At 1, young ants need resting ants to care for them. Five resting ants can care for two larvae. Food fed to brood then does nothing. It is off at 0.

- **Id:** `nurses`, key 24
- **Range:** 0 to 1. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
- **How to set it:** The page has no control for it. Only a program that runs the simulation can set it.
- **Turn it up:** At 1: more ants alive, less food brought home and fewer deaths.
- **Turn it down:** It already starts at its lowest tested value.
- **Costs:** At 1: less food brought home.
- **Watch for:** Look at the brood numbers and the number of ants.
- **Works together with:** Share outside nest, Food fed to brood
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| start (0) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (1) | 2996.5 ± 272.3 | 9796 ± 256.7 | 4070.8 ± 86.3 |

### Price on energy

How much stored food an adult ant eats to go from no energy to 100%. It starts at 0.25. At 1, the same energy costs four times as much food. The page starts new colonies at 1.

- **Id:** `meal-price`, key 25
- **Range:** 0.25 to 1. It starts at 0.25.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
- **How to set it:** The page has no control for it. Only a program that runs the simulation can set it.
- **Turn it up:** At 1: fewer ants alive and fewer deaths.
- **Turn it down:** It already starts at its lowest tested value.
- **Costs:** At 1: fewer ants alive.
- **Watch for:** Look at the stored food and the number of ants.
- **Works together with:** Share outside nest, New food appearing
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0.25) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| start (0.25) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (1) | 650.7 ± 81.3 | 10100.2 ± 414.3 | 4026.7 ± 193.9 |

### Walking in and out

At 1, ants walk into the nest and out of it, and do not jump. A load counts only when it is carried inside. It is off at 0. The page starts new colonies with it on.

- **Id:** `walking`, key 31
- **Range:** 0 to 1. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
- **First:** Set these on first, in this order: Digging.
- **Turn it up:** At 1: fewer ants alive, less food brought home and fewer deaths.
- **Turn it down:** It already starts at its lowest tested value.
- **Costs:** At 1: fewer ants alive and less food brought home.
- **Watch for:** Look at the ants at the nest door.
- **Works together with:** Digging, Places for food
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes. Both sides of each comparison had this on: Digging.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| start (0) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (1) | 1136.1 ± 185.6 | 6906.4 ± 755.2 | 3751.6 ± 360 |

### Places for food

At 1, stored food lies in places inside the nest. An ant with a load must walk to a place with room. It is off at 0. The page starts new colonies with it on.

- **Id:** `food-places`, key 32
- **Range:** 0 to 1. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
- **First:** Set these on first, in this order: Digging, then Walking in and out.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** It already starts at its lowest tested value.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at the food in the nest view.
- **Works together with:** Walking in and out, Digging
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes. Both sides of each comparison had this on: Walking in and out.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1136.1 ± 185.6 | 6906.4 ± 755.2 | 3751.6 ± 360 |
| start (0) | 1136.1 ± 185.6 | 6906.4 ± 755.2 | 3751.6 ± 360 |
| high (1) | 1317.2 ± 110.1 | 7301.4 ± 399.9 | 3886.6 ± 174.5 |

### Food falls

At 1, food in the nest falls until it lies on something. It is off at 0. The page starts new colonies with it on.

- **Id:** `food-falls`, key 50
- **Range:** 0 to 1. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
- **First:** Set these on first, in this order: Digging, then Walking in and out, then Places for food.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Look at the food in the nest view.
- **Works together with:** Places for food, Rain by itself
- **How we know:** Not measured.

### Rain by itself

The number of seconds from one shower to the next. At 0 no shower comes by itself. The page starts new colonies with 240. The numbers of the rain are our choice, not a measurement. The brood has no place in the nest yet. So it suffers by how much of the nest is under water.

- **Id:** `rain-every`, key 51
- **Range:** 0 to 3600. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. At any time.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Look at the shower on the field, and at the water in the nest view.
- **Works together with:** Rain
- **How we know:** Not measured.

### Ants may fight

At 1, a bold ant that senses a spider bites it. At 0, every ant that senses a spider runs.

- **Id:** `spider-fight`, key 13
- **Range:** 0 to 1. It starts at 1.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
- **How to set it:** The page has no control for it. A recording can hold it, at its first step.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Look at what ants do near a spider.
- **Works together with:** Spider
- **How we know:** Not measured.

### How far a spider senses

How far away a spider senses an ant and goes for it, in field units. The field is 1024 by 640. An ant senses a spider from 24 units away. This setting does not change that.

- **Id:** `spider-sense`, key 34
- **Range:** 10 to 300. It starts at 70.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. At any time.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Look at how soon a spider turns towards the ants.
- **Works together with:** Spider, First spider on its own
- **How we know:** Not measured.

### First spider on its own

The number of seconds before a spider comes on its own, at the edge of the field. It is a whole number. At 0, none comes. It counts from when it is set. Living Colony starts with 180.

- **Id:** `spider-first`, key 35
- **Range:** 0 to 3600. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. At any time.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Read the text on the field when the time is up.
- **Works together with:** Spider, Time to the next spider
- **How we know:** Not measured.

### Time to the next spider

The number of seconds from one spider that comes on its own to the next. It is a whole number. At 0, only the first comes. Living Colony starts with 240.

- **Id:** `spider-every`, key 36
- **Range:** 0 to 3600. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. At any time.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Count how often a spider comes.
- **Works together with:** First spider on its own, Spider
- **How we know:** Not measured.

### Slow with little energy

At 1, when there is little stored food, each ant eats less. An ant with little energy is less fast at walking and digging. It is off at 0. The page starts new colonies with it on.

- **Id:** `hunger`, key 37
- **Range:** 0 to 1. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
- **How to set it:** The page has no control for it. Only a program that runs the simulation can set it.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Look at what the page shows about how fed each colony is. There are four in all.
- **Works together with:** Price on energy, New food appearing
- **How we know:** Not measured.

### Two harvests

At 0, there is one food. At 1 or 2, there are two kinds of food and one of them makes ants ill. A harmful meal fills less and shortens the ant's life. At 3, there are two kinds and neither harms. The page chooses 1 or 2 and does not tell you which. A change works at once. Half of the stored food then counts as the other food.

- **Id:** `harvests`, key 38
- **Range:** 0 to 3. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. At any time.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** The page shows if a colony is ill. See how long its ants live and how large it stays.
- **Works together with:** Price on energy
- **How we know:** Not measured.

### Colonies at war

At 1, ants of the two colonies that meet fight or run, by how bold they are. Two bites kill an ant. After one, the ant cannot fight or carry: it leaves its load, goes home slowly and gets well there. An ant searching inside the other nest can carry food away from it. With one colony this does nothing. At 0, they all get well. Nests from the same first nest never fight.

- **Id:** `war`, key 40
- **Range:** 0 to 1. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. At any time.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Look at ants of the two colonies when they meet. See Fight deaths for each colony.
- **Works together with:** Share outside nest
- **How we know:** Not measured: the measured runs have one colony, and war needs two.

### A strong nest starts a new nest

At 2, a nest with 300 adults and 150 food can get a new queen. She goes out with one of every five ants and starts a new nest. There can be 8 nests. At 0, no new nest starts, and the nests there stay.

- **Id:** `founding`, key 45
- **Range:** 0 to 2. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. At any time.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Look for ants that follow a queen.
- **Works together with:** Ants at the start, New food appearing
- **How we know:** Not measured.

### Time between caterpillars

The number of seconds from one caterpillar that comes on its own to the next. It is a whole number. At 0, none comes. Living Colony starts with 180.

- **Id:** `caterpillar-every`, key 49
- **Range:** 0 to 3600. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. At any time.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Count how often a caterpillar comes.
- **Works together with:** Caterpillar, New food appearing
- **How we know:** Not measured.

## Colony settings

### Share outside nest

The share of living adults the colony tries to keep out looking for food, from 0 to 1. A tired ant rests only when it happens to reach the nest.

- **Id:** `outside`, key 5
- **Range:** 0 to 1. It starts at 0.35.
- **Outside the range:** The simulation cuts it to the nearest end. Setup files, links and recordings refuse it.
- **Applies to:** Each colony, on its own. At any time.
- **Turn it up:** At 1: fewer ants alive.
- **Turn it down:** At 0: no adults were left.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Count the ants on the field and the food brought home.
- **Works together with:** Scent fading, Ants at the start
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes. In one real ant species, many ants in the nest do nothing. Source: https://doi.org/10.1371/journal.pone.0184074

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 0 ± 0 | 0 ± 0 | 255.9 ± 0.3 |
| start (0.35) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (1) | 1483.3 ± 61.6 | 10440.2 ± 194.1 | 5599.8 ± 139.7 |

### Scent strength

Multiplies how much scent the ants of a colony lay, from 0 (none) to 2 (double).

- **Id:** `scent-strength`, key 6
- **Range:** 0 to 2. It starts at 1.
- **Outside the range:** The simulation cuts it to the nearest end. Setup files, links and recordings refuse it.
- **Applies to:** Each colony, on its own. At any time.
- **Turn it up:** At 2: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how bright the trails are.
- **Works together with:** Scent fading, Scent laid, Trail amount
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1609.2 ± 43.5 | 10116 ± 425.3 | 5681.9 ± 364.2 |
| start (1) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (2) | 1557.4 ± 81.2 | 10235.1 ± 320 | 5658.1 ± 268.1 |

### Food fed to brood

From 0 to 1. At 0.5 or more larvae eat at full speed, below that more slowly, and at 0 they starve.

- **Id:** `brood-food`, key 7
- **Range:** 0 to 1. It starts at 0.5.
- **Outside the range:** The simulation cuts it to the nearest end. Setup files, links and recordings refuse it.
- **Applies to:** Each colony, on its own. At any time.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no adults were left.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at the brood numbers and the number of ants.
- **Works together with:** New food appearing
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 0 ± 0 | 542.9 ± 97.1 | 100 ± 0 |
| start (0.5) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (1) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |

### Strategist (Colony A)

An optional demonstration that changes colony A’s three settings about every 5 seconds. Off does nothing. Scripted follows fixed rules and does not play better than fixed settings.

- **Id:** `strategist`
- **Applies to:** Colony A. At any time.
- **Watch for:** Look at the three colony sliders when it is on.
- **Works together with:** Share outside nest, Scent strength, Food fed to brood
- **How we know:** Not measured.

## Starting values

### Ants at the start

How many adult ants each colony has at the start. The most ants allowed also limits it.

- **Id:** `start-ants`, key 8
- **In a link:** `startingAdults`
- **Range:** 1 to 10000. It starts at 100.
- **Outside the range:** A value outside is refused.
- **Applies to:** Each colony, on its own. Only before the first step.
- **How to set it:** The page has no control for it. A recording or a link can carry it.
- **Turn it up:** At 1000: more deaths.
- **Turn it down:** At 10: less food brought home and fewer deaths.
- **Costs:** At 10: less food brought home.
- **Watch for:** Look at the number of ants in the first minute.
- **Works together with:** Most ants, Share outside nest
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (10) | 1684.7 ± 113.4 | 9711.9 ± 218.2 | 5057.4 ± 189.3 |
| start (100) | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| high (1000) | 1591.5 ± 85.1 | 10445.1 ± 158.8 | 6526.1 ± 140.5 |

### Seed

A whole number from 1 to 4294967295 that sets all the world’s chance. The same seed, settings and actions give the same run.

- **Id:** `seed`
- **In a link:** `seed`
- **Range:** 1 to 4294967295. It starts at 1155.
- **Outside the range:** A typed seed or a recording refuses 0. A match link accepts 0.
- **Applies to:** The whole world. Only before the first step.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Change the seed to see if a result happens again.
- **How we know:** Not measured.

### Number of colonies

One colony or two in the same world. Two colonies share the food.

- **Id:** `colonies`
- **Range:** 1 to 2. It starts at 2.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** With two, compare the food each colony brings home.
- **Works together with:** New food appearing
- **How we know:** Not measured.

## Traits

### Speed

A gene for how fast the ant can walk. Walking faster costs no energy. With a price on bodies, a faster ant costs more food to raise.

- **Id:** `speed-gene`, gene 0
- **Range:** 0 to 1. Starts around 0.6.
- **Outside the range:** The simulation cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **How to set it:** The Living Colony page has no slider for it. The Arena has one for each colony.
- **Turn it up:** At 1: more deaths.
- **Turn it down:** At 0: fewer ants alive, less food brought home and fewer deaths.
- **Costs:** At 0: fewer ants alive and less food brought home.
- **Watch for:** Look at how fast ants cross the field.
- **Works together with:** Temperature
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 695.7 ± 210.1 | 3357.4 ± 783 | 1702.3 ± 286.8 |
| start (0.6) | 1550.8 ± 50.4 | 10390.6 ± 158 | 5773.8 ± 102.2 |
| high (1) | 1561.1 ± 54.5 | 10572.6 ± 233 | 5900.9 ± 125.6 |

### Sensing distance

A gene for how far ahead the ant smells scent. It also changes how far it sees food.

- **Id:** `sense-distance`, gene 1
- **Range:** 0 to 1. Starts around 0.55.
- **Outside the range:** The simulation cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **How to set it:** The Living Colony page has no slider for it. In the Arena, the setup text or an AI answer can set it.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how soon ants turn toward a heap.
- **Works together with:** Sensing angle
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1593.3 ± 67.1 | 10219.5 ± 222.6 | 5662.7 ± 236.5 |
| start (0.55) | 1550.8 ± 50.4 | 10390.6 ± 158 | 5773.8 ± 102.2 |
| high (1) | 1590.3 ± 97.6 | 10363.6 ± 258 | 5757.9 ± 236 |

### Sensing angle

A gene for how widely to each side the ant smells scent.

- **Id:** `sense-angle`, gene 2
- **Range:** 0 to 1. Starts around 0.5.
- **Outside the range:** The simulation cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **How to set it:** The Living Colony page has no slider for it. In the Arena, the setup text or an AI answer can set it.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how well ants stay on a bend in a trail.
- **Works together with:** Sensing distance, Turn rate
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1598.3 ± 52.2 | 10497.6 ± 189.6 | 5883.6 ± 145.8 |
| start (0.5) | 1550.8 ± 50.4 | 10390.6 ± 158 | 5773.8 ± 102.2 |
| high (1) | 1646.3 ± 157 | 10371.5 ± 293.6 | 5675.5 ± 219.2 |

### Turn rate

A gene for how sharply the ant can turn. The ant also needs time to turn at the edge of the map and at a wall.

- **Id:** `turn-rate`, gene 3
- **Range:** 0 to 1. Starts around 0.55.
- **Outside the range:** The simulation cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **How to set it:** The Living Colony page has no slider for it. In the Arena, the setup text or an AI answer can set it.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look for ants that walk in wide loops or circles.
- **Works together with:** Speed
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1612 ± 120.7 | 10068.1 ± 374.4 | 5583.8 ± 379.7 |
| start (0.55) | 1550.8 ± 50.4 | 10390.6 ± 158 | 5773.8 ± 102.2 |
| high (1) | 1562.4 ± 102.3 | 10342.1 ± 257.2 | 5754.6 ± 164 |

### Wander

A gene for how much the direction of the ant drifts at random.

- **Id:** `wander`, gene 4
- **Range:** 0 to 1. Starts around 0.25.
- **Outside the range:** The simulation cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **How to set it:** The Living Colony page has no slider for it. In the Arena, the setup text or an AI answer can set it.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how straight the ants walk.
- **Works together with:** Pull toward scent
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1584.9 ± 77 | 10382.8 ± 160.9 | 5801.4 ± 155.4 |
| start (0.25) | 1550.8 ± 50.4 | 10390.6 ± 158 | 5773.8 ± 102.2 |
| high (1) | 1588.1 ± 90.8 | 10364.8 ± 225.7 | 5755 ± 171.3 |

### Scent laid

A gene for how strong a trail the ant can leave. At 0 it leaves none.

- **Id:** `scent-laid`, gene 5
- **Range:** 0 to 1. Starts around 0.65.
- **Outside the range:** The simulation cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **How to set it:** The Living Colony page has no slider for it. In the Arena, the setup text or an AI answer can set it.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how bright the trails are.
- **Works together with:** Scent strength, Trail amount
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1557.5 ± 70.3 | 10167.9 ± 268.2 | 5773.3 ± 208.9 |
| start (0.65) | 1550.8 ± 50.4 | 10390.6 ± 158 | 5773.8 ± 102.2 |
| high (1) | 1571 ± 79.4 | 10406.3 ± 255.6 | 5730.3 ± 172 |

### Pull toward scent

A gene for how strongly a rules ant steers along a trail. Neural network ants do not use it.

- **Id:** `scent-pull`, gene 6
- **Range:** 0 to 1. Starts around 0.7.
- **Outside the range:** The simulation cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **How to set it:** The Living Colony page has no slider for it. In the Arena, the setup text or an AI answer can set it.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how closely ants follow a trail.
- **Works together with:** Wander
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1577.8 ± 37.8 | 10109.8 ± 442.1 | 5727.5 ± 338.6 |
| start (0.7) | 1550.8 ± 50.4 | 10390.6 ± 158 | 5773.8 ± 102.2 |
| high (1) | 1627.9 ± 94.8 | 10244.3 ± 251.7 | 5616.5 ± 175.2 |

### Trail amount

A gene for how much of its trail a rules ant chooses to leave. Neural network ants do not use it.

- **Id:** `trail-amount`, gene 7
- **Range:** 0 to 1. Starts around 0.75.
- **Outside the range:** The simulation cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **How to set it:** The Living Colony page has no slider for it. In the Arena, the setup text or an AI answer can set it.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how bright the trails are.
- **Works together with:** Scent laid, Scent strength
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1593 ± 69.5 | 10329.9 ± 314.7 | 5826.4 ± 249.7 |
| start (0.75) | 1550.8 ± 50.4 | 10390.6 ± 158 | 5773.8 ± 102.2 |
| high (1) | 1601.5 ± 56.2 | 10470.7 ± 166.1 | 5812.7 ± 109.6 |

### Network weights (59 genes)

The numbers inside a neural network brain, each from -4 to 4. Each has its own starting value. “mean |w|” and “max |w|” are their average and largest size, ignoring the sign.

- **Id:** `weights`, genes 8 to 66
- **Range:** -4 to 4.
- **Outside the range:** The simulation cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **How to set it:** The Living Colony page has no slider for it. In the Arena, the setup text of a colony can hold it.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Click an ant to see the average and largest size.
- **Works together with:** Neural network
- **How we know:** Not measured.

### Reaction to foreign scent

A gene for what a searching ant does at the other colony’s food scent. Below 0 it turns away. Above 0 it turns towards it. At 0 it ignores it. Every ant here is born with 0.

- **Id:** `foreign-scent`, gene 67
- **Range:** -1 to 1. It starts at 0.
- **Outside the range:** The simulation cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **How to set it:** The Living Colony page has no slider for it. In the Arena, the setup text of a colony can hold it.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** With two colonies, look at where their trails meet.
- **Works together with:** Number of colonies
- **How we know:** In 30 of 40 test matches, the colony that turned away brought home less food than its neighbour. Source: https://github.com/gitchrisqueen/ai-ant/blob/main/docs/foreign-scent.md

## Brains

### Rules

A brain of written instructions, adjusted by the trait genes of the ant. Colony A starts with it.

- **Id:** `rules`, brain 0
- **Applies to:** Each colony, on its own. Only before the first step.
- **Watch for:** Look at how the ants follow trails.
- **Works together with:** Pull toward scent, Trail amount
- **How we know:** Not measured.

### Neural network

A brain of 10 inputs, 4 middle units and 3 outputs. Its numbers are genes, so they are inherited, and mutation can change them. Colony B starts with it.

- **Id:** `network`, brain 1
- **Applies to:** Each colony, on its own. Only before the first step.
- **Compared:** Compared with Rules: no clear effect.
- **Watch for:** Compare its food brought home with a rules colony.
- **Works together with:** Network weights (59 genes)
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| rules | 1598.1 ± 76.6 | 10211.3 ± 242.1 | 5638.4 ± 217 |
| network | 1580.8 ± 67.7 | 10296.3 ± 260.7 | 5755.1 ± 176.7 |

## Tools and threats

### Add food

Puts a heap of food where you click. The value is the number of food units. The field holds at most 256 food heaps.

- **Id:** `food-tool`, tool 1
- **Range:** 1 to 65536. It starts at 96.
- **Outside the range:** Below 1 is refused. Above 65536 is cut to 65536.
- **Applies to:** The whole world. At any time.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Look for ants that find the new heap.
- **Works together with:** Brush size / food amount
- **How we know:** Not measured.

### Add wall

Puts a round piece of wall where you click. The value is its reach from the middle. A wall over a nest is refused. The field holds at most 256 walls.

- **Id:** `wall-tool`, tool 2
- **Range:** 4 to 200. It starts at 24.
- **Outside the range:** A size of 0 or less is refused. Below 4 is raised to 4. Above 200 is cut.
- **Applies to:** The whole world. At any time.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Look for ants that go round it.
- **Works together with:** Brush size / food amount
- **How we know:** Not measured.

### Erase

Removes walls and food near your click. Nests stay. The value is how far it reaches.

- **Id:** `erase-tool`, tool 3
- **Range:** Any number above 0. It starts at 24.
- **Outside the range:** Any size above 0 works. A size of 0 or less is refused.
- **Applies to:** The whole world. At any time.
- **Watch for:** Look at what is gone.
- **Works together with:** Brush size / food amount
- **How we know:** Not measured.

### Remove ants

Removes the ants near your click. They count as deaths. The value is how far it reaches.

- **Id:** `remove-ants-tool`, tool 4
- **Range:** Any number above 0. It starts at 24.
- **Outside the range:** Any size above 0 works. A size of 0 or less is refused.
- **Applies to:** The whole world. At any time.
- **Watch for:** Look at the number of ants.
- **Works together with:** Brush size / food amount
- **How we know:** Not measured.

### Wipe scent

Removes scent near your click, for both colonies. The value is how far it reaches. Ants that lay scent put the trail back, often within seconds. Ants also know the way home without scent.

- **Id:** `wipe-scent-tool`, tool 5
- **Range:** Any number above 0. It starts at 24.
- **Outside the range:** Any size above 0 works. A size of 0 or less is refused.
- **Applies to:** The whole world. At any time.
- **Watch for:** Look for the trail as ants walk home.
- **Works together with:** Brush size / food amount, Scent fading
- **How we know:** In a separate test, one full wipe cost 4 to 5 in 100 of the food of the next minute. Source: https://github.com/gitchrisqueen/ai-ant/issues/74

### Spider

A hunter of ants. An ant that senses one runs, or fights if it is bold enough. Ants are bolder with others of their colony near, and near home. Enough ants kill it. Its numbers are choices of the model.

- **Id:** `spider`, tool 6
- **Range:** No number to set. Each click puts one on the field.
- **Applies to:** The whole world. At any time.
- **Watch for:** Look at what the ants do near it, and read the text on the field.
- **Works together with:** Ants may fight, Walking in and out
- **How we know:** Not measured.

### Beetle

It comes to a nest with 100 or more adult ants and eats brood. Bold ants hold it: each one slows it, and with 8 of them on it, it cannot eat. It bites the ants that hold it. Its numbers are choices of the model.

- **Id:** `beetle`, tool 10
- **Range:** No number to set. Each click puts one on the field.
- **Applies to:** The whole world. At any time.
- **Watch for:** Look at the nest it goes to, and read the text on the field.
- **Works together with:** Ants may fight, Walking in and out
- **How we know:** Not measured.

### Caterpillar

It walks over the field, eats food and grows longer. Ants walk around it. After 2 minutes it dies. Its body holds the food it ate, and ants can carry that food home. At most 4 are alive. Its numbers are choices of the model.

- **Id:** `caterpillar`, tool 11
- **Range:** No number to set. Each click puts one on the field.
- **Applies to:** The whole world. At any time.
- **Watch for:** Look at ants walking around it, and taking food from its body after it dies.
- **Works together with:** Time between caterpillars, New food appearing
- **How we know:** Not measured.

### Rain

A shower falls where you click. Drops can kill ants outside. Water can run into a nest. It can drown ants, spoil food and take brood. It is refused while another shower falls. The numbers of the rain are our choice.

- **Id:** `rain`, tool 12
- **Range:** No number to set. Each click puts one on the field.
- **Applies to:** The whole world. At any time.
- **Watch for:** Look at the field, the nest view and the counts of the colony.
- **Works together with:** Rain by itself, Walking in and out
- **How we know:** Not measured.

### Brush size / food amount

The reach of the wall and erasing tools, in field units. The field is 1024 by 640. A food click adds four times this number.

- **Id:** `brush`
- **Range:** 8 to 80. It starts at 24.
- **Outside the range:** The slider stops at both ends.
- **Applies to:** Your tools. At any time.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Look at the circle under your pointer.
- **Works together with:** Add food, Add wall, Erase
- **How we know:** Not measured.

## The Arena

### Arena worlds

Four fixed places for a match: Meadow, Far side, Two routes, and Feast and famine. Each has its own food. Two routes also has walls.

- **Id:** `arena-world`
- **Applies to:** One Arena match. Only before the first step.
- **Watch for:** Play the same two colonies in another world.
- **Works together with:** Four rounds, Seed
- **How we know:** Not measured.

### Four rounds

Plays A against B, then B against A, then each colony alone. Only the first two rounds decide the winner.

- **Id:** `rounds`
- **Applies to:** One Arena match. Only before the first step.
- **Watch for:** Compare what each colony did alone and against the other.
- **Works together with:** Arena worlds
- **How we know:** Not measured.

## Looking around

### Nest view

Shows the inside of one nest. When the ants dig, plus and minus zoom in. Fit shows the whole nest.

- **Id:** `nest-view`
- **Applies to:** Your view. At any time.
- **Watch for:** Look for the queen, the food and the young.
- **Works together with:** Digging, Follow ant
- **How we know:** Not measured.

### Follow ant

Keeps the inspected ant in view once you zoom in. Stop following lets go. Moving the view by hand also lets go.

- **Id:** `follow-ant`
- **Applies to:** Your view. At any time.
- **Watch for:** Look at where the ant goes and what it does there.
- **Works together with:** Nest view
- **How we know:** Not measured.

### Scent on screen

Shows food scent, home scent, both or neither. The ants behave the same.

- **Id:** `scent-view`
- **Applies to:** Your view. At any time.
- **Watch for:** Look at the trails.
- **Works together with:** Scent fading
- **How we know:** Not measured.

### 1× / 4× / 16×

Simulation speed: how many times faster than normal time. A slow device may not keep up.

- **Id:** `sim-speed`
- **Applies to:** Your view. At any time.
- **Watch for:** Look at the clock.
- **Works together with:** Drawing
- **How we know:** Not measured.

### Drawing

Full or Light. Light draws less detail. Try it if the page feels slow. The ants behave the same.

- **Id:** `drawing`
- **Applies to:** Your view. At any time.
- **Watch for:** Look at how smooth the picture is.
- **Works together with:** 1× / 4× / 16×
- **How we know:** Not measured.

### Light or dark

Switches the page between light and dark colours.

- **Id:** `theme`
- **Applies to:** Your view. At any time.
- **Watch for:** Look at the page.
- **Works together with:** Drawing
- **How we know:** Not measured.

## Values a link can carry

### Ticks

How long a match lasts. 7200 ticks are four simulated minutes. The Arena box takes 300 to 36000.

- **Id:** `match-length`
- **In a link:** `ticks`
- **Range:** 1 to 108000. It starts at 7200.
- **Outside the range:** A value outside is refused.
- **Applies to:** One Arena match. Only before the first step.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** A longer match can end with another winner.
- **Works together with:** Seed
- **How we know:** Not measured.

### Most ants

The most ants a match can hold, adults and young of both colonies together. The colony tab uses 20000.

- **Id:** `ant-limit`
- **In a link:** `maxAnts`
- **Range:** 2 to 20000. It starts at 5000.
- **Outside the range:** A value outside is refused.
- **Applies to:** One Arena match. Only before the first step.
- **How to set it:** The page has no control for it. A link to a match can carry it.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** A colony stops growing when the world is full.
- **Works together with:** Ants at the start
- **How we know:** Not measured.

### World settings in a link

A link can carry scent fading, new food, mutation rate, temperature and who breeds.

- **Id:** `world-settings`
- **In a link:** `worldSettings`
- **Applies to:** The whole world. Only before the first step.
- **How to set it:** The page has no control for this group. A link to a match carries it.
- **Watch for:** Both colonies of a match get the same world settings.
- **Works together with:** Scent fading, New food appearing, Mutation rate, Temperature, Who breeds
- **How we know:** Not measured.

### Entry

A small JSON file describing a colony: a name, an author, its brain, and optionally its genes and settings. It holds data only, no code. A link to a match carries one setup for each colony.

- **Id:** `setup`
- **In a link:** `a`, `b`, `format`, `name`, `author`, `brain`, `genes`, `settings`, `notes`
- **Applies to:** Each colony, on its own. Only before the first step.
- **Watch for:** Read the setup text of each colony before a match.
- **Works together with:** Rules, Neural network
- **How we know:** Not measured.

### Link to a colony

A web address that holds a colony, with its starting settings and your changes. Opening it runs the colony again. Only a short run fits.

- **Id:** `colony-link`
- **Applies to:** The whole world. At any time.
- **Watch for:** Open the link and compare the two runs.
- **Works together with:** Seed
- **How we know:** Not measured.

## How it was measured

Each effect compares a tested low or high value with the start value. Everything else stays at its start value. Each value ran in the same 10 worlds (seeds 1 to 10): one colony, a small field, 10 simulated minutes. An effect counts only when its average is larger than its spread from world to world. “No clear effect” means that these runs could not tell a difference, not that the setting does nothing. In runs of a trait, all the first ants have exactly the tested number. In an ordinary colony they vary a little around it.
Each table gives the average and the spread between seeds.
Simulation file (SHA-256): `84b44c405bf09e45fc29bd1ac090597c14e615351f2970b10c7ef747a427bb17`.

## Not measured

- Pairs of settings.
- Values between the tested ones.
- Two colonies, other field sizes and longer runs.
- These entries: Who breeds, Food falls, Rain by itself, Ants may fight, How far a spider senses, First spider on its own, Time to the next spider, Slow with little energy, Two harvests, Colonies at war, A strong nest starts a new nest, Time between caterpillars, Seed, Number of colonies, Strategist (Colony A), Network weights (59 genes), Reaction to foreign scent, Add food, Add wall, Erase, Remove ants, Wipe scent, Spider, Beetle, Caterpillar, Rain, Brush size / food amount, Arena worlds, Four rounds, Ticks, Most ants, World settings in a link, Entry, Nest view, Follow ant, Link to a colony, Scent on screen, 1× / 4× / 16×, Drawing, Light or dark.

## Pass test with AI assistants

AI assistants got only `settings.json` and ten questions. [The pass test](settings-pass-test.md) has the questions, the answer
key, the replies and the results. It names the exact file that each run used.
