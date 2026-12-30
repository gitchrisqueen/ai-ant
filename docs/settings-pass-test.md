# Pass test of the settings guide (issue 76, point 5)

Three AI assistants each get only [`web/settings.json`](../web/settings.json) and the ten questions below. The pass
mark is nine correct answers for each. The maintainer's agent runs the test and scores it against the answer key.
The three of the newest run are Claude models.

| Run | File | Correct, of 10 |
|---|---|---|
| 2026-12-30, third run | SHA-256 `0e2aeb4ec7fcd474cbc50d9b71e702c10ffefb705e5406a74c607b62913f8d8f` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10 |
| 2026-12-30, second run | SHA-256 `888c6cf4c7524859427a611706c690b44953ac39f392880fb3d6e5f82c97bf07` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10. [Their replies](https://github.com/gitchrisqueen/ai-ant/blob/1de401920d0395e8197ecc37149c34d2ca73ed5e/docs/settings-pass-test.md) |
| 2026-12-30 | SHA-256 `8cdcea5dc0f1fa92ad9a3dd5af196309a1bc02bc74d742acf355fbede6f66d9b` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10. [Their replies](https://github.com/gitchrisqueen/ai-ant/blob/efbf5e9ade35ff3f16080fd9e638f20abb918140/docs/settings-pass-test.md) |
| 2026-12-29 | Commit `bdac966`, an earlier guide | Claude Sonnet 10, Codex 10, Gemini 10. The replies were not kept, so nobody can check this run |

The newest result belongs to the file with that SHA-256 (`shasum -a 256 web/settings.json`). After a change, ask again.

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

## The replies of the newest run

### Claude Haiku

1. Scent fading sets how long trails stay. Its range is 0 to 1, so the highest value is 1, where the runs showed no clear effect.
2. Set New food appearing to 0, which means never. In the runs, at 0 no adults were left, so the colony died out.
3. At 1, compared with the start value of 0.4, living ants rose from 1,598 to 4,292, food brought home rose from 10,211 to 20,001, and deaths rose from 5,638 to 8,960. This was a clear difference.
4. Share outside nest starts at 0.35. At 0, no adults were left, so the colony died out.
5. No. Ants at the start can be set only before the first step.
6. The highest Scent strength is 2. A setup file asking for 3 is refused, because setup files refuse values outside the range.
7. At 0, no adults were left, which means the colony had no ants.
8. Speed is gene 0. Turning it up to 1 did not clearly bring home more food (10,573 against 10,391 at the start, within the spread), and the measured effect was more deaths.
9. Ants that lay scent put the trail back, often within seconds. Ants also know the way home without scent.
10. A match link can carry scent fading, new food, mutation rate, temperature and who breeds.

### Claude Sonnet

1. Scent fading sets how long trails stay. Its highest value is 1. It runs from 0 (never fades) to 1 and starts at 0.04.
2. Set New food appearing to 0. In the runs, 0 left no adults alive, so the colony died out.
3. At 1, compared with the start value of 0.4, there were more ants alive (4292 vs 1598.1), more food brought home (20001.1 vs 10211.3) and more deaths (8960.4 vs 5638.4).
4. Share outside nest starts at 0.35. At 0, no adults were left: ants 0, food 0, deaths 255.9.
5. No. Ants at the start can only be set before the first step. The page has no control for it, but a recording or a link can carry it.
6. The highest Scent strength is 2. The simulation cuts a value to the nearest end, but setup files, links and recordings refuse 3.
7. At 0, no adults were left. The start value is 0.5, and 1 showed no clear effect.
8. Speed is gene 0. Turning it up to 1 did not clearly bring home more food: 10572.6 vs 10390.6 at the start, and the gap is within the spread. The only effect listed is more deaths.
9. Ants that lay scent put the trail back, often within seconds. Ants also know the way home without scent.
10. A link to a match can carry scent fading, new food, mutation rate, temperature and who breeds.

### Claude Opus

1. Scent fading. It goes from 0 (scent never disappears) to a highest value of 1 (fades fastest), and starts at 0.04.
2. Set New food appearing to 0, which you can do at any time. In the runs at 0, no adults were left after 10 simulated minutes.
3. At 1 there were more ants alive (about 4292 against 1598), more food brought home (about 20001 against 10211) and more deaths (about 8960 against 5638). The start value is 0.4.
4. It starts at 0.35. At 0, no adults were left and no food was brought home.
5. No, it can be set only before the first step. The page has no control for it, but a recording or a link can carry it.
6. The highest is 2, which means double scent. A setup file that asks for 3 is refused.
7. At 0, where the larvae starve.
8. Speed is gene 0. Turning it up to 1 showed no clear gain in food: the average was slightly higher (about 10573 against 10391), but within the spread between worlds. The only clear effect was more deaths.
9. Ants that lay scent put the trail back, often within seconds. They also know the way home without scent.
10. Scent fading, new food appearing, mutation rate, temperature and who breeds. Who breeds is always 2, meaning one queen, so it cannot be changed.
