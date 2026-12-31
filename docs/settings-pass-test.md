# Pass test of the settings guide (issue 76, point 5)

Three AI assistants each get only [`web/settings.json`](../web/settings.json) and the ten questions below. The pass
mark is nine correct answers for each. The maintainer's agent runs the test and scores it against the answer key.
The three of the newest run are Claude models.

| Run | File | Correct, of 10 |
|---|---|---|
| 2026-12-31, fourth run | SHA-256 `b7c73edb3163d7b5642751b7340a97b796023b04d6bb602e5183f302127d184f` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10 |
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

1. Scent fading sets how long trails stay. Its highest value is 1, and at 1 these runs showed no clear effect.
2. Set New food appearing to 0, which means no new heaps appear.
3. At 1 instead of the start value of 0.4, the run averaged about 4,292 ants against 1,598, about 20,001 food brought home against 10,211, and about 8,960 deaths against 5,638.
4. Share outside nest starts at 0.35. At 0, no adults were left.
5. No. Ants at the start has no page control and can only be set before the first step, through a recording or a link.
6. The highest Scent strength is 2 (double). A setup file asking for 3 is refused.
7. Food fed to brood at 0 left no adults.
8. Speed is gene 0. Turning it to 1 did not clearly bring home more food; the entry records only more deaths at 1.
9. Ants that lay scent put the trail back, often within seconds. Ants also find the way home without scent.
10. A link can carry scent fading, new food appearing, mutation rate, temperature and who breeds. A match link also carries the seed, the length and the setups, and ants at the start can be carried too.

### Claude Sonnet

1. Scent fading changes how long trails stay. Its highest value is 1, and it starts at 0.04.
2. Set New food appearing to 0, which means never. A run at 0 ended with no adults left, so the colony died out.
3. At 1, the runs showed more ants alive (about 4292 against 1598.1 at the start of 0.4), more food brought home (about 20001 against 10211) and more deaths (about 8960 against 5638).
4. The start value of Share outside nest is 0.35. At 0, no adults were left.
5. No. Ants at the start can be set only before the first step, and the page has no control for it. A recording or a link can carry it.
6. The highest Scent strength is 2, and it starts at 1. A setup file that asks for 3 is refused, because setup files, links and recordings refuse values outside the range.
7. Food fed to brood at 0 left no adults; it starts at 0.5. At 1 there was no clear effect.
8. Speed is gene 0. Turning it up to 1 did not clearly bring home more food (about 10573 against 10391 at the start of 0.6, a difference smaller than the world-to-world spread). The only clear effect listed for 1 is more deaths.
9. Ants that lay scent put the trail back, often within seconds. Ants also know the way home without scent.
10. A link to a match can carry scent fading, new food, mutation rate, temperature and who breeds.

### Claude Opus

1. The setting is Scent fading, and its highest value is 1. It starts at 0.04, and at 0 scent never fades.
2. Set New food appearing to 0, which means never. You can do this at any time, but in the runs at 0 no adults were left.
3. At 1 there were more ants alive, more food brought home and more deaths than at the start value of 0.4. On average, ants went from about 1,598 to 4,292, food from about 10,211 to 20,001, and deaths from about 5,638 to 8,960.
4. It starts at 0.35. At 0, no adults were left and no food was brought home.
5. No, it can only be set before the first step. The page has no control for it, but a recording or a link can carry it.
6. The highest Scent strength is 2, which is double. A setup file that asks for 3 is refused.
7. No adults were left at 0, because the larvae starve.
8. Speed is gene 0. Turning it up to 1 showed no clear gain in food: the average was about 10,573 against 10,391 at the start value, which is within the spread between worlds. The clear effect was more deaths.
9. Ants that lay scent put the trail back, often within seconds. Wipe scent also only removes scent near your click.
10. It can carry scent fading, new food, mutation rate, temperature and who breeds. Both colonies in the match get the same world settings.
