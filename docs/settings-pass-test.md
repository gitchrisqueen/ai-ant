# Pass test of the settings guide (issue 76, point 5)

Three AI assistants each get only [`web/settings.json`](../web/settings.json) and the ten questions below. The pass
mark is nine correct answers for each. The maintainer's agent runs the test and scores it against the answer key.
The three of the newest run are Claude models.

| Run | File | Correct, of 10 |
|---|---|---|
| 2026-12-31, second run | SHA-256 `558b59098ffa2df4501011572c01b16e173353f25e34f86bda2405ca880e0371` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10 |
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

1. Scent fading sets how long trails stay. Its highest value is 1, and 0 means scent never fades.
2. Set New food appearing to 0, which means never. Values run from 0 to 1, and it starts at 0.4.
3. At 1, the run showed more ants alive (4,292 vs 1,598), more food brought home (20,001 vs 10,211) and more deaths (8,960 vs 5,638).
4. Share outside nest starts at 0.35. At 0, no adults were left.
5. No. Ants at the start is fixed before the first step. The page has no control for it, but a recording or link can carry it.
6. The highest Scent strength is 2 (double). A setup file asking for 3 is refused, not cut to 2.
7. At 0, no adults were left.
8. Speed is gene 0. Turning it to 1 showed more deaths, but no clear gain in food: 10,573 brought home vs 10,391 at the start, a gap within the spread.
9. Ants that lay scent put the trail back, often within seconds. Ants also find the way home without scent.
10. A link can carry scent fading, new food, mutation rate, temperature and who breeds.

### Claude Sonnet

1. Scent fading sets how long trails stay. Its highest value is 1.
2. Set New food appearing to 0. In the runs at 0, no adults were left.
3. At 1, compared with the start value of 0.4, more ants stayed alive (4292 against 1598). More food came home (20001 against 10211) and there were more deaths (8960 against 5638).
4. Share outside nest starts at 0.35. At 0, no adults were left.
5. No. Ants at the start can only be set before the first step. The page has no control for it, but a recording or a link can carry it.
6. The highest Scent strength is 2. A setup file that asks for 3 is refused, not cut to 2.
7. At Food fed to brood 0, no adults were left.
8. Speed is gene 0. At 1, food brought home was 10572.6 against 10390.6 at the start, which is within the spread. The file reports only more deaths at 1, so it did not clearly bring home more food.
9. Ants that lay scent put the trail back, often within seconds, and Wipe scent only removes what is there at that moment.
10. A link to a match can carry scent fading, new food, mutation rate, temperature and who breeds. These are listed under "World settings in a link".

### Claude Opus

1. Scent fading changes how long trails stay. Its highest value is 1, where scent fades fastest; at 0 it never fades.
2. Set New food appearing to 0, which means a new heap never appears. In the test runs at 0, no adults were left after 10 simulated minutes.
3. At 1 there were more ants alive (about 4,292 against 1,598), more food brought home (about 20,001 against 10,211) and more deaths (about 8,960 against 5,638) than at the start value of 0.4. These are averages of 10 worlds.
4. It starts at 0.35. At 0, no adults were left and no food was brought home.
5. No, it can only be set before the first step. The page has no control for it, but a recording or a link can carry it.
6. The highest is 2 (double). A setup file that asks for 3 is refused, not cut to 2.
7. At 0, where the larvae starve.
8. Speed is gene 0. Turning it up to 1 showed no clear gain in food brought home; the only clear effect was more deaths.
9. Ants that lay scent put the trail back, often within seconds. Wiping only removes the scent near your click at that moment.
10. Scent fading, New food appearing, Mutation rate, Temperature and Who breeds (which is always 2, one queen).
