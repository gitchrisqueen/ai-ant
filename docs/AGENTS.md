# docs: agent notes

Read `../AGENTS.md` and `README.md` here first.

- `contract.md` is the specification. Change it first, then the code.
- A design is a proposal. Do not describe it as built until the code does it.
- Label a number from a model as a model result. Keep its source or commit.
- When you add a file, add it to the table in `README.md`.
- After a change: `node .github/scripts/check-docs.mjs`. CI also lints Markdown with `.github/markdownlint.jsonc`.
