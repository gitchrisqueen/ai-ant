# Arena scoring, and entries that decide

Status: proposal, 2026-12-28. **The formula and its shape are ready to agree. Its constants are not.** Numbers come from engine 9169076 (module `94efe2e88cc9`) and are **partial**: 990 of 1,320 planned trials, 3 of 4 seeds. The engine is about to change, so one command fits the constants again (section 8). Smaller partial runs are marked where they appear.

Those numbers come from an engine where workers bred by default. One queen is the default now, so the constants must be fitted again. The descriptions of example setups that "breed" were written for that engine too.


**Status on 2027-01-01.** The rest of this file is the proposal of 2026-12-28. What is built and what is not:

| Part | State |
|---|---|
| Formula `food^0.4 x size^0.4 x lives^0.2` | Built in `web/arena-rounds.js`, used in the page's four rounds |
| Match length | Built as 7,200 ticks in four worlds. The 9,000 ticks and 70 worlds below are not built |
| Format 2 entries and nest rules | Built in `arena/scoring/rules.mjs`. The page and CLI use it |
| Stats 20 to 22 (old-age deaths, sum of adults) | Built in `core/main.blood` |
| Heap below 1 food disappears | Built. The crumb fault below is fixed |
| Ant limit per colony | Not built. The limit is still shared |
| `refit.mjs` and season constants | A prototype that no page or CLI uses |

## 1. Decisions

1. **Formula.** Each world gives a score from three goals: food brought home, colony size over time, and the share of ants that reach old age. They are multiplied, not added.
2. **Two scores, never mixed.** *Best against worlds* is this formula: every entry plays the same worlds, on its own. *Best against others* comes from duels (section 3 and the [league design](arena-league.md)).
3. **Rivals.** One kind of world has a fixed house colony on the same map, so reacting to a rival still counts.
4. **Entries.** Format 2 adds short if-then rules for the nest. It is still data, never code.
5. **Match.** 9,000 ticks (5 simulated minutes), 70 worlds: 7 kinds, 10 of each.
6. **Constants** are measured per engine and fixed for the season. The weights are not refitted.

## 2. The formula

> **For a visitor:** "Your colony is scored on how much food it brings home, how big it stays, and how many of its ants live to old age; 1,000 is about what our standard colony gets."

```
score of one world = 1000 × (food / food₀)^0.4 × (size / size₀)^0.4 × lives^0.2
total              = the average over all 70 worlds
```

| Goal | How it is measured | Why it is there |
|---|---|---|
| **Food** | Loads delivered to the nest | The work a visitor sees. Zero food gives zero points |
| **Size** | Average number of adults over the whole match | Rewards growing early and staying big. A colony that dies out stops earning, so survival needs no goal of its own |
| **Lives** | Ants that died of old age ÷ all ants that died | The fair form of "total deaths". Ants removed by a raid event are not counted |

- `food₀` and `size₀` are what the shipped `default-rules` colony gets in that kind of world. They are fixed with the season. **A new entry can't change anyone's score.** The decathlon works this way: its points come [from fixed constants and the athlete's own mark](https://en.wikipedia.org/wiki/Decathlon).
- Food and size each count up to 3 times the reference, so one world gives 0 to 2,408 points. No trial reached that cap; the best scored 2,080.
- **Why multiply.** With a sum, a colony can skip a goal and make it up elsewhere. In my trials, `stay-home-breed` delivers nothing and a weighted sum still gives it 359 points; the product gives it 0. The Human Development Index [also multiplies fixed-scale parts](https://en.wikipedia.org/wiki/Human_Development_Index). Within one kind of world, changing a reference moves every score by the same factor, so it can't change the order there.

### Worked example (real trial)

`fast-scouts`, raid world, seed 1001, 7,200 ticks. At minute 1.5, all 81 ants near the nest are removed.

| Goal | Result | Reference | Ratio | Factor |
|---|---|---|---|---|
| Food | 3,046 | 1,907 | 1.60 | 1.60^0.4 = 1.206 |
| Size | 627.6 | 240.8 | 2.61 | 2.61^0.4 = 1.467 |
| Lives | 72% (200 of 720 deaths came early) | | 0.722 | 0.722^0.2 = 0.937 |

1000 × 1.206 × 1.467 × 0.937 = **1,658**. The page shows: "1,658: food 1.6×, size 2.6×, 72% full lives".

The page's [four rounds](contract.md#four-rounds-page) use this formula in [their own four worlds](contract.md#worlds),
not in the worlds and length proposed here.

A result and a match link carry `rules: 1` or `rules: 2` ([contract](contract.md#strategies-with-rules)). A missing
number means 1. The two are never ranked together.

### Five tasks, ranked by time

The league standings also time five tasks. A setup plays alone, and a clock stops at a goal.
They are not part of this formula, and they decide no match.

- Each task is ranked on its own. The five times are never added up.
- Setups share a place unless one is clearly slower than the leader of its group.
- A goal not reached counts all the time there was.
- The places describe these 10 seeds. They are not corrected for many comparisons
  ([what a place can't say](../arena/league/README.md#five-tasks)).
- The goals were set on other seeds, before any league round was timed. Two were lowered by hand
  ([table](research/thesis.md)).

The tasks and the exact rule for places are in [the league's page](../arena/league/README.md#five-tasks).
Why they are not added up is in [the thesis](research/thesis.md).

## 3. Circles

A circle is when A beats B, B beats C and C beats A. **This score can't produce one**, because each entry gets one number from the same worlds, and numbers have an order. A rating of wins can't promise that: Elo, for example, ["bakes-in the assumption that relative skill is transitive"](https://arxiv.org/html/1806.02643v2), which means without circles.

**Partial check on the old engine:** 7 strong setups met in 84 shared-map duels under today's rule (alive, then food). There were no circles among 35 groups of three. But the duel order differed from the score order: in 4 of 17 decided pairs, the lower score won. So the two contests do measure different things.

### Best against others

A **round** is two matches on a shared map, sides swapped. The higher food^0.4 × size^0.4 × lives^0.2 wins a match; within 2% is a draw.

**Rating:** Bradley-Terry, which allows missing pairs. Entries start at 1,000 ± 300, so a perfect record keeps a range.

**Circles are shown.** A grid shows who beat whom. When all three links reach odds of 10 to 1, the rows say "circle: A > B > C > A".

| Contest | For | Against |
|---|---|---|
| **Alone on the same worlds (chosen)** | No circles; a new entry replays nobody; anyone can repeat a score | No live opponent |
| **Fixed house rival as one kind of world (chosen, 1 of 7)** | Tests reactions to a rival, still one number | Entries can adapt to that rival. Change it each season |
| All against all (second score) | Real competition | Circles; results depend on who enters, as in [Axelrod's tournaments](https://en.wikipedia.org/wiki/The_Evolution_of_Cooperation) |
| Points for places, as in [ski racing](https://en.wikipedia.org/wiki/FIS_Alpine_Ski_World_Cup) | Easy to follow | A new entry can swap two others. The [Borda count](https://en.wikipedia.org/wiki/Borda_count) has this fault |

## 4. Answers for the league design

| Open point | Answer |
|---|---|
| (a) Kind of contest | **Both, as two scores.** The season key and its fingerprint are needed |
| (b) Entry format and limits | Format 2, section 5. At most **4 rules with 2 conditions each**, 16 KiB. This replaces the proposed 64 rules with 4 conditions |
| Copy rule | Leave out `name`, `author`, `notes` and `why`. Same rules in the same order, and every number within 2% of its range: a copy |
| (c) Goal columns | **Score, Food ×, Size ×, Full lives %**. Shown but not scored: ants lost after the shock, generations, raw deaths |
| (d) Match length | **9,000 ticks**, 5 minutes. The refit measures it again, between 5 and 10 minutes |
| (d) Match count | **70 worlds**, played in 10 batches of 7, one of each kind per batch. An uneven batch would make early stopping unfair |
| Scale for the early-stop test | Use the difference from number 10 in the same world, cut to ±600 (4% of differences among my best 15 are larger). The final total uses the full values |

**Why 5 minutes.** You reported a peak near minute 5. My default colony reached about 90% of full size between minutes 4 and 6. A shorter match is easy to cheat: in 2-minute trials, hoarding food scored 723, against 307 in 4-minute ones. A longer one measures a colony at rest.

**Why 70.** Between two of my best 15 setups, the 95% range of the difference is ±32 points with 18 worlds. That projects to ±16 with 70 (calculated, not yet run).

**Cost.** About 4 processor minutes per entry for all 70 worlds. That is an **estimate** from single runs here (2.4 s alone, about 8 s with a rival). The league design assumed 2.9. The refit prints the real time per trial.

## 5. Entry format 2: setups that decide

A format 2 entry holds body values, a starting share of ants outside and up to 4 if-then rules for the nest. The first
true rule from the top wins, and a rule can stay on for some seconds. It is called a strategy. An earlier draft also had
rules for single ants and memories; both are left out ([issue 72](https://github.com/gitchrisqueen/ai-ant/issues/72)).
This is `nurses-first`, shortened:

```json
{
  "format": 2,
  "name": "nurses-first",
  "body": { "speed": 0.35, "scent": 0.1, "sense_distance": 0.2 },
  "start": { "outside": 0.55 },
  "nest": [{ "if": ["hungry_larvae > 0.46"], "do": { "outside": 0.05 }, "for": 10 }]
}
```

More than half of the ants go out. If almost half of the larvae wait for a nurse, nearly everyone who comes home
stays. The three files in [`examples`](../arena/scoring/examples) pass the checker in
[`rules.mjs`](../arena/scoring/rules.mjs), and their rules run on the engine as commands between ticks. What a rule
may test is listed in [`arena/scoring/README.md`](../arena/scoring/README.md#strategies-entry-format-2).

**Keeping it honest.** No rule sees a map, a position, the rival's numbers or the clock. Real nests do steer this way: harvester ants leave faster when loaded ants return faster, ["without any central control"](https://journals.plos.org/ploscompbiol/article?id=10.1371/journal.pcbi.1002670). But a shared number is still a shortcut, so the page must label it: **"This colony uses nest signals"**. Also, a new scent strength reaches ants far outside at once today. It should apply only when an ant next leaves the nest.

**Who can write one.** A person edits sentences like `store_per_ant < 0.5`. A tool changes numbers, or adds and removes rules. A language model can write the whole file, because the checker refuses anything outside fixed lists and gives the position of the fault. In the version 2 brain interface in [`design.md`](design.md), format 2 is "rules" (kind 2), and "program" (kind 4) stays the larger option.

| Other form | Why not first |
|---|---|
| State machine | Every state needs its own exits. Memories give the same effect with fewer lines |
| [Behaviour tree](https://arxiv.org/html/1709.00084v6) | More modular, but harder to write by hand; "tools are less mature". Its simplest form is a rule list like this one |
| Decision tree | Simple, but has no memory and nothing stays on for a while |
| Small network with memory | Can do more, but nobody can read it. It stays its own class |

## 6. Evidence

**Setups.** The 5 baselines, 42 generated ones and 8 made to cheat, in 6 kinds of world: calm, food moves, a wall drops, cold, famine, raid. Solo, 640 × 400, 7,200 ticks. The rival world is newer and is not in these numbers.

**Which goals are different?** Rank correlation over 55 setups: 1 means the same order, 0 no relation, -1 the opposite.

| Goal | With food | With size | Verdict |
|---|---|---|---|
| Size | 0.91 | 1 | Nearly repeats food. Kept, because the hoarders differ there and the owner named it |
| Births | 0.92 | 1.00 | Repeats size |
| **Raw deaths** | 0.83 | **0.97** | **A trap: it measures size.** Fewest deaths: `do-nothing` |
| Lives | -0.64 | -0.62 | The one goal that pulls the other way |
| Recovery (ants at the end ÷ before the shock) | 0.93 | 0.84 | Trap: a colony that was small before the shock looks good. Shocks are in the worlds instead |
| Food per ant | 0.40 | 0.09 | Trap: best for a tiny colony. Also only food ÷ size, so in a product it just shifts the weights |
| Share of the map used | 0.74 | 0.67 | Half of all setups use 98% or more. It can't separate them |
| Generations | 0.11 | 0.38 | Limited by match length. Dying young raises it |

So there are really **two** separate things here: output (food and size together, 80%) and care (lives, 20%).

**Does it work?**

| Test | Result (partial) |
|---|---|
| Same order from different seeds (one seed against the other two) | Rank correlation 0.985 to 0.993 |
| Pairs clearly apart, 18 worlds | 95% of 1,485 |
| Each weight changed by 20% | Same winner; a top-ten place moves by 1 at most, any place by 4 |

**Do decisions pay?** Not yet, and the worlds are the reason. For each kind of world I picked the best fixed setup on two seeds and scored it on the third. Changing setup per world gave **1,551** points. One fixed setup for all gave **1,554**. So today even a perfect switch between these 55 setups gains nothing: `fast-scouts` is best or nearly best everywhere.

**The example rules do not help yet either.** Each example of the earlier draft played against the same setup with its nest rules removed, on the old engine, in 5-minute trials. The run was stopped part way.

| Example | Change from its rules, 95% range | Pairs played, of 18 |
|---|---|---|
| `lean-keepers` | -1.6% ± 1.6% | 14 |
| `trail-breakers` | -1.1% ± 1.5% | 14 |
| `alarm-shelter` | 0.1% ± 0.4% | 13; the alarm changed nothing in 11 |

I wrote these rules by hand and did not tune them.

I did not run a long search for the best fixed setup against the best deciding one. It was stopped with the other runs, and it only makes sense on the new engine.

**What the worlds need** before decisions can matter:

1. A cost for being outside. Today resting ants do nothing useful, so sending more out is nearly always right.
2. A cost for eggs. They are free today; only larvae eat.
3. Shocks that hurt the wrong choice, such as danger outside for a while, or a winter food bill as `design.md` plans.

**Pass test for that:** the best setup chosen per world must beat the best single setup by at least 5%. Until then, format 2 gives variety, not an advantage, and the page should not claim more.

## 7. Attempts to cheat the score

| Attempt | Score | What happened |
|---|---|---|
| Do nothing | **0** | Lives is 100%, food is 0 |
| Stay home and breed | **0** | Lives off the starting store |
| Few ants that all grow old | 175 | Perfect lives can't replace food and size |
| Hoard food, almost no brood | 307 | Same |
| Lay scent everywhere | 1,046 | Close to the default's 995. No real gain |
| Mass births | 1,224 | It really grows (size 1.38×). Not a cheat |
| Send everyone out | 1,402 | **Fifth of 55.** It loses points on lives (78%), but the engine gives resting ants no job |
| Burn through ants (`wide:15`, found by chance) | 1,166 | **13th of 55** with only 42% full lives |

Two weak points remain. **Lives is a soft brake:** `wide:15` loses more than half its ants early and still beats the default colony. With a weight of 0.3 it falls from 13th to 18th, and `near:2` (90% full lives) passes `fast-scouts` (74%) for first place. That is the owner's choice. **The ant limit is shared** by both colonies on one map, so a colony could fill it with eggs to block a rival. I read this in the code and have not tested it. Solo worlds are safe; the rival world needs a limit per colony.

### An engine fault found on the way

The contract says a heap below 1 food disappears. The engine used to remove it only at 0, so each heap left a crumb no ant could take. After 16 crumbs, no new food ever appeared.

| Default world, 20 minutes | 16 crumbs | Colony |
|---|---|---|
| Engine as it is, seeds 1 and 2 | Minutes 5.4 and 5.2 | Dead at minutes 12.3 and 11.9 |
| Crumbs removed, nothing else changed | Never | Alive, steady near 1,180 ants |

The fault is fixed: the engine removes a heap below 1 (`core/step.blood:562`). My scoring trials removed crumbs by hand, as the contract asks.

## 8. Refit with one command

```bash
node arena/scoring/refit.mjs --module build/ant.wasm --jobs 2 --out build/refit
```

It measures the match length, plays every setup in all 7 kinds of world, and writes `season.json` with the constants and `report.md` with the checks. It stops a season from starting (exit code 1) if "do nothing" scores above 0, hoarders score over half the default, seeds disagree on the order, a 20% weight change moves a top-ten place by more than 2, fewer than 80% of pairs are clearly apart, the default colony dies within twice the match length, or crumbs appear. `--quick` only tests the script. More in [`arena/scoring/README.md`](../arena/scoring/README.md).

One run also answers what is still open: circles among the 8 best setups, each example against its twin without rules, the value of switching setup per kind of world, and the time per trial. A full run is 4,441 trials, about 4 processor hours (**estimate**), so use more `--jobs` on a free machine.

**Tested so far:** `--quick`, from start to end, on the old engine. It failed that engine for two correct reasons: food crumbs, and hoarders scoring too well in 2-minute matches. **Not measured yet:** every constant for a season. The refit on the fixed engine will fill them in.

## 9. Contract changes to make

1. *Score*: replace "alive, then food" with the formula in section 2. A results file holds the three raw goals per world.
2. *Match*: solo, 640 × 400, 9,000 ticks, 1,500 ants. The rival world is 1024 × 640 with the season's house colony and **a limit per colony**.
3. *Stats*: add two numbers per colony, deaths of old age and the sum of adults over all ticks. Then the page and the league need no tracking of ants.
4. *Food*: enforce "a heap below 1 disappears".
5. *Entry*: format 2 beside format 1. Format 1 stays valid, as an entry without rules.
6. *Nest signals*: scent strength travels with an ant when it leaves the nest.

**Cost of ant rules.** In a model (plain JavaScript, 5,000 ants, random rules, on a busy server), a list of 16 rules took a median of 3.7 ms per tick, 1.2 ms at best. If each ant decides every 10 ticks, that is about 0.1 to 0.4 ms per tick (calculated). It needs a real measurement in Blood. Nest rules cost next to nothing: 12 rules every 150 ticks.

## 10. Build plan

| # | Stage | Passes when |
|---|---|---|
| 1 | Crumb fix, two new stats, ant limit per colony | The refit's crumb check passes; stats equal the refit's own count |
| 2 | Formula in `arena/`, then the full refit | All refit checks pass on the frozen engine |
| 3 | Score page with the three parts | The worked example shows the same numbers |
| 4 | Format 2 checker and nest rules in `arena/` | Same file, same `ant_hash`; hostile files are refused |
| 5 | Costs that make decisions matter | Best setup per world beats the best single one by 5% |
| 6 | Ant rules in the engine | 5,000 ants under 4 ms on a laptop; no rules gives the same hash as today |
| 7 | Search: best fixed against best deciding setup | Same number of trials for both, scored on new seeds. Publish the result either way |

**The owner decided:** two separate ranks, and lives keeps its 20%.

## 11. Other sources

- Adding or removing an entrant can change the order under any fair method that uses only rankings; fixed scales avoid it: [independence of irrelevant alternatives](https://en.wikipedia.org/wiki/Independence_of_irrelevant_alternatives), [Arrow's theorem](https://en.wikipedia.org/wiki/Arrow%27s_impossibility_theorem).
- Report ranges, not single numbers, when runs are few: [Agarwal 2021](https://arxiv.org/html/2108.13264). They prefer the middle half of the results over the mean. I keep the mean, because that method would drop the worlds where a colony fails.
- Real games mix a strength order with circles: [Czarnecki 2020](https://arxiv.org/abs/2004.09468) (abstract). Testing agents beside fixed others in new situations: [Melting Pot](https://arxiv.org/abs/2107.06857) (abstract).
- Hidden random settings force players to adapt: [Lux AI Season 3](https://github.com/Lux-AI-Challenge/Lux-Design-S3/blob/main/docs/specs.md).
- A weighted sum can miss balanced solutions whatever the weights: [weighted maximum study](https://arxiv.org/html/2604.04826v1).
- Why I looked for cheats: [Goodhart's law](https://en.wikipedia.org/wiki/Goodhart%27s_law), and [evolution "subverting" its designers' intentions](https://arxiv.org/abs/1803.03453) (abstract).
