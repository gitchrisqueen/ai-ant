# Pass test of the settings guide (issue 76, point 5)

Three AI assistants each get only [`web/settings.json`](../web/settings.json) and the ten questions below. The pass
mark is nine correct answers for each. The maintainer's agent runs the test and scores it against the answer key.

| Run | File | Correct, of 10 |
|---|---|---|
| 2026-12-30 | SHA-256 `39559c64aac6f946c53131761c1554a0d09d2afcaeb5394d7e6eed2292ebd72e` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10 |
| 2026-12-29 | Commit `bdac966`, an earlier guide | Claude Sonnet 10, Codex 10, Gemini 10. The replies were not kept |

The result belongs to the file with that SHA-256 (`shasum -a 256 web/settings.json`). After a change, ask again.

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

## The replies of 2026-12-30

### Claude Haiku

1. Scent fading. Its highest value is 1, and 0 means scent never fades.
2. Set New food appearing to 0, which means never.
3. At 1 the run had 4292 ants alive (start 1598.1), 20001.1 food brought home (start 10211.3) and 8960.4 deaths (start 5638.4).
4. It starts at 0.35. At 0 no adults were left.
5. No. Ants at the start can be set only before the first step.
6. The highest is 2 (double). A setup file asking for 3 is refused, not cut to 2.
7. 0. At 0 no adults were left.
8. Gene 0. The file does not say it brought home more food: at 1 it reports more deaths, and food only rose from 10390.6 to 10572.6.
9. Ants that lay scent put the trail back, often within seconds. Ants also find the way home without scent.
10. Scent fading, New food appearing, Mutation rate, Temperature and Who breeds.

### Claude Sonnet

1. Scent fading controls how long trails stay. Its highest value is 1.
2. Set New food appearing to 0, which means never. In the run at 0, no adults were left.
3. At 1, the run showed more ants alive (4292 against 1598.1 at the start value 0.4). It also showed more food brought home (20001.1 against 10211.3) and more deaths (8960.4 against 5638.4).
4. The start value is 0.35. At 0, no adults were left.
5. No. It can be set only before the first step, and the page has no control for it. A recording or a link can carry it.
6. The highest is 2. Setup files, links and recordings refuse a value outside the range, so they would refuse 3.
7. At 0. At that value larvae starve and no adults were left.
8. Speed is gene 0. Turning it up to 1 showed no clear food gain (10572.6 against 10390.6 at 0.6). The file's only listed effect at 1 is more deaths.
9. Ants that lay scent put the trail back, often within seconds.
10. A link to a match can carry scent fading, new food, mutation rate, temperature and who breeds.

### Claude Opus

1. Scent fading changes how long trails stay. Its highest value is 1 (range 0 to 1, start 0.04), and higher values make scent disappear faster.
2. Set New food appearing to 0, which means a new heap never appears. In the test runs, no adults were left at 0.
3. At 1 there were more ants alive (about 4,292 against 1,598), more food brought home (about 20,001 against 10,211) and more deaths (about 8,960 against 5,638). The start value is 0.4.
4. It starts at 0.35. At 0, no adults were left and no food was brought home.
5. No, it can only be set before the first step. The page has no control for it, but a recording or a link can carry it.
6. The highest is 2 (double). A setup file that asks for 3 is refused.
7. At 0, where the larvae starve.
8. Speed is gene 0. No, turning it up to 1 showed no clear gain in food (about 10,573 against 10,391, too small a difference to count); the only clear effect was more deaths.
9. Ants that lay scent put the trail back, often within seconds. Wipe scent also only removes scent near your click.
10. Scent fading, New food appearing, Mutation rate, Temperature and Who breeds.
