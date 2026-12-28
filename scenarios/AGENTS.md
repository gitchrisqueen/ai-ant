# scenarios: agent notes

Read `../AGENTS.md` and `../.claude/skills/behaviour-tests/SKILL.md` first.

- Write the pass rule before you run the engine. Never loosen it to make a test pass.
- `host.mjs` is shared with the page and the Arena, and runs in browsers: no Node-only code in it.
- `--quick` uses 3 seeds and a small world. It is a smoke test, not a verdict.
