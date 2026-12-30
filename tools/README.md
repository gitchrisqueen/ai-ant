# tools

Developer tooling. `release/` holds the release tooling and checks of the published site. `watch/` looks at
the live site and the releases from outside GitHub Actions, and can hold releases with a `stop` issue: see [its notes](watch/README.md).

| File in `release/` | What it does |
|---|---|
| `precheck.mjs` | Decides what the release workflow may release or rebuild |
| `release.config.cjs`, `rules.cjs` | Release settings and version rules |
| `prepare-site.mjs` | Gets a built site ready to publish |
| `check-site.mjs`, `published.txt` | Refuse a site that differs from the list of files |
| `live-check.mjs` | Opens the live site after a deploy |
| `dry-run.sh` | Shows which version a change would get. See [AGENTS.md](../AGENTS.md#commands) |
| `*.test.mjs` | Tests |

From the repository root:

```bash
node --test tools/release/*.test.mjs
```

How releases work and how to undo one: [the release notes](../.claude/skills/release/SKILL.md).
