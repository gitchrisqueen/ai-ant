# Water in the nest

**Update, 2027-01-02: water is built, collapse is not.** The owner asked for rain as a feature of the world ([issue 227](https://github.com/gitchrisqueen/ai-ant/issues/227)), and rain runs into the nests. The rules and numbers are in [`contract.md`](contract.md#rain), and the measurements in [`research/rain.txt`](research/rain.txt). The rest of this file is the older study, kept as it was written. What is different now:

- Water comes with rain, by key 51 and input 12. Key 33 and input 7, proposed below, were not used for it. Input 7 now adds food.
- The rules flow, soak and block are the ones below. Water soaks away with 1 in 500, not 1 in 1,000.
- Ants drown, food spoils and brood dies in water. The study left all three out.
- The finding below still stands: in the model a flooded colony did not dig more. Rain was not built to make ants dig, and the test in section 3 was not run.

**Build neither water nor collapse.** Water would be an effect: in a model, a flooded colony did not dig more (2 of 10 worlds, 8 needed).
Collapse needs a width limit, and we found no measured one.
**The strongest argument against this:** the owner asked for both by name, and water is cheap, easy to see and did the model colony no harm.

This is a decision for [issue 30](https://github.com/gitchrisqueen/ai-ant/issues/30), written on 2026-12-30. Nothing here is built. Issue 30 is closed as parked.

- **Model** means [`nest-water-model.mjs`](research/nest-water-model.mjs) ([results](research/nest-water-results.txt)). It adds water to the [model of issue 29](research/nest-space-model.mjs), whose digging gave the engine's nests cell for cell. Its field above ground is only fitted. It is not the engine.
- **Chosen** means that we made the number up. **Cited** means that a source says it.

## What changed since the issue was written

- The issue's test was "ants carry brood away from water". Brood has no place in the nest, so this test can't be run ([issue 29](https://github.com/gitchrisqueen/ai-ant/issues/29)).
- Rain was tested and not added ([issue 23](https://github.com/gitchrisqueen/ai-ant/issues/23)). Water needs no rain: a visitor can pour it in.

## 1. The smallest water mechanism

A cell is full of water or dry. One full cell is one unit. There are three rules.

| Rule | In one sentence | Where | New state | Cost per tick |
|---|---|---|---|---|
| **Flow** | A unit moves to a dry open cell below it, else diagonally below, else to one side | New module, called at the end of `dig_step` in `core/dig.blood` | One byte per cell: 24,576 per colony | One pass over the soil rows, only while there is water |
| **Soak** | A unit that touches soil is gone with a chance of 1 in 1,000 | The same pass | Three counts: waiting, poured, soaked away | None extra |
| **Block** | An ant in a dry cell does not step into a full one | `dig_ant` and `dig_arrive` | None | One read per step tried |

- **Pouring.** The visitor's bucket is half as many units as the nest has open cells. Units wait above the entrance and fill its three top cells when these are dry.
- **Exact.** After every tick: poured = waiting + in cells + soaked away. The model checked this on every tick with water, and it always held.
- **Off by default.** It needs a new key (33 is free) and a new input (7 is free). Switched off, it uses no memory and no random number, so every hash stays the same.
- **Cost.** The flow pass took 0.3 ms per tick in the model (median of 500 ticks, one colony, JavaScript, busy computer; the last lines of the results file). The engine is not measured.
- **Chosen:** 1 in 1,000, and half of the open cells. In ten model worlds the nest was dry after 4,689 to 7,768 ticks. That is 2.6 to 4.3 minutes at 30 ticks a second, the speed in [`contract.md`](contract.md).

What happens to the things in a flooded cell:

- **An ant** walks on as before, and may cross other full cells. Once it is in a dry cell it can't go back in. Nobody drowns. An ant behind the water waits until it soaks away.
- **A grain** stays in the jaws of its ant.
- **Stored food** stays where it is and does not spoil. It is still eaten, because ants and larvae eat from the store, wherever they are. No new load gets in from a dry cell.
- **Brood and the queen** have no place, so water does not touch them. The page would have to say so.

Drowning, wet food, swimming and a sense of water are left out. Each one is one more rule.

## 2. What would come from the rules we already have?

**The flooded part empties.** This is not emergence. The block rule says it almost directly: ants walk out by chance and can't walk back in. In the model, 9 ants were in water 1,200 ticks after the bucket. With water that ants can walk through, it was 44 (means of 10 worlds).

**The colony digs new room.** This would be emergence. Water takes room away, the ants stand closer together, and crowded ants dig. No rule joins water to digging. So this is the one behaviour worth a test. The model says that it does not happen in a living colony:

| Model, means of worlds 11 to 20 | Water blocks | Ants walk through it | Worlds with 10% more digging |
|---|---|---|---|
| One bucket: cells dug in the next 6,000 ticks | 439 | 431 | 2 of 10 |
| One bucket: food brought in | 2,452 | 2,447 | |
| One bucket: adults | 831 | 833 | |
| Large and slow flood (80% of the cells, 1 in 5,000): cells dug | 351 | 431 | 0 of 10 |
| Large and slow flood: food brought in | 2,291 | 2,447 | |
| Large and slow flood: adults | 780 | 833 | |

- **Likely reason, not tested:** a growing colony digs all the time, and an ant feels crowding as an average over about 512 moves. The water is going away before the ants change what they do. A large flood also blocks the ways in and out.
- **Where it did show:** 200 ants that never age or leave, in a nest that had nearly stopped growing. With water that stays 20 times longer (1 in 20,000), they dug more in 7 of 10 worlds, and at most 59 cells. That is not the colony a visitor sees.

**Against the scope rule.** [`scope.md`](scope.md) asks that a mechanism helps to answer one of three questions. Water could only help with the first, many ants acting like one colony. If they do not dig more, it answers none. Then it is an effect, and the rule says no. Issue 30 closes with this result.

## 3. The deciding test

This test is fixed now. It is for the engine, if the owner wants water built in spite of the model.

- **World.** Seeds 101 to 110, used as the worlds. One colony on 1024 x 640, `maxAnts` 5000, keys 21, 31 and 32 at 1, key 2 at 0.2, key 5 at 0.35. One bucket at tick 9,000. The run ends at tick 15,000.
- **Measure.** Cells dug from tick 9,000 to 15,000.
- **Control.** The same world and bucket, but ants walk through water (key 33 = 2). Only the block rule differs.
- **Pass line.** At least 10% more cells dug than in the control, in at least 8 of 10 seeds.
- **Must also hold,** or the build is wrong: in all 10 seeds the water is exact at every tick, the same seed gives the same hash twice, and with key 33 at 0 every hash is that of the engine before.
- **Drop it if** it misses the pass line. Do not change the bucket, the soaking or the line and try again.

The line is the one that `nest-room` uses. It was not written down before the model ran, so the model is a forecast and not a verdict. Seeds 101 to 110 were not used in the model.

"Fewer ants stand in water" must not be the test. The block rule makes it true, so it could hardly fail.

## 4. Collapse: leave it out

The smallest step would be one rule. A soil cell over a gap falls when the gap is wider than a limit, and the limit is lower when the cell is wet.

- **The limit would be invented.** We looked again, with three searches, and found no measured width at which the roof of an ant tunnel falls.
  - Soil arches form around the tunnels of harvester ants and make them stronger ([Buarque de Macedo 2021](https://doi.org/10.1073/pnas.2102267118), abstract read through [Europe PMC](https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:%2210.1073/pnas.2102267118%22&resultType=core&format=json)). The abstract gives no width.
  - Fire ants dug in every soil tested unless it was fully dry or fully soaked, and deepest at medium moisture ([Monaenkova 2015](https://doi.org/10.1242/jeb.113795), abstract read through [Europe PMC](https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:%2210.1242/jeb.113795%22&resultType=core&format=json)). It gives no width either.
  - **Not read:** a 2024 paper on the shape and stability of ant nests. We could open only [its record](https://api.crossref.org/works/10.1007/s11440-024-02232-z), not the text. It is the first place to look if this question comes back.
- **The issue's test is weak.** "Soaked nests lose more tunnel than moist ones" is the rule itself, said again.
- **It needs more rules.** Someone must decide what happens to ants, food and grains under a fall.
- **It comes after water,** and water is not advised.

If the owner still wants it, test what the ants do after a fall, not the fall. Same worlds, falls between ticks 9,000 and 10,000. Pass: at tick 18,000 the nest has at least 90% of the open cells of the same world without falls, in at least 8 of 10 seeds. Control: ants that sense nobody (key 21 = 3) reach it in fewer than 8. Drop it if either misses, or if a nest that was not wet falls. These numbers are chosen.

## 5. What the visitor would see and do

With this advice, nothing changes on the page. If water is built and passes:

- **One control,** a button in the nest view: **Pour water in**. It is off until the last water has soaked away.
- **The picture.** `web/farm.js` paints full cells blue over the soil picture, under the food and the ants. It needs one new read of the water cells.
- **One sentence:** "Water fills the tunnels and ants do not walk into it; how fast it soaks away is our choice, not a measurement."

The page must not say "physics-based", and must not say that the ants flee, plan or know about the water.

## 6. Limits of this note

- The engine was not run. All results are from the model, with one food supply and one colony size.
- In real life, flooded *Diacamma indicum* colonies move to higher shelters and change their entrances ([Kolay and Annagiri 2015](https://doi.org/10.1038/srep13716), abstract read through [Europe PMC](https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=PMCID:PMC4562246&resultType=core&format=json)). Our ants have no rule for either, and we do not suggest adding one.
