# assets: agent notes

Read `../AGENTS.md` and `README.md` here first.

- Do not edit a `.webp` file or `web/sheets.js` by hand. Change `bake.mjs` and run it.
- Commit the new sheets and `web/sheets.js` together with the change to `bake.mjs`.
- `bake.mjs` and `Dockerfile` decide what gets built, so a person reads changes to them.
- After a change: `node assets/bake.mjs && node --test assets/bake.test.mjs`.
