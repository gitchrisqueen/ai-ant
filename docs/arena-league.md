# Arena league: design

Status on 2027-01-01: proposal of 2026-12-28. A small first part is built and differs from this design: see [`arena/league/`](../arena/league/README.md). The rest is not. To send an entry, follow [CONTRIBUTING.md](../CONTRIBUTING.md#arena-entries). Numbers are **measured** on an 8-core x86_64 machine, **simulated** (a model, not real entries), an **estimate**, or linked. Both scores and the entry format are defined in [`arena-scoring.md`](arena-scoring.md).

What is built: the lane check is `node arena/league/league.mjs check <base> <head>`, not `lane.mjs`. The match, the five tasks and the standings are built. `standings.json` and `STANDINGS.md` sit in `arena/league/` on `main`, and a maintainer runs them by hand. Not built: the daily timer, the budget, the `league-data` branch, `league.yml`, hidden worlds and early stopping.

## What limits runs today

The [budget](#4-budget) below is not built. There is no limit per day and no limit per person. What limits runs today:

- one check per pull request, and a new push cancels the one before;
- at most 30 matches;
- a 12-minute limit on the step that plays them. The first test entry played 18 matches in
  [2 minutes 25 seconds](https://github.com/gitchrisqueen/ai-ant/actions/runs/52992506685);
- a maintainer's approval for each run from outside the project.

CI takes the scripts that choose what runs from the base commit. A pull request can still edit `ci.yml` itself, which is
why the merge gate runs the checks again from `main`.

## The match, since issue 80

[Issue 80](https://github.com/gitchrisqueen/ai-ant/issues/80) changed what a match is, after this proposal was written. Where the two disagree, issue 80 is right. What is built:

- A match is four worlds of 7,200 ticks. In each world the two setups play twice, once on each side. Whoever wins more worlds wins the match; equal is a draw.
- Each setup also plays alone on the Arena page. That is shown there and never decides a match.
- The standings also rank [five tasks](../arena/league/README.md#five-tasks) by time. Each setup plays them alone. Each task has its own places.
- Setups share a place unless one is clearly slower than the leader of its group. The five times are never added up.
- The match ranking counts head-to-head matches only. The second ranking of this proposal, a score against worlds alone, is not built.

The duel matches, match length, gate, round counts and costs below describe the older design. They are not what runs.

## Decisions

1. **Lanes.** The one check, `blood`, sorts pull requests. Exactly one plain file at `arena/league/entries/<your login>/<name>.json` is an Arena pull request. A mix fails.
2. **Security.** A pull request never starts the league. A daily timer on `main` does, with `main`'s code. It reads entries as numbers and publishes only numbers and checked ids.
3. **The run.** Head-to-head matches as above. Not built: starting against the lowest ranks and stopping when it is clear.
4. **Budget.** One run a day, at most 30 minutes of play and 4 entries. Worst case $7.01 a month while private, $0 when public.
5. **Standings.** Data and `STANDINGS.md` live on a branch, `league-data`. The page is built from it. `main` links to it.
6. **Seasons.** A season pins one engine file. A new engine means a new season.
7. **Code entries.** Version 1 takes data only. WebAssembly comes later, in its own table.
8. **Merging.** The owner merges entries by hand, about weekly. Results do not wait for that.

```mermaid
flowchart LR
  pr["Pull request<br>one JSON file"] --> blood["blood check<br>read-only, no secrets"]
  pr -. "read as data, by commit" .-> play
  timer["Timer on main<br>once a day"] --> reserve["1. reserve<br>books today's budget"]
  reserve --> play["2. play<br>read-only token, 30 min"]
  play -- "numbers and ids only" --> publish["3. publish<br>checks every value again"]
  publish --> data["league-data branch<br>results, STANDINGS.md"]
  data --> page["4. standings page"]
  blood --> owner["Owner reads and merges<br>weekly"]
  owner --> main["main"]
```

## 1. Lanes

`blood` is one job and keeps its name. Its first step runs `arena/league/league.mjs check` (this text first said `lane.mjs`), taken from the merge commit's first parent, which is `main`; the later steps ask that step which lane this is. It compares the two commits with rename detection off and prints only fixed codes.

| Pull request | Result |
|---|---|
| One file added, changed or removed in the author's own folder | **Arena:** entry check only, about 1 minute (estimate) |
| Nothing under `arena/league/entries/` | **Normal:** the full `blood` run. If it touches `.github/` or `arena/`, it is marked `LEAGUE_RULES` |
| An entry plus anything else, two entries, or another person's folder | **Refused:** asks to split it |
| Only removals of entries, opened by the owner | **Moderation:** allowed |

**The limit.** GitHub runs a `pull_request` workflow [from the pull request's own merge commit](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target), so one that edits `ci.yml` can fake a green check. An Arena pull request cannot, because it changes no workflow. For the rest: only the owner can merge, the league sorts every pull request again with `main`'s script, and new rules work only once merged. **A green check on a change to `.github/` proves nothing; read the diff.**

**Ownership.** The folder must equal the author's login in lower case. The first merge also stores their numeric GitHub id, so a re-used login cannot take over a folder.

A throwaway prototype passed 21 cases, including a rename, symbolic link, submodule, executable file, upper-case folder, file names with `$(id)` or a log command, and 3,500 files.

*Rejected:* path filters ([a skipped required workflow blocks the merge](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks)); `pull_request_target`, which runs `main`'s copy but holds a trusted token and is now [blocked by default in public repositories](https://docs.github.com/en/actions/concepts/about-actions-policies); required code-owner review, since the owner could not approve their own work.

## 2. Security

| Job | Started by | Token | Strangers' data |
|---|---|---|---|
| `blood` | `pull_request` | Read-only, [no secrets for forks](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) | Yes, may be hostile |
| `reserve` | Timer or owner | `contents: write` | None |
| `play` | `reserve` | `contents: read`, `pull-requests: read` | Read as data by `main`'s code |
| `publish` | `play` | `contents: write` | Result file only, checked again |
| page | `publish` | `pages: write`, `id-token: write` | Published numbers only |

These are all the ways a stranger's text could get in:

| Text | What happens |
|---|---|
| Title, description, branch name, commit message | The league never reads them |
| File path and login | Must match a fixed pattern of `a-z 0-9 - _`. Written without `@` |
| `name`, `author`, `notes` in the file | Never logged, stored or shown by the league |
| Numbers | Type and range checked, then written as numbers |
| Error text | Replaced by a code and a position |

No pull request value is placed inside a shell command. The author's login goes through an environment variable, [as GitHub advises](https://docs.github.com/en/actions/reference/security/secure-use). The league never checks out a pull request. It reads the file by commit through the Git tree, which shows the file mode; the simpler "contents" call [follows symbolic links](https://docs.github.com/en/rest/repos/contents). It uses no shared cache.

**Fix first, found in today's code.** `arena/cli.mjs check` prints text from the file. A field name with a new line and `::warning::` came out as its own line, which is a [log command](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands). A name of `##[error]hi` passed too, and the runner accepts that older form [anywhere in a line](https://github.com/actions/runner/blob/main/src/Runner.Common/ActionCommand.cs). A repeated key also passes, so a reader and the engine can see different values.

**First-time contributors.** GitHub [holds their `blood` run](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks) until a maintainer approves it. The league does not need that run.

*Rejected:* `workflow_run`, which starts a trusted job after a pull request's job. Strangers could then start trusted jobs as often as they push.

## 3. The run

### Shared by both scores

- Ranking worlds are hidden, or drawn after the entry's commit is fixed. The seeds in `arena/index.js` are for practice.
- A match is the one above. This proposal had one of 9,000 ticks, because [skipping brood pays off in short ones](../arena/README.md). The worlds of issue 80 are 7,200 ticks, so that effect is worth measuring.
- Every goal's raw value is stored for every match, so a new formula can re-score without playing.
- Early stopping uses [a betting test](https://arxiv.org/abs/2010.09686) of "this entry is as good as number 10". It stays valid when checked after every batch; [an ordinary test does not](https://arxiv.org/abs/1512.04922). It stops at odds of 10 to 1.
- **Lost** means the test stopped against the entry. **Unclear** means it reached the match limit first; then the full ranking decides and the row says so.

### Best against worlds

A season has 70 worlds. An entry runs alone, 7 worlds at a time, against number 10's stored scores. Clearly behind: it stops and is listed as "below number 10". Otherwise it finishes all 70, because its total needs them. Nobody else plays again. The worlds come from a random season key, kept as a repository secret that gives no access to GitHub. Its fingerprint is published on day one and the key at the season's end, so everyone can then repeat every run.

### Best against others

1. **Gate.** 6 to 12 rounds against number 10 of the duel ranking. At odds of 10 to 1 against, or under 4 of 12 points, it stops and never plays the other nine.
2. **Field.** 3 rounds against each of the nine. At most 78 matches in all.

Rounds rotate through six kinds of world. Spare matches go to suspected circles, then to neighbours whose ranges overlap.

Simulated: this wrongly stops 1% of true top-ten entries, 6% with strong circles. Needing 6 of 12 stops 12% and 20%.

**Listing** needs 33 rounds (66 matches); before that the row says "24 of 66". A rank is a range, "2 to 5": the places in 95% of 1,000 draws from the fitted ratings. In a tight simulated field it was six places wide.

**Fix first:** today's code adds half an imaginary draw to every pair, played or not.

### Rules for both scores

- **Fewer than 10 entries.** The six shipped baselines fill free places, marked "house", and leave as real entries arrive. While a place is free, no entry has to beat number 10.
- **Near-copies.** Ignore values the chosen brain does not use. If the rest is within 2% of another person's ranked entry, refuse it. If it is the author's own, it replaces the old one. One person holds at most 2 places.
- **Trying again.** A new version needs a real change (the same 2% rule) and 3 days. The row shows the number of tries.

### Cost

Processor time on an 8-core x86_64 machine with other work running: about 9.1 s for a duel (3 runs), 2.7 s for a colony alone (2 runs). Runner times are an **estimate**: 1.5 times slower, 2 cores. That looks cautious: the quick behaviour tests took 14 s on a GitHub runner (CI run 52382172080) and 16 s of processor time on that machine, on slightly different commits.

| Per entry | Matches: average / most | Processor minutes here | Runner time (estimate) |
|---|---|---|---|
| Worlds | most 70 | 4.2 | 3.1 min |
| Duels | 58 / 78 | 8.8 / 11.8 | 6.6 / 8.9 min |

**What a rank proves.** On this engine, these worlds and this formula, the entry did about this well against these opponents. It does not prove the best design, a win on other worlds, or a difference between entries whose ranges overlap.

## 4. Budget

| Limit | Value | Enforced by |
|---|---|---|
| League runs | 1 per UTC day | `reserve` records the date before any play. If the date is there, or this is a re-run, it stops |
| Play | 30 minutes with set-up | The job's `timeout-minutes`. The player stops itself at 25; the rest waits |
| Entries | 4 a day, about 13 minutes of worlds | Queue |
| Duels | 100 matches a day, about 11 minutes | Counted before play; the rest waits |
| Per person | 1 waiting, 1 scored version in 3 days | Ledger, by numeric id |
| Accounts under 30 days old | Wait for the owner's label | Queue |
| One match | 60 s, then marked failed | Worker is ended |
| Entry | One file, 16 KiB | Lane script |
| Decision rules, if adopted | Proposal: 64 rules, 4 conditions each, no loops, a fixed list of inputs and operators | Counted before play, so work per tick has a known ceiling |

**Order.** Fewest scored versions this season, then longest wait, then lowest number. A push replaces the waiting version and keeps its place.

**Kill switches.** Jobs run only while the repository variable `ARENA_LEAGUE` is `on`. The workflow can also be disabled. A $0 Actions budget with ["Stop usage when budget limit is reached"](https://docs.github.com/en/billing/how-tos/set-up-budgets) stops any charge.

**Private.** [Pro now includes $18 a month](https://docs.github.com/en/billing/concepts/product-billing/github-actions), which equals 3,000 minutes at [$0.006 for a standard Linux minute](https://docs.github.com/en/billing/reference/actions-runner-pricing). Each job rounds to a whole minute.

| Daily ceiling | Minutes | Cost |
|---|---|---|
| Play, standard runner | 30 | $0.180 |
| Page, standard runner | 5 | $0.030 |
| Reserve and publish, 1-core runner at $0.002 | 8 | $0.016 |
| **Day / 31 days** | 43 / 1,333 | **$0.226 / $7.01 (39% of the allowance)** |

`blood` runs are outside this cap; while the repository is private, only invited people can start them.

**Public.** Standard runners are [free and unlimited](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), with 4 cores. Jobs may last [6 hours, 40 at once on Pro](https://docs.github.com/en/actions/reference/limits). Keep the same cap: the [terms](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features) forbid work unrelated to the project and a burden out of proportion to its benefit. That half an hour of the project's own benchmark fits is my reading, not a ruling.

*Rejected:* a run on each push (strangers would control the bill).

## 5. Standings

| Option | For | Against |
|---|---|---|
| **`league-data` branch (chosen)** | Built-in job token, full history, readable on GitHub | One more branch |
| Automatic pull request | Table sits on `main` | Its checks [wait for a person's approval](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows), or need a long-lived token |
| File made at each release | Simple | Stale between releases |

- **On `league-data`:** `standings.json`, `STANDINGS.md`, the ledger, the season's engine file, one results file per day, and each entry as numbers only. Block force-push and deletion.
- **On `main`:** `arena/STANDINGS.md`, a short fixed page that links to the live table. The README links there. A release can attach that day's table.
- **Page:** the site build turns the data into plain HTML, so the visitor's browser fetches nothing. A push with the built-in token [starts no Pages build](https://docs.github.com/en/actions/concepts/security/github_token), so the league calls the deploy workflow.
- **Token reach:** `contents: write` cannot be limited to one branch. `main` is safe because its rule has no bypass, but the token could move tags. Only `reserve` and `publish` hold it.

**Two ranks, side by side,** for both top tens. `STANDINGS.md` holds both columns, sorted by worlds. The page has a switch, "Against worlds / Against others". The leaders are **Master Keeper** (worlds) and **Duel Champion** (others), shared by everyone whose range includes 1.

**Each row:** both rank ranges, total and rating with their 95% ranges, **one column per goal**, entry, author, engine version, matches, tries, status, and a command that repeats a match. Goal names, units and direction come from a file on `main`. For worlds the command uses a practice world until the season ends.

**Before a merge** the row says only "Pull request 123: would be rank 4". It takes no place, and nobody plays against it. No stranger's words reach the site unread.

## 6. Engine versions

The league plays the season's pinned engine file and builds nothing. The owner starts a season with a pull request that names the engine and formula, at most once a month. The old table is frozen with its engine, so it can still be repeated. Re-ranking 20 entries takes about 5 days of the cap (estimate).

*Rejected:* mixing engines in one table (not comparable), and re-ranking at every release (cost without a reason).

## 7. Entries that hold code

| Step | Accepts | Needs first |
|---|---|---|
| 1 | JSON only: genes, settings, and rules from a fixed list if the scoring design adds them. No text is ever evaluated | Build stages 1 to 6 |
| 2 | A brain as WebAssembly, a portable program format that can reach only what we give it | An engine export that hands out each ant's inputs and takes an action back; a counted work limit; a measured cost |
| 3 | AI models, as recorded commands replayed without the model | A recorder for the command list in the contract |

**Step 2 limits,** from [the benchmark note](research/benchmark.md): no imports, 256 KB, a fixed 4 MB of memory, a counted work limit per tick, and [Wasmtime's repeatable settings](https://docs.wasmtime.dev/examples-deterministic-wasm-execution.html). It runs in a job with no permissions and has its own table and budget.

**Step 3 limit:** a recording fits only the worlds it was made for, so it cannot be ranked on hidden or later worlds. Show it in a separate table on public worlds.

## 8. Moderation and merging

**The owner merges,** in one weekly sitting. A merge puts a stranger's text under the owner's name, and a word filter misses insults, other languages and look-alike letters. Reading one small file takes seconds. Merge the exact commit that was read, with a fixed title:

`gh pr merge 123 --squash --match-head-commit <sha> --subject "chore(arena): add entry 123" --body ""`

The fixed title matters: on `proto/repo-setup`, titles set the version, so a stranger's `feat!: ...` could cause a major release. To remove an entry, the owner deletes its file; the next run drops the row.

*Rejected:* automatic merging. It saves minutes, needs a job that can write to pull requests, and publishes strangers' text unread.

## Attacks and accidents

| # | What happens | What stops it |
|---|---|---|
| 1 | `ci.yml` edited to fake a green check | Not an Arena lane; the owner merges; the league sorts again |
| 2 | Entry plus a small engine change | `MIXED`, fails |
| 3 | Rename, symbolic link, submodule, upper-case path | Renames off, exact pattern, plain file mode only |
| 4 | Thousands of files hide one change | The count is checked first, never the API's list, which [stops at 3,000](https://docs.github.com/en/rest/pulls/pulls) |
| 5 | Log command, shell text, HTML, link or `@name` | Never printed, stored or shown |
| 6 | Hundreds of pull requests or pushes | One timed run, 4 entries, 30 minutes |
| 7 | One person, many accounts | Account age, and unmerged entries take no place. This slows it, no more |
| 8 | Re-run pressed again and again | Needs write access; stops at the ledger |
| 9 | Entry built to be slow | Rules counted, 60 s per match, 30 minutes in total |
| 10 | Tuning on the ranking worlds | Hidden or later worlds, limited tries |
| 11 | File swapped after approval | `--match-head-commit`; a rank belongs to the file's hash |
| 12 | Copy of the leader | The 2% rule |
| 13 | Old login taken by someone else | Stored numeric id |
| 14 | Timer late or [dropped](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows), or off after 60 quiet days | Queue is kept; the page shows the last run date |
| 15 | Crash between play and publish | The day is spent, nothing half-published |
| 16 | `play` is taken over | Read-only token, and `publish` checks every value. False numbers are possible, so anyone can repeat matches |
| 17 | An entry wins by doing nothing | No food scores 0 in both |

## Build plan

Each stage is one small pull request.

| # | Stage | Folder | Passes when |
|---|---|---|---|
| 1 | Safe checker | `arena/` | Hostile files print only fixed codes; repeated keys fail |
| 2 | Lane script in `blood` | `arena/league/`, `.github/` | The 21 cases pass, and one real pull request per lane behaves |
| 3a | Worlds ranking | `arena/league/` | Same input, same output |
| 3b | Duels, after the ant limit per colony | `arena/league/` | The simulation repeats the gate figures; the 241-point newcomer falls inside its range; a perfect record gets a range above zero; a planted circle is marked, equal entries are not; match 101 waits |
| 4 | Queue and ledger | `arena/league/` | 300 invented pull requests give 4 entries; a second run that day plays nothing |
| 5 | `league.yml` | `.github/` | A private week under $0.226 a day; the kill switch works; the token cannot push to `main` |
| 6 | Standings | `web/`, `arena/` | An entry full of HTML changes no byte of the page; both ranks show without JavaScript |
| 7 | Guide, then public | `arena/`, `docs/` | A newcomer enters by the guide alone |
| 8 | Seasons | `arena/league/` | A practice season freezes the old table and stays inside the cap |

## What is not verified

- Whether pushes to `league-data` count as activity for the 60-day rule.
- The simulation assumes ten incumbents 40 points apart and independent matches. Match times come from the old engine.
- `origin/proto/repo-setup` (562df35) had the new CI file but no release or Pages workflow yet. How the league calls the Pages deploy depends on that file.

All linked pages were opened on 2026-12-28.

## Draft of `arena/CONTRIBUTING.md`

This is the full text. It describes the league after stage 7. Every command in it was run in a fresh clone, with a local copy standing in for the fork.

````markdown
# Enter the Arena

Design an ant colony, open a pull request with one file, and see how it ranks the next day. An entry is data, not code. You need Git, Bash, Docker and Node.js 22.

## 1. Make an entry

Fork the repository, clone your fork and go into it. Use your GitHub login in lower case in place of `your-login`.

```bash
git switch -c arena-my-colony
./dev wasm
mkdir -p arena/league/entries/your-login
cp arena/entries/fast-scouts.json arena/league/entries/your-login/my-colony.json
```

Open the new file. Change `name` to `my-colony`, change `author`, and change at least one number. `arena/README.md` explains every field.

## 2. Test it

The first command checks the file. The second plays 20 matches against the default colony. The third plays them again and confirms the result.

```bash
node arena/cli.mjs check arena/league/entries/your-login/my-colony.json
node arena/cli.mjs run arena/league/entries/your-login/my-colony.json arena/entries/default-rules.json --jobs 2 --out build/my-results.json
node arena/cli.mjs verify build/my-results.json --jobs 2
```

Expect two or three minutes for each of the last two. Add more files from `arena/entries/` to play more colonies. These are practice worlds; the ranking uses others.

## 3. Open the pull request

```bash
git add arena/league/entries/your-login/my-colony.json
git commit -m "chore(arena): add my-colony"
git push -u origin arena-my-colony
```

Then open a pull request to `main` on GitHub, with the title `chore(arena): add my-colony`. It must hold that one file and nothing else.

## 4. What happens next

- The check named `blood` reads your file. On your first pull request a maintainer has to start it. Your ranking does not wait for that.
- The league plays once a day. Your result appears on the standings page as "Pull request 123", usually the next morning, or later when the queue is long.
- If your colony is clearly behind number 10, the run stops early and says so. That is a result, not an error.
- A maintainer reads new entries about once a week and merges them. Then your login and entry name appear, and a top-10 result takes its place.
- To improve an entry, change the file in a new pull request. To leave, delete the file in one.

## 5. Limits

| Limit | Value |
|---|---|
| Files in a pull request | 1, in your own folder |
| File size | 16 KiB |
| File name | 3 to 24 characters: `a-z`, `0-9` and `-`, ending in `.json` |
| Waiting entries | 1 per person |
| Scored versions | 1 in 3 days per person |
| Places in the top 10 | 2 per person |
| League total | 4 entries a day |
| New GitHub accounts | Under 30 days old: a maintainer lets you in |

A near-copy of someone else's entry is refused. Keep names and notes decent. They are public, and a maintainer may refuse or remove an entry. Your entry is published under the repository's licence.

## 6. Read your rank fairly

`3 to 5` means the matches cannot tell those places apart. A rank holds for one season: one engine, one set of rules.

## 7. Do you want to change the engine, the rules or the page?

Do not mix that with an entry. Open an issue first and describe the problem. Then send a separate pull request without any entry file. It gets the full tests and a full review. Changes to the engine reach the league only with a new season, so that everyone is ranked on the same one.
````
