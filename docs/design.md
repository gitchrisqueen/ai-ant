# Design: evolution, memory, mechanisms, brains and the Arena

Written 2026-12-28 against engine `93035fa`; the engine is the same in `9169076`. **Measured** means I ran the engine. **Model** means a small calculation outside it. Thresholds and limits are proposals.

> **Later corrections:** [`inheritance-and-lab.md`](inheritance-and-lab.md) replaces stages 1, 6 and 7 below. Its model also withdraws the claim that a winter makes selection between nests visible.
>
> **Since `defaultsVersion` 2:** one queen is the engine's default and workers do not breed. Measurements below in which the best carriers breed were taken on earlier engines.

## The five decisions

1. **Evolution happens between colonies, in stages.** First "Valleys": ten small colonies live one season, and the three with the most food found the next ten. Later, real queens and males, with a winter that kills colonies that can't pay their food bill. Breeding from the best workers goes away.
2. **Only genes are inherited.** Genes are traits and network weights. What an ant learns dies with it. What a colony knows (trails, stored food) stays in its nest. The page shows three separate labels.
3. **Next mechanisms, in order:** job switching, no-entry scent, weather, brood care, alarm scent, enemies. *Status 2027-01-01: built are nurses for brood, the spider, the beetle and war. Job switching failed its test. No-entry scent, weather and alarm scent are not built.*
4. **One brain interface, three compute classes.** Brains that are data run inside the engine. Visitors' compiled code comes later, in a sandbox. Language models only steer a colony slowly, and every command is recorded.
5. **The Arena ranks on worlds nobody could know in advance.** Entries are frozen, then a public random number published later makes the seeds. A ranking says "did better in these worlds, under these limits", never "is smarter". *Status 2027-01-01: not built. Today the Arena uses public, fixed worlds and seeds.*

## 1. Evolution

### Why `inherit` fails, and why its shift got smaller

The test (`inherit-selection`) has since been removed: it never passed, and one queen replaces that rule.

The rule asks for a shift of 0.05 against random parents. It was 0.027 on `b1559d1` and is 0.016 now. I traced 3 seeds in both arms (measured).

- **The best carriers are the oldest ants, not the best ants.** The link between an ant's speed gene and its deliveries was between -0.13 and 0.12, where 1 is perfect and 0 is none. The top tenth had used 62 to 79% of their lives, the average ant 33 to 60%.
- **Old parents slow evolution.** After 400 seconds, selected colonies reached generation 3.1, and colonies with random parents 5.0.
- **Bigger colonies show less luck.** Chance moves a small group's average more. Colonies now grow from 100 to about 840 ants, so part of the older 0.027 was probably chance. (My inference.)

Speed still rose by 0.015 in 10 of 10 seeds, so the effect is real but tiny. Keep the 0.05 rule: the method is wrong, not the threshold. It is also wrong biology. Workers were found producing males in normal colonies in only 5% of ant species ([Evolution study, 546 species](https://academic.oup.com/evolut/advance-article/doi/10.1093/evolut/qpaf250/8351097)). Colonies do differ in success: in harvester ants, holding back in dry weather goes with having more daughter colonies ([Gordon 2013](https://doi.org/10.1038/nature12137), abstract). In simulated robots, helping evolved once group members were related closely enough ([Waibel 2011](https://journals.plos.org/plosbiology/article?id=10.1371/journal.pbio.1000615)).

### What I tried (measured)

A colony is about 60 identical ants for 60 seconds. The best three of ten found the next ten. "Near" is many heaps close by. "Far" is one big heap far away. The control picks three at random. In the swap test, both evolved lines play both worlds, and each should win at home.

| Trial, 10 lines each | Against random parents | Does each line win at home? |
|---|---|---|
| A. Test engine: energy use rises with speed cubed, 6 generations | Near line faster in 10 of 10 | **Yes:** 10 of 10 near, 9 of 10 far |
| B. Unmodified engine: equal food budget per crew, 8 generations | Slower in 9 of 10, in both worlds | **No:** 5 of 10 near, 4 of 10 far |
| C. As B, milder cost, fresh seeds, 6 generations | Far line faster in 8 of 10, near line in 7 of 10 | **Half:** 3 of 10 near, 8 of 10 far |

- **Speed is free in today's engine.** It explained most of the differences between colonies, and the fastest ants won in both worlds.
- **The shape of the cost decides the result.** Trial A made speed very expensive. Real ants pay in roughly a straight line ([2026 review](https://www.biorxiv.org/content/10.64898/2026.08.10.743945v1.full)), and with that cost the fastest ants won in both worlds again.
- **A build cost is more honest.** Each colony gets the same food to raise its crew, so faster ants mean fewer ants. One large fire ant worker costs as much as at least four small ones ([Kramer & Schaible 2013](https://doi.org/10.1371/journal.pone.0061813)). "Faster means larger" doesn't hold in every species.
- **So one claim holds and one doesn't.** Choosing between colonies moves genes further than chance does. With a cost I can defend, it does not yet make each line best at home. I fixed trial C's rule beforehand (8 of 10 on every check), and it failed. Stage 1 uses trial B's settings and claims only the first.

### Options

Generations per minute are at 16× speed, or 960 simulated seconds.

| Option | Engine needs | Per minute | Verdict |
|---|---|---|---|
| Best workers breed (today) | Nothing | 7 (measured) | Reject: it selects age |
| Valleys | Nothing: small worlds and `ant_set_founder` | 16 | **Stage 1.** Run on 2026-12-29 with one queen: [failed its rule](../scenarios/README.md#valleys-valleysmjs) |
| Queens and males, daughters in proportion to food | Queen genes, winged brood, new nests | 6 (model) | Reject alone: near and far lines came out in the right order in only 52 to 63% of runs, where 50% is chance |
| The same, plus a winter food bill | Also winter | 1.4 (model) | **Stage 7**: 81 to 88% after 8 winters (1 minute), 94 to 99% after 24 (3 minutes) |

The third row matters most. Correct genetics alone would show a visitor nothing, because 20% more food gives only 20% more daughters. The page must say Valleys works like animal breeding: we pick the winners. In stage 7 the world does.

- **Control:** random parents, with the same number of parents, mutation and worlds, always drawn beside the selected line.
- **What would prove it false:** random parents move just as far. If only the swap test fails, the page may say "evolved" but not "adapted to this place". On 2026-12-29 both failed, so the page may say neither.
- **Genetics for stage 7:** females carry two gene sets, males one ([Wang 2023](https://doi.org/10.3390/insects14020195)). A queen stores three: two of her own and her mate's. A worker gets a mix of the queen's two, plus the male's.

## 2. Memory and inheritance

| Label | In the simulator | Passed on? | Real ants |
|---|---|---|---|
| **Colony DNA** | Traits (genes 0 to 7) | Yes, with mutation | Yes. City and country acorn ants kept different heat limits after two lab generations ([Martin 2019](https://doi.org/10.1111/eva.12826)) |
| **Colony DNA** | Network weights (genes 8 to 66) | Yes, as inborn wiring | A stand-in: real genes build a brain, they don't list its connections |
| **Own memory** | 8 numbers per ant, zero at hatching | No | *Formica fusca* remembers a smell for about 3 days after one lesson ([Piqueret 2019](https://doi.org/10.1098/rsos.190778)) |
| **Colony memory** | Trails, stored food, brood | No. It outlives workers, but a daughter nest starts without it | Yes, as scent on the ground |

So "memories (DNA)" becomes: **DNA is what survived, not what was remembered.** I rejected writing learned weights back into eggs. I found no evidence that ants do it.

## 3. Mechanisms, in order

Each test runs 10 seeds with the mechanism on and off, and needs 8 of 10.

| Order | A visitor sees | Rules | Pass test |
|---|---|---|---|
| **1. Job switching** | Remove the foragers, and resting ants replace them | Resting ants leave more readily when carriers return often. Each has its own threshold. Replaces key 5 | Remove half the outside ants, egg laying off. Back to 70% within 20 s; not with switching off. **Failed on 2026-12-29:** [result](jobs.md) |
| **2. No-entry scent** | An emptied trail is closed, not just forgotten | An ant that follows a trail to nothing marks it. Searchers turn away. It lasts about twice as long as food scent | Move the food. Old traffic falls below 20% a quarter sooner, and deliveries don't drop |
| **3. Weather** | Winter empties the ground, and poor colonies die | Cold slows ants and brood while upkeep goes on. In dry spells, returning carriers recruit less | Colonies below the bill die, those above live; none die with winter off |
| **4. Brood care** | Nurses gather at hungry larvae | Nest ants feed the nearest hungry larva. Hunger raises the urge to leave | Double the larvae: foraging rises; not with the signal off |
| **5. Alarm scent** | Poke a trail: a ripple, a scatter, then calm | A hurt ant releases a scent that fades in seconds. A little attracts, a lot repels | Reaction within 2 s, calm in 15 s; no reaction with alarm off |
| **6. Enemies** | A spider hunts; later, border fights | Predator first. Then rivals fight on contact | Colonies with alarm lose fewer ants |

**Why this order.** Job switching needs no new scent and turns a slider into a decision by ants. No-entry adds one scent layer, 0.14 to 0.22 ms per tick (measured, busy server). Queens need winter. Alarm needs danger.

**Evidence.** Ants leave faster when carriers return faster ([Prabhakar 2012](https://doi.org/10.1371/journal.pcbi.1002670)). Resting workers replaced lost active ones in under a week ([Charbonneau 2017](https://doi.org/10.1371/journal.pone.0184074)). No-entry scent was shown in pharaoh's ants ([Robinson 2005](https://doi.org/10.1038/438442a), abstract); its effect lasted 78 minutes against 33 for the attractive scent ([Robinson 2008](https://eprints.whiterose.ac.uk/id/eprint/46214/), abstract). Returning foragers have less effect in dry air ([Gordon 2013b](https://doi.org/10.1371/journal.pone.0063363)). More larvae per worker means more foraging ([Ulrich 2016](https://doi.org/10.1007/s00265-015-2046-2), abstract). Raider ants approach weak alarm scent and flee strong ([Lopes 2023](https://doi.org/10.1007/s10886-023-01407-4)). In one species, nearer colonies fought more ([Frizzi 2015](https://doi.org/10.1371/journal.pone.0137919)).

## 4. Brain interface, version 2

**An ant gets 24 numbers**, only things an ant could sense: never its position, the seed, colony totals or the opponent's settings. Senses not built yet read 0, so the layout won't change.

| Index | Input | Index | Input |
|---|---|---|---|
| 0, 1, 2 | Food scent left, ahead, right | 15, 16 | Energy, crowding |
| 3, 4, 5 | Home scent left, ahead, right | 17 | Wall ahead |
| 6, 7 | No-entry scent left, right | 18 | Inside the nest |
| 8, 9 | Alarm scent left, right | 19 | Carriers returning lately (nest only) |
| 10, 11 | Direction to nest, sine and cosine | 20 | Hungry larvae nearby (nest only) |
| 12, 13 | Direction to visible food, same | 21, 22, 23 | Temperature, humidity, spare |
| 14 | Carrying | | |

**It returns 8 numbers:** turn, speed, food, home, no-entry and alarm scent, urge to leave the nest, spare. **Own memory** is 8 numbers. The main change: an ant smells food and home scent at once. Today the engine picks one for it.

| Class | Kinds | Limits |
|---|---|---|
| **A. Data** | Rules (0, 2), small network (1), network shared by the colony (3), program (4) | 640 weights, or a program of 64 steps without loops |
| **B. Module** | A visitor's compiled WebAssembly (5) | No imports, 4 MB of fixed memory, a fixed instruction count |
| **C. Adviser** | A language model or other outside program | One answer per 5 simulated seconds, keys 5 to 7 only |

- **Programs are the main door for new AI.** A program is a list of simple steps (add, multiply, compare, choose) sent as data. It always finishes, so it needs no sandbox. People, evolution and language models can all write one.
- **Speed.** A tick with 5,000 ants took 0.87 ms on this busy server; the target is 4 ms on a laptop. That leaves roughly 600 nanoseconds per ant. Heavier brains decide every second tick.
- **Why language models don't drive ants.** The former in-page model took a median of 28 s per answer on the processor of an 8-core x86_64 machine (`docs/research/browser-ai.md`).
- **Fair timing.** The adviser sees tick `t`; its commands apply at `t + 150`. In the Arena the world waits, so a slow laptop isn't punished. Answer time is listed separately.
- **Recording.** A replay keeps every accepted command with its tick and order, as `web/strategist/record.js` already does. It is valid only for the same opponent and seed. This is needed because the same prompt can give different answers even at the most predictable setting ([He 2025](https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/)).
- **Safety for class B.** WebAssembly reaches nothing its host doesn't hand over ([specification](https://webassembly.github.io/spec/core/intro/introduction.html)). Official runs use Wasmtime with a fixed instruction budget and its settings for repeatable results ([guide](https://docs.wasmtime.dev/examples-deterministic-wasm-execution.html)). In the browser it runs in a worker the page can [stop at once](https://developer.mozilla.org/en-US/docs/Web/API/Worker/terminate). A module that fails gets a fixed fallback action, and ten failed ticks lose the match.

**Tools checked on 2026-12-28**, all free, with their last update: [Transformers.js](https://github.com/huggingface/transformers.js) 4.4.0 (Apache-2.0, 2026-12-28), [wllama](https://github.com/ngxson/wllama) 4.1.0 (MIT, 2026-12-27), [Wasmtime](https://github.com/bytecodealliance/wasmtime) (Apache-2.0, 2026-12-28), [wasm-instrument](https://github.com/paritytech/wasm-instrument), which counts instructions in the browser (Apache-2.0, 2026-10-20), [pycma](https://github.com/CMA-ES/pycma), which tunes genes offline (BSD-3-Clause, 2026-12-21), and [drand](https://github.com/drand/drand), public random numbers (Apache-2.0 or MIT, 2026-12-21).

**History (in-page model removed):** [Qwen3.5-0.8B](https://huggingface.co/onnx-community/Qwen3.5-0.8B-ONNX-OPT) (Apache-2.0, updated 2026-10-13) was noted as a candidate to replace the former in-page default, [Qwen3-0.6B-ONNX-OPT](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX-OPT) (whose base [original](https://huggingface.co/Qwen/Qwen3-0.6B) is Apache-2.0). The in-page model was removed instead; see `docs/research/browser-ai.md`.

## 5. Arena honesty

**Hidden worlds without a secret.** Publish the hashes of all entries and name a future round of drand, a public source of [unpredictable, checkable random numbers](https://docs.drand.love/docs/overview/). When that round appears, the final seeds are computed from it by a published rule. Anyone can check them, and nobody, including us, could tune for them. The command line fetches the round; the page makes no request.

**Against overfitting**, which means doing well only on worlds you practised on:

- Practice worlds are unlimited. In one study, agents trained on 100 game levels scored 99% there and 67% on new ones ([Cobbe 2019](https://arxiv.org/html/1812.02341v3)).
- Finals use 5 families (near, far, scattered, walls, changing) × 10 seeds, both sides played. `docs/research/benchmark.md` puts that at about ±10 points on a win rate.
- One final entry per author per season, and every entry is listed. Private tests and withdrawn scores distorted a large chatbot ranking ([Singh 2025](https://arxiv.org/abs/2504.20879), abstract).

**Three entries always play:** default rules, the same rules without scent, and "do nothing". If "do nothing" isn't last, the score is broken. A colony that never forages can outlive one that tries (`arena/README.md`).

| A ranking may say (invented examples) | It may not say |
|---|---|
| "A beat B in 64% of 100 games on season 3's worlds, class A, range 54 to 73%" | "A is the best ant AI" |
| "Only the brain changed, and it did better" | "Model X is better", when settings changed too |
| "We can't tell these apart" | First and second place, when the ranges overlap |
| "This recorded run won" | "This model wins", from one recording |

Classes never share a table. The table of pairs is published too, because A can beat B, B beat C, and C beat A.

## Staged plan

| Stage | Build | Visible result | Passes when |
|---|---|---|---|
| **1. Valleys** | Page and scenario only, no engine change | Lines evolve side by side with their control, a generation every 4 s at 16× | 20 new lines, 8 generations: selected and random differ in the same direction in at least 16. The swap result is shown either way. **Failed on 2026-12-29:** [result](../scenarios/README.md#valleys-valleysmjs) |
| **2. Fair Arena** | "Do nothing" and scent-off as ranked entries, five world families, public seeds | The Arena shows where its seeds came from | "Do nothing" is last in every family; two people compute the same seeds |
| **3. Job switching** | Section 3 | Resting ants replace lost ones | Test 1 |
| **4. No-entry** | One scent layer | Closed trails in their own colour | Test 2 |
| **5. Brains v2** | New inputs, memory, kinds 2 and 3 | Swap a brain and watch the difference | Old entries keep their hashes; 5,000 ants under 4 ms on a laptop |
| **6. Weather** | Winter, dry spells | Seasons on screen | Test 3 |
| **7. Queens and males** | Queen genes, flights, new nests; worker breeding removed | A family tree of colonies | 20 seeds, 24 winters: selected lines beat random parents in at least 16. The page says "adapted" only if home lines also win the swap test in 16 |
| **8. Programs** | Kind 4 and an editor | Paste or edit a brain | Every 64-step program finishes, with the same hash in Node and two browsers |
| **9 to 11** | Brood care, alarm, enemies | Section 3 | Tests 4, 5, 6 |
| **12. Modules** | Class B | Upload a brain | An endless loop loses, and the page stays alive |

`switch` got its scent-off control in `9b6cdba`, and it passes: after the food moved, 78% of outside ants were on the path to it, against 25% without scent (measured).

**Rejected:** all nests in one large world (scent alone for 16 nests would cost at least 4.5 ms per tick); visitor JavaScript (hard to limit or repeat exactly); a secret seed list (people must trust whoever holds it); one table for all classes.

## Proposed changes to `docs/contract.md`

**Stage 1**

1. *Life cycle in the prototype*: replace the paragraph starting "A shortcut" with "Each egg's parents are picked from the ants that brought home the most food lately. This mostly picks old ants and changes genes very little, so the page must not call it evolution. Evolution is shown in Valleys."
2. New section *Valleys*: "A line is ten one-colony worlds of 512 × 320. All ants in a colony share one gene set, given with `ant_set_founder`. Keys 3 and 7 are 0. Key 8, the number of adults, is the food budget divided by `1 + k × speed gene²`, rounded; `k` is published. After 1,800 ticks the three colonies with the most stored food found the next ten: each gene comes from one of two parents, plus mutation. The control picks three at random. All colonies in a generation get the same seed."
3. *Page*: add "Labels: Colony DNA, Own memory, Colony memory. Only Colony DNA is inherited."

**Stage 2**

4. *Arena*: add "Final seeds are made after entries are frozen, from a drand round named beforehand. The results file holds the round, its value and the rule. Entries `scent-off` and `do-nothing` are always played."

**Stage 5**

5. `OBS` 24, `ACT` 8 and a new `MEM` 8, laid out as in section 4. Kinds 0 and 1 keep their inputs and hashes. `decide` gains `weights: [f32]` and `mut mem: [f32]`.
6. New exports: `ant_abi() -> u32`, which returns 2, and `ant_set_brain(handle: u64, colony: u32, kind: u32, weights: [f32]) -> bool`, only before the first step. `ant_hash` covers weights and memory in use.
7. Entry format 2 is format 1 plus `"class"` and `"weights"`. Format 1 stays valid.
8. *Strategist*: add "In the Arena, an answer to tick `t` applies at `t + 150`. No answer means no change."

**Stage 7**

9. New export `ant_set_queen(handle: u64, colony: u32, genes: [f32]) -> bool` takes 216 numbers: two queen sets and one male set. Every egg comes from them. Remove key 9 and *Parents*; the random control moves to the choice of colonies.

**Settle now:** the contract says keys 4 and 7 don't change egg laying, but the engine still multiplies laying by both (`core/step.blood:619-626`). *Status 2027-01-01: settled. Laying is set by the store alone (`core/step.blood:765`).*

## Not confirmed

- Adaptation to a place. It appeared only with trial A's speed cost, which is steeper than the straight line real ants show. Trials B and C failed the swap test.
- Speed on a laptop, and whether 64-step programs fit 5,000 ants.
- The queen results. The model uses trial A's costly speed curve, and another cost would change them.
- Sources marked "abstract" were not read in full.

## How the numbers were made

Generations 3.1 and 5.0 and the 0.015 speed shift are from `a653531`, ten seeds; my trace on `93035fa` gave the same generations. The trial scripts are not in the repo; stage 1 replaces them with a scenario.

- **Worlds:** near is 14 heaps of 60 food, 60 to 145 units away; far is one heap of 3,000, about 200 units away. The score is stored food after 1,800 ticks.
- **Trial A** multiplies energy use outside by `0.5 + 12 × speed³ + sensing distance²`; the straight-line version uses `0.5 + 5 × speed`.
- **Trials B and C** use `k` = 3 from speed 0.8, and `k` = 1 from speed 0.6. Mutation is at most ±0.075 per gene.
- **Swap test:** each line's average genes on 6 new seeds, 4 in trial C.
- **Queen model:** 8 to 32 nests, 300 or 400 runs per row, 120-second years.
