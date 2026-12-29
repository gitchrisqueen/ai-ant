# tools: agent notes

Read `../AGENTS.md`, `README.md` here and `../.claude/skills/release/SKILL.md` first.

- `release/` decides what gets published. A person reads every change to it, however green CI is.
- A new or removed file of the published site needs the same change in `release/published.txt`.
- Do not tag, release or change repository variables to test a change.
- After a change: `node --test tools/release/*.test.mjs`.
