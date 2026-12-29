# web/strategist: agent notes

Read `../../AGENTS.md` and the strategist section of `../../docs/contract.md` first.

- `scripted.js` is a demonstration that follows fixed rules; it does not play better than fixed settings.
- `schema.js` checks every action, and only colony 0 is changed.
- Replay uses the recorded commands (`record.js`).
- Test with `node --test web/strategist/strategist.test.js`.
