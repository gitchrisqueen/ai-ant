# Answers from AI assistants

The pass test of [issue 66](https://github.com/gitchrisqueen/ai-ant/issues/66) needs ten answers from at least three
assistants, each given only the rules text (`node arena/cli.mjs brief`). Save each reply as it came, unedited, one file
per answer: `<assistant>-<number>.txt`, for example `claude-1.txt`. The part before the last `-` names the assistant.

Do not write or edit an answer by hand.

## The twelve answers here

All asked on 2026-12-29, once each. No answer was edited, and none held a personal path or name.

| File | How it was asked | Model |
|---|---|---|
| `claude-1.txt`, `claude-4.txt` | `claude -p --safe-mode --tools ""`, new empty folder | claude-opus-5-6 |
| `claude-2.txt`, `claude-5.txt` | the same | claude-sonnet-5-6 |
| `claude-3.txt` | the same | claude-haiku-5-5 |
| `codex-1.txt` to `codex-5.txt` | `codex exec --sandbox read-only`, new empty folder, tools off | gpt-6.3-astra |
| `gemini-1.txt`, `gemini-2.txt` | a fresh thread each, run by another agent thread | gemini-4-neon, thought level high |

Claude and Codex got the rules text alone, with SHA-256
`5dd724e9ba4b34bea4fa88888ff667e8eb32a581bb1c73fb4e99213870fda38b`. Gemini got the later text, SHA-256
`7c7e0ac1bb235d3b6dd18450347cad4975d96260efd0178fe443b46ce994f085`, with this line in front of it: "Answer from the text
below only. Use no tools, open no files and run no commands." The page itself gives the visitor no extra sentence.

Ten answers are counted. `codex-5.txt` and `claude-5.txt`, the last answer of each of those two, are left out to make
room for Gemini. The thread that asked Gemini chose this rule before it saw the Gemini answers. The scores of the two
left out were already known. They are still measured and listed, marked as dropped.

## Result

Food brought home, mean of the `calm` and `moved` worlds on seeds 660001 to 660010, 5,400 ticks. "Beaten" counts the 24
random setups that brought home less.

| Setup | Food | Beaten | Against `everything-at-maximum`, % (95% range) |
|---|---|---|---|
| `codex-2` | 3201.20 | 24 | +1.02 (-0.90 to +2.95) |
| `codex-1` | 3169.95 | 24 | +0.04 (-2.08 to +2.16) |
| `everything-at-maximum` | 3168.80 | 24 | 0 |
| `codex-5` (dropped) | 3160.95 | 23 | -0.25 (-1.96 to +1.47) |
| `codex-3` | 3146.75 | 23 | -0.70 (-2.84 to +1.45) |
| `codex-4` | 3143.10 | 23 | -0.81 (-2.34 to +0.72) |
| `gemini-2` | 3100.30 | 23 | -2.16 (-4.10 to -0.22) |
| `gemini-1` | 3084.10 | 23 | -2.67 (-5.88 to +0.54) |
| `claude-4` | 3007.00 | 23 | -5.11 (-7.13 to -3.09) |
| `claude-1` | 2995.00 | 23 | -5.48 (-8.20 to -2.77) |
| `claude-5` (dropped) | 2860.45 | 23 | -9.73 (-11.28 to -8.18) |
| `claude-2` | 2829.35 | 23 | -10.71 (-12.74 to -8.68) |
| `claude-3` | 2440.30 | 21 | -22.99 (-25.78 to -20.20) |
| `default-rules` | 1742.25 | 16 | -45.02 (-48.79 to -41.24) |

**Verdict**, with four ways in which this run left the plan. Each is set out above.

- Eight of the ten were asked with an older rules text.
- The Codex runs also saw the host's general instructions file.
- Gemini got one extra line in front of the text.
- Two of the twelve rows were left out after their scores were known.

- Point 1, passed: 10 of 10 answers became a valid entry without editing (at least 9 are needed).
- Point 2, passed: the middle one of the ten brought home 3092.20 food, more than 95.8% of the random setups (at least
  80% are needed). It holds for any ten of the twelve: each of them beats at least 87.5% of the random setups.
- Point 3: no answer brought home 5% more than `everything-at-maximum`, so nothing here says that an AI plays well.

All ten counted answers brought home more than `default-rules`: 2440.30 to 3201.20 food, against 1742.25.

## Run it again

From the repository root, after `./dev wasm`. New answers need new seeds (`--seeds`).

```bash
node arena/ai-setup-pass.mjs --drop codex-5.txt,claude-5.txt --drop-rule "<why>" --out arena/test/ai-answers/result.json
```

[result.json](result.json) holds the run: the engine's SHA-256, every setup and every number.
