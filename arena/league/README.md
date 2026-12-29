# The Arena league

The first, small part of the [league design](../../docs/arena-league.md). One command, `league.mjs`, with three jobs.

| Command | What it does |
|---|---|
| `node arena/league/league.mjs check <base> <head>` | Says which lane a change is in, and whether an entry change is accepted |
| `node arena/league/league.mjs play <login>/<name>` | The matches an entry pull request plays |
| `node arena/league/league.mjs standings` | Everyone against everyone, written to `standings.json` and `STANDINGS.md` here |

`play` and `standings` need `build/ant.wasm` (`./dev wasm`). `--jobs <n>` sets the matches at once; the default is 2.

## Entries

An entry is one file, `entries/<login>/<name>.json`, in the format of [the Arena](../README.md).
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
that brain reads, and settings 5, 6 and 7, with a setting left out counted as its default. The name, author and notes
do not count. The entry is compared with the shipped setups and with every entry on the base branch.

Near copies are allowed. A setup that differs by a very small number is a new setup.

## Limits of one entry pull request

- At most 10 opponents, 3 seeds and both sides: 60 matches.
- Opponents are the top of `standings.json`, then the setups in `arena/entries/`, then other entries by folder and file name.
  A `standings.json` made by another engine, or with one bad row, is ignored.

## Standings

Run `standings` by hand after entries are merged, and commit the two files by pull request. Nothing runs it on a timer.
It plays every match again each time, so results of two engines are never mixed. The same code, entries and engine
and date give the same bytes (`--date` sets it). It has no result cache, and each pair of setups plays 20 matches,
so the number of matches grows with the square of the number of setups.

A setup is shown as `login/name`. The `name`, `author` and `notes` in its file are never printed or written.

The Arena view of the site shows `standings.json` under "Standings".

## How an AI is named

An entry may hold one of these lines in `notes`: `made-with: person`, `made-with: ai-assisted`, `made-with: ai`.
The standings show it as self-reported. Any other text is shown as `not said`.

## Not built

Scores against hidden worlds, early stopping, a daily run, and a check for near-copies.
