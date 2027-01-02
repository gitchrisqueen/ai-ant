# docs

New here? Read the first group. To change the code, read the second. The third holds ideas.

## Start here

| File | What it is |
|---|---|
| [`settings.md`](settings.md) | Every setting, what changing it did in a run, and five to try first |
| [`classroom.md`](classroom.md) | Three experiments to try in the browser |
| [`research/ants.md`](research/ants.md) | What is known about real ants, with sources |
| [`scope.md`](scope.md) | The goal, what a new mechanism must meet, and the order of work |
| [`2009-behaviour.md`](2009-behaviour.md) | What the 2009 Java program did, as far as its [source](../legacy/README.md) shows |
| [`how-it-was-made.md`](how-it-was-made.md) | Which AI tools built this, what a person decided, and how to cite it |

## How it works now

| File | What it is |
|---|---|
| [`contract.md`](contract.md) | The specification. The code follows it |
| [`webmcp.md`](webmcp.md) | Tools an AI agent in the browser can use on the page. Few agents can today |
| [`usage-data.md`](usage-data.md) | What the published page counts, what it never sends, and how to stop it |
| [`settings-pass-test.md`](settings-pass-test.md) | Can an AI assistant answer questions from the settings list alone? |
| [`survival.md`](survival.md) | Why colonies died out, and the rule that fixed it |
| [`graphics.md`](graphics.md) | Drawing design. Only some of its steps are built |

## Ideas, not built

Several have had parts built since they were written: war, the beetle,
new nests and the family tree among them. The [specification](contract.md) says what the code does.

| File | What it is |
|---|---|
| [`design.md`](design.md) | Evolution, memory, mechanisms, brains and the Arena |
| [`inheritance-and-lab.md`](inheritance-and-lab.md) | How genes are inherited (one queen is built), and an experiment page |
| [`founding.md`](founding.md) | New colonies on the same map. Founding with workers and the family tree are built |
| [`defence.md`](defence.md) | Fighting and predators. The spider, war and the beetle are built |
| [`jobs.md`](jobs.md) | Jobs and body sizes |
| [`foreign-scent.md`](foreign-scent.md) | The inherited reaction to foreign scent, and the failed test of two scents that weaken each other |
| [`rain-and-litter.md`](rain-and-litter.md) | Leaves and puddles: measured, and not added. Rain came later |
| [`nest-water.md`](nest-water.md) | Water and falling tunnels in the nest: the study. Water was built later, with the rain |
| [`arena-scoring.md`](arena-scoring.md) | How the Arena scores, and entries that decide |
| [`arena-league.md`](arena-league.md) | A shared ranking, with one ranking by time for each of five tasks. The first part is built: see [`arena/league/README.md`](../arena/league/README.md) |
| [`research/nest-space.md`](research/nest-space.md) | Room in the nest. Walking and places for food are built, off by default. Limits for brood failed |
| [`research/nest-network.md`](research/nest-network.md) | Do ants that pass food and directions on in the nest help the colony? Tested in a model: no |
| [`research/world-pressure.md`](research/world-pressure.md) | Do the pressures of a world make it harder together than alone? A pilot: no. With a design for a world with a hidden rule |
| [`research/world-pressure-features.md`](research/world-pressure-features.md) | Which features the Arena should use, one by one, and what each needs first |
| [`research/bundle-plan.md`](research/bundle-plan.md) | All features of the world together, then one out at a time: the plan and its pass lines, before the run |
| [`research/bundle.md`](research/bundle.md) | The result: it missed. Only prices earned a place, so the Arena keeps its worlds. No second bundle was worth a test |
| [`research/gene-logic.md`](research/gene-logic.md) | Do the numbers of a setup need each other, and does an inherited "if" help? Measured: hardly, and not enough. Near and far food need different setups for a colony alone, but not enough in duels |
| [`research/patch-regrowth.md`](research/patch-regrowth.md) | Food patches that regrow more slowly the harder they are used: a plan, stopped by its first check |
| [`research/recovery.md`](research/recovery.md) | Is a wiped trail or a dropped wall worth a button in "break the colony"? Measured: no |
| [`research/caterpillar-run.mjs`](research/caterpillar-run.mjs) | The pass lines for caterpillars, measured |
| [`research/caterpillar.txt`](research/caterpillar.txt) | Its result on the test seeds 301 to 320 |
| [`research/caterpillar.md`](research/caterpillar.md) | The eight lines, the result and the limits |
| [`research/caterpillar-cost.mjs`](research/caterpillar-cost.mjs) | Tick time with four full caterpillars |
| [`research/wall-overlap-run.mjs`](research/wall-overlap-run.mjs) | Counts ants inside walls: a queen penned in, and walls between a nest and a beetle |
| [`research/wall-overlap.txt`](research/wall-overlap.txt) | Its result before and after the fix of issue 232, seeds 2301 to 2320 |
| [`research/queen-walk-run.mjs`](research/queen-walk-run.mjs) | Follows every walk of a new queen: nest, home or died out, how long, and how many ants lived |
| [`research/queen-walk.txt`](research/queen-walk.txt) | Its result before and after the change of issue 240, seeds 101 to 120, and the eight pass lines |
| [`research/fights-run.mjs`](research/fights-run.mjs) | The pass lines for war and the beetle, measured |
| [`research/fights.txt`](research/fights.txt) | Its result on the test seeds 1 to 20 |
| [`research/fights.md`](research/fights.md) | The seven lines and the battle tick times, with engine and command |
| [`research/fights-battle.mjs`](research/fights-battle.mjs) | Tick time in one large battle |
| [`research/food-falls-run.mjs`](research/food-falls-run.mjs) | The seven pass lines for food that falls in the nest (key 50), measured |
| [`research/food-falls.txt`](research/food-falls.txt) | Its result on seeds 1 to 20, every number |
| [`research/rain-run.mjs`](research/rain-run.mjs) | The eleven pass lines for rain (key 51, input 12), measured |
| [`research/rain.txt`](research/rain.txt) | Its result on seeds 1 to 20, every number |
| [`research/rain.md`](research/rain.md) | Falling food, rain and the nest view: the results in words, and the frame times |
| [`research/rules-table.md`](research/rules-table.md) | Which rule each behaviour needs. The claim that every rule is needed failed |
| [`research/two-harvests.md`](research/two-harvests.md) | A food that harms: what it costs a fixed plan |
| [`research/thesis.md`](research/thesis.md) | What the Arena should claim: no setup is best at everything. Time to reach goals against the end score, measured |
| [`research/strategies.md`](research/strategies.md) | Do if-then rules earn more than one fixed setup? Alone, a little; side by side, not clearly |
| [`research/benchmark-plan.md`](research/benchmark-plan.md) | The plan for a benchmark: can a model write the rules for a colony in advance? With the first plan, which failed its own test |
| [`research/pilot.md`](research/pilot.md) | The benchmark pilot: 30 answers of three models, scored on hidden worlds. The replies and the key |
| [`research/main-run.md`](research/main-run.md) | The result of the benchmark's main run: 240 answers of four models. No claim holds for all four. The replies, the keys and the scores |
| [`research/main-run-plan.md`](research/main-run-plan.md) | The plan of the benchmark's main run, written before its first answer: models, numbers, lines and cost |
| [`research/hunger.md`](research/hunger.md) | Hungry ants slow down (key 37): the rule, the famine test and its limits |
| [`research/arena-worlds.md`](research/arena-worlds.md) | The pass test of the Arena's four worlds |
| [`research/benchmark.md`](research/benchmark.md) | Design notes for a competitive benchmark and a sandbox |
| [`research/break-the-colony.md`](research/break-the-colony.md) | How much of one "remove half the ants" run is drift |
| [`research/browser-ai.md`](research/browser-ai.md) | Small AI models that run in a browser, to steer a colony |
| [`research/learning.md`](research/learning.md) | Methods of learning and evolution, and a brain contract. A study |
| [`research/gene-logic-plan.md`](research/gene-logic-plan.md) | The plan of the gene logic study |
| [`research/match-length.md`](research/match-length.md) | How long an Arena match should be, measured on 8 seeds: 7,200 ticks |
| [`research/slider-tip.txt`](research/slider-tip.txt) | The 40 matches behind the tip under the Arena sliders. Made by `slider-tip.mjs` |
| [`research/life-speed.md`](research/life-speed.md) | How long an ant should live and how fast it should walk: as today, and why a longer life was not taken |

Other scripts and results are in [`research/`](research/).

## Pictures

The root README uses `images/`. These should be renewed from the newest page, on a computer with a graphics card.
Each README picture comes in a light and a dark file.
The colony and nest pictures show seed 201 at tick 5,300, with one wall drawn by hand at tick 2,400.

| File in `images/` | What the page shows | Size in pixels |
|---|---|---|
| `colony-light.webp`, `colony-dark.webp` | The field only: the default start with two colonies, trails to food and a short wall near nest A | 1600 × 1000 |
| `colony-close-light.webp`, `colony-close-dark.webp` | The same world at the closest zoom: single ants at nest A | 1600 × 1000 |
| `nest-light.webp`, `nest-dark.webp` | Nest A of the same world, flat and in 3D, side by side | 1966 × 722 |
| `social-preview.png` | The default start, dark, with the title. [`capture.mjs`](../web/home/capture.mjs) makes it | 1280 × 640 |

Check the links from the repository root:

```bash
node .github/scripts/check-docs.mjs
```
