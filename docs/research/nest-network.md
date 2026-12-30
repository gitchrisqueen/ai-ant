# Ants in the nest as a network

For [issue 29](https://github.com/gitchrisqueen/ai-ant/issues/29). Two rules were tested in a [model](nest-space-model.mjs), on top of
[`nest-room`](nest-space.md). **Neither passed. Build nothing now.**

| Part | Verdict | Why |
|---|---|---|
| 1. Pass a load from ant to ant | **No** | No more ants, no more food. Passing in a random direction does as well |
| 2. Learn the way from a neighbour | **No** | Loads find a place about 10% sooner. The colony doesn't notice |
| 3. Quick messages by contact | **Later**, as a second try of [issue 22](https://github.com/gitchrisqueen/ai-ant/issues/22) | "It is full here" exists. "Food is coming in" is about who goes out |
| 4. Energy lasts longer inside | **No, it exists** | Twice as long already |
| 5. Other work goes faster inside | **No** | No evidence found, and double speed gained nothing |

## Why there is little to gain

With `nest-room` a load searches about 31 ticks, one second. As a **bound** we let each load lie in a free place at once.
Even then the colony ends with the same ants and food. It only has 7 to 8% more ants while it grows.

## Model result, not confirmed by the engine

0.288 food a tick, 35% outside, 18,000 ticks. Means of worlds 8001 to 8010 / 9001 to 9010. "End" is the last 3,000 ticks,
"growing" is from tick 6,000 on.

| Version | Load finds a place, ticks | Ant is rid of it | Ants, end | Ants, growing | Food | Open cells |
|---|---|---|---|---|---|---|
| `nest-room` alone | 32 / 31 | 32 / 31 | 1,169 / 1,176 | 826 / 828 | 5,174 / 5,171 | 1,083 / 1,084 |
| **Rule 1:** pass it to an ant deeper inside | 30 / 28 | 0.6 / 0.6 | 1,151 / 1,175 | 873 / 877 | 5,150 / 5,166 | 1,110 / 1,147 |
| Control: pass it in a random direction | 58 / 60 | 5 / 5 | 1,193 / 1,203 | 865 / 864 | 5,169 / 5,174 | 1,122 / 1,111 |
| Control: pass nothing | 31 / 33 | 31 / 33 | 1,180 / 1,191 | 857 / 856 | 5,159 / 5,168 | 1,085 / 1,089 |
| **Rule 2:** turn to where a neighbour unloaded | 28 / 28 | 28 / 28 | 1,191 / 1,192 | 837 / 836 | 5,182 / 5,186 | 1,123 / 1,084 |
| Control: turn a random way | 51 / 50 | 51 / 50 | 1,074 / 1,093 | 782 / 786 | 5,053 / 5,105 | 1,011 / 1,044 |
| Loads move twice as fast | 16 / 15 | 16 / 15 | 1,154 / 1,173 | 838 / 845 | 5,145 / 5,157 | 1,110 / 1,107 |
| Bound: a place at once | 0.5 / 0.5 | 0.5 / 0.5 | 1,172 / 1,180 | 896 / 889 | 5,202 / 5,183 | 1,129 / 1,147 |

**Rule 1:** an ant whose cell has no place gives its load to an ant without a task beside it, with more steps to the entrance.
**Rule 2:** an ant with a load, beside one that unloaded in the last 100 ticks, turns to where that ant came from.

Pass lines were committed first (`08202c4`). A rule needed 1 or 2, and 3 and 4, in 8 of 10 worlds, in both sets.

| Line | Rule 1 | Rule 2 |
|---|---|---|
| 1. 5% more ants at the end, or 5% more food | **fail**, 1 and 0 / 1 and 0 | **fail**, 1 and 0 / 1 and 0 |
| 2. 5% more ants while growing | **fail**, 6 / 6 | **fail**, 0 / 1 |
| 3. 5% better than its random control | **fail**, 0 / 0 | **fail** 6, pass 9 |
| 4. Room still limits: 10% more ants than without digging | pass, 10 / 10 | pass, 10 / 10 |

- **Rule 1 helps by bookkeeping, not by the network.** An ant with a load counts as outside (key 5), but the taker doesn't, so
  one more ant may go out. "Pass nothing" only stops counting loaded ants inside, and gets more than half of the gain.
- **With the engine's own counting, passing harms:** 840 ants, not 1,179 (practice worlds).
- **`nest-room` keeps its purpose:** without digging, both rules stay at about 215 ants.
- **Rule 2's control** mostly shows that random turns are bad.

**Also tried, on practice worlds only (1 to 4, 11 to 20):** rule 2 with the direction of the other ant's cell (no gain), rule 1
with the engine's counting, and random controls with other chances. The chosen one passes a load about 10 times, rule 1
14 times: near, not equal.

## Real ants

**(A)**: only the abstract was read.

**1. Passing.** Three different things:
- *Liquid food, mouth to mouth.* The fuller the receivers are, the slower it goes, in *Camponotus sanctus*
  ([Greenwald 2018](https://doi.org/10.7554/eLife.31730), A). In a fuller colony foragers walk deeper before they turn
  ([Baltiansky 2023](https://doi.org/10.7554/eLife.77659), read in part).
- *Seeds put down near the entrance.* Others take them deeper, in *Pogonomyrmex barbatus* ([Greene 2013](https://doi.org/10.1371/journal.pone.0052219)). But
  a later study says foragers more often walked down with them ([Pless 2015](https://doi.org/10.1371/journal.pone.0141971)). That **points the other way**.
- *Heaps when there is a jam.* Leafcutter ants (*Atta*) pile leaves outside the entrance ([Hart 2000](https://doi.org/10.1006/anbe.1999.1332), A).

We found no measured chain inside a nest, and no measured waiting time.

**2. Direction.** We found no study where touching a nestmate gives a direction inside the nest. *Camponotus fellah* uses chemical marks
([Heyman 2017](https://doi.org/10.1038/ncomms15414), A), gravity and memory ([Heyman 2019](https://doi.org/10.1016/j.isci.2019.04.003), A).

**3. Contact.** Good evidence. Harvester ants that went out had 1.47 contacts a second, those that went back down 0.83 (Pless 2015).
Beads that smelled of forager and seed sent out 28.7 more ants per 3 minutes; one smell alone did not (Greene 2013). But a
single contact is a very noisy message, and crowding harms recruiting, in *Cataglyphis niger* ([Razin 2013](https://doi.org/10.1098/rsif.2013.0079), A).

**4. Energy.** Walking costs a *Camponotus* ant about 4 times as much as rest, or more ([Lipp 2005](https://doi.org/10.1242/jeb.01434), read in part). We
found no comparison of inside and outside.

**5. Speed.** Fire ants (*Solenopsis invicta*) run over 9 body lengths a second in narrow tunnels ([Gravish 2013](https://doi.org/10.1073/pnas.1302428110), A). So
tunnels need not slow ants. It doesn't show that they are faster there.

## What the engine already does

Read at `d04f4d0`, a commit of the branch `feat/nest-walk`, while `nest-walk` was being built. A new rule would count this twice.

- **Passing:** any ant inside and any larva eats from the store, wherever it is (`core/step.blood:595`, `:722`).
- **Direction:** each cell keeps its steps to the entrance, corrected by passing ants (`core/dig.blood:393`).
- **Contact:** an ant averages the ants around it, and that makes it dig (`core/dig.blood:378`).
- **Energy:** a full tank lasts 1,800 ticks outside, 3,600 inside (`core/step.blood:573`, `:574`).
- **Speed:** eating takes no time, and unloading or a bite one move.

## The three questions of [`scope.md`](../scope.md)

| Part | 1. Many ants as one colony? | 2. Inheritance? | 3. Which setup is better? |
|---|---|---|---|
| 1, 2. Passing, direction | Fits, but no better colony | No | No difference to compare |
| 3. Contact | Yes: who goes out | Later, as a gene | Yes, if it works |
| 4, 5. Energy, speed | No, only numbers | No | No |

## Limits

- The model's field has no scent. Being back on a trail sooner could matter more in the engine.
- One food supply and one share outside were run.
- Rule 1 missed line 2 by little: 6 of 10 worlds, 6% more ants on average.

**Look again** only if loads in the engine's `nest-room` search much longer than 100 ticks.

Run again: `node docs/research/nest-space-run.mjs 8001 net1,net2,net3,net4,net5 out.json`, then `report out.json`. All tables:
[`nest-space-results.txt`](nest-space-results.txt).
