# The bundle test: the result

2026-12-31 (UTC), for [issue 170](https://github.com/gitchrisqueen/ai-ant/issues/170). The plan and its pass lines were
[written before the first match](bundle-plan.md). Numbers: [bundle.txt](bundle.txt). Every match:
[search](bundle/search.jsonl.gz) and [test](bundle/test.jsonl.gz). Script: [bundle-run.mjs](bundle-run.mjs).

**The question.** With all features of the world on, is it hard to win with high numbers alone?

**The answer.** Not hard enough: the test missed its main line. The Arena keeps today's worlds. Of the seven features,
only prices earned a place, and the league already plays with them. A search for a
[second bundle](#the-second-bundle) found none that was worth a test.

## The pass lines

The test played 4,320 matches on 20 new seeds. The gap says how far the best simple plan is behind the best balanced
plan.

| Line | Needed | Result | |
|---|---|---|---|
| 1. The best simple plan is at least 20% behind | 16 of 20 worlds | 0 of 20 | **Miss** |
| 2. The default colony is alive at the end in all four places | 19 of 20 worlds | 20 of 20 | Pass |
| 3. All together are above the strongest feature alone | 10 points | 3.7 points | **Miss** |

**Line 4, one feature taken out.** A feature stays if the gap falls by 5 points or more without it.

| Taken out | The gap falls by, in points (95% range) | It |
|---|---|---|
| Prices | 22.3 (18.5 to 26.0) | stays |
| Spiders | 1.7 (0.0 to 3.5) | goes |
| Digging | 1.3 (-3.1 to 5.8) | goes |
| Beetle | -0.3 (-1.2 to 0.5) | goes |
| Harmful food | -0.4 (-2.3 to 1.5) | goes |
| War | -0.6 (-3.1 to 1.8) | goes |
| Hunger | -2.9 (-4.2 to -1.6) | goes |

**Line 5, hunger.** No feature costs simple plans more with hunger on. War costs them less with it, by 5.6 points.

## A mistake in the plan, found before the test

With prices on, one of the "simple" plans is the best fixed setup under another name
([details](bundle-plan.md#found-after-the-search)). It makes the gap too small in the nine arms with prices. So the report
has a second reading without that plan. It was published before the test and decides nothing.

| | As published | Second reading |
|---|---|---|
| Gap with all on | 3.7% | 13.7% |
| Line 1 | 0 of 20 | 3 of 20 |
| Line 3 | 3.7 points | 0.7 points |
| What stays | Prices | Prices |

Both readings miss the same lines and keep the same feature.

## What we learned

- **Prices turn the order around.** With no feature on, the plan with everything at maximum wins: the best balanced plan
  is 21.3% behind it. With only prices on, that plan is no longer near the top. On the tuning seeds it scored 214 against
  756 for the best balanced plan.
- **The other six add little to prices.** With all on, the second reading gives 13.7%. With only prices it gives 12.9%.
- **Alone, no other feature is enough.** Without prices, everything at maximum wins in every world we tried, also with
  the other six features on together. There the best balanced plan is 18.6% behind.
- **One wrong number costs about 13%.** With only prices on, the best simple plan of the second reading is the best
  fixed setup with the widest sight. It is 12.9% behind. Line 1 asks for 20%.

## What it changes

- The Arena and the league keep their worlds. League matches already use prices (rules 2).
- Spiders, the beetle, war, digging, hunger and Two harvests stay what they are on the page: things to switch on and
  watch. This test says nothing against them there.
- Nothing is tuned to make this bundle pass. The plan allows one other bundle: [we looked for it](#the-second-bundle).

## The second bundle

**No second bundle is tested.** No set of features reached the 20% that we asked for before a test.

We looked at prices with one or two other features: 28 sets, with prices alone among them. Two features also had a
stronger form. The first look had 7 plans and 2 seeds. The best two sets and prices alone then played 15 plans on
[8 tuning seeds](bundle/second-search.txt), and two more plans with a number at zero. Those two are reported apart.
"No brood" was left out, because prices switch that number off.

| Set | Gap (95% range) | Seeds at 20% or more | Best simple plan |
|---|---|---|---|
| Prices, digging, spiders | 15.7% (12.2 to 19.1) | 1 of 8 | Most ants |
| Prices, hunger, many beetles | 13.8% (11.4 to 16.2) | 0 of 8 | Widest sight |
| Prices alone | 11.5% (10.8 to 12.1) | 0 of 8 | Widest sight |

- **The rule:** without a mean gap of 20% on the tuning seeds, there is no second test. We set it before the first match,
  but we did not publish it first.
- **The best set adds 4.2 points to prices.** Line 3 asks for 10.
- **15.7% may be too high.** It is the best of 28 sets, partly chosen on the same seeds.
- **A low number can beat a high one.** "No sight" is only 9.2% behind in the best set, and 2.8% with prices alone.
  Our pass lines ask about high numbers. The next test should count low ones as simple plans too.
- **What it can't show:** the first look had only 2 seeds, so it can have missed a set. Most features had one strength.

The search took 3,032 matches and 2.74 CPU hours. No test seed was played, and seeds 990001 to 990020 stay unused.
[Script](bundle-2-search.mjs), [every match](bundle/second-search.jsonl.gz).

## What it can't show

The [limits in the plan](bundle-plan.md#what-it-cant-show) hold. The main ones: 16 plans are not a search, each feature
had one strength, and features that repeat each other can all seem useless one at a time. It is a model, and says nothing
about real ants.

## Run it again

```bash
mkdir -p build/bundle && gunzip -c docs/research/bundle/test.jsonl.gz > build/bundle/saved.jsonl
node docs/research/bundle-run.mjs --report build/bundle/saved.jsonl
```

This makes the report again from the saved matches, in seconds. It needs Docker for `./dev wasm`, and the engine named in
[the plan](bundle-plan.md#cost-and-commands). If today's engine is another one, build it at commit `f969e9f` and put
`AI_ANT_WASM=<path to that ant.wasm>` in front of the `node` command.
The commands that play the matches are there too.
The first search took 27.8 CPU hours and the test 11.5, on a laptop that played 14 matches at a time. The plan had calculated 14.2 from a
short trial on a server.

The tables of the second bundle come from this command, with the same engine:

```bash
node docs/research/bundle-2-search.mjs --report docs/research/bundle/second-search.jsonl.gz
```

GitHub's machines give the same matches. We played test seed 970001 of the first test again
[there](https://github.com/gitchrisqueen/ai-ant/actions/runs/53002833044), with the script as changed for the second bundle.
All [216 matches](bundle/github-970001.jsonl.gz) are the same, and a [test](bundle-github.test.mjs) compares them. This
command does it again:

```bash
gh workflow run measure.yml -f ref=main -f study=docs/research/bundle-run.mjs -f seeds=970001 -f shards=2
```
