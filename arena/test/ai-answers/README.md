# Answers from AI assistants

The pass test of [issue 66](https://github.com/gitchrisqueen/ai-ant/issues/66) needs ten answers from at least three
assistants, each given only the rules text (`node arena/cli.mjs brief`). Save each reply as it came, unedited, one file
per answer: `<assistant>-<number>.txt`, for example `claude-1.txt`. The part before the last `-` names the assistant.

Do not write or edit an answer by hand.

## The ten answers here

Asked on 2026-12-29, once each, with the output of `node arena/cli.mjs brief` and nothing else (the page gives the
visitor no extra sentence). SHA-256 of that text:
`5dd724e9ba4b34bea4fa88888ff667e8eb32a581bb1c73fb4e99213870fda38b`. Each run started in a new empty folder, with tools
switched off and no project files. No answer was edited, and none held a personal path or name.

| File | Command | Model |
|---|---|---|
| `claude-1.txt`, `claude-4.txt` | `claude -p --safe-mode --tools ""` | claude-opus-5-6 |
| `claude-2.txt`, `claude-5.txt` | the same | claude-sonnet-5-6 |
| `claude-3.txt` | the same | claude-haiku-5-5 |
| `codex-1.txt` to `codex-5.txt` | `codex exec --sandbox read-only` | gpt-6.3-astra |

- **Only two assistants, so points 1 and 2 have no verdict.** Gemini (`agy -p`) was to give four. It asked for a new
  login, which was not worked around, so there is no Gemini answer. Claude and Codex gave five each instead.
- Codex still loaded the machine's global `AGENTS.md`, the owner's general rules for agents: its login and that file
  share one folder. Those rules are not about this simulator. So the Codex runs did not get the rules text alone.

Then run, from the repository root, after `./dev wasm`:

```bash
node arena/ai-setup-pass.mjs --out arena/test/ai-answers/result.json
```
- The rules text changed after these answers: it now says when a match is a draw, and one line about food heaps is
  shorter. Its SHA-256 is now `7c7e0ac1bb235d3b6dd18450347cad4975d96260efd0178fe443b46ce994f085`. No range, option or
  default changed. All ten answers are still valid, and none was asked again.

[result.json](result.json) holds the run of 2026-12-29 with the default seeds: the engine's SHA-256, every setup and
every number. `point1.pass` and `point2.pass` are `null`, which is no verdict.

