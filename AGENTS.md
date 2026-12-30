# AGENTS.md

AI_ANT is an ant colony simulator: an engine in Blood (pre-alpha, pinned to v0.0.25) compiled to
WebAssembly, a plain JavaScript page, an Arena where setups compete, and behaviour tests. Prototype.

## Folders and dependencies

| Folder | What it is | Used by |
|---|---|---|
| `core/` | Engine and brains (Blood) | the built module: `web/`, `arena/`, `scenarios/` |
| `scenarios/` | Behaviour tests, benchmark, `host.mjs` loader | `web/`, `arena/`, CI |
| `web/` | Home page (`home/`, at `/`), simulation (at `/simulation/`) and site build | releases, GitHub Pages |
| `web/strategist/` | Optional scripted strategist and decision recorder for one colony | `web/` |
| `arena/` | Entries, matches, ratings | `web/` |
| `smoke/` | Smoke test of the built engine | `./dev smoke` |
| `assets/` | Sprite sheets and the script that draws them | `web/` |
| `bench/` | Frame-time benchmark of the drawing code (`./dev bench`) | developers |
| `docs/` | `contract.md` (specification), `research/` (sources) | everyone |
| `tools/release/` | Release tooling and site checks | `.github/workflows/release.yml` |
| `tools/gate/` | Merge gate, defaults check, browser check | CI, the merging agent |
| `.github/` | CI, releases, Dependabot | GitHub |

## Commands

Run from the repository root. Needs Bash, Docker and Node 22. Times are from one Linux x86-64
machine with the toolchain image already built. The first run also builds the image (about a minute).

| Command | What it does | Time |
|---|---|---|
| `./dev check` | Blood check of `core/` | 2 s |
| `./dev lint` | Blood lint of `core/`, failing on any advice | 2 s |
| `./dev test` | Blood unit tests | 2 s |
| `./dev wasm` | `build/ant.wasm` from `core/` | 25 s |
| `./dev smoke` | Module from `core/`, then a short two-colony run of it | 30 s |
| `./dev site` | Module plus `build/site/` and `build/ai-ant.html` | 18 s |
| `./dev all` | All of the above | about 1 min |
| `./play` | Serve `build/site/` on 127.0.0.1 and open the simulation (`--rebuild` builds first) | |
| `node .github/scripts/run-tests.mjs` | Every JavaScript test. Needs `./dev wasm` first | a few s |
| `node scenarios/run.mjs --quick --no-bench` | Smoke run of behaviour tests | 20 s |
| `node scenarios/run.mjs --no-bench` | Behaviour tests, 10 seeds | 5 min |
| `node tools/gate/browser-check.mjs --serve build/site --expect-commit "$(git rev-parse --short HEAD)"` | The built pages in an installed Chrome. After `./dev site` | under 1 min |
| `tools/gate/verify-pr.sh <number>` | The merge gate, from a clean `main`. `--help` has its needs (`CHROME`, `CHROME_FLAGS`) and the clean-up after a kill | about 10 min |
| `node .github/scripts/check-docs.mjs` | Relative links, and `CLAUDE.md` beside each `AGENTS.md` | 1 s |
| `npm ci --ignore-scripts --prefix tools/release && bash tools/release/dry-run.sh` | Which version a fix, feature or breaking change gets. Needs Node 26.13 or later | under 1 min |

`./dev` gives its containers at most 3 CPUs and 4 GB (`AI_ANT_CPUS`, `AI_ANT_MEMORY`).

## Rules

- `docs/contract.md` is the specification. Change it first, then the code.
- Check `docs/scope.md` before proposing a new mechanism.
- A result is fully decided by the seed and inputs. Draw every random number from the world's seed.
- Never loosen a pass rule to make a test pass. A failing test is a result to report.
- No invented numbers. A number in text has a source in the repo or a commit.
- No personal data, secrets or private paths.
- Commit and pull request titles use the conventional form (`feat:`, `fix:`, `docs:` …). They set the version.
- One builder per folder at a time. Outside your folder, ask for the change.
- One open PR per group: `web/app.js`, `web/index.html`, `web/styles.css`; `core/step.blood`,
  `core/world.blood`, `core/main.blood`; `scenarios/scenarios.mjs`, `scenarios/baseline.json`.
  `docs/contract.md` and `tools/release/published.txt` go with the group of the feature.
- Put new behaviour in a new module and wire it in through those files. Add a test that fails without each bug fix.
- The branch builder resolves conflicts by hand and keeps both sides. Never use `-X ours`, `-X theirs`,
  `checkout --ours` or copy a whole file from an older branch.
- Use `git merge -s ours origin/main` only right after a squash merge of that branch and only when
  `git diff --quiet <merged head> origin/main` confirms equal trees.

## The `main` branch

- Changes arrive only through a pull request. No force-push and no deletion.
- The required checks are `blood` and `behaviour`. Keep those job ids and names in `ci.yml`.
- A PR may be behind `main` once the GitHub up-to-date rule is off. Update it first if files overlap,
  Git reports a conflict, both sides touch the behaviour area, or main's checks or build changed.
- CI and the gate catch recent changes that the merge discards or restores. Name intentional
  replacements in the PR body on a line such as `Replaces: #60, #64`.
- Run `node tools/gate/ready-to-merge.mjs <PR> --head <SHA> --gate-base <SHA>` just before a normal squash
  merge, using the gate's two SHAs. During a stop or red main, use the gate's pure-revert recovery path.
- Review threads must be resolved before merge.
- Squash merge and keep the pull request title as the commit title: CI checks it.
- Releases create tags and GitHub Releases. They never push to `main`.
- The check `behaviour` runs all behaviour scenarios when `core/`, `scenarios/`, `arena/`, `dev` or a
  `Dockerfile` changed, and compares them with `scenarios/baseline.json`.
- A change to the engine's default behaviour raises `defaultsVersion` in `core/defaults.json` and gives a new reason.
- Both checks run the workflow and tests of the pull request itself. So the merging agent also runs
  `tools/gate/verify-pr.sh <number>` from a clean checkout of `main`, and merges only the head it passed.
- A change to what checks, builds or publishes, or to what agents are told (`AGENTS.md`, `CLAUDE.md`, `.claude/`), is
  read by an independent reviewing agent before merging, however green it is. The list is
  `.github/scripts/needs-read.mjs`. The gate does not judge those files.
- The gate refuses to mix them with product code. New tests outside `tools/`, `scenarios/` and `.github/` may go with
  their code. Changing, deleting or
  renaming an existing test or fixture needs its own pull request, merged first.
- `tools/release/published.txt` changes with the product change that adds or removes the published file.
- While an issue labelled `stop` is open, nothing merges but a proven pure revert (`--recovery`). The release
  workflow then releases nothing new. A run for a named tag does not ask, so a rollback still works.
- A pull request from a fork is never merged directly. It is read, then a maintainer makes it again on a
  branch of this repository and credits the author.
- Still open in [issue 25](https://github.com/gitchrisqueen/ai-ant/issues/25) on the release side: finishing a
  half-done release, and an outside watcher.

## Before you say it is done

1. Run `./dev all` and the JavaScript tests.
2. If the engine changed, run all behaviour tests (10 seeds) and report pass and fail with the commit.
3. If the page changed, open it and look.
4. Run `node .github/scripts/check-docs.mjs`.
5. Say what you ran, what failed and what you did not check.

## Skills

Read the file when its job comes up, whether or not your tool loads skills.

- `.claude/skills/blood-lang/SKILL.md`: writing and testing Blood
- `.claude/skills/behaviour-tests/SKILL.md`: running and reading the behaviour tests
- `.claude/skills/arena-setup/SKILL.md`: making and tuning an Arena setup
- `.claude/skills/release/SKILL.md`: versions, releases, Pages, undo

## Known traps

- `./dev` builds the toolchain image only when the tag is missing. After a `Dockerfile` change,
  set `AI_ANT_IMAGE` to a new tag or remove the old image.
- `scenarios/` and `arena/` use whatever is in `build/ant.wasm`. Rebuild after engine changes.
- The scripted strategist does not load from `file://`. Use `./play`, which serves the page.
- `./play` does not rebuild a site that already exists. Use `./play --rebuild` after a change.
- Graft, a code index tool, is optional and local. Version 0.29.0 found no definitions in `.blood`
  files, so it helps only with the JavaScript. Its `graft/` output is ignored by git.
