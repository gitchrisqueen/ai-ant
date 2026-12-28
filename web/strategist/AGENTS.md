# web/strategist: agent notes

Read `../../AGENTS.md` and the strategist section of `../../docs/contract.md` first.

- Model output is untrusted. `schema.js` checks every action, and only colony 0 is changed.
- Downloads start only when the visitor asks. Keep versions and revisions pinned in `models.json`.
- Each model and runtime keeps its own licence. Update the table in the root `README.md` if they change.
- Model answers differ between runs. Replay uses the recorded commands (`record.js`).
- Test with `node --test web/strategist/strategist.test.js`. It downloads no model.
