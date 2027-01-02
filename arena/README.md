# AI_ANT Arena

Compare ant colony setups head-to-head across many seeds, rate them with uncertainty, and replay any results file to verify every match hash.

`arena/index.js` is plain JavaScript with no dependencies and runs in both Node.js and browsers (using the engine object returned by `loadEngine` from `scenarios/host.mjs`).

A shared ranking of entries made by other people is in [`league/`](league/README.md). It also times five tasks.

## Quick start

To enter the league, follow [the steps in CONTRIBUTING.md](../CONTRIBUTING.md#arena-entries).
Keep your own files in `build/`, for example `build/my-colony.json`. A file in `arena/entries/` plays as a shipped setup.

### 1. Make an entry

An entry is a single JSON file (at most 16 KB, valid UTF-8 without NUL bytes or duplicate keys, plain data only — no code runs). The machine-readable schema is published in [entry.schema.json](entry.schema.json), though JSON Schema cannot express the file size limit, valid UTF-8 without NUL bytes, or the ban on duplicate keys, so passing the schema alone does not mean a file is accepted — run `node arena/cli.mjs check` to verify it:

```json
{
  "format": 1,
  "name": "my-colony",
  "author": "your-name",
  "brain": 0,
  "settings": { "5": 0.75, "6": 1.2, "7": 0.55 },
  "notes": "One plain sentence describing the idea behind this entry."
}
```

- `format` (required): `1`
- `name` (required): 1–64 plain single-line characters
- `author` (required): 1–64 plain single-line characters
- `brain` (required): `0` (hand-written rules) or `1` (10-4-3 tanh neural network)
- `genes` (optional): array of exactly 72 finite numbers:
  - `0..7` in `[0, 1]`: speed, sensing distance, sensing angle, turn rate, wander, scent strength, pull toward scent, trail scent output
  - `8..66` in `[-4, 4]`: network weights and biases (`40 + 4` hidden, `12 + 3` output)
  - `67`: reaction to foreign scent. The engine has it, but the Arena reserves it: it must be `0`
  - `68..71`: unused, must be `0`
- `settings` (optional): per-colony keys only (`"5"` forager share in `[0, 1]`, `"6"` scent strength in `[0, 2]`, `"7"` brood feed share in `[0, 1]`). World keys (`1..4`, `9`) and starting adults (`8`) are refused.
- `notes` (optional): plain text, up to 500 characters.

Shipped baselines live in `arena/entries/`:
- `default-rules.json`: default rules brain (`brain: 0`) with engine defaults
- `default-network.json`: default neural network (`brain: 1`) with engine defaults
- `trail-harvesters.json`: strong scent trails and close trail following
- `fast-scouts.json`: fast, wide-ranging scouts with heavy brood feeding
- `cautious-keepers.json`: slower movement with more ants kept inside the nest
- `everything-at-maximum.json`: every number at the top of its range, the simplest plan to compare a setup with

## Four rounds, in the page

In the Arena, **Play four rounds** plays both sides and then each setup alone, in one of four worlds: Meadow, Far side,
Two routes, or Feast and famine. **Play all four worlds** does so in each; who wins more worlds wins. The two rounds
against each other decide the winner; the solo scores are shown beside it. See
[the contract](../docs/contract.md#four-rounds-page). The command line has no such command yet.

## Let an AI assistant set up a colony

```bash
node arena/cli.mjs brief                 # the rules: paste them into any AI assistant
node arena/cli.mjs setup answer.json     # its saved reply, turned into an entry
```

The assistant answers once, with a JSON object that names the options of [options.js](options.js). Text and code marks
around the object are ignored. A number left out gets its default, and `setup` names it. With no `body` number at all,
the entry has no genes and the seed draws the founders, as with the page's sliders. A list, a second object, braces in
the words around it, a name written twice, an unknown name or a value out of range is refused, with a message you can send back to
the assistant. The result is a normal entry (format 1, brain 0).

Nothing here shows that an assistant plans well. `node arena/ai-setup-pass.mjs` compares answers with random setups and
with `everything-at-maximum`; its saved answers go in [test/ai-answers](test/ai-answers/README.md).

### 2. Check an entry

```bash
node arena/cli.mjs check build/my-colony.json
node arena/cli.mjs check --json build/my-colony.json
node arena/cli.mjs check --json -- --file-starting-with-dashes.json
```

Refuses unknown fields, duplicate keys, wrong lengths, out-of-range numbers, control characters, and oversized files. Duplicate keys make an entry ambiguous and are refused by `check` (both text and `--json`) and by `run`.

Pass `--` before file names that start with `-` or `--`; unknown options before `--` exit with code `2` and print usage.

With `--json`, `check` prints one JSON object per file on its own line to stdout and exits `0` when all files pass or `1` when any file fails (exits `2` on usage errors or if no files are given). The lines come in the order the files were given; they do not name the file:

```json
{"ok":true,"hash":"...","errors":[]}
{"ok":false,"hash":null,"errors":[{"code":"invalid_value","field":"brain"}]}
```

`--json` output never repeats text from the entry (names, authors, notes, keys, or values). Every error has a fixed `code` from `file_not_found`, `read_error`, `empty_input`, `too_large`, `invalid_utf8`, `nul_byte`, `invalid_json`, `duplicate_key`, `not_object`, `unknown_field`, `missing_field`, `invalid_type`, `invalid_value`, `empty_string`, `too_long`, `invalid_chars`, `wrong_length`, `out_of_range`, or `invalid_entry`, and a fixed `field` name (`format`, `name`, `author`, `brain`, `genes`, `genes[0]`..`genes[71]`, `settings`, `settings.5`, `settings.6`, `settings.7`, `notes`, or `null` for file/root errors).

### 3. Play a tournament and verify the results

A run needs the engine. In a fresh clone, build it first with `./dev wasm` (it needs Docker).

```bash
# Quick check (10 paired seeds, 20 games per pair):
node arena/cli.mjs run --out results.json

# Reported ranking (25 paired seeds, 50 games per pair):
node arena/cli.mjs run --report --out results.json

# Replay every match and verify all ant_hashes, scores, entry hashes, and rankings:
node arena/cli.mjs verify results.json
```

Pass `--module <path>` to target a specific `.wasm` or JS engine, or `--fake` to run against the deterministic test stand-in in `arena/test/fake_module.mjs`.

### 4. Tune an entry (without reporting the training score)

```bash
node arena/tune.mjs --brain 0 --steps 12 --out build/my-tuned.json
```

`tune.mjs` optimizes on `--train-seeds` only, enforces that `--test-seeds` are strictly disjoint, and reports the **held-out test seed result** (with a paired bootstrap 95% confidence interval against the starting baseline) as the result.

### 5. Run the tests

```bash
node --test arena/test/arena.test.mjs
```

## Strategies with rules

Entry format 2 is a body and up to 4 if-then rules that set the share of ants outside. It is described in
[scoring/README.md](scoring/README.md#strategies-entry-format-2). The page and `arena/cli.mjs` read it.
A match with such an entry is played with rules 2 ([contract](../docs/contract.md#strategies-with-rules)).
Format 1, above, is unchanged.

The page's button "Copy the instructions for your AI" copies [`web/strategy-rules.txt`](../web/strategy-rules.txt).

```bash
node arena/score-answers.mjs answers/     # each *.json against 50 random strategies, on new seeds
node arena/measure-senses.mjs             # the usual values of the four senses, as the rules text gives them
```

`node arena/strategies-pass.mjs` searches for the best strategy and the best fixed setup and compares them on new seeds
(the pass test of issue 72). It takes CPU hours. The plan and the pass rules are at the top of the file.

To compare model answers on hidden worlds, see the [benchmark baselines](bench/README.md).

## How the score and ranking work

- **Match:** two colonies share one world and its food for a fixed number of ticks (default `7200` ticks = 240 simulated seconds, two average adult lives of 120 seconds; [why](../docs/research/match-length.md)). World settings and mutation rate are identical for both colonies. Each colony has one queen who lays every egg; a setup's `genes` are all her gene sets. A results file made when workers bred by default does not replay to the same result on this engine.
- **Swapped sides:** every unordered pair plays every seed twice, swapping colony 0 and colony 1.
- **Match score:** a colony that is alive (has at least one adult or brood: `stats[1] + stats[2] + stats[3] + stats[4] > 0`) beats one that has died out (`0` adults and `0` brood). If both are alive, higher total food delivered (`stats[10]`) wins. A win is `1` point, a draw is `0.5`, a loss is `0`.
- **Rating & uncertainty:** `runTournament` fits a **Bradley-Terry MLE** model with a small symmetric Laplace prior (`0.5` pseudo-draws per pair, keeping unbeaten entries finite), displayed on the **Elo scale** with `default-rules` anchored at `1000`. Plain points are also kept in the results file.
- **Confidence intervals & inconclusive pairs:** uncertainty comes from a **paired-seed cluster bootstrap** that resamples whole seeds (keeping the two side-swapped games together), stored in `eloCi`, `pointsCi`, `rateCi`, and `eloDiffCi` alongside `confidence` (default `0.95`). Two entries are only ordered when the bootstrap interval of their Elo difference excludes `0`; otherwise both entries show a rank range marked `not separated` (e.g. `2-3 (not separated)`) and list each other under `Not separated from`. Note that these pairwise intervals and rank ranges are marginal per-pair intervals at the stated confidence level, not a simultaneous joint claim across all pairs.

## Limits and known fairness risks

1. **No-activity survival edge case:** under the current contract rule, any surviving colony beats a colony that died out, even if the survivor delivered `0` food. On harsh worlds where active colonies starve out, a passive entry that keeps ants inside the nest (`settings["5"] = 0`, `settings["7"] = 0`, low speed) could win by conserving its starting store without foraging.
2. **Short-horizon brood skipping:** if matches are much shorter than an adult lifespan (e.g. `1800` ticks = 60 s), setting `settings["7"] = 0` (feeding no brood) and `settings["5"] = 1` (all ants foraging) can boost short-term food delivery at the expense of long-term survival. At the start length of `7200` ticks a plan without brood gained nothing in league matches. At `3600` it gained 42 points ([match length](../docs/research/match-length.md)).
3. **Engine tick-order / side bias:** if the engine updates colony 0 before colony 1 on shared food pickups, colony 0 can have a small edge on any single game. Swapping sides on every seed cancels symmetric bias in aggregate, and `node arena/cli.mjs fairness` tests mirror matches (`A` vs `A`) directly to expose any remaining bias.
4. **Public-seed overfitting:** tuning on the same seeds used to rank will overstate strength. Compute classes, sandboxed WASM brains, and recorded AI strategist runs are intentionally left for later milestones. Hidden worlds made from a secret key exist in [`bench/`](bench/README.md), and the page has four worlds.
5. **Untrusted entries are data only:** `checkEntry` limits size and string length and rejects unexpected fields, but callers rendering entry names/notes in a web page must always insert them as plain text (`textContent`), never HTML (`innerHTML`).

## Using `arena/index.js` in JavaScript

```js
import { loadEngine } from "../scenarios/host.mjs";
import { checkEntry, createMatch, playMatch, runTournament } from "./index.js";

const engine = await loadEngine(wasmBytes);
const checked = checkEntry(jsonString);
if (!checked.ok) throw new Error(checked.error);

// Steppable match for browser UIs (yield between chunks, cancel anytime):
const live = createMatch(engine, entryA, entryB, { seed: 101, ticks: 7200 });
while (!live.step(60).done) { /* yield to browser frame */ }
const match = live.result();

// Or run to completion synchronously:
const direct = playMatch(engine, entryA, entryB, { seed: 101, ticks: 7200 });
const tournament = runTournament(engine, [entryA, entryB], { seeds: [101, 202] });
```
