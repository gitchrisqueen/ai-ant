# The Arena league

The first, small part of the [league design](../../docs/arena-league.md). One command, `league.mjs`, with three jobs.

| Command | What it does |
|---|---|
| `node arena/league/league.mjs check <base> <head>` | Says which lane a change is in, and whether an entry change is accepted |
| `node arena/league/league.mjs play <login>/<name>` | The matches an entry pull request plays |
| `node arena/league/league.mjs standings` | Everyone against everyone, written to `standings.json` and `STANDINGS.md` here |

`play` and `standings` need `build/ant.wasm` (`./dev wasm`). `--jobs <n>` sets the matches at once; the default is 2.

## A match

Every league match is played with [rules 2](../../docs/contract.md#strategies-with-rules): ants pay for their body,
brood needs nurses, and a full meal costs more. So both entry formats share one ranking. The league rules number is 3:
it changed from 2 when every match moved to rules 2, and older results do not compare with these.

A match is the one of [the Arena page](../../web/arena-rounds.js): four worlds, and in each world the two setups play
twice, once on each side. In a world, the better of food, colony size and long lives over both sides wins; closer than
2% is a draw. Whoever wins more worlds wins the match. The page also plays each setup alone. Those rounds never decide
a match, so the league does not play them.

Before anything is ranked, the played rounds are compared with the schedule: each seed, world and side exactly once.
A missing or doubled round stops the run and is named.

Every result names the engine (its SHA-256) and the league's rules number. Results that differ in either are never
ranked together.

## Entries

An entry is one file, `entries/<login>/<name>.json`, in one of the two formats of [the Arena](../README.md):
a slider setup (format 1) or a strategy with rules (format 2).
The folder is the author's GitHub login in lower case. The name is 3 to 24 characters of `a-z`, `0-9` and `-`.
One folder holds at most 2 entries.

A pull request that adds one new entry takes the light lane: it is checked and plays its matches. It may change
nothing else, also no delete and no rename. The new file is a plain file (Git mode 100644). From a fork, the folder
must be the author's own. A branch in this repository may use any folder, so that a maintainer can make a fork's pull
request again.

A pull request that only changes entries, only removes them or only renames them is an ordinary pull request with the
full checks, and it plays no matches.
The JavaScript tests hold every entry in the repository to the format and to the copy rule.

## Copies

An exact copy is refused. Two setups are the same when everything that changes play is equal: the brain, the genes
that brain reads, settings 5, 6 and 7 (a setting left out counts as its default), and the rules of a strategy. The
name, author, notes and why do not count. So a strategy with no rules is a copy of the slider setup with the same
genes and settings. The entry is compared with the shipped setups and with every entry on the base branch.

Near copies are allowed. A setup that differs by a very small number is a new setup.

## Limits of one entry pull request

- At most 10 opponents and 3 seeds: 30 matches, which are 240 rounds.
- Opponents are the top of `standings.json`, then the setups in `arena/entries/`, then other entries by folder and file name.
  A `standings.json` made by another engine or rules number, or with one bad row, is ignored.

## Standings

Run `standings` by hand after entries are merged, and commit the two files by pull request. Nothing runs it on a timer.
It plays every match again each time, so results of two engines are never mixed. The same code, entries and engine
and date give the same bytes (`--date` sets it). It has no result cache, and each pair of setups plays 10 matches
(80 rounds), so the work grows with the square of the number of setups.

A setup is shown as `login/name`. The `name`, `author` and `notes` in its file are never printed or written.

The Arena view of the site shows `standings.json` under "Standings".

## How an AI is named

An entry may hold one of these lines in `notes`: `made-with: person`, `made-with: ai-assisted`, `made-with: ai`.
The standings show it as self-reported. Any other text is shown as `not said`.

## Not built

Scores against hidden worlds, early stopping, a daily run, and a check for near-copies.

