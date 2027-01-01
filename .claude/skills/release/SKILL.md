---
name: release
description: How versions, releases and the Pages site work here, how to undo one, and how to merge while a `stop` issue is open. Use for release failures, a red `precheck`, a half-done release, rollbacks, recovery merges, the `stop` label, the baseline tag or enabling Pages. Not for ordinary pull request review.
---

# Releases

`.github/workflows/release.yml` runs every hour (at minute 17) and on demand. It releases only when there is a
releasable commit since the newest `v*` tag, the `ci` run for the head of `main` succeeded, and no issue
labelled `stop` is open (see "Merges and the `stop` label").
It creates a tag and a GitHub Release, then attaches `ai-ant.html` and `ai-ant.html.sha256`. After the live
check of the deployed site passes, it also attaches the site files as `ai-ant-site.tar.gz`. So that file marks a
release that worked, and a new release that fails the check is replaced by the last one that has it.
It never pushes commits to `main`.
It does not finish a release that stopped halfway. It reports it: see "A half-done release".

## First launch, in order

*Status 2027-01-01: done. The repository is public, Pages is on and `v0.1.0` exists. Kept as a record.*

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
   release must list `ai-ant.html`, `ai-ant.html.sha256` and `ai-ant-site.tar.gz`.

   ```bash
   gh run view "${run:?}" --json jobs --jq '.jobs[] | select(.name == "pages") | .conclusion'
   curl -s -o /dev/null -w '%{http_code}\n' https://gitchrisqueen.github.io/ai-ant/
   curl -s -o /dev/null -w '%{http_code}\n' https://gitchrisqueen.github.io/ai-ant/simulation/
   gh release view v0.1.0 --json assets --jq '.assets[].name'
   ```

Before step 7 succeeded, the play and home links in the README answered `404`.

## Start a release run and watch it

Set `tag` to an existing tag to rebuild and deploy it, or leave it empty for a release by hand. Set `restore`
to `true`, with a tag, to deploy that release's attached site files without a build. Then paste the rest. A
restore run is also named `rebuild vX.Y.Z`. It finds the run this command started: from the address that newer `gh` versions print, and otherwise as
the only newer run of that name.

```bash
tag=
restore=false
```

```bash
title="rebuild $tag"
test -n "$tag" || title=release
before="$(gh run list --workflow release.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId // 0')"
out="$(gh workflow run release.yml --ref main -f tag="$tag" -f restore="${restore:-false}" 2>&1)"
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
gh run view "${run:?}" --log | grep -E 'Releasing from|No release:|Releases are paused|Half-done|stop"'
```

Only "Releasing from" releases. Then check that the newest release has the new tag and these files:
`ai-ant.html`, `ai-ant.html.sha256` and `ai-ant-site.tar.gz`. The last one is expected only when Pages is on and
the `pages` and `live` jobs succeeded.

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

## A half-done release

A run without a tag looks at the newest tag of the form `vX.Y.Z` on `main`. Other `v*` tags are named and
ignored. Only that one tag is watched: once a newer release is out, an older half-done one is not found again.
It is half-done when it has no published GitHub Release, or its release lacks `ai-ant.html` or
`ai-ant.html.sha256`. `ai-ant-site.tar.gz` is not asked for, because a release made while Pages is off never gets
it. `precheck` then fails, before anything is built or deployed, and names the section to read. Nothing is
finished by itself.

When there is a newer releasable commit, the run goes on as usual and only warns, so that a broken release never
blocks its fix. While releases are paused, nothing is reported. While a `stop` issue is open, only a tag without
a release fails.

## A tag without a release

If publishing fails after the tag is pushed, that run fails, and later runs fail too until the release exists or
a newer version is released. A run with `tag=` deploys that tag, so check first that nobody rolled the site back
on purpose. Check the tag. Publish or create the release only if the last command lists a successful run:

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

Look for a draft with `gh release list`. If there is one, publish it with
`gh release edit vX.Y.Z --draft=false`. If there is none, create the release:

```bash
gh release create vX.Y.Z --verify-tag --generate-notes
```

Then start a run with `tag=vX.Y.Z` to attach the files. The same repairs a release with a file missing:
only missing files are added, and nothing attached is ever replaced. If the site of that release was already
deployed, read "Files missing after the site was deployed" first.

## Files missing after the site was deployed

A run with `tag=` deploys that tag, so check first that nobody rolled the site back on purpose. A file that
GitHub lists but did not finish uploading is never replaced: delete it first, with
`gh release delete-asset vX.Y.Z <name>`.

Find the original run. Most hourly runs do nothing, so this lists only the runs that built something: number, time,
and whether the build files have expired. They are kept for 7 days.

```bash
gh release view vX.Y.Z --json publishedAt
gh api 'repos/{owner}/{repo}/actions/artifacts?name=release-files&per_page=20' --jq '.artifacts[] | [.workflow_run.id, .created_at, .expired] | @tsv'
```

Take the first run after the release was published, set `run` to its number, and see how far it came:

```bash
gh run view "${run:?}" --json jobs --jq '.jobs[] | [.name, .conclusion] | @tsv'
```

| The original run | Do this |
|---|---|
| No such run, because `build` failed or was cancelled | The site was not deployed. Start a run with `tag=vX.Y.Z`, as in "Start a release run and watch it" |
| `pages` failed or was cancelled | The same |
| `pages` was skipped because Pages is off, and `assets` failed | Run only the `assets` job again, as below |
| `pages` succeeded, and `assets` failed or was cancelled | Run only the `assets` job again, as below |
| `live` failed | Read "When the live check is red" first. If the old site was put back by itself, do not run `live` again. Else run it again: that also runs `assets` again, which attaches `ai-ant-site.tar.gz` if `live` is green this time |

While an issue labelled `stop` is open, wait before a run with `tag=`, as in "A tag without a release".

When only `live` or `assets` has to run again, do not start a named-tag run first. It builds again, deploys the site again and attaches
the rebuilt bytes. The `assets` job uses the files that the original run built. If they have expired, a run with
`tag=vX.Y.Z` is the way left. A run from before the site file existed (`v0.2.0` and earlier) cannot attach one:
restore those versions with a rebuild.

Find the job, run it again and watch it:

```bash
job="$(gh run view "${run:?}" --json jobs --jq '.jobs[] | select(.name == "assets") | .databaseId')"
gh run rerun --job "${job:?}" && sleep 10 && gh run watch "${run:?}" --exit-status
```

Check that the files are attached. This must print `ai-ant.html` and `ai-ant.html.sha256`, and also
`ai-ant-site.tar.gz` if the `pages` and `live` jobs of that run succeeded:

```bash
gh release view vX.Y.Z --json assets --jq '.assets[] | select(.state == "uploaded") | .name'
```

In a run without a tag, an open `stop` issue holds this job too.

## Merges and the `stop` label

- The required checks are `blood` and `behaviour`.
- A pull request from a fork is never merged directly. It is read, then a maintainer makes it again on a branch
  and credits the author.
- While an issue labelled `stop` is open, `tools/gate/verify-pr.sh` passes only a proven pure revert, with
  `--recovery`.
- The release workflow reads the label too. The label `stop` must exist: without it, or when it or its issues
  cannot be read, a run that has something to release fails.
- While a `stop` issue is open, nothing new is released: `precheck` is green and says
  "No release: stopped by open issue #N". One exception: when `main` is the newest release with one commit taken
  back and nothing else, it is released ("a pure revert, while stopped"). Give that commit a `revert:` title. If
  anything else was merged since that release, it is held like any other.
- The label is asked again three times: right before the tag and GitHub Release are made, right before the files
  are attached, and right before the Pages deploy. This also happens when failed jobs are run again.
- Held in `release` ("Not releasing"): nothing was created. A later run releases once the issue is closed.
- "Held in assets" or "Held in pages": the tag and the GitHub Release exist, but no file is attached or the site
  stays as it was. No later run finishes that release by itself. If `pages` succeeded, follow "Files missing
  after the site was deployed" once the issue is closed. Otherwise, once the issue is closed, a person does:
  "Start a release run and watch it", with `tag=vX.Y.Z`. That run attaches what is missing and deploys. Then check
  the `pages` result and the live version with the commands in step 4 of "Roll back the site".
- Starting a run with the tag does **not** finish the release when:
  - the tag's commit has no successful `ci` run on `main`: `precheck` fails;
  - Pages is off: `pages` is skipped, the run can still be green, and nothing deploys;
  - the release has a checksum attached that the rebuilt `ai-ant.html` does not match: `assets` fails and attaches
    nothing, although `pages` can still deploy.
- While a `stop` issue is open, a run for a named tag deploys only the last good release: the highest version
  with `ai-ant-site.tar.gz` attached. Any other tag fails in `precheck`. To go back further, delete that file
  from the bad release (`gh release delete-asset vX.Y.Z ai-ant-site.tar.gz`), after you saved a copy.
  When no release has that file, any tag may be deployed: building one again is then the only way back.
- Still open in [issue 25](https://github.com/gitchrisqueen/ai-ant/issues/25) on the release side: the workflow
  itself opens and closes no `stop` issue. A half-done release is finished by hand.

## When the live check is red

After a successful `pages` job, the job `live` opens the live site (`tools/release/live-check.mjs`). It waits up
to 10 minutes for `simulation/version.json` to name the deployed version and commit, then runs
`tools/gate/browser-check.mjs` there, up to three times. It only reads. A red `live` job leaves the tag, the
GitHub Release and its files as they are, without `ai-ant-site.tar.gz`.

### What happens by itself

When the run made a new release and the check says `BROKEN` or `NOT UPDATED`:

1. `fallback` takes the stored site of the last good release, after the same checks as a restore.
2. `redeploy` deploys it, and `recheck` runs the live check on it. The run stays red.

It happens once, in the first attempt of the run only. It does not happen for a run with a `tag`, while
`RELEASES_PAUSED` is `true`, when a newer release exists, or when the check did not run or did not finish (the
job `live` timed out or was cancelled). The workflow opens no issue. The outside watcher (`tools/watch`, with `--act`) opens one where it is installed. Elsewhere, **open one with
the label `stop`**, with the address of the run, or the next releasable commit is released as usual. If
`fallback`, `redeploy` or `recheck` is red, roll back by hand.

```bash
gh issue create --label stop --title "Live check failed after a release" --body "Run: <address>"
```

Close it when `main` is green and the live check passes. To deploy the failed release after all, for example after
a fault of the check itself, close the issue and start a run with its tag.

**It proves**, at that moment and from a GitHub runner, that the site served that version and commit at its own
addresses, that both pages carry that build's stamp, that the home page said it was ready, and that the simulation ran the WebAssembly engine, drew the colony,
paused and resumed, with no page error or failed request.

**It does not prove** that the site still works later, or that every browser, screen or visitor sees the same.
It does not check the Arena (CI watches one match, in `web/arena-watch.test.mjs`), the downloaded `ai-ant.html` or the look of a page. When the same
tag is deployed again, it cannot tell the new deploy from the old one. It does not run when `pages` was skipped
or failed. The check comes from `main`, so an older tag is held to today's check. One exception: the home page
of `v0.1.0` has no "ready" mark, so the mark is not required there. That page is still opened, and errors and
failed requests count. So a red `live` job on a restored old version can come from today's check being stricter
than that version. Look at the site in a browser before you decide that it is broken.

### What to do

For everything that did not happen by itself: this check alone is never a reason to roll back or to deploy
something. It runs in one browser on one machine.

1. If a newer release run has deployed since, stop: only the `live` job of the newest deploy counts. Set `run`
   to the number of the red run. Most hourly runs do nothing. This looks through the newer runs of the last week
   and names only those that deployed. It prints nothing if there is none:

   ```bash
   gh run list --workflow release.yml --limit 200 --json databaseId --jq ".[] | select(.databaseId > ${run:?}) | .databaseId" |
     while read -r newer; do
       gh run view "$newer" --json jobs --jq ".jobs[] | select(.name == \"pages\" and .conclusion == \"success\") | \"$newer deployed\""
     done
   ```

2. Read the `::error::` line of the red job and the lines above it.
3. If `redeploy` succeeded in this run, do not run `live` again: the site now serves the older release, so the
   check would only say `NOT UPDATED`. If `recheck` is green too, the site is fine again. If it is red, go to step 4.
   Otherwise wait at least 10 minutes and run `live` again. GitHub then also runs `assets` again, because it needs
   `live`. `assets` never replaces a file. It adds only what is missing, and `ai-ant-site.tar.gz` only if `live` is
   green this time. `fallback` does not start in a second attempt. `--failed` does the same here, because every
   other job that can have failed needs `live`. Set `run` to the number of the red run:

   ```bash
   job="$(gh run view "${run:?}" --json jobs --jq '.jobs[] | select(.name == "live") | .databaseId')"
   gh run rerun --job "${job:?}" && sleep 10 && gh run watch "${run:?}" --exit-status
   ```

   If `live` is green now, the release must have `ai-ant-site.tar.gz`. Check with
   `gh release view vX.Y.Z --json assets --jq '.assets[].name'`. It stays missing in three cases:
   - In a run without a tag, an open `stop` issue holds `assets`. Once the issue is closed, run the `assets` job
     again, as in "Files missing after the site was deployed".
   - The build files of the run are older than 7 days, so `assets` fails. That section says what is left.
   - It was a restore. A restore builds nothing, so `assets` is skipped.
4. If it is red again, or `recheck` is red, open the live site in a browser on another machine and use the simulation.

| The job says | Meaning | If it is red again |
|---|---|---|
| `NOT UPDATED` | The browser or `version.json` had another build, often a cached copy | Open an issue with the lines of both runs |
| `CHECK DID NOT RUN` | No browser started on the runner | Open an issue about the check |
| `BROKEN` | The browser check found problems | Open an issue with the lines of both runs. If the site is broken in your browser too, read the two rules below, then follow "Roll back the site" |

Two rules for a rollback after a red check:

- Roll back only to a tag that was live before and worked. An older release may never have been deployed. If you
  cannot tell which tag that is, open an issue and leave the site as it is.
- After step 2 of "Roll back the site", when no run can deploy any more, open the site once more. Go on only if
  `version.json` still names the build that failed and the site is still broken. If not, stop there, and set
  `RELEASES_PAUSED` back to the value that you wrote down in step 1. If it was not set, run
  `gh variable delete RELEASES_PAUSED`.

## Pages

The site has the home page at <https://gitchrisqueen.github.io/ai-ant/> and the simulation at
<https://gitchrisqueen.github.io/ai-ant/simulation/>. Both links work only while Pages is on. A Pages site is public
even while the repository is private. It is on when Settings, Pages, Source is **GitHub Actions** and the
repository variable `PAGES_ENABLED` is `true`. The next release then deploys.
`tools/release/check-site.mjs` refuses to publish a file that is not listed in `tools/release/published.txt`,
a listed file that is missing, or a page that can load a model.

*Status 2027-01-01: the repository is public, so the plan question is settled.*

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

A person or an agent starts this by hand, after they saw the site broken in a browser on another machine. It
works while a `stop` issue is open and while `RELEASES_PAUSED` is `true`. There are two ways:

- **Restore** (`restore=true`): deploys the `ai-ant-site.tar.gz` attached to that release, without a build. It
  first checks the file against the digest that GitHub recorded for it. A release has this file
  only if its site was deployed. Newer releases have it only if the live check passed too. See with
  `gh release view vOLDER --json assets --jq '.assets[].name'`.
- **Rebuild** (`restore=false`): builds the tag again with the whole toolchain. Use it for a release without that
  file. `v0.1.0` has none today. A rebuild that deploys and passes the live check also attaches it, and later
  restores can use it.

For both, the older tag's commit needs a successful `ci` run on `main` that GitHub still lists.

1. Write down the value of `RELEASES_PAUSED`. An error that says it was not found means that it is not set.

   ```bash
   gh variable get RELEASES_PAUSED
   ```

   Then pause releases, so that none can deploy over the rollback. Runs for a given tag still work.

   ```bash
   gh variable set RELEASES_PAUSED --body true
   ```

2. Cancel every release run that has not finished, then list again until nothing is printed. A run that you cancel
   before `assets` has run leaves its release without files. Repair that later, as in "A tag without a release":

   ```bash
   gh run list --workflow release.yml --limit 20 --json databaseId,status --jq '.[] | select(.status != "completed") | .databaseId' |
     while read -r id; do gh run cancel "$id"; done
   gh run list --workflow release.yml --limit 20 --json databaseId,status --jq '.[] | select(.status != "completed") | .databaseId'
   ```

3. "Start a release run and watch it", with `tag=vOLDER` and `restore` as chosen above. A restore stops before
   the deploy when the file is missing or does not match, or when the tag is unknown or its release is a draft.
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

If the rollback cancelled a release halfway, the next hourly run turns red with "Half-done" or "has no GitHub
Release". That is expected: repair it with the section that the message names.

The next run releases a `fix:` or `revert:` commit. To not wait for it, release by hand.

## Other undo

- **Withdraw a release:** do steps 1 and 2 of the rollback, then `gh release delete vX.Y.Z --cleanup-tag`.
  Revert the bad change through a pull request, then resume. The next release can reuse the deleted number.
- **Turn Pages off:** set `PAGES_ENABLED` to anything else. That stops new deploys but leaves the site up.
  To take it down, unpublish it in Settings, Pages.

## Who watches this

The repository owner. An outside watcher, `tools/watch/watch.mjs`, also checks the live site, `main` and unfinished
releases (see `tools/watch/README.md`). A failed scheduled run is red on the Actions tab, and GitHub notifies whoever last
changed the schedule line, or re-enabled the workflow, according to their notification settings
([GitHub's rule](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs)).

```bash
gh run list --workflow release.yml --limit 5
gh variable list
```

A half-done release turns every hourly run red until it is repaired or a newer version is released. Two states stay
green or only warn: a release with a file missing while a `stop` issue is open, and any half-done release while newer
releasable commits wait.

A green `precheck` with "No release: …" in the job summary is normal, except that "stopped by open issue" lasts
until that issue is closed. "Releases are paused" means a rollback is still open. A red `release` job that says
"Not releasing", or a red `assets` or `pages` job that says "Held in", is in "Merges and the `stop` label". A red `precheck` means:

| The error says | Read |
|---|---|
| Tag has no GitHub Release | "A tag without a release" |
| Half-done | The section that the message names |
| `ci` has not succeeded on main, for a given tag | "Roll back the site": the tag's commit needs a successful run |
| No `stop` label, or it cannot be read | "Merges and the `stop` label": create the label if it is missing, else run again |
| The given tag is not a version tag, or a `git` command failed | Check the tag name with `git ls-remote --tags origin` |
| Anything else, such as an API error | Run it again. If it stays, read the step's log |

A red `live` job means the deploy went through, but the live site failed its check: "When the live check is red".

## Notes

- The schedule is hourly. A run with nothing to do runs only `precheck`: no Docker build and no `npm ci`.
- GitHub keeps one waiting run per group, so a scheduled run can replace a manual run that is still waiting:
  check that your run started, and start it again if it was cancelled.
- GitHub stops scheduled workflows in an inactive public repository after 60 days.
