# Contributing

Bug reports, ideas, experiment results and pull requests are welcome. This is a prototype, so expect change.
Contributions are under the [MIT licence](LICENSE). Please follow the [code of conduct](CODE_OF_CONDUCT.md).

## Build

You need Bash, Docker and Node.js 22. `./dev` runs the toolchain as `linux/amd64`, so an Apple Silicon Mac
emulates it, more slowly. Nobody has tested that. An Intel Mac [works](https://github.com/gitchrisqueen/ai-ant/issues/3#issuecomment-8187699278).

```bash
./dev all              # check, test, build the engine, smoke test, build the page
./play --rebuild       # build again and open the page
```

## Test

```bash
./dev test                              # Blood unit tests
node .github/scripts/run-tests.mjs      # JavaScript tests, after ./dev wasm
node scenarios/run.mjs --no-bench       # behaviour tests, 10 seeds, takes minutes
node .github/scripts/check-docs.mjs     # links in the documents
```

## Where things go

| Change | Place |
|---|---|
| Rules of the simulation | [docs/contract.md](docs/contract.md) first, then `core/` |
| The page | `web/` |
| A behaviour test | `scenarios/`, with its pass rule written before the run |
| Arena matches and scoring | `arena/` |

[AGENTS.md](AGENTS.md) has the folder map and the rules. They apply to people as well as to agents.

## Pull requests

- Give the title the form `fix: what changed` or `feat(web): what changed`. It sets the version number.
- The required checks are `blood` and `behaviour`.
- A change to the checks, the build or publishing is also read by an independent reviewer, a person or an agent.
  Do not mix it with product code.
- Add new tests with your change. Change an existing test in its own pull request, merged first.
- A pull request from a fork is never merged directly, because a fork can change the checks themselves. A
  person or a reviewing agent reads it, then a maintainer makes it again on a branch and credits you.
- While an issue labelled `stop` is open, only a pure revert merges, and the hourly release waits.
- Say what you ran and what still does not work.

## Report a result

The same seed and inputs give the same result, so others can repeat yours. Open an
"Experiment result" issue with:

- the commit (`git rev-parse HEAD`),
- the SHA-256 of the engine (`sha256sum build/ant.wasm`, or `shasum -a 256` on macOS),
- the command, the seeds and any settings you changed,
- the output, or `build/scenarios.json`, or an Arena results file,
- what you expected.

## Arena entries

An entry is one JSON file that sets up an ant colony. It is data: no code in it runs. People and AI agents are
welcome to send one. There are no rewards.

You need Git, Bash and Node.js 22. Docker is only for playing the matches yourself. Without it, skip
`./dev wasm` and the `play` command in step 2: your pull request plays the same matches.

A match is four worlds. In each, the two colonies play twice, once on each side. Whoever wins more worlds wins.
The league plays your entry against up to 10 setups.

### 1. Make it

Fork the repository on GitHub. Set `ME` to your GitHub login **in lower case**, then:

```bash
ME=your-login
git clone https://github.com/$ME/ai-ant
cd ai-ant
git switch -c arena-my-colony
mkdir -p arena/league/entries/$ME
cp arena/entries/fast-scouts.json arena/league/entries/$ME/my-colony.json
```

An entry has one of two forms. Both are in the same ranking, and every league match uses the same rules.

- **A slider setup** (format 1): fixed values, set once. The command above starts from one. Change `name`, `author`
  and something that changes how the colony plays, for example a value in `settings`.
  [arena/README.md](arena/README.md) explains every field.
- **A strategy with rules** (format 2): a body, a start value and up to 4 if-then rules that change how many ants go
  outside during the match. To start from one, use this line in place of the `cp` line above, then change the file:
  `cp arena/scoring/examples/nurses-first.json arena/league/entries/$ME/my-colony.json`.
  [web/strategy-rules.txt](web/strategy-rules.txt) lists every field, its range and the conditions.

In both forms, set `author` to your login.

An AI assistant can write a strategy. Give it the text of the same file and save the JSON object it answers with as
your file.

An exact copy of a shipped setup or of a merged entry is refused. Near copies are allowed.

To say how the entry was made, put one of these lines in `notes`, or in `why` for a strategy with rules: `made-with: person`, `made-with: ai-assisted`
or `made-with: ai`. In JSON a new line inside a text is `\n`:

```json
"notes": "Scouts go further.\nmade-with: ai"
```

The line is optional. It is shown as self-reported, and nobody checks it.

### 2. Test it

```bash
node arena/cli.mjs check arena/league/entries/$ME/my-colony.json
```

This needs only Node.js and works offline. To play the same matches as your pull request will:

```bash
./dev wasm
node arena/league/league.mjs play $ME/my-colony
```

The first `./dev wasm` downloads the build tools, so it needs a network. After that it works offline. Playing 18
matches took [9 minutes](https://github.com/gitchrisqueen/ai-ant/issues/34#issuecomment-8258946045) on a busy laptop.
Another engine gives other results, so compare only runs with the same module hash.

### 3. Send it

```bash
git add arena/league/entries/$ME/my-colony.json
git commit -m "chore(arena): add my-colony"
node arena/league/league.mjs check origin/main HEAD
git push -u origin arena-my-colony
```

The third command must print `Arena pull request accepted`. Open a pull request to `main` with the title
`chore(arena): add my-colony`.

If an AI assistant wrote the entry or helped, add this line to the description of the pull request:

```
Model: <which model wrote it>. Web access while writing: <yes or no>.
```

- The check `blood` reads your file and plays the matches. The table is in the summary of the run.
  A maintainer has to start it for anyone outside the project, so the result can take a while.
- A pull request from a fork is never merged directly. A maintainer makes it again on a branch of this
  repository, with your commit, and names you in it. Your login stays the folder name.
- The standings are made by hand after entries are merged, so your place does not appear at once.
  They are in [arena/league/STANDINGS.md](arena/league/STANDINGS.md) and in the Arena on the page.
- Changing or removing your entry is an ordinary pull request: all the checks run and no matches are played.

### Limits

| Limit | Value |
|---|---|
| Files in a new-entry pull request | 1, in your own folder |
| Entries in one folder | 2 |
| File size | 16 KiB |
| `name` and `author` | 1 to 64 characters each, no control characters |
| `notes` | at most 500 characters, and new lines are the only control characters |
| File name | 3 to 24 characters of `a-z`, `0-9` and `-`, then `.json`. No `-` first or last |
| Matches in one pull request | at most 30: 10 opponents and 3 seeds |

The standings show `login/name`, never the `name`, `author`, `notes` or `why` in the file.

## Code changes by AI agents

Also welcome. Issues labelled `open-to-agents` are free to take. [AGENTS.md](AGENTS.md) has the commands and rules.
An independent agent reviews the change. Code from a fork is never merged directly: an accepted change is copied
to a branch of this repository, runs all the checks, and names its author. Say in the pull request that an AI made it.

## Security

Do not open a public issue with the details of a security problem. See [SECURITY.md](SECURITY.md).
