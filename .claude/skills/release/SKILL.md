---
name: release
description: How versions, releases and the Pages site work here, and how to undo one. Use for release failures, rollbacks, the baseline tag or enabling Pages.
---

# Releases

`.github/workflows/release.yml` runs once a day and on demand. It releases only when there is a
releasable commit since the newest `v*` tag and the `ci` run for the head of `main` succeeded.
It creates a tag and a GitHub Release, then attaches `ai-ant.html` and `ai-ant.html.sha256`.
It never pushes commits to `main`.

## First launch, in order

The owner does each step, and waits for it to finish before the next.

1. Merge the launch pull request. Wait for the `ci` run on `main` to succeed: without it nothing deploys.

   ```bash
   gh run list --workflow ci.yml --branch main --event push --limit 1
   ```

2. Tag that commit `v0.1.0` and create its GitHub Release (see "Baseline tag" below).
3. Make the repository public. Only the owner does this.
4. Straight away, before anyone is told about it: turn on private vulnerability reporting (Settings, Code
   security; `SECURITY.md` relies on it), and under Settings, Actions, General choose **Require approval for
   all external contributors** for workflow runs.
5. Settings, Pages, Source: **GitHub Actions**.
6. `gh variable set PAGES_ENABLED --body true`
7. Deploy the baseline:

   ```bash
   gh workflow run release.yml --ref main -f tag=v0.1.0
   gh run list --workflow release.yml --event workflow_dispatch --limit 1
   gh run watch RUN_ID --exit-status
   ```

8. Check all of it. The first command must print `success`, each `curl` `200` (allow a few minutes), and the
   release must list `ai-ant.html` and `ai-ant.html.sha256`.

   ```bash
   gh run view RUN_ID --json jobs --jq '.jobs[] | select(.name == "pages") | .conclusion'
   curl -s -o /dev/null -w '%{http_code}\n' https://gitchrisqueen.github.io/ai-ant/
   curl -s -o /dev/null -w '%{http_code}\n' https://gitchrisqueen.github.io/ai-ant/play/
   gh release view v0.1.0 --json assets --jq '.assets[].name'
   ```

9. Change the release schedule in `release.yml` to hourly, through a pull request.

The play and home links in the README answer `404` until step 7 has succeeded. Share the repository after step 8.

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

## Baseline tag (once, by the owner)

Without a tag the workflow stops, so it cannot release `1.0.0` by accident. After the workflow is on
`main`, tag the commit to count from:

```bash
git fetch origin
git tag v0.1.0 origin/main
git push origin v0.1.0
gh release create v0.1.0 --verify-tag --title v0.1.0 --notes "Baseline for version numbers."
```

The release is required: the workflow fails while the newest tag has none.

The first automatic release is then `v0.1.1` or `v0.2.0`.

## A tag without a release

If publishing fails after the tag is pushed, that run fails, and so does every later run until the release
exists. Check the tag first, and create the release only if the last command lists a successful run:

```bash
git fetch origin --tags
sha="$(git rev-parse 'vX.Y.Z^{commit}')"
git merge-base --is-ancestor "$sha" origin/main && echo "on main"
gh run list --workflow ci.yml --branch main --event push --commit "$sha" --status success
```

```bash
gh release create vX.Y.Z --verify-tag --generate-notes
gh workflow run release.yml --ref main -f tag=vX.Y.Z   # attaches the files
```

## Pages

The site has the home page at <https://gitchrisqueen.github.io/ai-ant/> and the simulation at
<https://gitchrisqueen.github.io/ai-ant/play/>. Both links work only while Pages is on.
`tools/release/check-site.mjs` refuses to publish without both pages or with the AI models switched on.

Pages is off. A Pages site is public even while the repository is private. To turn it on, the owner sets
Settings, Pages, Source to **GitHub Actions**, then adds the repository variable `PAGES_ENABLED` = `true`.
The next release deploys. To deploy an existing release now:

```bash
gh workflow run release.yml --ref main -f tag=v0.1.0
```

**Does the plan allow it?** GitHub's documentation says Pages works from private repositories on GitHub Pro,
Team and Enterprise, and only from public ones on the Free plan
([plan note](https://github.com/github/docs/blob/main/data/reusables/gated-features/pages.md)).
This repository has an active branch ruleset while private, which also needs a paid plan
([ruleset note](https://github.com/github/docs/blob/main/data/reusables/gated-features/repo-rules.md)),
so Pages should be available. That is an inference: the plan itself was not read, on 2026-12-28.
Publishing a Pages site privately needs Enterprise Cloud
([visibility](https://github.com/github/docs/blob/main/content/pages/getting-started-with-github-pages/changing-the-visibility-of-your-github-pages-site.md)),
so expect this site to be public.

## Undo

- **Roll back the site:** see below.
- **Withdraw a release:** disable the workflow, then `gh release delete vX.Y.Z --cleanup-tag`.
  Revert the bad change through a pull request, then `gh workflow enable release.yml`.
  The next release can reuse the deleted number.
- **Turn Pages off:** set `PAGES_ENABLED` to anything else. That stops new deploys but leaves the site up.
  To take it down, unpublish it in Settings, Pages.
- **Assets missing** (the build failed after the release): `gh workflow run release.yml --ref main -f tag=vX.Y.Z`.

## Roll back the site

Keep this order: a disabled workflow cannot be run. The older tag's commit needs a successful `ci` run on
`main` that GitHub still lists.

1. Start the rollback, noting what existed before it:

   ```bash
   tag=vOLDER
   title="rebuild $tag"
   before="$(gh run list --workflow release.yml --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId // 0')"
   sha="$(gh api 'repos/{owner}/{repo}/commits/main' --jq .sha)"
   gh workflow run release.yml --ref main -f tag="$tag"
   ```

2. Find the run you started: newer than `before`, on that commit of `main`, named for that tag.

   ```bash
   gh run list --workflow release.yml --event workflow_dispatch --commit "$sha" --limit 20 \
     --json databaseId,displayTitle,createdAt,url \
     --jq ".[] | select(.databaseId > $before and .displayTitle == \"$title\")"
   ```

   Expect exactly one. If there is none, list again after a few seconds. If `main` moved while you
   started it, leave out `--commit`. If there are two, someone else started the same rollback: take the later one.

3. Wait for that run, by its id, and check that it deployed. A skipped `pages` job means nothing changed.

   ```bash
   gh run watch RUN_ID --exit-status
   gh run view RUN_ID --json jobs --jq '.jobs[] | select(.name == "pages") | .conclusion'   # success
   ```

4. Stop later releases from deploying over it, and cancel any release run still waiting:

   ```bash
   gh workflow disable release.yml
   gh run list --all --workflow release.yml --limit 10 --json databaseId,status,displayTitle --jq '.[] | select(.status != "completed")'
   gh run cancel RUN_ID   # for each one listed
   ```

   Open an issue so the paused state is visible, and close it in step 5. While `release.yml` is
   disabled, no release or deploy runs and no failure is reported:

   ```bash
   gh issue create --title "Rollback in progress: releases are paused" \
     --body "release.yml is disabled, so nothing is released or deployed and no failure is reported. Finish with step 5 of 'Roll back the site' in .claude/skills/release/SKILL.md."
   ```

5. The repository owner resumes releases, once the fix is merged and `ci` is green on `main`:

   ```bash
   gh workflow enable release.yml
   gh workflow list                     # `release` is listed again: disabled workflows are not
   ```

   The next run releases and deploys a `fix:` or `revert:` commit. To not wait for the schedule:
   `gh workflow run release.yml --ref main`.

## Who watches this

The repository owner. A failed scheduled run is red on the Actions tab, and GitHub notifies whoever last
changed the schedule line, or re-enabled the workflow, according to their notification settings
([GitHub's rule](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs)).

```bash
gh run list --workflow release.yml --limit 5
```

No new runs at all can mean a rollback is still open: if `gh workflow list` does not list `release`,
it is disabled. Finish step 5 of "Roll back the site".

A green `precheck` with "No release: …" in the job summary is normal. A red one means:

| The error says | Read |
|---|---|
| Tag has no GitHub Release | "A tag without a release" |
| `ci` has not succeeded on main, for a given tag | "Baseline tag" and "Roll back the site": the tag's commit needs a successful run |
| The given tag is not a version tag, or a `git` command failed | Check the tag name with `git ls-remote --tags origin` |
| Anything else, such as an API error | Run it again. If it stays, read the step's log |

## Notes

- The schedule is daily while the repository is private, to save Actions minutes. Make it hourly when public.
- GitHub stops scheduled workflows in an inactive public repository after 60 days.
