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
- While an issue labelled `stop` is open, only a pure revert merges, and the release workflow releases nothing new (a named-tag rollback still works).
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

You can make, check and play a colony setup on your own machine: see [arena/README.md](arena/README.md).
A shared ranking is designed in [docs/arena-league.md](docs/arena-league.md) and not built yet.

## Security

Do not open a public issue with the details of a security problem. See [SECURITY.md](SECURITY.md).
