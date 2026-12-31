# Two harvests

**Question.** Does a food that harms cost a fixed plan? And do ants that learn from their own meals then do better?

**Rule.** See [the contract](../contract.md#two-harvests-key-38). We wrote the harm rule ourselves.
So a result here is about this model. It does not say what a bad food does to real ants.

**How it is measured.** [two-harvests-run.mjs](two-harvests-run.mjs). The four Arena worlds, keys 23, 24 and 25 at
1, hunger off, 7,200 ticks. Each heap has a kind, so the worlds here are not quite the Arena's: the one big heap of
Two routes is two halves. The score is the one of [arena-scoring.md](../arena-scoring.md). The pass lines were
written before the first match.

**Result: both pass lines were met.** Test seeds 1 to 20, 400 matches, engine `620d9b88de76` (commit `70cf6cb`).
All numbers: [two-harvests.txt](two-harvests.txt). The 400 are 20 seeds in 4 worlds, with 5 plays of each: the best fixed plan
with and without harm, the best plan without harm, and the default colony with and without harm.

The same 400 matches were played again on the engine that ships, joined with hunger, new nests and war
(`39acf5011897e2d8fbd7b72437f8c4865afd846768641364b58e3f8ab4e0e886`). Every line of
[that report](two-harvests-joined.txt) is equal, except the engine hash.

| Line | Test seeds 1 to 20 | |
|---|---|---|
| The best fixed plan scores at least 20% lower with one harmful food | 24.2% lower (800 against 1056) | pass |
| The default colony is alive at the end in at least 19 of 20 | alive in 20 of 20 | pass |

Run it again from the repository root, in one part or many:

```bash
./dev wasm
node docs/research/two-harvests-run.mjs --seeds 1-20 --shard 1/1 --out part1.jsonl
node docs/research/two-harvests-run.mjs --report part*.jsonl --seeds 1-20 --write
```

The size of the harm was chosen on seeds 201 to 210, before the test seeds were played. There the loss was 25.3% (789 against 1056) on seeds 203 to 210.

## Learning from meals was tried and did not pay

The plan also had ants that learn from their own meals, with their own pass lines. It missed them. A second and
last round added a lesson passed on in the nest: each colony kept a liking for each food that meals moved and ants
took on, and that slowly went back. No try scored above the colony without learning, so learning is not part of
the product. Its pass lines were not moved, and the test seeds were never played with learning.

Six tries of the second round, on **seed 203 only**, four worlds. Learning off scored 555 there and the best fixed
plan 648.

| Passed on | Forgotten a tick | Look-away ticks | Score with learning |
|---|---|---|---|
| 0.1 | 0.001 | 600 | 542 |
| 0.5 | 0.001 | 600 | 482 |
| 0.25 | 0.0002 | 600 | 503 |
| 0.5 | 0.0002 | 600 | 478 |
| 0.25 | 0.0002 | 90 | 536 |
| 0.5 | 0.001 | 90 | 511 |

One seed is a small basis. We did not test why the score fell.

The idea of the passed-on lesson follows a report on leaf-cutting ants: Herz, Hölldobler and Roces (2008),
*Behavioral Ecology* 19: 575–582, [doi:10.1093/beheco/arn016](https://doi.org/10.1093/beheco/arn016). We did not
read the paper or its abstract; we know it through later work that cites it.

**Limits.**

- The best fixed plan was searched among 19 plans on seeds 201 and 202. Another plan could lose less.
- With a harmful food, a death of old age counts only if the ant lived 9 tenths of its span. That rule moves the score.
- No setting lets a plan choose which food its ants pick up. The harmful food is a hazard that a plan cannot avoid.
