# Inheritance and lab

**Status:** partly built. Built: one queen (the default), founding with workers, queen replacement and the family tree. Not built: Valleys, Random parents, the experiment page, more queens or mates, and winter.

2026-12-28. **Measured**: run on the engine or a throwaway copy. **Model**: a calculation outside it. Other numbers are choices. New nests on one map have their own design, [`founding.md`](founding.md).

# A. Inheritance the visitor can choose

| Choice | What the page says |
|---|---|
| **Queens** (default) | "One queen lays every egg, and workers never breed. Genes change only when a new queen takes over or starts a nest." |
| **Valleys** | "We pick the best colonies, as a breeder would. This is where change shows within minutes." |
| **Random parents** | "The same as Valleys, but winners are drawn by lot. If this changes as much, choosing did nothing." |

The earlier rule, where the best carriers breed, has been removed from the engine. The page does not offer Valleys or Random parents. A script runs that experiment, and on the one-queen engine it **failed** its pass rule: see [`scenarios/README.md`](../scenarios/README.md#valleys-valleysmjs).

## Rules

1. **Gene sets.** A queen has two, A and B. A male has one. She stores her mate's set, M, for life. Workers keep only the 72 values they live by.
2. **Egg cell:** `cell = inherit(A, B, key 3)`: each gene from A or B, with small changes.
3. **Worker:** `(cell + M) / 2`, for every gene. She never breeds.
4. **New queen:** her A is the cell, her B is M.
5. **Male:** his one set is an egg cell of his mother.
6. **Start:** A, B and M are three separate founder draws; the first ants are daughters. `ant_set_founder` fills all three with the given genes.
7. **Winged brood, mating, founding, replacing a dead queen, choosing a place:** `founding.md`. The mate is a male from another colony, or a stranger with founder genes if there is none.
8. **Winter** (off by default): every 5 warm minutes, 1 minute of winter. No new food, laying or brood growth; ants stay in. The nest pays `40 + 0.5 × adults` food, evenly over the minute. Once the store is empty, each unpaid second costs every adult 1/40 of full energy. Under 10 adults in spring, the nest dies.

Real females carry two sets and males one ([Wang 2023](https://doi.org/10.3390/insects14020195)). Averaging is a simplification: real genes can dominate.

## Settings

| Setting | Values | Real ants |
|---|---|---|
| Queens per nest, key 15 | **1**, 2, 3 | One is common. A species of army ant has up to 19 ([Barth 2014](https://doi.org/10.1371/journal.pone.0105621)) |
| Mates per queen, key 16 | **1**, 2, 4 | *Lasius niger* is near 1 (search extract, unverified). Most army ant queens mate with about 20 males (Barth 2014) |
| How much genes change, key 3 | 0 to 1 | No match. Ours is far faster, so that people can see it |
| Winter, key 17 | **off**, on | Mixed: colony size did not predict worker survival over a mild winter ([Honorio 2021](https://doi.org/10.3390/insects12050379)) |

With several queens or mates, each egg draws one of each, evenly. More mates make sisters differ more.

## Evidence

- **One queen works.** Measured, 10 seeds, 6 minutes, rules and network: ants and food within 12% of today's rule. No average gene moved more than 0.003, against up to 0.022 today.
- **So one colony does not evolve while its queen lives.** The page must say so.
- **Correction.** `design.md` says winter makes selection visible. With nests sharing one map's food, it doesn't: better foragers ended ahead in 55 to 63% of modelled hours, with or without winter. Chance is 50%. Winter gives seasons and lost nests, not proof of evolution. Valleys was meant to give that proof. It [failed its rule](../scenarios/README.md#valleys-valleysmjs) on 2026-12-29.

# B. The lab

## What exists already

- `design.md` section 4: the brain interface, limits, recording, sandbox.
- `arena-scoring.md` section 5: if-then rules, "format 2".
- `arena-league.md`: who ranks best in fixed worlds.

The Arena asks **"who is best?"**. The lab asks **"what does this change do, and are we sure?"**. It uses the same engine, entries and recordings.

## Five ways to plug in

| | Way | State |
|---|---|---|
| 1 | **Rules**: if-then sentences | If-then rules (format 2) run in matches; the page takes a pasted answer but has no editor |
| 2 | **Network**: paste genes trained elsewhere | Works now, brain kind 1 |
| 3 | **Program**: 64 steps, no loops | `design.md` stage 8 |
| 4 | **Language model in the page** | Removed (history below; see `research/browser-ai.md`) |
| 5 | **Your own program or model, on your computer** | Idea, not built |

**History: in-page models chose a letter, not JSON.** On a real graphics card, the former default model gave 1 valid JSON answer in 5, at 4 to 23 seconds each, so the page was changed to offer six lettered choices instead. The in-page model was later removed (see `research/browser-ai.md`).

**Way 5 (idea, not built), both directions:**

- **The page asks your program (not built).** You would type an address and press Connect. Only `localhost` and `127.0.0.1` would be accepted. The page would send `{ "v": 1, "tick", "words", "stats", "choices": [{ "id", "text" }] }` and expect `{ "choice": "C" }`. A small adapter could do the same for [Ollama](https://docs.ollama.com/api/openai-compatibility) and llama.cpp (both MIT). You would use the page from `./play`: it is served from 127.0.0.1, which [Ollama accepts by default](https://docs.ollama.com/faq) (untested). A public page would need extra settings, and [Chrome asks permission](https://developer.chrome.com/blog/local-network-access).
- **Your tool runs the lab.** `node lab/run.mjs question.json` prints the result as JSON. Later the same three actions (list measures, run, read a result) are offered through the [Model Context Protocol](https://blog.modelcontextprotocol.io/posts/2026-07-28/), a common way for AI agents to use tools. An agent can then ask its own questions.

## The experiment page

1. **Ask:** one question, one main measure, chosen before the run.
2. **Two versions, A and B.** The page lists every difference. More than one shows: "You won't know which change did it."
3. **Run:** the same 20 seeds for both, two worlds side by side.
4. **Answer:** the average difference with its 95% range, from resampling whole seeds. "Yes" if the range leaves out 0. Otherwise "We can't tell; if there is a difference, it is probably smaller than X."
5. **Other measures** are listed as "also seen, not tested".

**An AI is compared with three others:** no adviser, the scripted one, and **the same choices drawn at random**. Beating random is the least it must do. Outside models run each seed three times, because their answers vary.

**Worked example (measured, 20 seeds, 2 minutes).** Does scent help ants choose the nearer of two equal heaps?

> **No, the opposite.** With scent, 76% of the food came from the nearer heap; without it, 88%. Difference: -12 points, range -13 to -11, in 20 of 20 seeds. Also seen: with scent the colony brought home about half as much food again.

A likely reason, not tested: scent also keeps the far trail alive.

## Group behaviours

| Behaviour | Measure |
|---|---|
| **Trail forming** | Share of outside ants on the path between nest and food |
| **Choosing the nearer food** | Share of loads from the nearer of two equal heaps |
| **Following moved food** | Seconds until half the loads come from the new place |
| **Recovery** | Seconds until deliveries are back at 90%, after half the ants are removed |
| **Division of work** | How much likelier an ant is to have the same job 30 s later than the mix of jobs predicts. 0 is none, 1 is fixed |

Each is shown with a plain sentence and compared with the same colony with one rule switched off.

## Save and share

- **A question file:** both versions, seeds, measure.
- **A result file:** also the engine's fingerprint, every seed's values and hashes. Anyone can run it again.
- **A link** holding the question after `#`, so it needs no server.
- For ways 4 and 5, the recorded commands. Never an address or a key.

# Build order

| # | Step | Passes when |
|---|---|---|
| 1 | **One queen**: key 9 = 2, the page's default. Built, and the default | 10 seeds, 6 minutes: no average gene moves over 0.005; ants and food within 20% of today; `survive` passes |
| 2 | **Lab on the command line** | The worked example repeats. A against A says "can't tell" in 18 of 20 seed sets |
| 3 | **Lab page and link** | A newcomer repeats the example in 5 minutes. The link gives the same numbers |
| 4 | **A nest splits**, dead queens replaced | Tests in `founding.md` |
| 5 | **Your own program**, random-choice control | A 20-line sample steers a colony. Late, wrong or huge answers change nothing. No request before Connect |
| 6 | **Lone queens, keys 15 and 16, family tree** | With key 3 at 0, every worker gene is the average of one queen set and one mate. Four mates spread sisters wider than one in 9 of 10 |
| 7 | **Agent tools** | An agent repeats the example without reading the code. Partly built: five page tools exist ([`webmcp.md`](webmcp.md)), the lab example does not |
| 8 | **Valleys** as a lab question | `design.md` stage 1 test |
| 9 | **Winter** | Nests that can't pay shrink or die; others live |

Defence steps 1 to 4 fit after step 4; war after step 6.

**Staged plan in `design.md`:** stage 1 becomes step 8. Stage 7 becomes steps 1, 4 and 6. Stage 6 loses its claim about selection. The lab is new.

**Contract:** key 9 gains 2, "one queen", only before the first step. Eggs then follow rules 1 to 6. New export `ant_read_queen(handle: u64, colony: u32, mut out: [f32]) -> u32` gives A, B and M, 216 numbers. Network requests: add "and an address on the visitor's own computer, after they press Connect".

**Least sure:** whether averaged network weights still work after many queens; whether any small model beats random choices.
