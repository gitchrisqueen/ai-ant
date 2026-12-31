# Research notes

## Running a script on GitHub

`measure.yml` runs a research script split over up to 20 jobs, each with the engine of the branch in
`build/ant.wasm`. The script must:

- be named `docs/research/NAME-run.mjs` (small letters, digits and hyphens);
- take `--shard i/n` and do only part `i` (from 1) of `n`, so that the `n` parts together are the whole study;
- take `--out file` and write its result there;
- take `--seeds 101,102`, and use its own seeds without it;
- finish within 120 minutes for each shard, and exit 0.

The older scripts here do not take these arguments. [`shard.mjs`](shard.mjs) reads the three: `const { out, seeds, mine } = shardArgs();`, then `mine(jobs)`.

```bash
gh workflow run measure.yml -f ref=BRANCH -f study=docs/research/NAME-run.mjs -f shards=8
```

`-f seeds=101,102` is optional. The run's artifact `study` holds `shard-1.json` to `shard-n.json`.
It does not merge what is in them.
