# Prototype contract

This is the agreement between the parts of the first prototype. Each part has one owner. Change only your own files, and raise a contract problem in your report instead of working around it.

## Goal of the prototype

A living ant colony in one page. Ants search, lay scent, follow scent, carry food home, age and die. Food becomes eggs, eggs become ants, and new ants inherit genes with small changes. A visitor changes the world and watches the colony respond. Two colonies can run side by side with different brains.

It has to run fast, and it has to be good enough to react to. It doesn't have to be finished.

## Parts

| Part | Files | Job |
|---|---|---|
| Engine | `core/` except the brain files | World, ants, scent, life cycle, exports |
| Brain | `core/brain.blood`, `core/brain_tests.blood` | Decisions, starting genes, inheritance |
| Page | `web/` except `web/strategist/`, plus `dev` and `play` | Drawing, controls, charts, build |
| Strategist | `web/strategist/` | Optional scripted strategist and decision recorder for one colony |
| Scenarios | `scenarios/` | Emergence tests and speed measurements |
| Arena | `arena/` | Entries, matches, scores and the results file |
| Research | `docs/research/` | Sourced notes that set the numbers |

## Rules for everyone

- Blood is pinned to v0.0.25. The WebAssembly module has no imports and no `unsafe`.
- Every random number comes from the seed. The same seed and inputs give the same `ant_hash`.
- A replay is the same start settings plus the ordered list of accepted commands and the tick each was applied at. Commands take effect between ticks. `ant_step(h, N)` gives the same result as N calls of `ant_step(h, 1)`. Random state belongs to one world, and `ant_hash` covers it and the brood. The JavaScript stand-in doesn't have to match the hashes.
- No memory allocation inside a step after start-up. Fixed-size arrays, one array per field.
- No network requests from the page to other origins, with one exception: the published page sends the counts in
  [`usage-data.md`](usage-data.md) to PostHog. A local copy, a fork and the single-file build send nothing.
- Numbers in text are measured or have a source. Speed numbers below are targets.

## Brain (Blood)

`namespace antcore`, file `core/brain.blood`. Pure functions, no state.

```
pub const GENES: u64 = 72
pub const OBS: u64 = 10
pub const ACT: u64 = 3

pub fn decide(kind: u32, genes: [f32], obs: [f32], mut act: [f32])
pub fn founder(kind: u32, mut genes: [f32], rand: u32) -> u32
pub fn inherit(mother: [f32], father: [f32], rate: f32, mut child: [f32], rand: u32) -> u32
```

`founder` and `inherit` take a random state and return the next one. Each slice is exactly as long as its constant.

**Kinds:** 0 is hand-written rules shaped by the trait genes. 1 is a small neural network, 10 inputs, 4 hidden, 3 outputs, tanh, whose weights are genes.

**Genes:**

| Index | Meaning, each from 0 to 1 |
|---|---|
| 0 | Speed |
| 1 | Sensing distance |
| 2 | Sensing angle |
| 3 | Turn rate |
| 4 | Wander |
| 5 | Scent laid |
| 6 | Pull toward scent |
| 7 | How much trail to leave |
| 8 to 66 | Network weights and biases, from -4 to 4: 40 + 4, then 12 + 3 |
| 67 | Reaction to foreign scent, from -1 to 1: below 0 a searching ant turns away from a foreign food scent, above 0 it turns towards it, at 0 it ignores it. Founders have 0 |
| 68 to 71 | Unused, 0 |

**Inputs (`obs`):**

| Index | Meaning |
|---|---|
| 0, 1, 2 | Scent to the left, ahead, right, 0 to 1. Food scent when searching, home scent when carrying |
| 3, 4 | Direction to the nest, sine and cosine relative to heading |
| 5, 6 | Direction to visible food, sine and cosine. Both 0 when none |
| 7 | Carrying food: 0 or 1 |
| 8 | Energy, 0 to 1 |
| 9 | Crowding, 0 to 1. The engine counts at most 65,535 ants in one cell |

**Network layout:** hidden `h` reads input `i` through gene `8 + h*10 + i`, with bias `48 + h`. Output `o` reads hidden `h` through gene `52 + o*4 + h`, with bias `64 + o`. Tanh on both layers. Output 0 is the tanh value. Outputs 1 and 2 are `(tanh + 1) / 2`. `fast_tanh` returns a finite float from -1 to 1 inclusive (`-1 <= r <= 1`) for every input, including NaN and infinity.

**Angles:** heading 0 points along +x and grows toward +y, which is down the screen. A positive turn, and a positive sine in inputs 3 and 5, means to the ant's right.

**Who applies which gene:** the engine applies 0 (top speed), 1 and 2 (sensing), 3 (largest turn per tick), 4 (wander), 5 (scent strength) and 67 (reaction to foreign scent, for both kinds). For kind 0, `decide` applies 6 and 7. Kind 1 uses genes 8 to 66 instead and ignores 6 and 7. The rules put gene 7 into output 2 as an amount. Nobody rolls dice for it. No gene is applied twice.

**Foreign scent (gene 67).** It works for a searching ant that sees no food, in a world with two colonies or with key 45 at 2. With key 45 at 2, only nests of the other starting colony are foreign. A family's own nests never are, with war on or off. So a world that started with one colony has no foreign scent. The engine reads the foreign food scent at the ant's own left and right sensing points, as the last tick left it, and changes output 0 after `decide`: `turn = clamp(turn + 2.5 × gene 67 × (right - left), -1, 1)`. The brain gets no new input. So it changes only the direction the ant wants. The ant still turns within its own limit, and edges and walls steer after that: an ant that is turning away from one does not react, and an ant beside a wall still follows it. At 0 the engine does not read the foreign field, and `ant_hash` is that of an engine without the gene. Two parents with 0 give exactly 0. Any other value is inherited like genes 0 to 7, but between -1 and 1 and with random numbers of its own, so it moves no other draw. Workers never breed, so a colony whose founders have 0 stays at 0: only `ant_set_founder` gives another value. The starting value stays 0, because a colony that avoids brought home less than a neighbour that ignores ([`foreign-scent.md`](foreign-scent.md)). In the Arena the gene is reserved and must be 0. A page recording holds the seed, settings and commands, but no founder genes. So a world where `ant_set_founder` gave another value than 0 cannot be replayed from one: the replay would run with 0, miss the saved hash and be refused. The page itself never sets this gene. The page's JavaScript stand-in does not have this gene.

**Outputs (`act`):** 0 is turn from -1 to 1, 1 is speed from 0 to 1, 2 is scent laid from 0 to 1.

The network may start from weights that roughly copy the rules, so the first colony survives.

## Engine exports

All in `core/main.blood`. A Blood `u64` is a `BigInt` in JavaScript. A `mut [f32]` is a pointer and an element count.

```
ant_new(seed: u32, width: u32, height: u32, max_ants: u32, colonies: u32, brain0: u32, brain1: u32) -> u64
ant_free(handle: u64) -> bool
ant_step(handle: u64, ticks: u32) -> u32
ant_read_ants(handle: u64, mut out: [f32]) -> u32
ant_read_things(handle: u64, mut out: [f32]) -> u32
ant_read_field(handle: u64, colony: u32, channel: u32, mut out: [u8]) -> u32
ant_read_stats(handle: u64, colony: u32, mut out: [f32]) -> u32
ant_read_genes(handle: u64, ant_id: u32, mut out: [f32]) -> u32
ant_read_queen(handle: u64, colony: u32, mut out: [f32]) -> u32
ant_read_nest(handle: u64, colony: u32, mut out: [u8]) -> u32
ant_read_nest_ants(handle: u64, colony: u32, mut out: [f32]) -> u32
ant_input(handle: u64, kind: u32, x: f32, y: f32, value: f32) -> bool
ant_set(handle: u64, colony: u32, key: u32, value: f32) -> bool
ant_set_founder(handle: u64, colony: u32, genes: [f32]) -> bool
ant_read_kinds(handle: u64, what: u32, mut out: [u8]) -> u32
ant_read_harvest(handle: u64, colony: u32, mut out: [f32]) -> u32
ant_read_caterpillars(handle: u64, mut out: [f32]) -> u32
ant_hash(handle: u64) -> u64
ant_read_rain(handle: u64, mut out: [f32]) -> u32
ant_read_nest_water(handle: u64, colony: u32, mut out: [u8]) -> u32
ant_read_rain_counts(handle: u64, mut out: [u32]) -> u32
ant_nest_reach(handle: u64, colony: u32) -> f32
```

- `ant_new`: 0 means it failed. Default world is 1024 × 640 with 1 or 2 colonies.
- `ant_step`: returns the total tick count. 30 ticks are one simulated second.
- `ant_set_founder`: gives one colony's queen these 72 genes as all three of her sets, and makes the colony's starting ants her daughters. It works only before the first step. It returns false and changes nothing if the count is not 72 or a value is not finite. Values are clamped to each gene's range.
- Unknown brain kinds make `ant_new` return 0. The first ants are generation 0. `ant_set` with key 8 returns false if both colonies together would pass `max_ants`.
- Width and height must divide by 4, and `max_ants` is 1 to 20,000 and at least the number of colonies. Otherwise `ant_new` returns 0.
- `ant_read_ants` and `ant_read_things` return how many whole records they wrote, and stop when the slice is full. A world holds at most 834 things: 256 walls, 256 food heaps, 64 dropped loads, 256 parts of dead caterpillars and one nest per colony. With key 45 there are up to 8 nests and at most 250 food heaps. Each kind has its own limit, so a full kind never stops another.
- `ant_read_stats` and `ant_read_genes` return 1 for a full record, else 0.
- `ant_read_queen` writes one colony's queen: set A, set B, then her mate's set M, 72 genes each, 216 floats. It returns 1 for a full record. The slice must hold at least 216 floats; a longer one gets the 216 and nothing past them. It returns 0 and writes nothing if the handle or colony is wrong, or the slice is shorter. `ant_read_field` returns the number of cells, or 0 if the slice is too short.
- Every read returns 0 for a bad handle and never writes past the slice.

- `ant_read_kinds`: the kinds of the heaps (`what` 0), in the order of `ant_read_things`, or of the carried loads (`what` 1), in the order of `ant_read_ants`. A byte reads 1 for kind 0, 2 for kind 1 and 0 for none, and all read 0 with key 38 off.
- `ant_read_caterpillars`: 8 floats a caterpillar part (The caterpillar, below). It writes nothing for a world without caterpillars.
- `ant_read_harvest`: one colony's 9 floats: stored food of kind 0 and of kind 1, loads picked up that were good and that harm, meals that were good and that harmed, living ants that a harmful meal has hurt, key 38, and a 0 that is not used. It returns 0 if the colony is not there or the slice is under 9.

**Ant record, 8 floats:** x, y, heading in radians, state, colony, age 0 to 1, energy 0 to 1, id. States: 0 searching, 1 carrying, 2 inside the nest.

**Thing record, 5 floats:** kind, x, y, size, colony. Kinds: 1 food, 2 wall, 3 nest. Colony is -1 for none, -2 for food dropped by a dead ant, and -3 for a part of a dead caterpillar.

**Sizes:** positions and radii are in world units. For walls and nests, size is the radius. For food, size is the amount left, and its radius is `2 * sqrt(amount)`, kept between 4 and 40. A heap holds at most 65,536, so taking one load is always exact in a 32-bit float; larger amounts are cut to that. A heap that falls below 1 disappears.

**Ant ids** start at 1, are never reused, and stay below 2^24. If they run out, queens stop laying and brood that is ready dies. `ant_read_genes` returns 0 for an ant that has died.

**Field:** one byte per 4 × 4 cell, row by row, so 256 × 160 by default. Channel 0 is food scent, 1 is home scent.

**Stats, 20 floats:** 0 tick, 1 ants alive, 2 eggs, 3 larvae, 4 pupae, 5 food stored, 6 total births, 7 total deaths, 8 mean generation, 9 highest generation, 10 total food delivered, 11 to 18 mean of genes 0 to 7, 19 ants carrying.

**Extra stats:** if the slice holds 23 floats or more, three more follow: 20 deaths of old age (an ant that reaches its life span, even if it is also out of energy), 21 and 22 the sum of adults at the end of every tick so far, as `s[21] × 16,777,216 + s[22]`. A shorter slice gets the 20 floats and nothing past them.

**Spiders killed:** if the slice holds 24 floats or more, stat 23 is the number of spiders the ants have killed in the world, the same for each colony.

**Inputs from the visitor (`kind`):** 1 add food (value is amount), 2 add wall (value is radius), 3 erase walls and food (radius), 4 remove ants (radius), 5 wipe scent (radius). 7 add food of kind 0 and 8 add food of kind 1 (value is amount, only with key 38 on). 11 releases a caterpillar (The caterpillar, below). 12 starts a shower at this place (value is any number above 0; Rain, below). Food below 1 is refused. A wall is refused while there are 256 walls, and food while there are 256 heaps.

**Walls:** an ant's path never enters or crosses a wall, whatever order ants or walls were added in, also between two walls and at the edge of the world. A wall that would overlap a nest or a caterpillar body is refused. A new wall pushes ants under it to the nearest free place. If there is none, the wall is refused.

**Turning:** an edge or a wall never makes an ant's heading jump. In one tick the ant turns by at most its turn rate (gene 3: 0.05 to 0.29 radians) plus its wander (gene 4: 0.04 to 0.24). The same limit holds in open ground, at the edge of the map, at a wall and in a corner.

- **At the edge.** An ant stays at least 2 units inside the map. It slides along the edge and turns at its full rate, until the point 10 units ahead is at least 5 units inside the map.
- **At a wall.** An ant that would hit a wall takes a shorter step the same way, a fifth or a twenty-fifth of the full one, and follows the wall. If both would hit a wall too, it stays where it is and turns at its full rate until it can step.
- **Which side.** The ant turns to the side it already leans to. If it meets the edge or wall head-on, it keeps the side it turned to a moment ago, or, if there is none, a seeded draw decides. It holds that side until the way is free, so a corner does not turn it to and fro.
- **How long it takes.** An ant that turns 0.16 radians a tick needs about 20 ticks for half a circle, and the slowest ant about 63. It is "about" because the ant's wander goes on.
- **At food and in the nest there is no such limit.** An ant that picks up or drops a load still turns round in one tick. This is a simplification. We tried a slow turn there: a fed colony ended about 29% smaller, and the scenario `growth` failed ([`scenarios/README.md`](../scenarios/README.md), `turn-at-edges`).

The JavaScript stand-in does not follow this rule: its ants still turn in one tick.

**Settings (`key`):**

| Key | Meaning | Range |
|---|---|---|
| 1 | Scent fading, whole world | 0 to 1 |
| 2 | New food appearing, whole world | 0 to 1 |
| 3 | Mutation rate, whole world | 0 to 1 |
| 4 | Temperature, whole world: cold slows ants and brood, not laying | 0 to 1 |
| 5 | Share of ants outside the nest, per colony | 0 to 1 |
| 6 | Scent strength, per colony | 0 to 2 |
| 7 | Share of food fed to brood, per colony | 0 to 1 |
| 8 | Adults at the start, per colony, default 100. Only before the first step | 1 to 10,000 |
| 9 | Who breeds, whole world: only 2 (one queen) is accepted, before the first step, as a no-op; every other value and any call after the first step is refused and changes nothing | 2 |
| 21 | Digging, whole world, only before the first step, default 0: 1 on; 2 and 3 are test controls (every ant always wants to dig; no ant senses another) | 0, 1, 2, 3 |
| 22 | Hold the crew for tests, whole world, only before the first step, default 0: nobody ages, eats, lays or hatches, and so nobody dies of these. A visitor can still remove ants, and a spider can still kill them | 0, 1 |
| 31 | Ants enter and leave the nest on foot (On foot, below), whole world, only before the first step, default 0; refused while key 21 is 0, and setting key 21 again puts it back to 0 | 0, 1 |
| 32 | Food takes places in the nest (Places for food, below), whole world, only before the first step, default 0; refused while key 31 is 0. Every accepted call of key 31 or 32 starts the nest afresh, so setting key 21 or 31 again puts key 32 back to 0 | 0, 1 |
| 25 | Meal price, whole world, only before the first step, default 0.25 (Meal price, below) | 0.25 to 1 |
| 34 | How far a spider senses ants, in units, whole world, at any time, default 70 (The spider, below) | 10 to 300 |
| 35 | Seconds until the first spider comes by itself, whole world, at any time, default 0: never (The spider, below) | 0 to 3600, whole |
| 36 | Seconds between later spiders that come by themselves, whole world, at any time, default 0: no more after the first | 0 to 3600, whole |
| 37 | Hungry ants slow down and a short store shrinks every meal, whole world, only before the first step, default 0 (Hunger, below) | 0, 1 |
| 38 | Two harvests, whole world, at any time, default 0: one food. At 1 food of kind 0 harms, at 2 kind 1 harms, at 3 neither does (Two harvests, below) | 0, 1, 2, 3 |
| 39 | Reserved. No engine takes it | none |
| 40 | War between the two colonies, whole world, at any time, default 0: peace (War, below) | 0, 1 |
| 49 | Seconds between caterpillars that come by themselves, whole world, at any time, default 0: never (The caterpillar, below) | 0 to 3600, whole |
| 50 | Food falls in the nest and ants walk to it (Falling food, below), whole world, only before the first step, default 0; refused while key 32 is 0. Every accepted call of key 31, 32 or 50 starts the nest afresh, so setting key 21, 31 or 32 again puts key 50 back to 0 | 0, 1 |
| 51 | Whole seconds between two showers that come by themselves, whole world, at any time (Rain, below). 0 is never, the default | 0 to 3600 |
| 45 | New colonies (Founding, below), whole world, at any time, default 0: off; 2: a nest splits and a queen leaves with workers | 0, 2 |

Key 8 and `ant_set_founder` give the same world in either order, and each changes only its own colony. `ant_hash` also covers the start settings: size, capacity, colonies, brain kinds and founder genes.

## Digging (keys 21 and 22)

The nest is a layer of its own. It has its own random numbers and never changes energy, food, laying or foraging, so every ant on the field stands where it stands with digging off. Key 31 is the exception: see "On foot" below. The rules are simplified and their numbers are ours, not measured on ants. The page turns on keys 21, 31 and 32 together for every new colony in Living Colony, so there the colony on the field changes with its nest; "Restart without digging" starts one with none of them. A recording or file replays with the keys it names and no others, and the Arena and the stand-in keep all three off.

**Slab:** one per colony, 192 cells wide and 128 high. Rows 0 to 43 are air and rows 44 to 127 are soil. A new nest has a starter shaft under column 96, 3 cells wide and 5 deep: the entrance.

**Who is in it:** an ant whose state is *nest* comes into a random cell of the entrance with an empty memory. An ant that goes out to forage, or dies, leaves the slab at once. A grain in its jaws then counts as carried away. At most 2,000 ants of one colony are in the slab, and a cell counts at most 255; the others wait outside it. Food, brood and the queen are only counted (under key 32 food also lies in cells, see "Places for food").

**One move:** at the end of every tick, half of the ants in the slab move, chosen by ant id.

- **Crowding.** An ant keeps a slow average, over about 512 moves, of the other ants in its cell and the 8 around it, at most 8. Above 3.8 it wants to dig.
- **Fresh faces.** A bite has the chance `1 + 1000 * f * f / (f * f + 25)` in 1024, where `f` is the cells around it that were dug in the last 3,000 moves.
- **Down first.** Sideways that chance is 300/1024 of itself, and upward 30/1024.
- **Keep the walls.** A bite has one single opening around it, and no open cell within 5 cells ahead, and ahead to either side.
- **Room.** An ant without a grain does not walk into a cell with 2 ants. One with a grain squeezes past.
- **Grains.** An ant with a grain follows each cell's count of steps to the entrance, climbs out, walks away from the entrance and drops the grain on the heap, then walks back. It waits on the heap while the entrance cell it walks to holds 2 ants. Loose soil rolls until no column of the heap differs by more than 1 from the column two away, which is a slope of 1 in 2. A grain that rolls off the slab is carried away.

Cells dug are always the grains in the heaps, carried away and in jaws together.

**On foot (key 31).** Without it an ant is in the nest when its state is nest, and it jumps in and out. With it an ant is **inside** only while it is in the slab, on the heap too.

- **Arrives.** Within the nest's circle, a carrying ant wants in. So does a searching ant with energy under 0.7, or while too many ants are outside (key 5); its state becomes nest. Food does not count on arrival, and nobody eats from the field.
- **Enters or waits.** At the end of each tick it draws one of the three top cells (row 44, columns 95 to 97). With under 2 ants there and under 2,000 ants of its colony inside, it steps in, facing down, with an empty memory. Else it stands still on the field and draws again next tick.
- **Walks in with a load.** It walks like an ant without a task, but also into a full cell, and it never digs. In the first cell 4 or more steps from the entrance it unloads (key 32 changes where, below): store and food delivered go up by 1. Its state is then nest if too many are outside, else searching.
- **Walks out.** A searching ant inside follows the steps to the entrance, as an ant with a grain does. From row 44 its next move puts it on the field at the nest, with a random heading and freshness 1.
- **Is sent out** only when it is inside, without a grain and not on the heap. Only ants inside with state nest dig.
- **On the field** an ant inside or waiting is handled as a nest ant: no scent, no pick-up.
- **Energy.** The inside rate and eating need an ant inside. A waiting ant pays the outside rate. Every ant ages.
- **Load of an ant that dies or is removed.** Inside, it goes into the store and counts as delivered (not under key 32, below). Outside, it is dropped.
- **Unchanged.** Newborn ants and the first crew appear in the shaft, also in a full cell. Laying needs an adult alive, wherever it is. Key 5 counts by state, so an ant walking in with a load or out counts as outside.
- **Reads.** `ant_read_ants` gives state 2 for every ant inside. `ant_read_nest_ants` adds flag 4, has food. All new random draws come from the nest's own numbers, and `ant_hash` also covers the key.

**Places for food (key 32).** Without it the store is a number. With it every load of the store also lies in a cell.

- **Cells.** A cell holds 0 to 8 loads. Ants walk over food as over an empty cell.
- **At the start** the nest also has a first room, rows 49 to 53, columns 89 to 103: 75 open cells under the shaft. The step count of a cell there is `4 + max(row - 48, |column - 96| - 1)`. The 200 loads of the store lie in columns 89 to 93, 8 in each cell. The room does not count as dug and gives no grains.
- **An ant with a load** walks as under key 31. It unloads in the first cell 5 or more steps from the entrance that holds under 8 loads: the cell gets 1 more, and the store and food delivered go up by 1. Without such a cell it walks on, for as long as it lives.
- **Eating** is unchanged (not under key 50, below): any ant inside and any larva eats from the store, wherever it is. Then, before the ants get in and move, each colony takes loads away while it has more than the store rounded up. Each time it draws one of its cells with food, all with the same chance, from the nest's own numbers.
- **Load of an ant that dies or is removed inside.** It is dropped on the field at the nest, as for an ant outside. It is not stored and does not count as delivered.
- **Unchanged.** The queen, eggs, brood, newborn ants, laying and digging. A dug cell starts empty.
- **On the page.** The nest view draws the loads of each cell as seeds, a seed in the jaws of an ant with a load, and the store as a number. It says "No room for food. The ants must dig." when, over the last 300 ticks, an ant with a load searched more than 100 ticks on average (ants with a load inside, over loads delivered a tick), or nothing was delivered while ants carried inside, and at least half of the places are taken. A place is 1 load in an open cell beyond the starter shaft. The second condition is there because a long search alone also happens in a crowded nest with places to spare. The numbers are ours.
- **Read.** `ant_read_nest_food(handle, colony, out)` writes 24,576 bytes, the loads of each cell in the order of `ant_read_nest`, and returns that count. It returns 0 and writes nothing if key 32 is 0, or the handle or colony is wrong, or the slice is shorter.
- **Hash.** It adds 32 after the 31, then the loads of every cell.

**Falling food (key 50).** Without it a load stays in the cell where it was put, and an ant inside eats wherever it stands. The rule is ours and simplified. It lives in `core/falls.blood`. At 1:

- **Falls.** At the end of every tick, from the bottom row up, the loads of a cell go to the open cell below it, else to one diagonally below, as far as those have room. So a load falls one cell a tick, and at most 8 loads lie in a cell as before. It rests on soil or on full cells. When ants dig the floor away it falls again.
- **The first food.** The 200 loads lie at the bottom of the first room: row 53 full, and 10 cells of row 52. The food of a new nest (key 45) is put there from the bottom row up too. A part of a load takes a place.
- **An ant with a load** steps to a cell next to it with a larger step count to the entrance, each such cell with the same chance. Where there is none, 5 or more steps from the entrance, it puts the load down. If that cell holds 8 loads, the ant turns: it walks on like an ant without a task and uses the first cell with room. It senses only the cells next to it, so it finds the end of a way, not always the farthest one.
- **A hungry ant** is one inside that would eat if it stood at food: energy under 0.7 and under the colony's share, and food in the store. Unless it has a load or a grain, each of its moves goes to a cell with fewer steps to the nearest food. These step counts are made like those to the entrance. They are renewed at most every 8 ticks, and only when food or cells changed.
- **Eating.** An ant inside eats only if its own cell or one of the 8 around it holds food. The meal and its price are unchanged. If the store then has a load less, that load leaves a cell in the ant's reach: its own first, then the lowest.
- **Nobody blocks the shaft.** An ant with a load and a hungry ant squeeze past others, as an ant with a grain does.
- **Waiting outside.** An ant that finds no room in the top cells still waits on the field, pays the outside rate and cannot eat, as under key 31.
- **Unchanged.** The queen and the brood have no place in the nest. They eat from the store, and the load that is then too many leaves a drawn cell, as under key 32. So does food that healing ants, a new queen and raiders take. Loads have no kind of their own under key 38: which kind a meal is, the store decides.
- **Hash.** With key 50 at 0 nothing here runs and the hash is that of an engine without it. At 1 it adds 50, the loads of each nest, whether loads may still fall and whether the step counts are old, and the step counts.

**Reads:** `ant_read_nest` writes 24,576 bytes, 128 rows of 192 from the top: 0 soil, 1 open, 2 air, 3 loose soil. It returns that count. It returns 0 and writes nothing if the handle or colony is wrong, key 21 is 0, or the slice is shorter. `ant_read_nest_ants` writes 5 floats per ant in the slab: id, column, row, direction (0 is up, then clockwise in eighths), flags (1 has a grain, 2 on the heap, 4 has food, under key 31 only). It returns how many whole records it wrote.

**Hash:** with keys 21 and 22 at 0, `ant_hash` adds nothing and no nest memory is reserved. Otherwise it also covers the two keys and, with digging on, the whole nest.

**If digging misbehaves:** key 21 is 0 unless a caller sets it, and the engine itself never sets it. So first check that the caller set key 21 before the first step. It cannot be switched off in a running world. Start the world again without key 21 to compare: with key 31 at 0 the field must be the same. Key 31 changes the field by design, so to compare the field under it, start with keys 21, 31 and 32 all at 0. `ant_read_nest` and `ant_read_nest_ants` show the cells and the ants. The totals of cells dug, grains carried away and ants in the slab have no read of their own; the unit tests in `core/dig_tests.blood` check them. An ant that waits outside a crowded nest is normal and harms nothing: it still eats, ages and forages by the same rules. To take digging out, find its commit with `git log --oneline -3 -- core/dig.blood`, then run `git revert <that SHA>` on a new branch and open a pull request.

**Helper ranges:** `rng_u01` maps any 32-bit unsigned word to a float from 0 up to, not including, 1 (`0 <= v < 1`). `wrap_tau` maps any finite angle in radians to a float from 0 to 2π inclusive (`0 <= v <= 2π`; a tiny negative angle plus 2π rounds to 2π in 32-bit float).

**A broken range is a fault.** The engine stops in the middle of a tick and `ant_step` throws, so the memory of that world is half changed and nothing more may be read from it. The page stops drawing and asks for a reload. The browser console shows `RuntimeError: unreachable` with the calls that led to it, but not the helper's name; `./dev test` prints that, as `ensures_violation`. An angle that is not finite would also stop `wrap_tau`, but no caller can produce one: genes and settings that are not finite are refused, and headings and turns are bounded.

**One queen (key 9 = 2)**, the only rule. Each colony has one queen with two gene sets, A and B, and her mate's set, M, which she keeps for life. The queen is not an ant on the field.

- Egg cell: each gene from A or B, with the small changes key 3 controls. Worker: the average of the egg cell and M, gene by gene. Workers never breed, so A, B and M never change.
- Start: A, B and M are three separate founder draws, or all three are the genes given by `ant_set_founder`. The first ants are her daughters.
- Every ant and egg is generation 0, because all are sisters.
- A new world has its queens before its first ants. Workers never breed; key 9 accepts only 2, before the first step, as a no-op.
- Nothing evolves inside one colony: the daughters differ from each other, but they do not change over generations.
- Before the first step, keys 3, 8 and 9 and `ant_set_founder` for one colony give the same world in any order. Key 8 for two colonies does not: ant ids are given in call order, so colony 0 then 1 and the reverse give different hashes.
- The queen and the first daughters are drawn from the world's random state at tick 0, without moving it. `ant_hash` covers that state and A, B and M.

## One tick, in this order

Before step 1 the spiders move, then rivals bite, then each living caterpillar steps or eats (The caterpillar, below). After step 5 every living caterpillar is a tick older, and one that is 3,600 ticks old dies.

1. Each ant senses the scent field as the last tick left it, then decides and moves.
2. Pick-up and delivery, after every ant has moved. If more ants reach a heap than it has loads, a seeded draw decides who gets one, so neither colony has an edge. The draw must not depend on the order in which ants were added. A load is a whole unit: a heap with less than 1 gives nothing. The ant turns around, its scent freshness goes back to 1, and it lays its new scent in this same tick. Under key 31 a carrier at its nest does not deliver here: it waits to get in.
3. Searching ants lay **home scent**. Carrying ants lay **food scent**. Each goes only into its own colony's field. The amount is output 2 × gene 5 × key 6 × freshness. Freshness is 1 at the nest or food and fades as the ant walks away, so scent is strongest near its source.
4. The old field fades and spreads. Then this tick's scent is added, so new scent is never faded in the tick it is laid.
5. Eating, ageing, death, laying, hatching, in that order. A pupa that hatches does not count as a living adult for laying until the next tick. If both queens want the last free place, a seeded draw decides. With key 21 on, the nest comes after this: ants get in, then half of those inside move, and under key 31 loads are put down and ants walk out.

Fading keeps `1 - 0.02 × key 1` of the scent each tick. The default for key 1 is 0.04, a half-life of about 29 s.

## Starting world and life cycle

These are prototype numbers, not biology. Research will replace them. The engine worker may tune them so a default colony lives, and must list what changed.

| What | Value |
|---|---|
| Food at the start | Two heaps of 200, 150 to 250 units from each nest, no wall between |
| Store at the start | 200 per colony |
| One load | 1 food |
| Adult | Full energy lasts 60 s outside the nest and 120 s inside it. Refills in the nest for 0.25 food, or what key 25 says (under key 31, only inside; with key 37 only up to the colony's share). With key 37 a hungry ant walks and digs more slowly. Dies at 0 energy, or of age at 90 to 150 s |
| Queen | Lays `store / 100` eggs per second while the store holds 10 or more, there is room, and an adult is alive. There is no other limit, so the colony grows and shrinks with the food it brings home. Keys 4 and 7 never change laying: they change how fast brood is fed and develops. At exactly 10 the first egg comes after 10 seconds |
| Egg, larva, pupa | 10 s, 18 s, 12 s. A larva needs 1 food in total, and the store pays exactly that much. Once fed, it keeps developing without more food. A larva that is not yet fed and gets no food for 60 s dies. With key 37 a larva eats and grows at the colony's share of this speed |

**Dropped loads:** an ant that dies while carrying (under key 31 without key 32, outside the nest), from any cause including the remove-ants tool, drops its 1 food exactly where it died. It joins the heap that covers that point, or becomes a new heap of 1 that reads with colony -2. Ants pick it up like any food. Such heaps do not count against the limit of 256 heaps or the 16 at which new food stops appearing, and nothing else takes their place. At most 64 exist at a time.

**New food:** key 2 adds a heap while there are fewer than 16. It tries six places. If none is free and the world has walls in the way, it tries again on the next tick.

**Food count:** heaps (dead caterpillar parts among them), carried loads, stores and the food inside living caterpillars make up all the food. Food leaves the world only by being eaten by ants, erased (a heap, or a living caterpillar with what it ate), lost with a dead ant when its load cannot be dropped (64 dropped loads already), or as the last part of a heap below 1. Nothing else creates or destroys it.

**Colony extinction:** a colony has died out when it has no adults and no brood.

## Life cycle in the prototype

Egg, larva, pupa, adult, death by age or hunger. Times are shortened: at the starting temperature and normal speed, an egg is an adult after 40 seconds, if the larva is fed without a break.

**What the page must say:** one queen lays every egg, and workers never breed. Her daughters do not change over generations, so nothing evolves inside one colony. Real colonies evolve through new queens and males. New queens are built only with founding (key 45, below), and nothing has shown that colonies evolve with it. Ants inherit genes, not memories.

A claim that anything evolved needs a control. This prototype makes no such claim.

## Strategist (JavaScript)

`web/strategist/index.js`:

```js
export const info   // { name, model, version, license, source, downloadBytes, runtime, revision }
export async function createStrategist({ onStatus })
// returns { load(), decide(stats, history), dispose() }
// decide resolves to [{ tool, value, reason }], with at most 3 entries
```

`stats` is a copied `Float32Array` of the 20 values for colony 0. `history` is up to 12 entries of `{ tick, stats }`, oldest first, also copies. The page drops an answer that comes back after the world was restarted, and logs the tick at which it applied each action.

Tools: `set_foragers` (key 5), `set_scent` (key 6), `set_brood_feed` (key 7). The page checks every value, applies it to colony 0 only, and ignores anything else. It calls at most once every 5 seconds and never waits for the answer. Scripted is a demonstration that follows fixed rules; it does not play better than fixed settings. With it off, nothing else changes.

## Body price (key 23)

Key 23, whole world, 0 or 1, default 0, only before the first step. At 0 nothing differs from an engine without it, and the hash does not cover it. At 1:

- One ant costs `1 + 2 × speed² + 0.5 × sense² + 0.5 × scent²` food: speed is gene 0, sense is gene 1, and scent is gene 5 × gene 7 × key 6 / 0.975, with gene 7 counted as 1 for a network brain. The default body costs 2.0.
- A larva eats its own price, from its own genes, instead of 1 food, over the same time.
- Each colony starts with 200 / price ants, rounded, at least 1 and at most its share of `max_ants`, priced on the queen's average daughter. The default genes give 100.
- Key 8 is refused, and key 6 is refused after the first step. Setting key 23 or 6, or the founder genes, makes the starting ants again, so remove ants only after these.

## Nurses (key 24)

Key 24, whole world, 0 or 1, default 0, only before the first step. At 0 nothing differs from an engine without it, and the hash does not cover it. At 1:

- Each tick a colony can care for `0.4 × resting ants` larvae, rounded down. Resting ants are those with the state nest; with key 31, only those of them that are inside.
- Larvae that have eaten all they need (1 food, or with key 23 their price) need no care. Of the others, the most grown are cared for first, growth counted in whole ticks, and among equals the earlier place in the brood list.
- A larva with care eats and grows at full speed; key 7 is ignored. One without care neither eats nor grows, and after 60 s of that without a break it dies, as a larva without food does.
- Stat 24 (`ant_read_stats` with room for 25) is the number of the colony's larvae that found no nurse in the last tick.

## Meal price (key 25)

Key 25, whole world, only before the first step: the food for a full refill of an adult, 0.25 (default) to 1. A value outside that range is refused.

- An adult in the nest with energy under 0.7 eats as before, but the food it takes from the store is the missing energy times key 25.
- With less than that in the store, it takes all of it and gains that food divided by key 25.
- At 0.25 nothing differs from an engine without the key, and the hash does not cover it. At any other value `ant_hash` also covers the key and the value.

## Hunger (key 37)

Key 37, whole world, 0 or 1, default 0, only before the first step. At 0 nothing differs from an engine without it, and the hash does not cover it. The rule is ours and simplified. At 1:

- Each tick, before anyone eats, each colony has a share: its store divided by `adults × key 25`, at most 1. A colony without adults has share 1.
- An adult in the nest eats if its energy is under 0.7 and under the share, and a meal fills it only up to the share. A short store gives what it has, as under key 25.
- A larva eats and grows at the share times its speed.
- The work speed of an adult is 1 at energy 0.7 or more and falls in a straight line to 0.1 at energy 0. It scales each step on the field. In the nest it is the chance that the ant makes its move, which covers walking and digging. Turning, scent and life span do not change.
- The energy an ant needs to leave the nest is `0.9 × share`, at least 0.15, at most 0.75, and never above the share. At share 1 it is 0.75.
- A searcher goes home under 0.35, or 0.7 with key 31, times the leaving limit divided by 0.75.
- `ant_hash` also covers the key and the shares of the first two slots, and with key 45 on those of the other six.
- Stat 25 (`ant_read_stats` with room for 26) is the colony's share in the last tick: 1 with key 37 off.

## Two harvests (key 38)

The rule is ours and simplified. Numbers and limits: [two-harvests.md](research/two-harvests.md).

- **Kinds.** Every food heap, carried load and stored meal is of kind 0 or 1. At key 38 = 1 kind 0 harms, at 2 kind 1 harms, at 3 neither does. The key takes 0 to 3 at any time. A change between 1 and 2 swaps the harmful food.
- **Heaps.** The engine's own first heaps come in pairs, one near each nest, and the pairs take turns. New food (key 2) and tool 1 take turns too. Tools 7 and 8 name the kind. A dropped load keeps its kind and joins only a heap of that kind.
- **Stores.** Half of each starting store is kind 1. A store counts both kinds. A grown ant's meal is of one kind, drawn with the two kinds' shares of the store, so an ant can't pick inside the nest. A kind with too little for the meal gives way to the other if that one has more. Brood takes both kinds by their shares and is not harmed.
- **A harmful meal** fills 6 tenths of what a good meal fills and takes 300 ticks (10 s) of the ant's life.
- **Old age.** With the key on, a death at the end of the life span counts as old age (stats 20) only if the ant lived 9 tenths of its own span.
- **Books.** Heaps, loads and stores balance with added less eaten and lost, for each kind on its own. With key 38 at 0 from the start, the hash is that of an engine without it.
- **Switched on in a running world.** Half of each store becomes kind 1. Heaps and carried loads keep their kinds. The books of kind 1 start from what is there.
- **Switched off in a running world.** The books go to zero. Ants keep the life they lost, and the meal and load counts stay.
- **Hash after a change.** Once key 38 is set after the first step, `ant_hash` covers the harvest, also at 0.
- **With hunger (key 37).** No rule of its own: the colony's share sets how full a meal is, and the meal is of one kind as above.
- **With new nests (key 45).** Each nest's store has its own share of the two kinds. Food that moves between nests takes the store's shares with it: what a party carries out or brings back. A party on the move eats from the food it carries by the same meal rule. The food a queen costs is taken from both kinds by their shares. The store of a nest that ends lies on the ground as one heap of each kind.

## War (key 40)

Part of steps 3 and 5 of [defence.md](defence.md). It lives in `core/war.blood`. In a world that started with one colony key 40 does nothing.

- **Meeting.** An ant outside the nest senses a rival outside within 16 units. Courage is that of the spider, with the rivals in its 48 × 48 patch taken off its own colony's ants there (at most 20 either way). With courage of 0.7 or more it goes for the rival at up to 1.3 × its full step. With less it runs, and is frightened for 5 s. A spider comes first.
- **Biting.** Within 4 units, with no wall between, it bites its nearest rival (of two equally near, the lower id) with a chance of 1 in 120 a tick: one bite in 4 s. At most 3 bites count on one ant. All bites of a tick are added up and then applied together. The draws come from the second random stream.
- **Injury.** One bite injures. A second bite, or two in one tick, kills; a dead ant drops its load. An injured ant drops its load, neither fights nor carries, walks home at 0.6 of its full step and heals there in 20 s for 0.25 food. An empty store heals nobody.
- **Out of reach.** Ants resting in the nest and the queen are never attacked.
- **Raids.** A searching ant inside the rival's nest, with no heap in sight, takes 1 food from that store and turns round. A store of under 31 gives nothing, so a raid never takes it below 30.
- `ant_read_moods` adds 8 for an injured ant. Stat 26 (`ant_read_stats` with room for 27) is the colony's ants that rivals have killed.
- **In a running world.** Key 40 switches war on or off at any time. Off, the fights stop at once. Wounds and frights run out as at peace. The counts of the dead stay.
- `ant_hash` covers war with key 40 at 1, or once it is set after the first step. It covers the key, the random stream, both counts, and each ant's healing ticks, fright and mood. With key 45 at 2 it covers all 8 counts and each slot's side.

## The beetle

Step 3 of [defence.md](defence.md). It lives in `core/beetle.blood` and shares the spider's slots, courage, holding and hash.

- Visitor input `kind` 10 releases a beetle at x, y. Spiders and beetles together are at most 8; kind 9 is refused.
- In `ant_read_creatures` its kind is 2, health is of 200, and the last float is the brood it has eaten.
- It walks 0.9 units a tick to the nearest nest with 100 or more adults, less 12% for every ant holding it, at least 15%. With no such nest it wanders. It does not walk into walls.
- At the nest it eats one egg, larva or pupa a second, unless 8 or more hold it.
- Ants with courage of 0.8 or more hold it, at most 16, and each takes 1 health a second. Ants resting in the nest that sense it (24 units) go for it too, but not through a wall: one with a wall in the way stays where it is. With key 13 at 0 no ant goes for it.
- Once a second it strikes one of the ants that would bite it, with a 90% chance, and injures it (War, above).
- It leaves after 40 brood, after 60 s, or under 30% health with under 8 holders. It leaves no body as food.
- `ant_hash` covers it, and the injuries, once a beetle has been released.

## War and the beetle with new nests (key 45) and hunger (key 37)

- **Sides.** Every colony is on the side of the starting colony it comes from. A daughter takes her mother's side, with war on or off. So mother, daughters, granddaughters and sisters never fight or raid each other. None of them is foreign to another's gene 67. Rivals are the ants of the other side, in any of the 8 slots. In courage, "own colony" means the whole side.
- **Settings.** Keys 40 and 13 are for the whole world, so a new colony has them as its mother does.
- **A party on the move** does not bite or run, as with a spider. It can be bitten. An injured ant stays with its party and can heal once it is in a nest.
- **Raids** reach any nest of the other side. A queen still walking has no nest.
- **The beetle** goes for the nearest nest with 100 or more adults, a daughter's too. It does not go for a walking queen's party.
- **A hungry fighter** (key 37) is slower, when it charges and when it runs, as in all its walking. Courage and bites do not change.

## War and the beetle with two harvests (key 38)

- **Fighting.** The kind of food an ant carries, or has eaten, changes nothing in its courage, its bites or what the beetle does.
- **Loads.** A load dropped by a bitten ant keeps its kind. A load that goes into the store counts as its own kind.
- **Raids.** The raider can't pick: the food it takes is of one kind, drawn with the two kinds' shares of the store, or of the other kind if that one has less than 1. A raid is not counted as a pick-up.
- **Healing** takes both kinds from the store by their shares, as brood does, and harms nobody.


## Founding (key 45)

The design is [`founding.md`](founding.md). This is what is built: founding with workers. The page draws the family tree from `ant_read_family`. Lone queens, flights and the odour gap are not built. Fights between nests are War, above. With key 45 at 0, the default, nothing here runs and `ant_hash` is that of an engine without the key. The Arena keeps it at 0. The numbers are choices, not biology.

- **Slots.** The world has 8 colony slots. `ant_new` still starts 1 or 2 colonies. A new colony takes the lowest free slot and the next colony number. A number is never used again, and after number 256 no nest splits. Keys 5, 6 and 7 of a new colony start as its mother's. Key 8 and `ant_set_founder` work only for the colonies of `ant_new`.
- **Raising a queen.** A colony with 300 adults and 150 stored food, at least 4 minutes after it dug in (or the start), pays 10 food and raises a queen for 40 s. It needs a free slot. The next round is at least 3 minutes after she leaves.
- **Leaving.** A fifth of the adults, at least 40, follow her with 1 food each: those in the nest first, then those within 150 units, then others. Ants with a load stay. They are at most the store, and at most half the colony; with fewer than 40 she waits. The mother's store falls by the number that left, and that food is the new colony's store. It gets their count as its births.
- **Ant state 3:** on the move. It follows the queen's path, lays no scent, does not fight or flee a spider, and eats from the food the party carries. With key 37 on, a party is under the same hunger rule as any colony: its share comes from the food it carries, and a hungry ant in it walks more slowly. A new colony lays no egg until it has dug in.
- **Her queen's genes.** Her A is an egg cell of the mother queen and her B is the mother's M. Her M is an egg cell of the queen of another colony, drawn by number of adults, or a founder draw if there is none.
- **The walk.** She moves at 0.8 units a tick times the temperature rate. She roams until she digs. Every 2 s
  she looks, and the rule gets easier with time. Digging in removes every wall that would overlap the new nest.
  Ticks count from the start of the walk, 30 a second.
  - Below 900: a good place has no nest within 200, no wall or edge within 40, no spider within 100, and no scent
    above 0.05 at her place. A good place with food within 150, or the third good place, is where she digs.
  - From 900: she digs at the first place with no nest within 200, no wall or edge within 40 and no spider
    within 100. Scent does not count.
  - From 1350: the same, with no nest within 100.
  - At 1800: she digs where she stands.
- **Digging in.** The nest thing appears. With key 21 on, it starts with the starter shaft, and with key 32 the food lies in the room. Ants within reach of the nest become nest ants and follow key 5 as any ant does. An ant that has not arrived 10 s later searches from where it is.
- **Queen's life.** 10 to 15 minutes. Then a colony with 100 adults and 50 food pays 10 food and a daughter takes over: her A is an egg cell, her B the old M, and her M a male as above. A weaker colony lays no more.
- **End of a nest.** A colony with no adult and no brood ends. Its nest thing and scent go, its whole food in store becomes a heap where the nest was, and the slot is free.
- **Scent.** Each slot's two planes take their turn on the ticks where `(tick + slot) mod 4 = 0`: keep⁴ and 0.108 to each neighbour. New scent is added every tick.
- **Gene 67** reacts to the strongest food scent of any nest of the other side. Nests of one family are not foreign.
- **Empty slot.** `ant_read_stats`, `ant_read_queen`, `ant_read_field` and the nest reads return 0 and write nothing.
- **Switched on in a running world.** The world gets its 8 slots. Ants, scent and dug cells stay. The other 6 or 7 slots are empty.
- The colonies of `ant_new` get numbers, a laying queen with a new life, and founding tick 0.
- Their first round still counts from the start. A later world may raise a queen at once.
- **Switched off in a running world.** Every nest stays and lives on. No queen is raised, no nest splits, and no queen dies of age.
- A queen being raised is lost, and so is the food she cost. A walking queen finishes her walk. Empty nests still end.
- **On again.** Queens may be raised again. Every laying queen gets a new life.
- **Draws** for founding come from a stream of their own. With key 45 at 2, `ant_hash` also covers that stream, the slots, the queens, the walk, the path and the family record.

```
ant_read_nests(handle: u64, mut out: [f32]) -> u32
  // 16 floats per used slot: slot, colony number, mother number (0 none), x, y,
  // queen stage (0 none, 1 laying, 2 walking), queen x, queen y, tick she left (0 for the start),
  // ticks left of the queen being raised (0 none), then what the split that started the colony moved:
  // ants, food, mother's adults before and after, mother's food before and after
ant_read_family(handle: u64, mut out: [f32]) -> u32
  // 8 floats per colony ever, oldest first: number, mother, mate's colony (0 stranger or none),
  // founded tick, ended tick (-1 alive), way (0 start, 2 with workers), queens so far, most adults
```

Both return the number of whole records written, and 0 with key 45 off.

## The spider

Step 1 of [defence.md](defence.md), made smaller. It lives in `core/spider.blood`.

- Visitor input `kind` 6 releases a spider at x, y (the value only has to be above 0). At most 8 at once; a ninth is refused, and so is a place inside a wall.
- Key 13, whole world: ants may fight, 0 or 1, default 1, only before the first step. At 0 an ant that senses a spider flees.
- `ant_read_creatures(handle: u64, mut out: [f32]) -> u32`: 8 floats a spider: kind 1, x, y, heading, health 0 to 1, state (0 wandering, 1 hunting, 2 held), holders, ants it has killed. It returns how many whole records it wrote.
- `ant_read_moods(handle: u64, mut out: [u8]) -> u32`: one byte per ant, in the order of `ant_read_ants`: 0 calm, 1 coming, 2 biting, 3 fleeing. It returns how many it wrote. It describes the last tick.
- An ant senses a spider within 24 units. Courage is 0.5, plus or minus up to 0.2 fixed by its id, plus 0.5 × (ants of its own colony outside the nest in its 48 × 48 patch, itself included) / 20 (at most 1), plus 0.3 near home (all within 60 units of the nest, none beyond 180). With courage of 0.9 or more it charges at 1.3 × its full step and holds on within 6 units. It turns there, or away, at its own rate (see Turning), and what it does at a wall or an edge comes first. A charging ant goes forward only as far as it faces the spider: its step is scaled by the cosine of the angle to it, and is 0 when it faces away. Otherwise it runs away, and for 5 s after it last sensed the spider it heads home. Ants resting in the nest take no part and cannot be taken.
- The spider has 50 health, and each of at most 24 holders takes 1 a second. While held it stands and, every 2 s, strikes one of the ants in reach that would bite it (all of them, not only the 24 that hold), with a 90% chance of a kill. Not held, it goes for the nearest ant outside (of two equally near, the lower id) within its sensing range (key 34, default 70 units) at 2.4 units a tick and takes one within 6 units every 2 s; with no ant in range it wanders at 1.0. It does not walk into walls. If it is inside one (a release there, or a wall drawn over it), it only steps away from that wall's centre and into no other wall.
- Each ant has one target, the nearest spider it sensed last: it steers by it and can bite only it.
- A released spider strikes and eats nothing in its first second.
- Visits (keys 35 and 36): with key 35 above 0, one spider comes by itself in the step after key 35 × 30 ticks. Those ticks count from when key 35 was set. With key 36 above 0 too, another follows every key 36 × 30 ticks after that. Set later, key 36 still counts from the time of the first visit. Key 35 at 0 stops the visits, and spiders on the field stay. It enters 2 units inside the edge of the field, at a place drawn from the spiders' stream, and faces the middle. A place inside a wall is drawn again, at most 8 times, then the visit is skipped. A visit is also skipped while 8 spiders are out. From then on it is a spider like any other. `ant_read_creatures` reports it: a spider that no release put there came by itself.
- An ant that fights or flees ignores scent and food: it lays no scent and picks up no load. A load it already carries stays with it.
- An ant senses a spider through a wall, but neither bites or eats through one.
- When several things ask an ant to turn, the spider comes first, then the other colony's scent (gene 67, issue 83), then everything else; a wall or an edge comes before all of them.
- A hunting spider whose direct step would enter a wall takes one step to the left or the right instead, drawn from its stream. There is no path search.
- Killed, it is gone and leaves nothing. It also vanishes after 8 ants, after 90 s, or when under 35% health with under 6 holders.
- With key 31 at 1 the ants the spider leaves alone are exactly those inside the nest (On foot, under Digging): it does not sense, strike or count them, they do not sense, bite or react to it, and an ant of state nest that is still outside is fair game. With key 31 at 0 it leaves alone the ants whose state is nest, as before.
- A spider draws its random numbers from its own stream. `ant_hash` covers the spiders, key 13, and each ant's target, fright and mood once a spider has been released, or while key 13 is 0. Otherwise the hash is that of an engine without spiders: setting key 13 to 0 and back before the first step changes nothing. While key 34, 35 or 36 is not at its default, `ant_hash` also covers the three and the spiders' stream. It also does so once key 35 is set after the first step, and then covers that tick. Otherwise, with all three at default, the hash is that of an engine without them.

## The caterpillar

It lives in `core/caterpillar.blood`. With none ever released and key 49 at 0, nothing here runs and `ant_hash` is
that of an engine without it. The rule is ours. Its numbers are choices, not biology.

**Coming.**

- Visitor input `kind` 11 releases one at x, y (the value only has to be above 0). It has 4 parts. Its tail lies
  straight behind its head. It faces the nearest heap, or else the middle, or the next of 8 directions with room.
- It is refused when 4 are alive, when there is no room for its parts, and when a part would be inside or touching a
  wall or another body, or within 36 units of a nest (24, its radius and 6 more). It is also refused when the dead
  parts on the field leave no room for it to die: 256 parts, less 28 for each living one.
- Key 49, whole seconds from 0 to 3600, at any time: one comes by itself every that many seconds, counted from when
  the key was set. It comes in at an edge, facing inward, with its tail at the edge. A place with no room is drawn
  again, at most 8 times, then the visit is skipped.

**Living.**

- The head walks 0.5 units a tick towards the nearest food heap on the field. Dropped loads count, dead caterpillars
  do not. Of two equally near, the smaller x, then y, then size decides. With no food it wanders. It draws random
  numbers from its own stream.
- It turns by at most 0.08 radians a step. Stopped, it turns 0.2 radians a tick to one side until it can step, then
  walks straight on for 30 ticks.
- Within 1 unit of touching a heap it eats 1 load every 2 ticks.
- It has 4 parts and one more for every 6 loads eaten, at most 28. Parts are circles of radius 6, 8 units apart along
  the path of the head. A new part appears at the tail: until the body has walked that long, it lies on the end.
- It lives 3,600 ticks (2 minutes), moving or not. It does not eat in the tick it dies.

**Dying.**

- It dies where it lies. Its food is split into whole loads over its parts as evenly as possible. A part with no load
  is gone at once.
- With key 38 on, each dead part is of one kind, and the loads of each kind are split over the parts of that kind.
- A dead part is a food thing of colony -3 in `ant_read_things`. Its size is its loads. Its radius stays 6. It does
  not count against the 256 heaps or the 16 at which new food stops. An ant next to it takes a load without entering
  it. An empty part is gone, and the way is open.

**A wall for all that walks.**

- Alive or dead, a body blocks ants, walking queens and their parties, spiders, beetles and other caterpillars. Nothing
  bites through it. An ant senses it as a wall and steers round it. It does not stop scent.
- A living body blocks as a tube of radius 6.25 along the head's path. The part circles lie inside it. So only the
  head ever covers new ground.
- The head never moves onto an ant. Ants in its way are pushed to the nearest free place they can reach in a straight
  line. If one can't be moved, the head waits and turns. It never enters a wall, a body, its own body behind the
  nearest 24 units, a spider, a beetle, a walking queen, or the 36 units round a nest.
- A wall over a body is refused. A spider is not released into one. New food does not appear at one. A new nest is not
  dug where one is in the way: at the end of her time a queen walks on until she is clear of it.
- The erase tool removes dead parts like food, and a living caterpillar whole when it touches any part. Removing ants
  does nothing to it.

**Reads.** `ant_read_caterpillars(handle: u64, mut out: [f32]) -> u32` writes 8 floats a part, head first, one
caterpillar after the other, and returns how many whole records it wrote:

1. The caterpillar's number. It starts at 1 and stays for its life and as a body.
2. The part, 0 for the head.
3. x.
4. y.
5. The radius.
6. The state: 0 alive, 1 dead.
7. The food. Alive, the head holds all it has eaten and the other parts 0. Dead, what is left in that part.
8. The share of its life lived, 0 to 1.

**Hash.** Once one has been released, or key 49 has been set, `ant_hash` covers all of the above.

## Rain

Key 51 and input 12, in `core/rain.blood`. All numbers here are our choice, not measurements. Until key 51 is set above 0 or input 12 is accepted, nothing here runs: no memory, no random number, no change of the hash.

**A shower** covers a round patch of radius 90 for 300 ticks, which is 10 seconds.

- **Input 12** starts one with its middle at the given place. It is refused while a shower falls, and for a place beside the field.
- **Key 51** starts one every so many seconds, counted from when the key is set. If one falls already, that turn is left out. Each such shower draws its place only when it is due. In one case of two it picks a nest with living adults, each with the same chance, and starts at most 60 units from its entrance, so the patch covers it. Otherwise it starts anywhere on the field, and it may hit a nest by chance. If no nest has living adults, it always starts anywhere.
- **It drifts.** Its middle moves 0.2 units a tick, 60 units in all. The direction is drawn at the start. It turns evenly by an angle that is drawn too, at most 1.2 radians to either side over the whole shower. So start and end are 56 to 60 units apart, in a straight line. At the edge of the field it slides along or stops.

**A drop** falls in every tick of a shower, at a random place in the patch of that tick. A drop beside the field does nothing.

- **It kills** every ant on the field within 5 units. Its load falls as food, like that of any ant that dies there. Ants in the nest are safe. Without key 31 these are the ants with the state nest.
- **It washes scent away** within 45 units: food scent and home scent of every colony, the same way as input 5. Cells outside the patch of that tick keep theirs. The wash reaches farther than the blow that kills, because one size cannot do both: 300 drops that clear the patch of scent would also kill almost every ant in it. Ants lay new scent at once.

**Water in the nest** needs key 21. A nest that ants do not dig has no tunnels, so there rain only hits ants on the field. A cell is full of water or dry.

- **The opening** for rain is the dark middle of the nest that the page draws: 0.42 × `NEST_RADIUS`, which is 10.08 units. A drop on it brings in 90 cells of water. They wait outside and fill the three top cells whenever these are dry.
- **The reach** of a nest on the field is as far as its tunnels go to the side: the farther of its leftmost and rightmost open cell below the surface, counted in columns from the entrance, times 2 units. It is never less than `NEST_RADIUS`. Nothing but rain uses it. It changes nothing for walking, walls, food or other nests.
- **Water seeps in.** A drop beside the opening but within the reach gets through the ground with a chance of 1 in 4. The ground keeps most of it: one cell of water appears in the highest open cell of one column. That column is as far from the entrance as the drop from the middle of the nest, at 2 units a column, on the side of the drop's x. If the column has no open cell, or that cell is full, the soil takes the water, and it does not count.
- **It runs down.** In each tick, from the bottom row up, water moves to a dry open cell below, else diagonally below, else to one side. Beside or above soil it soaks away with a chance of 1 in 500 a tick.
- **It is exact.** In every tick and nest: ran in = waits outside + stands in cells + soaked away.
- **An ant in a dry cell does not step into a full one.** Ants also do not enter the nest through a full cell. An ant in a full cell may go anywhere. After 150 ticks in full cells without a break it drowns.
- **Food spoils.** In each tick a full cell with food loses one load with a chance of 1 in 60. The load leaves the store and counts as lost. This needs key 32. Without it food has no place, so water cannot reach it.
- **Brood dies.** It has no place in the nest. So each egg, larva and pupa dies with a chance of 0.0025 a tick × the share of the open cells that are full. The queen is not harmed, and the page must say so.
- **New nests** (key 45) start dry, with counts at 0. A queen on her walk has no nest yet.

**Random numbers.** Rain has two streams of its own, one for showers and drops and one for the water. So two showers that start from the same world have the same drops, whatever their water does.

**When.** The drops fall at the start of a tick, before the ants move. Water moves after the ants have walked in their nests.

**Reads.**

- `ant_read_rain` writes rows of 4 floats and returns their number. Row 0 is the shower: x and y of its middle in this tick, radius, share of its time left from 1 to 0. Each other row is a splash: x, y, the radius in which it killed, share of its life left. A splash shows for 15 ticks. It returns 0 if no rain falls and no splash is left. At most 16 rows are used today; give it room for 64.
- `ant_read_nest_water` writes 192 × 128 bytes in the order of `ant_read_nest`, 1 full and 0 dry, and returns the number of full cells. It returns 0 without a slab, for an empty slot and for a slice that is too short.
- `ant_read_rain_counts` writes 4 numbers for each colony: ants killed by drops, ants drowned, loads spoiled, brood lost. It returns the number of colonies, or 0 if the slice is too short.
- `ant_nest_reach` returns the reach of a nest in units, with and without rain. It is 0 for an empty slot, and `NEST_RADIUS` for a nest that ants do not dig.

**Hash.** Once rain was used, the hash adds 51, the state of the shower and its splashes, both random streams, the counts, the water and how long each ant has been in it. Key 51 back at 0 before the first step, with no shower released, takes all of it away again.

**What the page may not say:** that ants know about rain, flee from it or plan for it. No rule does that.

[The eleven pass lines, measured](research/rain.txt). In the same 20 worlds, rain spoiled more food with key 50 than without it: 19,730 loads against 13,361, and more in every world, although less food lay in store. So food at the end of a way is not safer from rain. A likely reason, not tested: water runs down to the same low cells as the food.

## Page

- Opens straight into a running colony. No start screen.
- Controls: pause, speed (1, 4, 16), restart, seed, brain for each colony, tools to add food, wall, erase, remove ants, wipe scent, and sliders for keys 1 to 4.
- Spider tool (input kind 6): one click or Enter releases one, a drag adds none. A refusal says why: 8 are out, or the place is inside a wall. Over the field: the spider with a ring for its health, a cross on an ant that bites and two arrowheads behind one that flees. One line on the field, along its bottom left edge and clear of the overview, says what the engine reports: what the spider does, the ants it has eaten, and whether the ants killed it. It takes at most two lines, moves nothing on the page, and takes no clicks. For the first 3 simulated seconds of the first spider it explains the two marks instead. The end stays until the next spider or a new world. It never says why a spider left. A screen reader hears it at the release and at the end. A watched match has no tools, and with the stand-in the tool is off and says why.
- Spiders that come by themselves (keys 34 to 36, `web/visits.js`): every new colony in Living Colony has them on, the first after 3 simulated minutes and then one every 4. Settings has the switch "Spiders come by themselves" and a slider for the first one, the time to the next and the sensing range. A change starts with the next colony, since the keys are set before the first step. A button there restarts with them. A dashed ring around each spider shows its sensing range. When one comes by itself, the line on the field says so for 3 simulated seconds, and a screen reader hears it once. A recording or colony link holds the keys that differ from the engine's defaults and replays with those alone. A watched match and the stand-in have no visits.
- Shows population and food over time, what kind of ants each colony has (one bar per trait that holds about 9 in 10 of its ants, with a mark for what the queen and her mate pass on before mutation), and who breeds. Generation is shown only when it is above 0, which happens only in the JavaScript stand-in. A recording, results file or match link whose key 9 is not 2 is refused: it was made when workers bred. A results file or match link that does not name key 9 runs with one queen; for a results file of another engine build the page says it could not check the result. A recording ends on its saved hash only in an engine build with the same `ant_hash`, so other recordings are refused. Click an ant to see its genes. A match link carries the first 16 characters of the engine module's SHA-256; a link with none or another one is played, with one line saying that the match may not end the same way.
- While an ant is inspected and the field is zoomed in, the view follows it and keeps it near the middle, up to the edge of the field. A button beside the zoom buttons stops and resumes this; moving the view by hand stops it, zooming does not. It ends when the ant is deselected or dies, and on Restart. With reduced motion the view jumps in steps. Nothing about it is saved in a recording.
- Mode menu: **Living Colony** opens by default. The other modes are **Arena** and **Glossary**. If `arena/index.js` is present, Arena opens a simple page: pick two entries or paste one, then run the match for the score, or watch it on the field with both names and live scores. A watched match takes no changes, so it ends on the same `ant_hash` as a run one. A row of a results file can be watched, and the page says whether its final hash and score match the record. A match whose seed and setups fit a short address can be opened by that link.
- **Break the colony:** one button by the field tools removes about half of the ants outside, with ordinary "remove ants" inputs, at a whole simulated second. The engine's remove command takes every ant in its circle, so there are at most 4 circles for each colony, each short of the nearest resting ant, and the page shows how many ants outside really went. With fewer than 10 ants outside it says they are too few; with no circles that take 40 to 60% of them it says no fair cut can be made. Both remove nothing. A replay goes on until the first removal is taken. At the tick of the cut the page copies the world (`copy()`) and leaves the copy alone. Both step together for 3 simulated minutes. The page then gives the food each brought home in that time and one sentence on them: more, exactly as much, or how much less food your ants brought home than the copy, without saying why. With two colonies on the field, the food of both is added up on each side. It always adds that two copies drift apart after any change, even one ant ([how much](research/break-the-colony.md)). Any accepted change, a new world or a match ends the comparison and frees the copy. A colony that dies out during a comparison ends it too, and the page gives the food each had brought home up to then; once it has died out, a press removes nothing. A result whose untouched copy lost a colony says so and calls neither one better. Below 30 food in the 30 seconds before, with a strategist on, or without the engine, it removes nothing and says so. `?mode=break-the-colony` opens the page with the button focused and without the tips.
- **Colony link:** Copy link puts the start settings and accepted commands after `#colony=`, in at most 8,000 characters and one simulated hour. A longer run is shared as a file. Opening it replays the run out of sight, and starts the replay only if it ends on the same hash. The link also names the engine module by a short digest. What decides is that the replay ends on the same world: only then is it shown. A link from another module that does not end there, or that this page cannot read, says it was made with another version of the simulation; one that does end there says so too. A change by the visitor, a match, another link or a Stop button ends a check under way. The link's answer and its Stop button are shown over every view and Settings, and a screen reader hears each answer once. While it checks, it says that the shared colony is being rebuilt out of sight and that stopping keeps what is on screen, and it shows the share of the run checked and about how long is left. When its Stop or Close button goes away, keyboard focus moves to a control that is still there. It says when the link's replay is over, or was stopped by a change. The message goes when the address leaves the link. A new colony that the visitor starts, by restart, new seed or changed settings, or a loaded recording, takes the link out of the address, so that a reload does not open it again. A link to a colony that died is replayed like any other: the page says that it died out when the replay ends.
- `./dev site` builds `build/site/` and one self-contained file, `build/ai-ant.html`, with the module inside it. `./play` opens it.
- Where WebAssembly does not run, the page uses a JavaScript stand-in with these same exports. It has no queen: its workers breed, key 9 also takes 0 and 1 there, and `readQueen` returns 0. The page says so.

**Hunger:** a new colony on the page has key 37 on and key 25 at 1. A recording or a colony link keeps its own. With each colony's numbers, under the field and in Settings, the page says how fed the colony is, by its share: "Well fed" (0.95 or more), "Meals are a little smaller" (0.75 to 0.95), "Short of food: ants are slowing down" (0.3 to 0.75) or "Starving" (under 0.3). A colony changes to a better state only 0.05 past the limit. A screen reader hears each change once. Arena matches do not change.

## One JavaScript loader

`scenarios/host.mjs` (owner: Scenarios) is the only code that touches WebAssembly memory. The page, arena and scenarios all use it, and it runs in Node and in a browser. The page's stand-in exports the same function.

```js
export async function loadEngine(bytes)  // throws if the module has imports or lacks an export
// engine.create({ seed, width, height, maxAnts, colonies, brain0, brain1 }) returns a world or null
// world: step(n), readAnts(f32), readThings(f32), readField(colony, channel, u8), readStats(colony, f32),
//        readGenes(id, f32), readQueen(colony, f32), readNest(colony, u8), readNestAnts(colony, f32), input(kind, x, y, value), set(colony, key, value), setFounder(colony, f32),
//        readNests(f32), readFamily(f32), readWaiting(colony), hash(), free(), copy() (the same world in a second instance, memory copied byte for byte)
```

Reads copy into the caller's typed array and return the count. `readWaiting` is the one read without an array: it returns stat 24, or 0 if the colony or world is not there. `input`, `set` and `setFounder` return real booleans, and `hash` returns a BigInt. Inside, it calls `__wasm_call_ctors()` once for each instance if present, passes slice lengths in elements, and renews its views when memory grows. The arena's `module` argument is the object from `loadEngine`.

## Arena (JavaScript)

People enter a colony, and colonies play each other. The same code runs in Node and in the page.

**Entry**, one JSON file: `{ "format": 1, "name", "author", "brain": 0 or 1, "genes": [72 numbers], "settings": { "5", "6", "7" }, "notes" }`. `genes` and `settings` are optional; without them the engine's defaults apply. An entry is data only. No entry runs code in this version.

**Match:** two colonies in one world, sharing the food, for a fixed number of ticks. Each pair plays every seed twice, with sides swapped. World settings and mutation rate are the same for both.

**Score:** a colony that is alive beats one that has died out. If both live, more total food delivered (stats 10) wins. A win is 1 point, a draw is half.

**Results file:** format version, module SHA-256, match settings, seeds, entry hashes, the score and `ant_hash` of every match, and a ranking with its uncertainty. Anyone can run it again and get the same hashes.

- Baselines ship with it: default rules, default network, and at least two more with a clear idea behind each.
- Recorded strategist runs are not ranked in the Arena yet.
- `arena/index.js` exports `checkEntry(json)`, `playMatch(module, a, b, options)` and `runTournament(module, entries, options)`.

## AI setup (JavaScript)

An AI assistant gets the rules once, answers once, and the engine runs the match alone. No call to an AI service.

- `arena/options.js` holds one table of the 11 options: name, gene or setting number, range, default, one sentence.
- `arena/setup.js` exports `rulesText()` and `convertAnswer(text, checkEntry)`, which returns
  `{ ok, entry, defaulted, errors }`. The answer is `{ "name", "why", "body": {8 genes}, "start": {"foragers", "scent", "brood"} }`.
- The pasted text is at most 16 KiB, checked before parsing, and is read with `JSON.parse` only. Text and code marks
  around the object are ignored: the whole text is read, or else the part from the first `{` to the last `}`, so
  braces in the words around it get the answer refused. Refused too: a list or a single value, a name written twice, an
  unknown name, a value out of range, a control character in the name, and in the name or reason a character that is
  not seen (U+0080 to U+009F, U+061C, U+2028, U+2029). A missing number gets its default. If no `body` number is given, the entry has no
  `genes`, so the seed draws the founders around the defaults, as with the page's sliders.
- The result is an entry of format 1, brain 0, author `ai-assistant`; `why` becomes `notes`. `checkEntry` decides. No
  new saved or shared format.
- `node arena/cli.mjs brief` prints the rules text; `node arena/cli.mjs setup <file>` prints the entry.
- Page: in a fold of its own for each colony, a button that copies the rules text and a box for the answer, with a button
  that uses it. If the browser does not let the page copy, the text is shown to copy by hand. After a good answer the
  page lists the numbers, those left out and the reason; after a refused one, what to send back, and the setup stays. A
  hand edit marks the picker "Edited by hand" and clears the message. With the stand-in engine an answer is only
  checked. Names, reasons and messages are plain text. The page sends nothing.
- The page and the documents do not say that an AI plays well unless it brings home at least 5% more food than
  `everything-at-maximum`, with a 95% range above zero, paired by seed, on at least 10 seeds.

## Strategies with rules

An entry of format 2 ([`strategy.schema.json`](../arena/scoring/strategy.schema.json)) holds one body, a share of ants
outside and up to 4 rules. `checkEntry` accepts it through `arena/scoring/rules.mjs`.

**Rules number.** A match is played with `rules: 1` or `rules: 2`. Rules 2 sets keys 23, 24 and 25 to 1 before the
founders. A missing number means 1. A match with a format 2 entry is rules 2; rules 1 refuses such an entry. A
tournament with any format 2 entry plays all its matches under rules 2, so one ranking has one number. Results and
match links carry the number. A link whose number does not fit its setups is refused. Old links and results give the
same `ant_hash`. Rules 2 allows no `startingAdults`.

**Rules of a match.** Each format 2 colony reads its rules every 150 ticks, the first time before the first step, and
sends key 5. `match.ruleOn(colony)` gives the place of the rule that is on, null for none, and undefined for a colony
without rules.

**Page.** The button "Copy the instructions for your AI" copies [`strategy-rules.txt`](../web/strategy-rules.txt), which the
site also publishes. If the page cannot load that file, it copies the shorter format 1 text and says so.
The text gives no formula and no measured result. The box takes an answer of format 2, or of
format 1 as before. A refused format 2 answer gets one sentence that says what to change. Its author becomes
`ai-assistant`. While a match is watched, each colony with rules has a line: "No rule is on", or the number of the
rule and its conditions in plain words. The words come from the fixed list of senses, never from the answer. The line
keeps the height of its longest text and is not read aloud. The sliders are off for such a setup. The page does not
say that a strategy with rules beats a fixed setup side by side, that a world needs its own plan, or that colonies
evolve.

**Scoring answers.** `node arena/score-answers.mjs <folder>` plays each answer alone in the four worlds on seeds that
no search and no proof used, plays 50 random strategies on the same seeds, and says how many each answer beats.

## Four rounds (page)

"Play four rounds" plays one world, with the form's seed, four times: A against B, B against A, A alone, B alone. Both
solo rounds are on the left. "Play all four worlds" does this in every world. The code is `web/arena-rounds.js`.

- **Empty side:** `ant_set` with [key 8](#engine-exports) at 1 for that colony, then the input "remove ants" ([kind 4](#engine-exports))
  on its nest, before the first step. At the end of a round its counters show no ants, no brood and no food brought
  home. Its birth counter reads 1: that is the ant from key 8, because the counter includes starting ants.
- **Winner:** more worlds won against each other; equal is a draw. A match of one world is won by the winner of that
  world. The solo rounds are shown beside it and never decide it. The two scores are never mixed into one number.
- **Against each other:** `food^0.4 x size^0.4 x lives^0.2` for each colony. Multiply a setup's values from the two
  shared rounds, compare, and take the square root of the ratio. Within 2% is a draw of that world.
- **Alone:** the scale of [the formula](arena-scoring.md#2-the-formula), where the references are the default colony
  alone on the left of the same world. Food and size count up to 3 times the reference.
- **The rival cost:** 1 minus the value of `food^0.4 x size^0.4 x lives^0.2` in the shared round on the left, divided
  by the value of the same setup alone.
- Each round can be watched. A round of a world, and a solo round, have no match link. A solo round is played again only
  if the setup, seed or world changed.

### Worlds

A world is a list of events made from the seed alone (`web/arena-worlds.js`). It goes into the engine through its normal
inputs, so the engine does not change. An event is `{at, kind, x, y}` with `amount` for `food` and `radius` for `wall`
and `clear`; `at` is the tick before whose step it happens. `clear` removes walls and food. Any other kind is refused,
and so is a wall that the engine refuses. A test checks that both nests have a way to every heap, on a grid of 4 units,
before and after each wall event, for 200 seeds.

All worlds are 640 x 400 with 7,200 ticks, nests at (160, 200) and (480, 200), and new food (key 2) off. Each starts with
a `clear`, which takes away the engine's own first heaps. "Ring" is a random angle and distance around the left nest.
All is mirrored to the right side except Far side.

| World | Food and walls |
|---|---|
| Meadow | 6 heaps of 40 on a ring of 70 to 135, one more every 8 s |
| Far side | 4 heaps of 1,200, 25 to 70 from the left or the right edge (the seed picks) |
| Two routes | Walls at x = 240 and 400 (circles of radius 9, one every 14). One heap of 8,000 between them, opposite the near gap, which is 50 wide with its middle 130 to 170 from one end. The far gap is 50 wide at the other end. The near gap closes after 80 to 120 s. A heap of 12 near the nest every 15 s |
| Feast and famine | 9 heaps of 60 on the ring for 25 s, then all food goes. The next feast 50 to 80 s later. A crumb of 5 every 15 s |

In Two routes each solo round counts the left colony's loads by the gap they came through, and the page charts them every
10 s. A load counts when an ant that carried it over x = 240 puts it down at its nest.

## Settings guide

- `web/settings.mjs` holds one entry for every setting, trait, brain, tool and link value, as plain data.
- `arena/options.js`, the Glossary, `docs/settings.md` and the site's `settings.json` read it.
- A setting with no control on the page says how it is set. A setting that rests on another names what must be on
  first. Every choice and switch of the page is claimed by an entry.
- A setting that rests on another is measured with that one on in the low, start and high runs.
- An effect sentence comes only from `web/settings-measured.js`, which `arena/measure-settings.mjs` writes.
- A difference counts when its average over seeds 1 to 10 is larger than the spread of the paired differences.

## Speed targets

| What | Target |
|---|---|
| One tick with 5,000 ants, laptop | under 4 ms |
| Drawing 5,000 ants, laptop | 60 frames per second |
| Module size, compressed | under 100 KB |
