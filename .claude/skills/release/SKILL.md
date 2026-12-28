---
name: release
description: How versions, releases and the Pages site work here, and how to undo one. Use for release failures, rollbacks, the baseline tag or enabling Pages.
---

# Releases

`.github/workflows/release.yml` runs once a day and on demand. It releases only when there is a
releasable commit since the newest `v*` tag and the `ci` run for the head of `main` succeeded.
It creates a tag and a GitHub Release, then attaches `ai-ant.html` and `ai-ant.html.sha256`.
It never pushes commits to `main`.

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
```

The first automatic release is then `v0.1.1` or `v0.2.0`.

## Pages

Pages is off. A Pages site is public even while the repository is private. To turn it on, the owner sets
Settings, Pages, Source to **GitHub Actions**, then adds the repository variable `PAGES_ENABLED` = `true`.
The next release deploys. To deploy an existing release now:

```bash
gh workflow run release.yml --ref main -f tag=v0.1.1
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

- **Roll back the site:** run the command above with the older tag. A later release deploys over it, so
  disable the workflow first (`gh workflow disable release.yml`) if the rollback must stay.
- **Withdraw a release:** disable the workflow, then `gh release delete vX.Y.Z --cleanup-tag`.
  Revert the bad change through a pull request, then `gh workflow enable release.yml`.
  The next release can reuse the deleted number.
- **Turn Pages off:** set `PAGES_ENABLED` to anything else. That stops new deploys but leaves the site up.
  To take it down, unpublish it in Settings, Pages.
- **Assets missing** (build failed after the tag): run the command above with that tag.

## Notes

- The schedule is daily while the repository is private, to save Actions minutes. Make it hourly when public.
- GitHub stops scheduled workflows in an inactive public repository after 60 days.
