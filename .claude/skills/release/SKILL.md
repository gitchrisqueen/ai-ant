---
name: release
description: How versions, releases and the Pages site work here, how to undo one, and how to merge while a `stop` issue is open. Use for release failures, rollbacks, recovery merges, the `stop` label, the baseline tag or enabling Pages. Not for ordinary pull request review.
---

# Releases

`.github/workflows/release.yml` runs once a day and on demand. It releases only when there is a
releasable commit since the newest `v*` tag, the `ci` run for the head of `main` succeeded, and no issue
labelled `stop` is open (see "Merges and the `stop` label").
It creates a tag and a GitHub Release, then attaches `ai-ant.html` and `ai-ant.html.sha256`.
It never pushes commits to `main`.

## First launch, in order

The owner does each step, and waits for it to finish before the next.

1. Merge the launch pull request. Wait for the `ci` run on `main` to succeed: without it nothing deploys.
2. Create the baseline tag `v0.1.0` and its GitHub Release, on the commit that passed `ci` and is still the head
   of `main`. Without a tag the workflow stops, so it cannot release `1.0.0` by accident; without the release
   it fails.

   ```bash
   sha="$(gh run list --workflow ci.yml --branch main --event push --status success --limit 1 --json headSha --jq '.[0].headSha')"
   git fetch origin &&
     test "$sha" = "$(git rev-parse origin/main)" &&
     git tag v0.1.0 "$sha" &&
     git push origin v0.1.0 &&
     gh release create v0.1.0 --verify-tag --title v0.1.0 --notes "Baseline for version numbers." ||
     echo "STOPPED. If ci for the head of main has not succeeded yet, wait and run this again."
   ```

3. Make the repository public. Only the owner does this.
4. Straight away, before anyone is told about it: turn on private vulnerability reporting (Settings, Code
   security; `SECURITY.md` relies on it), and under Settings, Actions, General choose **Require approval for
   all external contributors** for workflow runs.
5. Settings, Pages, Source: **GitHub Actions**.
6. `gh variable set PAGES_ENABLED --body true`
7. Deploy the baseline: "Start a release run and watch it", with `tag=v0.1.0`.
8. Check all of it. The first command must print `success`, each `curl` `200` (allow a few minutes), and the
   release must list `ai-ant.html` and `ai-ant.html.sha256`.

   ```bash
   gh run view "${run:?}" --json jobs --jq '.jobs[] | select(.name == "pages") | .conclusion'
   curl -s -o /dev/null -w '%{http_code}\n' https://gitchrisqueen.github.io/ai-ant/
   curl -s -o /dev/null -w '%{http_code}\n' https://gitchrisqueen.github.io/ai-ant/simulation/
   gh release view v0.1.0 --json assets --jq '.assets[].name'
   ```

9. Change the release schedule in `release.yml` to hourly, through a pull request.

The play and home links in the README answer `404` until step 7 has succeeded. Share the repository after step 8.

## Start a release run and watch it

Set `tag` to an existing tag to rebuild and deploy it, or leave it empty for a release by hand. Then paste the
rest. It finds the run this command started: from the address that newer `gh` versions print, and otherwise as
the only newer run of that name.

```bash
tag=
```

```bash
title="rebuild $tag"
test -n "$tag" || title=release
before="$(gh run list --workflow release.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId // 0')"
out="$(gh workflow run release.yml --ref main -f tag="$tag" 2>&1)"
echo "$out"
run="$(echo "$out" | grep -oE 'actions/runs/[0-9]+' | grep -oE '[0-9]+$')"
test -n "$run" || sleep 10
test -n "$run" || run="$(gh run list --workflow release.yml --event workflow_dispatch --limit 20 --json databaseId,displayTitle --jq "[.[] | select(.databaseId > $before and .displayTitle == \"$title\")] | if length == 1 then .[0].databaseId else empty end")"
gh run watch "${run:?no single run found: look at gh run list --workflow release.yml}" --exit-status
```

## Release by hand

Start a run with an empty `tag`, as above. A green run does **not** mean something was released. Read what
`precheck` decided (also on the run's summary page):

```bash
gh run view "${run:?}" --log | grep -E 'Releasing from|No release:|Releases are paused|stop"'
```

Only "Releasing from" releases. Then check that the newest release has the new tag and both files:

```bash
gh release view --json tagName,assets --jq '.tagName, .assets[].name'
```

## Versions

| Commit title | While 0.x | From 1.0 |
|---|---|---|
| `fix:`, `perf:`, `revert:` | patch | patch |
| `feat:` | minor | minor |
| `!` or `BREAKING CHANGE` | **minor** | major |
| `docs:`, `ci:`, `chore:`, `build:`, `refactor:`, `test:`, `style:` | none | none |

Going to 1.0.0 is a deliberate act: tag `v1.0.0` by hand.
Check the rules with `npm ci --ignore-scripts --prefix tools/release && bash tools/release/dry-run.sh`
(needs Node 26.13 or later, as the release job does). It works in throwaway clones and creates nothing.

## A tag without a release

If publishing fails after the tag is pushed, that run fails, and so does every later run until the release
exists. Check the tag first, and create the release only if the last command lists a successful run:

```bash
git fetch origin --tags
sha="$(git rev-parse 'vX.Y.Z^{commit}')"
git merge-base --is-ancestor "$sha" origin/main && echo "on main"
gh run list --workflow ci.yml --branch main --event push --commit "$sha" --status success
```

While an issue labelled `stop` is open, wait: the command below does not ask. Go on only if this prints `stop` and
then `0`. An error means wait too:

```bash
gh api 'repos/{owner}/{repo}/labels/stop' --jq .name && gh issue list --label stop --state open --json number --jq length
```

```bash
gh release create vX.Y.Z --verify-tag --generate-notes
```

Then start a run with `tag=vX.Y.Z` to attach the files. The same repairs a release with a file missing:
only missing files are added, and nothing attached is ever replaced.

## Merges and the `stop` label

- The required checks are `blood` and, from when the repository setting is on, `behaviour`.
- A pull request from a fork is never merged directly. It is read, then a maintainer makes it again on a branch
  and credits the author.
- While an issue labelled `stop` is open, `tools/gate/verify-pr.sh` passes only a proven pure revert, with
  `--recovery`.
- The release workflow reads the label too. The label `stop` must exist: without it, or when it or its issues
  cannot be read, a run that has something to release fails.
- While a `stop` issue is open, nothing new is released: `precheck` is green and says
  "No release: stopped by open issue #N". This holds for a merged recovery too, until the issue is closed.
- The label is asked again three times: right before the tag and GitHub Release are made, right before the files
  are attached, and right before the Pages deploy. This also happens when failed jobs are run again.
- Held in `release` ("Not releasing"): nothing was created. A later run releases once the issue is closed.
- "Held in assets" or "Held in pages": the tag and the GitHub Release exist, but no file is attached or the site
  stays as it was. No later run finishes that release by itself. Once the issue is closed, a person does:
  "Start a release run and watch it", with `tag=vX.Y.Z`. That run attaches what is missing and deploys. Then check
  the `pages` result and the live version with the commands in step 4 of "Roll back the site".
- Starting a run with the tag does **not** finish the release when:
  - the tag's commit has no successful `ci` run on `main`: `precheck` fails;
  - Pages is off: `pages` is skipped, the run can still be green, and nothing deploys;
  - the release has a checksum attached that the rebuilt `ai-ant.html` does not match: `assets` fails and attaches
    nothing, although `pages` can still deploy.
- A run for a named tag does not ask the label, so a rollback works while a `stop` issue is open.
  It also deploys a release that was held. So while the issue is open, name only a tag that was live before.
- Still open in [issue 25](https://github.com/gitchrisqueen/ai-ant/issues/25) on the release side: restoring the
  last good site, finishing a half-done release and an outside watcher.

## When the live check is red

After a successful `pages` job, the job `live` opens the live site (`tools/release/live-check.mjs`). It waits up
to 10 minutes for `simulation/version.json` to name the deployed version and commit, then runs
`tools/gate/browser-check.mjs` there, up to three times. It only reads. A red `live` job leaves the tag, the
GitHub Release, its files and the site as they are, and nothing is put back by itself.

**It proves**, at that moment and from a GitHub runner, that the site served that version and commit at its own
addresses, that both pages carry that build's stamp, that the home page said it was ready, and that the simulation ran the WebAssembly engine, drew the colony,
paused and resumed, with no page error or failed request.

**It does not prove** that the site still works later, or that every browser, screen or visitor sees the same.
It does not check the Arena, the AI models, the downloaded `ai-ant.html` or the look of a page. When the same
tag is deployed again, it cannot tell the new deploy from the old one. It does not run when `pages` was skipped
or failed. The check comes from `main`, so an older tag is held to today's check. One exception: the home page
of `v0.1.0` has no "ready" mark, so the mark is not required there. That page is still opened, and errors and
failed requests count.

### What to do

1. Find what is deployed now. This lists the last deploys to the `github-pages` environment, newest first:

   ```bash
   gh api 'repos/{owner}/{repo}/deployments?environment=github-pages&per_page=10' --jq '.[] | "\(.id) \(.sha)"' |
     while read -r id sha; do
       echo "$sha $(gh api "repos/{owner}/{repo}/deployments/$id/statuses" --jq '.[0] | "\(.state) \(.log_url)"')"
     done
   ```

   The deployed one is the first `success` line. A line above it that is still waiting or in progress means: wait.
   The number after `/runs/` in its address names the run. A run titled `rebuild vX.Y.Z` deployed that tag. A run
   titled `release` deployed the tag on that line's commit:

   ```bash
   gh run view "${deployed:?set deployed to that run number}" --json displayTitle --jq .displayTitle
   git fetch origin --tags && git tag --points-at "${sha:?set sha to that line commit}" --list 'v*'
   ```

   If this does not give one tag for a `success` deploy, do nothing to the site and open an issue.

2. Read the `::error::` line of the red job and the lines above it. A `live` job older than the deployed one says
   `NOT UPDATED` although nothing is wrong.
3. To run the check again, run only the `live` job. Do not use `--failed`: it can also run `assets` again, which
   may write to the release. Set `run` to the number of the red run:

   ```bash
   job="$(gh run view "${run:?}" --json jobs --jq '.jobs[] | select(.name == "live") | .databaseId')"
   gh run rerun --job "${job:?}"
   ```

| The job says | Meaning | Do |
|---|---|---|
| `NOT UPDATED` | The browser or `version.json` had another build, often a cached copy | Wait 10 minutes and run `live` again. If it stays, "Start a release run and watch it" with the tag that should be live. Never roll back for it |
| `CHECK DID NOT RUN` | No browser started on the runner | Run `live` again. Never roll back for it |
| `BROKEN` | The browser check found problems | Run `live` again, at least 10 minutes later |

**Roll back** ("Roll back the site", with the last good tag) only when `BROKEN` came from two runs of the job at
least 10 minutes apart, on the version that is deployed now, and both list a fault of the page: it does not load,
a script error, or ants that do not move.

## Pages

The site has the home page at <https://gitchrisqueen.github.io/ai-ant/> and the simulation at
<https://gitchrisqueen.github.io/ai-ant/simulation/>. Both links work only while Pages is on. A Pages site is public
even while the repository is private. It is on when Settings, Pages, Source is **GitHub Actions** and the
repository variable `PAGES_ENABLED` is `true`. The next release then deploys.
`tools/release/check-site.mjs` refuses to publish a file that is not listed in `tools/release/published.txt`,
a listed file that is missing, or a page with the AI models switched on.

**Does the plan allow it?** GitHub's documentation says Pages works from private repositories on GitHub Pro,
Team and Enterprise, and only from public ones on the Free plan
([plan note](https://github.com/github/docs/blob/main/data/reusables/gated-features/pages.md)).
This repository has an active branch ruleset while private, which also needs a paid plan
([ruleset note](https://github.com/github/docs/blob/main/data/reusables/gated-features/repo-rules.md)),
so Pages should be available. That is an inference: the plan itself was not read, on 2026-12-28.
Publishing a Pages site privately needs Enterprise Cloud
([visibility](https://github.com/github/docs/blob/main/content/pages/getting-started-with-github-pages/changing-the-visibility-of-your-github-pages-site.md)),
so expect this site to be public.

## Roll back the site

The older tag's commit needs a successful `ci` run on `main` that GitHub still lists.

1. Pause releases, so that none can deploy over the rollback. Runs for a given tag still work.

   ```bash
   gh variable set RELEASES_PAUSED --body true
   ```

2. Cancel every release run that has not finished, then list again until nothing is printed:

   ```bash
   gh run list --workflow release.yml --limit 20 --json databaseId,status --jq '.[] | select(.status != "completed") | .databaseId' |
     while read -r id; do gh run cancel "$id"; done
   gh run list --workflow release.yml --limit 20 --json databaseId,status --jq '.[] | select(.status != "completed") | .databaseId'
   ```

3. "Start a release run and watch it", with `tag=vOLDER`.
4. Check that it deployed, and that the live site is the older version. A skipped `pages` job means nothing
   changed.

   ```bash
   gh run view "${run:?}" --json jobs --jq '.jobs[] | select(.name == "pages") | .conclusion'
   curl -s https://gitchrisqueen.github.io/ai-ant/simulation/version.json
   ```

5. Open an issue, so that the paused state is visible:

   ```bash
   gh issue create --title "Rollback in progress: releases are paused" \
     --body "RELEASES_PAUSED is true, so nothing new is released. Resume as in .claude/skills/release/SKILL.md."
   ```

**Resume** (the repository owner, once the fix is merged and `ci` is green on `main`), then close the issue:

```bash
gh variable set RELEASES_PAUSED --body false
gh variable list
```

The next run releases a `fix:` or `revert:` commit. To not wait for it, release by hand.

## Other undo

- **Withdraw a release:** do steps 1 and 2 of the rollback, then `gh release delete vX.Y.Z --cleanup-tag`.
  Revert the bad change through a pull request, then resume. The next release can reuse the deleted number.
- **Turn Pages off:** set `PAGES_ENABLED` to anything else. That stops new deploys but leaves the site up.
  To take it down, unpublish it in Settings, Pages.

## Who watches this

The repository owner. A failed scheduled run is red on the Actions tab, and GitHub notifies whoever last
changed the schedule line, or re-enabled the workflow, according to their notification settings
([GitHub's rule](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs)).

```bash
gh run list --workflow release.yml --limit 5
gh variable list
```

A green `precheck` with "No release: …" in the job summary is normal, except that "stopped by open issue" lasts
until that issue is closed. "Releases are paused" means a rollback is still open. A red `release` job that says
"Not releasing", or a red `assets` or `pages` job that says "Held in", is in "Merges and the `stop` label". A red `precheck` means:

| The error says | Read |
|---|---|
| Tag has no GitHub Release | "A tag without a release" |
| `ci` has not succeeded on main, for a given tag | "Roll back the site": the tag's commit needs a successful run |
| No `stop` label, or it cannot be read | "Merges and the `stop` label": create the label if it is missing, else run again |
| The given tag is not a version tag, or a `git` command failed | Check the tag name with `git ls-remote --tags origin` |
| Anything else, such as an API error | Run it again. If it stays, read the step's log |

A red `live` job means the deploy went through, but the live site failed its check: "When the live check is red".

## Notes

- The schedule is daily while the repository is private, to save Actions minutes. Make it hourly when public.
- GitHub stops scheduled workflows in an inactive public repository after 60 days.
