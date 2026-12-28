# core: agent notes

Read `../AGENTS.md`, `../docs/contract.md` and `../.claude/skills/blood-lang/SKILL.md` first.

- The exports in `main.blood` are a contract with `scenarios/host.mjs`. Change the contract first.
- No memory allocation inside a step. Use fixed arrays, one per field.
- All randomness comes from the world's state, and `ant_hash` must cover new state.
- No imports in the module and no `unsafe`.
- After a change: `./dev check && ./dev test && ./dev wasm`, then all behaviour tests.
- Starting network weights in `brain.blood` come from `scenarios/fit/fit_founder.py`. Do not edit them by hand.
