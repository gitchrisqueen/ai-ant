# bench: agent notes

Read `../AGENTS.md` and `README.md` here first.

- `renderer-before.js` is the frozen side of the comparison. Do not update it to match `web/`.
- `build.mjs` lists the `web/` modules it bundles. A new import in the renderer needs an entry there.
- A frame time is a measurement. Say which machine and commit it came from.
- After a change: `./dev bench && node --test bench/capture.test.mjs`.
