# assets

The sprite sheets and the script that draws them from simple solid shapes. There is no downloaded art.

| File | What it holds |
|---|---|
| `bake.mjs` | Draws the sheets and writes `web/sheets.js` |
| `field.webp`, `close.webp`, `small.webp` | Sheets that the page carries |
| `predators.webp` | Baked, but not carried by the page yet |
| `Dockerfile` | `cwebp`, used by `bake.mjs` |
| `bake.test.mjs` | Tests the sheets |

From the repository root, with Docker and Node.js:

```bash
node assets/bake.mjs              # draws the sheets again
node --test assets/bake.test.mjs
```

`bake.mjs` overwrites the tracked `.webp` files and `web/sheets.js`. If `git status` shows no change after a run, the
sheets were already current. To undo a bad run: `git checkout -- assets/*.webp web/sheets.js`.

The sheet layout is described in [`docs/graphics.md`](../docs/graphics.md), section 3.
