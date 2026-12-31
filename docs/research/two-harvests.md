# Two harvests

**Question.** Does a food that harms cost a fixed plan? And do ants that learn from their own meals then do better?

**Rule.** See [the contract](../contract.md#two-harvests-key-38). We wrote the harm rule ourselves.
So a result here is about this model. It does not say what a bad food does to real ants.

**How it is measured.** [two-harvests-run.mjs](two-harvests-run.mjs). The four Arena worlds, keys 23, 24 and 25 at
1, hunger off, 7,200 ticks. Each heap has a kind, so the worlds here are not quite the Arena's: the one big heap of
Two routes is two halves. The score is the one of [arena-scoring.md](../arena-scoring.md). The pass lines were
written before the first match.

**Step 1, tuning seeds only.** Seeds 203 to 210, engine `620d9b88de76`. The harm was sized on tuning seeds. The test
seeds 1 to 20 are not played yet, so this is not a result.

**Tuning seeds only:** 203 to 210, engine `620d9b88de76`. The test seeds 1 to 20 are not in this table.

| Line | Tuning seeds |
|---|---|
| The best fixed plan scores at least 20% lower with one harmful food | 25.3% lower (789 against 1056) |
| The default colony is alive at the end in at least 19 of 20 | alive in 8 of 8 |

**Limits.**

- The best fixed plan was searched among 19 plans on seeds 201 and 202. Another plan could lose less.
- With a harmful food, a death of old age counts only if the ant lived 9 tenths of its span. That rule moves the score.
- No setting lets a plan choose which food its ants pick up. The harmful food is a hazard that a plan cannot avoid.
- Ants that learn from their meals were tried, with and without a lesson passed on in the nest. On the tuning
  seeds the learning colony never scored above the colony without learning. So learning is not part of the product.
