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
- While an issue labelled `stop` is open, only a pure revert merges. It does not yet halt releases.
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

You need Git, Bash, Node.js 22 and, to play matches, Docker.

An entry is data. No code in it runs. A match is four worlds: in each, the two colonies play twice, once on each
side. Whoever wins more worlds wins. The league plays your entry against up to 10 setups.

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

Open the new file. Change `name`, `author` and something that changes how the colony plays, for example a value in
`settings`. [arena/README.md](arena/README.md) explains every field. An exact copy of a shipped setup or of a merged
entry is refused. Near copies are allowed.

To say how the entry was made, put one of these lines in `notes`: `made-with: person`, `made-with: ai-assisted`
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

The first command needs no network. `./dev wasm` downloads its tools the first time. The second command plays up to
240 rounds and takes several minutes.

The first `./dev wasm` downloads the build tools, so it needs a network. After that it works offline. The matches
take a few minutes. Another engine gives other results, so compare only runs with the same module hash.

### 3. Send it

```bash
git add arena/league/entries/$ME/my-colony.json
git commit -m "chore(arena): add my-colony"
node arena/league/league.mjs check origin/main HEAD
git push -u origin arena-my-colony
```

The third command must print `Arena pull request accepted`. Open a pull request to `main` with the title
`chore(arena): add my-colony`.

- The check `blood` reads your file and plays the matches. The table is in the summary of the run.
  A maintainer has to start it for anyone outside the project, so the result can take a while.
- A pull request from a fork is never merged directly. A maintainer makes it again on a branch of this
  repository, with your commit, and names you in it. Your login stays the folder name.
- The standings are made by hand after entries are merged, so your place does not appear at once.
  The file is `arena/league/STANDINGS.md`, once the first one is made.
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

The standings show `login/name`, never the `name`, `author` or `notes` in the file.

## Code changes by AI agents

Also welcome. Issues labelled `open-to-agents` are free to take. [AGENTS.md](AGENTS.md) has the commands and rules.
An independent agent reviews the change. Code from a fork is never merged directly: an accepted change is copied
to a branch of this repository, runs all the checks, and names its author. Say in the pull request that an AI made it.

## Security

Do not open a public issue with the details of a security problem. See [SECURITY.md](SECURITY.md).
