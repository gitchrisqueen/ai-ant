# bench

A frame-time benchmark of the drawing code, and a script that takes pictures of the page.

| File | What it holds |
|---|---|
| `build.mjs` | Builds `build/bench.html`, one self-contained file |
| `bench.js`, `bench.html` | The benchmark and its page |
| `renderer-before.js` | A frozen copy of the renderer, to compare against |
| `capture.mjs` | Takes pictures from the built page in Chrome. Usage is at the top of the file |
| `capture.test.mjs` | Tests `capture.mjs` |

From the repository root:

```bash
./dev bench                          # writes build/bench.html
node --test bench/capture.test.mjs
```

Open `build/bench.html` from disk in a browser with a GPU and press **Run full**.
Measured results are in [`docs/graphics.md`](../docs/graphics.md).
