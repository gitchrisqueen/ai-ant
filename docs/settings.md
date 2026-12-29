# Settings

<!-- Made by arena/settings-doc.mjs from web/settings.mjs. Do not edit. -->

Every setting of AI_ANT, an ant simulator. Each entry says what a setting means, its range and what a run showed.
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
4. **Speed.** A gene for how fast the ant can walk. Walking faster costs no energy.
   - Turn it up: At 1: no clear effect.
   - Turn it down: At 0: fewer ants alive, less food brought home and fewer deaths.
5. **Food fed to brood.** From 0 to 1. At 0.5 or more larvae eat at full speed, below that more slowly, and at 0 they starve.
   - Turn it up: At 1: no clear effect.
   - Turn it down: At 0: no adults were left.

## How it was measured

Each effect compares a tested low or high value with the start value. It uses 10 seeds, one colony, a small field and 10 simulated minutes. Everything else stays at its start value. A difference counts only when its average is larger than the spread of the ten paired differences. Ordinary founders vary around the starting number of a trait. Trait runs use founders without that variation.
Each table gives the average and the spread between seeds.
Engine file (SHA-256): `bf188c0a57fb8046d40850ce06f1145ac3bdbe33c843442aaea666d9d4c14b27`.

## Not measured

- Pairs of settings.
- Values between the tested ones.
- Two colonies, other field sizes and longer runs.
- These entries: Who breeds, Seed, Number of colonies, Network weights (59 genes), Add food, Add wall, Erase, Remove ants, Wipe scent, Brush size / food amount, Ticks, Most ants, World settings in a link, Entry, Nest view, Follow ant.

## World settings

### Scent fading

How fast scent disappears, from 0 (never) to 1. At the starting 0.04 it halves in about 29 seconds.

- **Id:** `scent-fade`, key 1
- **Range:** 0 to 1. It starts at 0.04.
- **Outside the range:** The engine cuts it to the nearest end. Links and recordings refuse it.
- **Applies to:** The whole world. At any time.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how long the trails stay on the field.
- **Works together with:** Scent strength, New food appearing
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes. Real ant trails also fade, over about half an hour. Source: https://doi.org/10.1371/journal.pone.0044501

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1570.9 ± 63.9 | 10377.9 ± 286 | 5752 ± 188.1 |
| start (0.04) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |
| high (1) | 1565 ± 65.6 | 10449.9 ± 166.5 | 5848.8 ± 167 |

### New food appearing

How often a new heap appears, from 0 (never) to 1. No more appear while there are 16.

- **Id:** `new-food`, key 2
- **Range:** 0 to 1. It starts at 0.4.
- **Outside the range:** The engine cuts it to the nearest end. Links and recordings refuse it.
- **Applies to:** The whole world. At any time.
- **Turn it up:** At 1: more ants alive, more food brought home and more deaths.
- **Turn it down:** At 0: no adults were left.
- **Costs:** At 1: more ants alive and more food brought home, but more deaths.
- **Watch for:** Look at the heaps on the field and the stored food.
- **Works together with:** Scent fading
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 0 ± 0 | 400 ± 0 | 599.7 ± 1.8 |
| start (0.4) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |
| high (1) | 4246.9 ± 192.5 | 19810.7 ± 829.6 | 8932.1 ± 797.7 |

### Mutation rate

How much chance changes the genes a daughter gets, from 0 (not at all) to 1.

- **Id:** `mutation`, key 3
- **Range:** 0 to 1. It starts at 0.1.
- **Outside the range:** The engine cuts it to the nearest end. Links and recordings refuse it.
- **Applies to:** The whole world. At any time.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at the gene chart. It shows the average of the colony.
- **Works together with:** Who breeds
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1590.4 ± 34.8 | 10369.5 ± 148.2 | 5737.3 ± 126.2 |
| start (0.1) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |
| high (1) | 1599 ± 96 | 10401 ± 188 | 5750.4 ± 199.8 |

### Temperature

From 0 to 1, starting at 0.65. Cold slows ants and young. Heat speeds ants a little and slows young. Egg laying does not change.

- **Id:** `temperature`, key 4
- **Range:** 0 to 1. It starts at 0.65.
- **Outside the range:** The engine cuts it to the nearest end. Links and recordings refuse it.
- **Applies to:** The whole world. At any time.
- **Turn it up:** At 1: fewer deaths.
- **Turn it down:** At 0: fewer ants alive, less food brought home and fewer deaths.
- **Costs:** At 0: fewer deaths, but fewer ants alive and less food brought home.
- **Watch for:** Look at how fast the ants walk and how many young there are.
- **Works together with:** Speed
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes. Young of real ants also grow faster when it is warmer. Source: https://doi.org/10.1673/031.010.9701

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 7.3 ± 4.7 | 793.9 ± 91.5 | 467.5 ± 13 |
| start (0.65) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |
| high (1) | 1573.4 ± 139.3 | 10233.6 ± 351.3 | 5371.1 ± 311.6 |

### Who breeds

One queen in each colony lays every egg, and workers never breed. It is always 2, which means one queen.

- **Id:** `who-breeds`, key 9
- **Range:** Only 2. It starts at 2.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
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
| low (0) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |
| start (0) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |
| high (1) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |

### Hold the crew

Only for tests. At 1, no ant ages or eats, and no egg is laid or hatches.

- **Id:** `crew-hold`, key 22
- **Range:** 0 to 1. It starts at 0.
- **Outside the range:** A value outside is refused.
- **Applies to:** The whole world. Only before the first step.
- **Turn it up:** At 1: fewer ants alive, less food brought home and fewer deaths.
- **Turn it down:** It already starts at its lowest tested value.
- **Costs:** At 1: fewer deaths, but fewer ants alive and less food brought home.
- **Watch for:** The number of ants stays the same.
- **Works together with:** Digging
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |
| start (0) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |
| high (1) | 100 ± 0 | 2791.9 ± 243.2 | 0 ± 0 |

## Colony settings

### Share outside nest

The share of living adults the colony tries to keep out looking for food, from 0 to 1. A tired ant rests only when it happens to reach the nest.

- **Id:** `outside`, key 5
- **Range:** 0 to 1. It starts at 0.35.
- **Outside the range:** The engine cuts it to the nearest end. Setup files, links and recordings refuse it.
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
| start (0.35) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |
| high (1) | 1381.3 ± 121.4 | 10530.7 ± 237.4 | 5682.5 ± 202 |

### Scent strength

Multiplies how much scent the ants of a colony lay, from 0 (none) to 2 (double).

- **Id:** `scent-strength`, key 6
- **Range:** 0 to 2. It starts at 1.
- **Outside the range:** The engine cuts it to the nearest end. Setup files, links and recordings refuse it.
- **Applies to:** Each colony, on its own. At any time.
- **Turn it up:** At 2: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how bright the trails are.
- **Works together with:** Scent fading, Scent laid, Trail amount
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1551.5 ± 52.6 | 10021.7 ± 237.6 | 5669.4 ± 132.3 |
| start (1) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |
| high (2) | 1558.7 ± 138.5 | 10264.1 ± 198.9 | 5687 ± 206 |

### Food fed to brood

From 0 to 1. At 0.5 or more larvae eat at full speed, below that more slowly, and at 0 they starve.

- **Id:** `brood-food`, key 7
- **Range:** 0 to 1. It starts at 0.5.
- **Outside the range:** The engine cuts it to the nearest end. Setup files, links and recordings refuse it.
- **Applies to:** Each colony, on its own. At any time.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no adults were left.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at the brood numbers and the number of ants.
- **Works together with:** New food appearing
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 0 ± 0 | 592.2 ± 86.2 | 100 ± 0 |
| start (0.5) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |
| high (1) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |

## Starting values

### Ants at the start

How many adult ants each colony has at the start. The most ants allowed also limits it.

- **Id:** `start-ants`, key 8
- **In a link:** `startingAdults`
- **Range:** 1 to 10000. It starts at 100.
- **Outside the range:** A value outside is refused.
- **Applies to:** Each colony, on its own. Only before the first step.
- **Turn it up:** At 1000: more deaths.
- **Turn it down:** At 10: less food brought home and fewer deaths.
- **Costs:** At 10: fewer deaths, but less food brought home.
- **Watch for:** Look at the number of ants in the first minute.
- **Works together with:** Most ants, Share outside nest
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (10) | 1731.2 ± 150.1 | 9671.8 ± 346.2 | 5035.5 ± 351.3 |
| start (100) | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |
| high (1000) | 1563.3 ± 70.5 | 10380.4 ± 161.7 | 6508.9 ± 140.7 |

### Seed

A whole number that sets all the chance in the world. The same seed, settings and actions give the same run.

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

A gene for how fast the ant can walk. Walking faster costs no energy.

- **Id:** `speed-gene`, gene 0
- **Range:** 0 to 1. Starts around 0.6.
- **Outside the range:** The engine cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: fewer ants alive, less food brought home and fewer deaths.
- **Costs:** At 0: fewer deaths, but fewer ants alive and less food brought home.
- **Watch for:** Look at how fast ants cross the field.
- **Works together with:** Temperature
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 624.1 ± 134.2 | 3207.3 ± 466.5 | 1653.8 ± 194.4 |
| start (0.6) | 1594.5 ± 67.2 | 10317 ± 264.6 | 5737.9 ± 206.4 |
| high (1) | 1554.5 ± 52.2 | 10499.8 ± 176.4 | 5882.2 ± 134.5 |

### Sensing distance

A gene for how far ahead the ant smells scent. It also changes how far it sees food.

- **Id:** `sense-distance`, gene 1
- **Range:** 0 to 1. Starts around 0.55.
- **Outside the range:** The engine cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how soon ants turn toward a heap.
- **Works together with:** Sensing angle
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1539.7 ± 36.3 | 10256 ± 269.9 | 5746.6 ± 233.5 |
| start (0.55) | 1594.5 ± 67.2 | 10317 ± 264.6 | 5737.9 ± 206.4 |
| high (1) | 1597.6 ± 62.7 | 10354.1 ± 346.7 | 5736.2 ± 205.5 |

### Sensing angle

A gene for how widely to each side the ant smells scent.

- **Id:** `sense-angle`, gene 2
- **Range:** 0 to 1. Starts around 0.5.
- **Outside the range:** The engine cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how well ants stay on a bend in a trail.
- **Works together with:** Sensing distance, Turn rate
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1560.9 ± 69.5 | 10376.7 ± 212 | 5775.8 ± 66.4 |
| start (0.5) | 1594.5 ± 67.2 | 10317 ± 264.6 | 5737.9 ± 206.4 |
| high (1) | 1623 ± 95.4 | 10317.8 ± 142.2 | 5703.6 ± 156.4 |

### Turn rate

A gene for how sharply the ant can turn.

- **Id:** `turn-rate`, gene 3
- **Range:** 0 to 1. Starts around 0.55.
- **Outside the range:** The engine cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look for ants that walk in wide loops or circles.
- **Works together with:** Speed
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1629.9 ± 73.6 | 10319.3 ± 331.5 | 5742 ± 200.2 |
| start (0.55) | 1594.5 ± 67.2 | 10317 ± 264.6 | 5737.9 ± 206.4 |
| high (1) | 1607.1 ± 76.2 | 10278.7 ± 259 | 5644.6 ± 160.4 |

### Wander

A gene for how much the direction of the ant drifts at random.

- **Id:** `wander`, gene 4
- **Range:** 0 to 1. Starts around 0.25.
- **Outside the range:** The engine cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how straight the ants walk.
- **Works together with:** Pull toward scent
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1582.7 ± 75.7 | 10258.4 ± 231 | 5664.9 ± 170.8 |
| start (0.25) | 1594.5 ± 67.2 | 10317 ± 264.6 | 5737.9 ± 206.4 |
| high (1) | 1604.8 ± 69.9 | 10380.9 ± 311.7 | 5708.5 ± 201.7 |

### Scent laid

A gene for how strong a trail the ant can leave. At 0 it leaves none.

- **Id:** `scent-laid`, gene 5
- **Range:** 0 to 1. Starts around 0.65.
- **Outside the range:** The engine cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how bright the trails are.
- **Works together with:** Scent strength, Trail amount
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1613.7 ± 58.2 | 10365.7 ± 433 | 5785.4 ± 324.2 |
| start (0.65) | 1594.5 ± 67.2 | 10317 ± 264.6 | 5737.9 ± 206.4 |
| high (1) | 1592.8 ± 67.1 | 10274 ± 260.2 | 5692 ± 157.8 |

### Pull toward scent

A gene for how strongly a rules ant steers along a trail. Neural network ants do not use it.

- **Id:** `scent-pull`, gene 6
- **Range:** 0 to 1. Starts around 0.7.
- **Outside the range:** The engine cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how closely ants follow a trail.
- **Works together with:** Wander
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1588.5 ± 31 | 10275.6 ± 234.2 | 5774.8 ± 193.2 |
| start (0.7) | 1594.5 ± 67.2 | 10317 ± 264.6 | 5737.9 ± 206.4 |
| high (1) | 1705.2 ± 147.7 | 10321.7 ± 273.9 | 5552.6 ± 281.9 |

### Trail amount

A gene for how much of its trail a rules ant chooses to leave. Neural network ants do not use it.

- **Id:** `trail-amount`, gene 7
- **Range:** 0 to 1. Starts around 0.75.
- **Outside the range:** The engine cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **Turn it up:** At 1: no clear effect.
- **Turn it down:** At 0: no clear effect.
- **Costs:** No trade-off showed in these runs.
- **Watch for:** Look at how bright the trails are.
- **Works together with:** Scent laid, Scent strength
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| low (0) | 1562.8 ± 54.9 | 10043 ± 341 | 5667.6 ± 252.3 |
| start (0.75) | 1594.5 ± 67.2 | 10317 ± 264.6 | 5737.9 ± 206.4 |
| high (1) | 1634.6 ± 73.5 | 10503.3 ± 223.1 | 5812 ± 183.6 |

### Network weights (59 genes)

The numbers inside a neural network brain, each from -4 to 4. Each has its own starting value.

- **Id:** `weights`, genes 8 to 66
- **Range:** -4 to 4.
- **Outside the range:** The engine cuts it to the nearest end. Setup files and links refuse it.
- **Applies to:** Each ant of a colony. Only before the first step.
- **Turn it up:** Not measured.
- **Turn it down:** Not measured.
- **Costs:** Not measured.
- **Watch for:** Click an ant to see the average and largest size.
- **Works together with:** Neural network
- **How we know:** Not measured.

## Brains

### Rules

A brain of written instructions, adjusted by the trait genes of the ant. Colony A starts with it.

- **Id:** `rules`, brain 0
- **Applies to:** Each colony, on its own. Only before the first step.
- **Watch for:** Look at how the ants follow trails.
- **Works together with:** Pull toward scent, Trail amount
- **How we know:** Not measured.

### Neural network

A brain of 10 inputs, 4 middle units and 3 outputs. Its numbers are genes. Colony B starts with it.

- **Id:** `network`, brain 1
- **Applies to:** Each colony, on its own. Only before the first step.
- **Compared:** Compared with Rules: no clear effect.
- **Watch for:** Compare its food brought home with a rules colony.
- **Works together with:** Network weights (59 genes)
- **How we know:** Measured with 10 seeds: one colony, a small field, 10 simulated minutes.

| Run | Ants alive | Food brought home | Deaths |
|---|---|---|---|
| rules | 1581.7 ± 56.2 | 10329.1 ± 309.3 | 5741.1 ± 188.9 |
| network | 1618.2 ± 81.5 | 10360.1 ± 176.4 | 5742.2 ± 109.4 |

## Tools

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

### Brush size / food amount

How far the wall and erase tools reach on the field. A food click adds four times this number.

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

## Values a link can carry

### Ticks

How long a match lasts. 3600 ticks are two simulated minutes. The Arena box takes 300 to 36000.

- **Id:** `match-length`
- **In a link:** `ticks`
- **Range:** 1 to 108000. It starts at 3600.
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
- **Watch for:** Both colonies of a match get the same world settings.
- **Works together with:** Scent fading, New food appearing, Mutation rate, Temperature, Who breeds
- **How we know:** Not measured.

### Entry

A link carries one setup for each colony. A setup holds a name, a brain, genes and colony settings.

- **Id:** `setup`
- **In a link:** `a`, `b`, `format`, `name`, `author`, `brain`, `genes`, `settings`, `notes`
- **Applies to:** Each colony, on its own. Only before the first step.
- **Watch for:** Read the setup text of each colony before a match.
- **Works together with:** Rules, Neural network
- **How we know:** Not measured.

## Pass test with AI assistants

Run on 2026-12-29 with the `settings.json` of commit `bdac966`. Each assistant got that file and ten questions.

| Assistant | Correct |
|---|---|
| Claude Sonnet | 10 of 10 |
| Codex | 10 of 10 |
| Gemini | 10 of 10 |

The [ten questions and the answer key](settings-pass-test.md) are kept with this guide.
The file has changed since then. The test was not run again.
