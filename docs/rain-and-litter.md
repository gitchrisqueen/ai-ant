# Rain and litter

**Update, 2027-01-02: rain is built, leaves and puddles are not.** The owner asked for rain as a feature of the world ([issue 227](https://github.com/gitchrisqueen/ai-ant/issues/227)). The rules are in [`contract.md`](contract.md#rain), and the measurements in [`research/rain.txt`](research/rain.txt). Two things differ from this file. Rain now washes scent away, although section 1 cites a source that water does not dissolve the trail scent of leafcutters: that is a rule the owner chose, not a finding about ants. And flooded nests and drowning, listed under "Not now", are built. The result about leaves below is unchanged.

**Measured on 2026-12-30: the first step failed its own test, so the engine does not have it.** Fewer leaves lay on the path in 4 of 10 seeds; it needed 8 ([results](#result)). The rest of this file is the proposal for [issue 23](https://github.com/gitchrisqueen/ai-ant/issues/23) as written the day before.

**Model** means a small throwaway simulation outside the engine, not kept in the repo. Other numbers are design choices. Sources marked A were read as an abstract only, E only as a search extract, unverified.

**Ants finding a use for an object must wait.** It needs evolution between colonies working ([`inheritance-and-lab.md`](inheritance-and-lab.md)) and brains version 2 ([`design.md`](design.md), section 4). Even then it is unlikely. What can be built before that is a toy: leaves that ants bump, and a puddle that dries. It shows movement, never "use".

## 1. What real ants do

- **Rain.** Leafcutters drop their loads when they or the leaf get wet, but a wet trail alone did not make them do so ([Farji-Brener 2018](https://doi.org/10.1007/s00040-018-0605-z), E). Water does not dissolve their trail scent ([US Forest Service](https://research.fs.usda.gov/download/treesearch/31194.pdf), E). So rain does not wipe scent here.
- **Debris in liquid.** *Aphaenogaster subterranea* drops debris into liquid food and carries the soaked pieces home. It treats honey-water and water differently ([Módra 2020](https://doi.org/10.1002/ece3.6968), A).
- **Paving.** Fire ants cover sticky surfaces with soil, and then cross them to reach food ([Wen 2021](https://doi.org/10.1111/1744-7917.12891), A).
- **Clearing trails.** Leafcutters clear litter with no exchange of information: each ant that meets an obstacle removes it with a fixed probability ([Bochynek 2019](https://doi.org/10.1098/rspb.2018.2539), A).
- **Carrying together.** Longhorn crazy ants move large food as a group, by pulling. Pushing is rare or absent ([Gelblum 2015](https://doi.org/10.1038/ncomms8729)).
- **Floods.** Five species built earth walls around their entrances after heavy rain ([LeBrun 2011](https://doi.org/10.1007/s00040-011-0151-4), A). I found no study of ants plugging a nest against rain.

These habits were shaped over a very long time. Copying one in as a rule would show our idea, not a discovery.

## 2. The one first step: leaves and a drying puddle

- **Leaf:** a circle of radius 3, at most 32. It never blocks an ant. An ant closer than 3 units pushes it straight away from itself, by a quarter of the overlap each tick. Pushes from several ants add up, to at most 1 unit per tick. A leaf stays put if the move would enter a wall, nest, food heap or the world's edge.
- **Puddle:** a circle of radius 24, at most 4, placed by the visitor's rain button. Its area shrinks evenly to nothing in 60 seconds. It is refused over a nest or food. Ants inside walk at 0.3 × speed. Nobody drowns, and scent, food and nests are untouched.
- **Both together:** a leaf in a puddle sticks until the water is gone. An ant touching it walks at full speed. That is the only way a leaf can help.
- **Setting, key 20**, whole world, only before the first step: 0 off (default), 1 on, 2 on with chance pushes (the control). At 0, positions and hashes must match the old engine.
- **Storage:** two short lists of their own, so the 256 things and the wall grid stay as they are. Chance directions come from the seed, leaf and tick, never from the world's random stream.
- **Cost:** no saved measurement.
- **Brain:** no new inputs, outputs or genes. Ants can't sense a leaf, grip it or drop it. The spare output of version 2 stays free for a later grip. Its spare input does not: [`jobs.md`](jobs.md) once proposed to use it for age; that test failed.

## 3. The test that decides

One nest, one heap 200 units away, 100 ants, 32 leaves scattered around the path, one puddle halfway. Run 3 minutes, 10 seeds, each with key 20 at 1 and at 2. The control pushes just as hard, in random directions.

**Keep it if fewer leaves lie within 8 units of the path than in the control, in at least 8 of 10 seeds. Otherwise remove it.**

- **Model:** of about 10 leaves on the path, 3 were left, against 10 in the control. It was lower in 27 of 30 runs with 100 ants, and in 25 of 30 with 30 ants. Model ants walk a straight line, so real trails will be less clear.
- **What a pass means:** traffic clears a path. That is still bumping. The page may say "leaves get pushed aside", never "ants clear the trail".
- **No bridges:** in the model, ants in water were on a leaf about 5% of the time, the same as in the control.
- **To claim a use later,** ants that sense leaves must beat the same brains with that sense switched off, on new seeds.

### Result

Built as written above and run once, with the pass line fixed before. Leaves within 8 units of the path, out of 32, at the start and after 5,400 ticks:

| Seed | Start | Key 20 = 1 | Control (2) | Fewer? |
|---|---|---|---|---|
| 101 | 11 | 7 | 11 | yes |
| 102 | 9 | 9 | 8 | no |
| 103 | 11 | 11 | 11 | no |
| 104 | 7 | 16 | 6 | no |
| 105 | 9 | 9 | 9 | no |
| 106 | 16 | 15 | 16 | yes |
| 107 | 13 | 8 | 10 | yes |
| 108 | 12 | 10 | 12 | yes |
| 109 | 10 | 21 | 10 | no |
| 110 | 9 | 21 | 9 | no |

In three seeds the path ended with more leaves than it began with. Why was not measured. The code and the scenario stay on the branch [`research/leaves`](https://github.com/gitchrisqueen/ai-ant/tree/6ad37c8c625487813c26eb49f1bac62f08ffb322) and are not merged. To run it there: `node scenarios/run.mjs --only leaves --no-bench`.

## 4. Could a brain discover a use?

The engine runs kinds 0 (rules) and 1 (small network) today. Kinds 2 to 4 are proposals in [`design.md`](design.md).

| Brain | Answer |
|---|---|
| Rules (kinds 0 and 2) | No. Evolution can only tune what we wrote |
| Small or shared network (1, 3) | Possible with a sense, a grip and selection between colonies. Unlikely |
| Program (4) | Possible by search outside the browser. If a person or language model writes "drop leaf in water", that is their idea, not a discovery |
| Learning within one life | No. Nothing tells an ant that its leaf helped |

**How long?** In a simple grid world, simulated agents did evolve to bridge a river with stones: 68 to 94% of runs in the simplest setting, fewer in harder ones, after 500,000 rounds of three trials ([Barnes 2021](https://www.mn.uio.no/ifi/english/people/aca/kyrrehg/publications/barnes-acsos2021.pdf)). They were told where stones were and whether a bridge was half built. In a 3D version, 10% of 20 runs reliably solved the first bridge level after a million rounds ([Stanton 2015](https://publications.aston.ac.uk/id/eprint/44174/1/978_0_262_33027_5_ch063.pdf)).

The Valleys design is not on the page, and its script failed its rule. It planned a generation of ten colonies every 4 seconds at 16× speed. At that pace 1.5 million trials take about 7 days for one line, before any control. Ants could need more or fewer, but this does not fit a browser visit. It would have to run offline, with the page showing the result.

## 5. Not now

Sensing, gripping, dragging and dropping. Sticks, and objects too heavy for one ant. Floating and drifting. Blocking and plugging. Rain that falls by itself, spreading water, flooded nests, drowning. Wet seeds and scent washing off. Soaking up liquid food. Arena worlds with litter. The offline search for uses.

**Least sure:** whether real trails are narrow enough to clear, and whether bumped leaves are fun to watch.
