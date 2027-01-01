# Jobs and body sizes

This is a proposal for [issue 22](https://github.com/gitchrisqueen/ai-ant/issues/22), written 2026-12-28. **Section 2 was built and tested on 2026-12-29. It failed, so it was not added.** Nothing else here is built.

> **What happened.** The test asked for two things: after half of the outside ants are removed, resting ants replace them within 20 seconds with the mechanism on, and not with it off. With it on they did, in 10 of 10 seeds. With it off they did too, in 10 of 10, because the engine already sends ants out whenever fewer than a set share are outside. So the test shows no gain. With it on, a colony without food also behaved wrongly: it never emptied its store, and the `growth` test failed.
>
> Numbers for each seed: [`jobs-results.json`](../scenarios/jobs-results.json). Code: commit [`9ff3efc`](https://github.com/gitchrisqueen/ai-ant/commit/9ff3efc56637350828658b4f765dcd82e60e03d1), kept on the branch `feat/job-switching`; its test is on `test/resting-ants`. A second try needs a new "off" case that does not refill the outside ants, fixed before it runs.

**Model** means a small throwaway simulation outside the engine, not kept in the repo. Other numbers are design choices.

**Answer from 2026-12-28, before the test: jobs yes, born bodies not yet.** Each ant should pick its job from its age, its senses and its own threshold. Big ants, at a fair price, did not pay for themselves against the spider. In the model the best colony had none.

## 1. Evidence

(A) abstract only, (E) search excerpt only; others read in part.

- **Separate bodies are the exception.** Worker size and shape vary considerably in about 13% of ant species and 16% of genera ([Wills 2018](https://doi.org/10.1146/annurev-ento-020117-043357)). About 84% of genera have one worker form ([Barkdull 2023](https://doi.org/10.1093/gbe/evad095)). Larger colonies favoured more worker forms, across 794 species ([2024 study](https://doi.org/10.1038/s41559-024-02512-7), A).
- **Feeding comes first.** In most ants, the amount and kind of food a larva gets decides its form (Wills 2018). In a harvester ant, larvae that became big workers had eaten food richer in nitrogen ([Smith 2008](https://doi.org/10.1086/590961), A).
- **Genes tilt it.** In that ant, about 19% of father lines leaned toward one form (Smith 2008, A). Father lines also differ in a leafcutter ant ([Hughes 2003](https://doi.org/10.1073/pnas.1633701100), A). I found no single percentage for body, age, food and genes, and give none.
- **Age moves ants between jobs.** In six colonies of a carpenter ant, workers formed three groups and moved from one to the next as they aged ([Mersch 2013](https://doi.org/10.1126/science.1234316), A).
- **Price.** Large fire ant workers live 50% longer than small ones at 24 °C, but each costs as much to maintain as at least four ([Kramer & Schaible 2013](https://doi.org/10.1371/journal.pone.0061813), citing older work).
- **What big ants are for.** Mostly other ants: soldiers block entrances and fight raiders and nest thieves (Wills 2018). The largest big-headed ants plugged the entrance against army ants ([Huang 2010](https://doi.org/10.1673/031.010.0101), A). I found no case of soldiers evolving against a lone hunter like our spider.

**Where this changes the issue's starting position**

| Starting position | Finding |
|---|---|
| Body and job are separate | Keep |
| Size comes from feeding and one inherited value | Keep |
| A bigger body walks slower | I found no source for this. It stays only as a price |
| Build size together with the first predator | No. The spider doesn't make size matter. Wait for attacks on the nest |

## 2. Picking a job

**Built, tested and not added; see "What happened" above.** The text below is the design as it was tested.

Two jobs at first: **nest** and **outside**. Nursing joins with brood care, guarding with alarm. Once a second, each resting ant with enough energy leaves with this chance:

```
own    = gene 71 + a fixed personal offset of ±0.2, from its id
urge   = 0.5 × success + 0.4 × (age - 0.5) + 0.5 × missing
chance = 0.08 × (urge - own + 0.5), kept between 0 and 0.08
```

- **success**: share of ants that came home carrying food, last 5 s. With no returns, the last value stays.
- **age**: 0 at hatching, 1 at the end of its life span.
- **missing**: `1 - meetings / 0.018`, from -1 to 1. Meetings are homecomers per resting ant per second, last 5 s. Fewer than usual sends more ants out.
- **Coming home** follows today's rules. An ant that comes in rests, then decides again.
- **No command assigns jobs.** Any ant can switch.

**Why "missing" is there.** Success and age alone failed the recovery test: with 1,000 ants, only 47 of 100 model runs got back to 70% in 20 s. With it, 96 did, and 80 of 100 with 300 ants. This term is my invention, not a finding about ants.

**Model result:** 35% of ants outside at success 0.5, 29% at 0.1. Outside ants were older by 0.14 of a life span. It assumes trips of 30 s on average, which the engine must confirm.

## 3. Body size, on hold

Two forms, so a visitor can tell them apart. These are the numbers I tested and would start from.

| | Small (today's ant) | Big | Gain or price |
|---|---|---|---|
| Bite | 1 | 3 | Gain |
| One spider strike | Dies | Injured, goes home | Gain |
| Load | 1 | 2 | Gain |
| Life span | 90 to 150 s | × 1.5 | Gain |
| Top speed | 1 | × 0.8 | Price |
| Food to raise | 1 | 3 | Price |
| Energy use, so also refill (0.25) | 1 | × 2 | Price |

- **Who becomes big:** a larva does if its own fixed draw, from its id, is below `0.5 × gene 70 × min(1, store / 100)`. Poor colonies raise small ants.
- **The bill:** per second of life a big ant costs 2.0 times a small one. For the same food it gives 1.5 times the bite and 0.8 times the foraging.

**Model: colonies with the same food budget, 10 minutes, two spiders a minute, 6% of ants close enough to help**

| Budget, in small ants | No big ants | 10% of food on big ants | 40% | All |
|---|---|---|---|---|
| 100 | 554 food | 544 | 502 | 395 |
| 200 | 1,705 | 1,670 | 1,562 | 1,243 |
| 400 | 3,740 | 3,680 | 3,512 | 3,091 |

- **Fewer bodies arrive.** Sixteen small ants always killed the spider. Eight big ones, for the same food, always drove it off but killed it in 28% of fights, because injured ants go home.
- **How strong would they have to be?** At 4 bites, still no gain. At 6, a gain of about 2% in two of eight cases. At 8, up to 8% in the same two, both with two spiders a minute.
- **Weak spot.** The model's income grows with the number of foragers. Where food itself runs short, the lost foraging matters less and big ants could pay. Rivals and entrance blocking were not modelled.

**So:** don't build size for the spider. Try it again with beetles and raids, `docs/defence.md` steps 3 and 5. If big ants still don't pay, drop them, and don't raise the bite until they do.

## 4. Genes, inputs, settings

- **Gene 70, big share; gene 71, stay-home threshold**, 0 to 1. The engine uses neither today. Gene 67 is the [reaction to foreign scent](foreign-scent.md). Founders start at 0.5 ± 0.08 for gene 71, and 0.2 ± 0.08 for gene 70. Format 1 entries get 0.5 and 0.
- **Inheritance** needs nothing beyond the queen rules in [`inheritance-and-lab.md`](inheritance-and-lab.md), which are the engine's only inheritance rule: a worker's value is `(cell + M) / 2`.
- **Brains version 2:** input 19 (carriers returning) stays, and spare input 23 becomes the ant's own age. Output "urge to leave" replaces `urge - own + 0.5`. Until then the engine applies section 2 to every brain.
- **Key 18, job switching (failed, not in the engine); key 19, body sizes:** 0 or 1, whole world, default 0, only before the first step. Keys 18 and 19 are still free in the engine. Check `docs/contract.md` before using them. With key 18 on, key 5 does nothing.
- **Off means off.** Personal draws come from ids, never from the world's random stream.
- **Reading it:** `ant_read_jobs(handle: u64, mut out: [u8]) -> u32`, per ant: 0 nest, 1 outside; +8 big. The page shows a count of each.

## 5. Tests

10 seeds each, on and off, 8 of 10 needed. Limits fixed now.

| Test | Passes when |
|---|---|
| **Recovery** | 1,000 ants, laying off, remove half the outside ants. Back to 70% of the old number within 20 s with key 18 on; not with it off. **Failed:** with it off the number also comes back, because the engine refills the outside ants itself. This rule needs a new "off" case |
| **Age** | Outside ants are older than resting ants by at least 0.08 of a life span; under 0.04 with key 18 off |
| **No harm** | 10 minutes, page defaults: food delivered with key 18 on is at least 90% of off |
| **Off** | Keys 18 and 19 at 0: positions match the old engine for 9,000 ticks, 10 of 10 |
| **Price** (size) | No enemies, same food budget: a colony with gene 70 at 1 delivers less than one at 0 |
| **Worth it** (size) | Nest attacks on: some mix with big ants ends with more food than none. With attacks off, it doesn't. **If this fails, size is dropped** |
| **Mix shifts** (size) | Valleys (a script, not on the page; its rule failed, see [`design.md`](design.md)), 12 generations, gene 70 from 0.2, no enemies: its average ends lower than with random parents. With key 19 off, gene 70 does nothing, so the two don't differ in a steady direction |

**Can selection be shown?** Downward, probably. In the model without enemies, gene 70 fell from 0.2 to between 0.01 and 0.03, against 0.06 to 0.39 with random parents: lower in 10 of 10. That model has no luck in foraging, so the engine will be less clear. Upward, not yet: with spiders it also ended below random parents, in 9 of 10 runs at 100 ants. Inside one colony it can't be shown at all, because one queen lays every egg.

## 6. Build order

1. **Job switching, key 18**: tried on 2026-12-29 and failed. Do not build it again from section 2. First write a new "off" case and a new pass rule, and explain why the colony without food kept its store.
2. **Spider, alarm, beetle**, as in `docs/defence.md`, with identical bodies. The spider and beetle are built. Alarm scent is not.
3. **Repeat the size model** with the beetle and raids as built. Go on only if big ants pay.
4. **Body sizes, key 19**, then drawing them, then the size mix as an Arena setting.

**Least sure:** real trip times; whether 6% of ants arrive in time; whether big ants pay when food is short or rivals attack; whether "missing" upsets steady foraging.
