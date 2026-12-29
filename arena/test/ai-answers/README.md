# Answers from AI assistants

The pass test of [issue 66](https://github.com/gitchrisqueen/ai-ant/issues/66) needs ten answers from at least three
assistants, each given only the rules text (`node arena/cli.mjs brief`). Save each reply as it came, unedited, one file
per answer: `<assistant>-<number>.txt`, for example `claude-1.txt`. The part before the last `-` names the assistant.

Do not write or edit an answer by hand. No answer is here yet.

Then run, from the repository root, after `./dev wasm`:

```bash
node arena/ai-setup-pass.mjs --out arena/test/ai-answers/result.json
```
