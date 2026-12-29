# web: agent notes

Read `../AGENTS.md` first.

- Reach the engine only through `loadEngine` (`engine.js`). Never read WebAssembly memory here.
- `build-site.mjs` inlines the modules into one HTML file that must work from `file://`. It rewrites
  imports with patterns, so keep imports and exports in the plain forms it already handles.
- `build-site.mjs` finds page modules and their exports by following static imports from `app.js`,
  so adding a module does not touch the build script.
- Insert entry names and notes with `textContent`, never `innerHTML`.
- No network requests except a model download the visitor asks for.
- Check in a browser at desktop and phone widths, in light and dark.
