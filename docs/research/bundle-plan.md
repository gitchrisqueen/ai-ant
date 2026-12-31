# The bundle test: the plan

Written on 2026-12-31 (UTC), before the first match on a test seed, for
[issue 170](https://github.com/gitchrisqueen/ai-ant/issues/170). Script: [bundle-run.mjs](bundle-run.mjs). **(c)** marks a
choice that the issue leaves open, chosen before the run.

**The question.** With all features of the world on, is it hard to win with high numbers alone?

## The worlds

The Arena's four places (Meadow, Far side, Two routes, Feast and famine), 640 × 400, 7,200 ticks. **One world is one
test seed, played in all four places (c).** The plan has the left nest. The default colony is the rival on the right
in every arm, because war needs a rival **(c)**. Every heap has a kind, as in [Two harvests](two-harvests.md), also
when neither kind harms.

| Feature | On | Out |
|---|---|---|
| Prices | Keys 23, 24 and 25 at 1 | Engine defaults |
| Digging | Keys 21, 31 and 32 at 1 | 0 |
| Harmful food | Key 38 at 1 or 2, by the seed | 3: neither harms |
| Hunger | Key 37 at 1 | 0 |
| Spiders | Keys 35 and 36 at 20 s, key 34 at 100 ([first guess](world-pressure-features.md)) | Defaults: none come |
| War | Key 40 at 1 | 0 |
| Beetle | Input kind 10 at 120 s, one at each side edge, at a height drawn from the seed **(c)** | None |

**22 arms:** all on; each of the 7 out; none on; each of the 7 alone; hunger with each of the 6 others.

**Not in the bundle.** Learning is not in the engine: it was [tried and did not pay](two-harvests.md). New nests
(key 45) are left out **(c)**: the first split comes after 4 minutes at the earliest, and a match lasts 4 minutes.

## The plans

- **Simple, 7:** the best fixed setup of the [last search](strategies.md) with one number at its end (everyone
  outside, fastest ants, widest sight, most scent, no brood), most ants (the cheapest body, all food to brood), and
  all at maximum.
- **Balanced, 9:** the default colony, the best fixed setup, the best rules setup without its rules, and six mixes
  of 15, 40 or 70% outside with speed 0.3 or 0.6.

Each arm gets its own best simple and best balanced plan: the highest mean score on the **tuning seeds, 960001 to
960008**. These two play the **test seeds, 970001 to 970020**, and with all on the default colony does too, for line
2. No committed run has used either set.

**Score:** the formula of [arena-scoring.md](../arena-scoring.md), mean of the four places. The reference is the
default colony with no feature on, on the tuning seeds, for all arms **(c)**.

**The gap** is how far the best simple plan is behind the best balanced plan, in percent of the better one. If the
simple plan is ahead, the gap is below 0 **(c)**. The main result of an arm is its mean gap over the 20 test seeds.

## Found after the search

Written on 2026-12-31 (UTC), after the 11,264 matches on the tuning seeds and before the first match on a test seed.

**A mistake in the plan.** "No brood" is meant as the best fixed setup with one number at its end. With prices on, the
engine feeds every larva that has care and ignores that number ([contract](../contract.md)). So in the nine arms with
prices, "no brood" and "best fixed" are the same colony: all 288 pairs of tuning matches gave the same food, size and
survival. "No brood" is also the best simple plan in those arms. There the test compares two balanced plans, and the gap
will be small.

**What we do.** No plan and no pass line changes: the plan as published decides. The report also prints a **second
reading**, where the next best simple plan takes the place of "no brood" in the nine arms. It explains and decides
nothing. It adds 720 test matches.

**What the tuning seeds let us expect**, with all on: a gap near 5% in the first reading (395.6 against 418.2) and near
14% in the second (360.8 against 418.2). Both are under the 20% of line 1.

## The pass lines

1. **Hard for high numbers.** With all on, in at least 16 of 20 worlds the best simple plan is at least 20% behind
   the best balanced plan.
2. **Not too hard.** With all on, the default colony is alive at the end in all four places in at least 19 of 20
   worlds **(c)**.
3. **Together more than alone.** With all on, the main result is at least 10 points above that of the strongest
   single feature ([the stop rule](world-pressure.md#build-order), read this way **(c)**).
4. **A feature stays** if the main result falls by 5 points or more when it is taken out.
5. **Hunger.** A feature costs more with hunger if it adds at least 5 points more to the gap with hunger on than
   off. It costs less if it adds at least 5 points less.

**The 5 points** in line 4 are the mean gap with all on, minus the mean gap without the feature. A gap of 30% that
falls to 25% has moved 5 points. If the gap *rises* by 5 or more, the feature helps the simple plan, so it goes
**(c)**. In line 5 they are (hunger and feature − hunger only) − (feature only − none). The mean decides. A 95%
range is printed beside it and decides nothing **(c)**.

## What each result means for the Arena

| Result | Then |
|---|---|
| Lines 1, 2 and 3 pass | The features that stay go into the next worlds, with a new rules number |
| They pass, but some features go | The smaller bundle was not played. It gets one run on new seeds: the second and last |
| Line 1 misses | The Arena keeps today's worlds. Nothing is tuned; at most one other bundle is tried |
| Line 1 passes, line 2 misses | Hard for everybody. The Arena does not take this bundle as it is |
| Lines 1 and 2 pass, line 3 misses | The parts do the work alone. Only prices and harmful food are kept |
| Line 5: more, less or the same | It explains. It takes no feature in or out |

The result is published either way.

## What it can't show

- Another simple or balanced plan could do better: 16 plans are not a search. A weak balanced list makes the gap too
  small, a weak simple list makes it too large.
- No plan has if-then rules, so it does not say that rules pay.
- Each feature has one strength, and one rival is used. Features that repeat each other can all seem useless one at
  a time.
- 20 seeds find big effects. A move close to 5 points can be luck; the range shows it.
- No plan can avoid the harmful food. It is a model, and says nothing about real ants.

## Cost and commands

60 full matches on tuning seed 960001, spread over all arms, took 3.27 CPU seconds each on average (2.58 to 4.87) on
a shared Linux server. The search has 11,264 matches and the test 4,320 at most: about **14.2 CPU hours**
(calculated).

```bash
./dev wasm && sha256sum build/ant.wasm && mkdir -p build/bundle
seq 16 | xargs -P 16 -I{} node docs/research/bundle-run.mjs --search --shard {}/16 --out build/bundle/search-{}.jsonl
node docs/research/bundle-run.mjs --choose build/bundle/search-*.jsonl --write
seq 16 | xargs -P 16 -I{} node docs/research/bundle-run.mjs --shard {}/16 --out build/bundle/test-{}.jsonl
node docs/research/bundle-run.mjs --report build/bundle/test-*.jsonl --write
```

The engine of this plan has SHA-256 `39acf5011897e2d8fbd7b72437f8c4865afd846768641364b58e3f8ab4e0e886` (commit
`f969e9f`). The search and the test must use the same engine; the script refuses to mix two.

Commit `bundle-lock.json` (the chosen plans) before the test seeds are played. A command that was stopped goes on
when it is run again.
