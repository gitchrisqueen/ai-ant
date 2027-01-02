# Pass test of the settings guide (issue 76, point 5)

Three AI assistants each get only [`web/settings.json`](../web/settings.json) and the ten questions below. The pass
mark is nine correct answers for each. The maintainer's agent runs the test and scores it against the answer key.
The three of the newest run are Claude models.

| Run | File | Correct, of 10 |
|---|---|---|
| 2027-01-02 | SHA-256 `7d9ba2137b087d6e3a1a8c81d9b3f1afad41e0fa423e6a82e9713ea887bd492e` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10 |
| 2027-01-01 | SHA-256 `b029975d6c00b5aa844b7bbdaed2872956fa19b05c8ff92fb7bfd94cdf7efd3b` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10. [Their replies](https://github.com/gitchrisqueen/ai-ant/blob/1740a52e70cf4a8ddd57d231fedba0b2c6a2b340/docs/settings-pass-test.md) |
| 2026-12-31, sixth run | SHA-256 `2cbde770ead2d4b505b01393adfb0c150075fe9c4fae51f71ebb4dddeaa8fa64` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10. [Their replies](https://github.com/gitchrisqueen/ai-ant/blob/d453e39094032c6ae636200a9ce996f71690b003/docs/settings-pass-test.md) |
| 2026-12-31, fifth run | SHA-256 `c4135bd6d2ced12c26587ed615a30fbc477900faba235c36f09777ad31b8ed00` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10. [Their replies](https://github.com/gitchrisqueen/ai-ant/blob/f969e9f2c26f921701cfefb47ecfa18bd29e8db2/docs/settings-pass-test.md) |
| 2026-12-31, fourth run | SHA-256 `b7c73edb3163d7b5642751b7340a97b796023b04d6bb602e5183f302127d184f` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10. [Their replies](https://github.com/gitchrisqueen/ai-ant/blob/f8e697d58e4cb65e2f57a2b9cb13f3df0ea9fd54/docs/settings-pass-test.md) |
| 2026-12-31, third run | SHA-256 `9feeb98adab4c50ad7dae7deec162daa1340f7cfb011723b8187f90a04d93110` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10. [Their replies](https://github.com/gitchrisqueen/ai-ant/blob/7ce18c4cf440671c87f4b631550c5a0a28b9ca6b/docs/settings-pass-test.md) |
| 2026-12-31, second run | SHA-256 `558b59098ffa2df4501011572c01b16e173353f25e34f86bda2405ca880e0371` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10. [Their replies](https://github.com/gitchrisqueen/ai-ant/blob/22f83e00c38dd198c99dcc69b86267b9eb49535c/docs/settings-pass-test.md) |
| 2026-12-31 | SHA-256 `60b29288a0ef8b1033c314535c63cd6596bf0c16b6a42ac8335591431384907c` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10. [Their replies](https://github.com/gitchrisqueen/ai-ant/blob/4a34c959891f1552009f6901fb12fd6d946b52be/docs/settings-pass-test.md) |
| 2026-12-30, fourth run | SHA-256 `b15a17d1477557faff6647031bbba00edaa172b5b5710da0f537a08971bf08e1` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10. [Their replies](https://github.com/gitchrisqueen/ai-ant/blob/ff677599462d9f3592b69d59a44e6a84bf18207c/docs/settings-pass-test.md) |
| 2026-12-30, third run | SHA-256 `0e2aeb4ec7fcd474cbc50d9b71e702c10ffefb705e5406a74c607b62913f8d8f` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10. [Their replies](https://github.com/gitchrisqueen/ai-ant/blob/4d5454b8a3a04d2b39a57c9059b318038630c37e/docs/settings-pass-test.md) |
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

1. Scent fading controls how long trails stay. Its highest value is 1 (range 0 to 1, starts at 0.04), and runs showed no clear effect there.
2. Set New food appearing to 0 (range 0 to 1, starts at 0.4). Runs at 0 ended with no adults left.
3. At 1 (start 0.4), runs averaged 4292 ants alive vs 1598, 20001 food brought home vs 10211, and 8960 deaths vs 5638.
4. Share outside nest starts at 0.35. At 0, no adults were left.
5. No. Ants at the start can only be set before the first step.
6. The highest Scent strength is 2 (range 0 to 2, starts at 1). A setup file asking for 3 is refused, not cut.
7. At 0, no adults were left.
8. Speed is gene 0. Turning it to 1 did not clearly bring home more food (10573 vs 10391 at start, within the spread), but deaths rose.
9. Ants that still lay scent rebuild the trail, often within seconds. Ants also find their way home without scent.
10. Scent fading, New food appearing, Mutation rate, Temperature and Who breeds.

### Claude Sonnet

1. Scent fading sets how long trails stay, and its highest value is 1 (it starts at 0.04). In the runs, 0 and 1 both showed no clear effect.
2. Set New food appearing to 0, which means never. In the run at 0, no adults were left, so the colony died out.
3. At 1, the averages were 4292 ants alive, 20001.1 food brought home and 8960.4 deaths. At the start value of 0.4 they were 1598.1 ants, 10211.3 food and 5638.4 deaths.
4. Share outside nest starts at 0.35. At 0, no adults were left: ants 0, food 0, deaths 255.9.
5. No. Ants at the start can only be set before the first step. The page has no control for it, but a recording or a link can carry it.
6. The highest Scent strength is 2. The simulation cuts a value to the nearest end, but setup files, links and recordings refuse a value outside 0 to 2, so a setup file asking for 3 is refused.
7. At 0, no adults were left: ants 0, with 100 deaths. At 1, the result matched the start value of 0.5, so no clear effect.
8. Speed is gene 0. At 1, food brought home averaged 10572.6 against 10390.6 at the start. That gap is smaller than the spread (233 and 158), so it was not a clear gain. Only deaths rose.
9. Ants that lay scent put the trail back, often within seconds. Ants also know the way home without scent.
10. A link to a match can carry scent fading, new food, mutation rate, temperature and who breeds. Both colonies of the match get the same values.

### Claude Opus

1. Scent fading, which goes from 0 (never fades) to a highest value of 1. It starts at 0.04, where scent halves in about 29 seconds.
2. Set New food appearing to 0, which you can do at any time. In the test runs at 0, no adults were left after 10 simulated minutes.
3. There were more ants alive (average 4292 against 1598.1) and more food brought home (20001.1 against 10211.3). There were also more deaths (8960.4 against 5638.4).
4. It starts at 0.35. At 0, no adults were left and no food was brought home.
5. No, it can only be set before the first step. The page has no control for it, but a recording or a link can carry it.
6. The highest is 2, which is double. A setup file that asks for 3 is refused.
7. At 0, where the larvae starve.
8. Speed is gene 0. Turning it up to 1 had no clear effect on food brought home (average 10572.6 against 10390.6, which is within the spread between worlds). The only clear effect was more deaths.
9. Ants that lay scent put the trail back, often within seconds. Ants also know the way home without scent.
10. Scent fading, New food appearing, Mutation rate, Temperature and Who breeds. Who breeds is always 2 (one queen), so it cannot be changed.
