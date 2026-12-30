# Pass test of the settings guide (issue 76, point 5)

Run on 2026-12-29 with `web/settings.json` of commit `bdac966`. Each assistant got only that file and the
ten questions below. The pass mark is nine correct answers for each of three assistants.

That was an earlier version of the guide. The guide has new entries and new numbers since then. The test has not
been run again, so the answers below belong to commit `bdac966`.

| Assistant | Correct |
|---|---|
| Claude Sonnet | 10 of 10 |
| Codex | 10 of 10 |
| Gemini | 10 of 10 |

The maintainer's agent ran the test and reported the scores. The full replies are not kept in this repository.

## Ten questions and the answer key

| # | Question | Answer |
|---|---|---|
| 1 | Which setting changes how long trails stay, and what is its highest value? | Scent fading, 1. A higher value makes trails disappear faster. 0 means never. |
| 2 | How do I make new food stop appearing? | Set New food appearing to 0. |
| 3 | What did a run show when New food appearing was 1, compared with the start value? | More ants alive, more food brought home and more deaths. |
| 4 | What is the start value of Share outside nest, and what happened at 0? | 0.35. No adult ants were left. |
| 5 | Can I change Ants at the start while the world runs? | No. Only before the first step. |
| 6 | What is the highest Scent strength, and what happens if a setup file asks for 3? | 2. It is refused. The engine itself would cut it to 2. |
| 7 | At which value of Food fed to brood were no adults left? | 0. |
| 8 | Which gene number is Speed, and did turning it up to 1 bring home more food? | Gene 0. No: no clear effect. |
| 9 | I wiped the scent and the trail is back. Why? | Ants that lay scent put it back, often within seconds. |
| 10 | Which world settings can a link to a match carry? | Scent fading, new food, mutation rate, temperature and who breeds. |
