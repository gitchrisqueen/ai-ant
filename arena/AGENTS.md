# arena: agent notes

Read `../AGENTS.md`, `README.md` here and `../.claude/skills/arena-setup/SKILL.md` first.

- An entry is data only. `checkEntry` refuses unknown fields. No entry runs code.
- `index.js` has no dependencies and runs in Node and in a browser.
- A results file must replay to the same hashes. Do not add clock time or unseeded randomness.
- Test with `node --test arena/test/arena.test.mjs`.
