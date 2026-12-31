# Two harvests

**Question.** Does a food that harms cost a fixed plan? And do ants that learn from their own meals then do better?

**Rule.** See [the contract](../contract.md#two-harvests-key-38). We wrote the harm and the learning rule ourselves.
So a result here says when learning pays in this model. It does not say that real ants learn like this.

**How it is measured.** [two-harvests-run.mjs](two-harvests-run.mjs). The four Arena worlds, keys 23, 24 and 25 at
1, hunger off, 7,200 ticks. Each heap has a kind, so the worlds here are not quite the Arena's: the one big heap of
Two routes is two halves. The score is the one of [arena-scoring.md](../arena-scoring.md). The pass lines were
written before the first match.

**Tuning seeds only.** Seeds 203 to 206, engine `811171cffecc`. All numbers: [two-harvests.txt](two-harvests.txt).
The test seeds 1 to 20 are not played yet, so this is not a result.

| Line | Tuning seeds | |
|---|---|---|
| 1. The best fixed plan scores at least 20% lower with one harmful food | 24.4% lower (765 against 1011) | pass |
| 1. The default colony is alive at the end | 4 of 4 | pass |
| 2. Learning scores 10% above learning off and above the best fixed plan | 0 of 4; learning 716, off 724, plan 765 | miss |
| 2. After a swap, two thirds of the loads are good again within 60 s | 1 of 4 (without learning 0 of 4) | miss |
| 2. After a wipe, the good share is 10 points lower | 0 of 4 | miss |
| 2. With neither food harming, learning changes the score by less than 3% | 0.00% | pass |

**So far, learning does not pay.** The last line passes by construction: a good meal leaves a liking at 1, so an
ant with no harmful meal does what it did before.

**What was tried**, all on seeds 203 and 204. The time an ant looks at no food after it leaves a load: 3 s, 20 s and
60 s (it is 20 s now). The floor: 0.05 and 0.02. A step of 1 in place of a half. None moved the score clearly. With a
step of 1, the good share in Meadow went from 0.50 to 0.54 on one seed and from 0.52 to 0.53 on the other.

**Why, as far as we know.** We have not tested this. An ant has few meals in its life and forages before its first one,
so many loads are picked up by ants that have learned nothing.

**Speed.** 5,000 ants, 600 ticks, three runs: 1.60 to 1.86 ms a tick before this work, 1.50 to 1.72 ms with the keys
off and 1.55 to 1.77 ms with both on. The limit is 4 ms.

**Limits.**

- The best fixed plan was searched among 19 plans on seeds 201 and 202. Another plan could lose less.
- With a harmful food, a death of old age counts only if the ant lived 9 tenths of its span. That rule moves the score.
- A harmful load still counts as food brought home, as every load does in the score.
- The harm (6 tenths of a meal, 10 s of life) was sized on tuning seeds so that the colony stays alive.

## Second and last tuning round: the lesson passed on in the nest

The first round missed the three learning lines. This was the second and last round. The pass lines did not
change.

**Rule added to key 39** (in the contract): each colony keeps a liking for each food, a meal moves it, ants take
on part of it in the nest, and it slowly goes back to 1. Leaf-cutting ants are reported to reject a plant only
after it has been in the nest for some hours: Herz, Hölldobler and Roces (2008), *Behavioral Ecology* 19:
575–582, [doi:10.1093/beheco/arn016](https://doi.org/10.1093/beheco/arn016). We did not read the paper or its
abstract; we know it through later work that cites it. Our rule is much simpler than any ant.

**Tried**, seed 203 only, four worlds. Scores: learning off 555, best fixed plan 648. "Kept" and "wiped" are the
shares of good loads in the 20 s after half time, without and with the wipe. "Back" is the second after the swap
at which two thirds of the loads were good again.

| Passed on | Forgotten a tick | Look-away ticks | Score with learning | Back | Kept | Wiped |
|---|---|---|---|---|---|---|
| 0.1 | 0.001 | 600 | 542 | no | 46% | 52% |
| 0.5 | 0.001 | 600 | 482 | 29 s | 58% | 34% |
| 0.25 | 0.0002 | 600 | 503 | 26 s | 57% | 42% |
| 0.5 | 0.0002 | 600 | 478 | 56 s | 75% | 58% |
| 0.25 | 0.0002 | 90 | 536 | no | 55% | 45% |
| 0.5 | 0.001 | 90 | 511 | 46 s | 72% | 50% |

**Result.** A passed-on lesson changed what ants picked up, but no try scored above learning off. We stopped, and
learning is not part of the product. One seed is a small basis; it is enough to see that the score line, at least
10% above both, was far off. We did not test why the score fell.

