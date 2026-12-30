# Pass test of the settings guide (issue 76, point 5)

Three AI assistants each get only [`web/settings.json`](../web/settings.json) and the ten questions below. The pass
mark is nine correct answers for each. The maintainer's agent runs the test and scores it against the answer key.
The three of the newest run are Claude models.

| Run | File | Correct, of 10 |
|---|---|---|
| 2026-12-30, fourth run | SHA-256 `b15a17d1477557faff6647031bbba00edaa172b5b5710da0f537a08971bf08e1` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10 |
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

1. Scent fading controls how fast trails disappear, and its highest value is 1.
2. Set New food appearing to 0, which means no new heaps appear. In the measured run at 0, the colony died out with no ants left.
3. At 1, the runs showed more ants (4,292 against 1,598 at the start of 0.4), more food brought home (20,001 against 10,211) and more deaths (8,960 against 5,638). The file calls this a clear difference.
4. Share outside nest starts at 0.35. At 0, no adults were left, so the colony died out and brought home no food.
5. No. Ants at the start can be set only before the first step, and the page has no control for it, though a recording or link can carry it.
6. The highest Scent strength is 2, which is double. A setup file refuses 3, although the simulation itself would cut it to 2.
7. At 0, no adults were left, and the larvae starved.
8. Speed is gene 0. At 1, food brought home rose only from 10,391 to 10,573, and the file records no clear food gain, only more deaths.
9. The trail returns because ants that lay scent put it back, often within seconds. Ants also know the way home without scent.
10. A link to a match can carry scent fading, new food appearing, mutation rate, temperature and who breeds.

### Claude Sonnet

1. Scent fading sets how long trails stay. Its highest value is 1, and it starts at 0.04. Runs at 0 and at 1 showed no clear effect.
2. Set New food appearing to 0. At 0 no new heap appears, and in the runs no adults were left.
3. At 1, compared with the start value of 0.4, the colony had more ants alive (4292 against 1598.1) and brought home more food (20001.1 against 10211.3). It also had more deaths (8960.4 against 5638.4).
4. Share outside nest starts at 0.35. At 0 no adults were left (0 ants, 0 food).
5. No. Ants at the start can only be set before the first step, and the page has no control for it. A recording or a link can carry it.
6. The highest Scent strength is 2. A setup file, link or recording that asks for 3 is refused.
7. At 0, Food fed to brood left no adults (the larvae starve). At the start value of 0.5, and at 1, the colony was fine.
8. Speed is gene 0. Turning it up to 1 brought home about the same food (10572.6 against 10390.6 at the start). The difference is within the spread, so there was no clear gain, only more deaths.
9. Ants that lay scent put the trail back, often within seconds. Ants also know the way home without scent. In a separate test, one full wipe cost 4 to 5 in 100 of the next minute's food.
10. A link to a match can carry scent fading, new food, mutation rate, temperature and who breeds. Both colonies of a match get the same world settings.

### Claude Opus

1. Scent fading changes it. Its highest value is 1, where scent disappears fastest; at 0 it never fades.
2. Set New food appearing to 0, which means never. You can do this at any time, but in the test runs at 0, no adult ants were left after 10 simulated minutes.
3. At 1 there were more ants alive (about 4292 against 1598), more food brought home (about 20001 against 10211) and more deaths (about 8960 against 5638). The start value is 0.4. These are averages of 10 worlds after 10 simulated minutes.
4. It starts at 0.35. At 0, no adults were left and no food was brought home.
5. No. It can only be set before the first step, and the page has no control for it. A recording or a link can carry it.
6. The highest is 2, which is double scent. A setup file that asks for 3 is refused.
7. At 0, where the larvae starve.
8. Speed is gene 0. Turning it up to 1 showed no clear gain in food: the average was slightly higher (about 10573 against 10391), but not by enough to count. The only clear effect was more deaths.
9. Ants that lay scent put the trail back, often within seconds. They also know the way home without scent, so wiping does not stop them.
10. Scent fading, New food appearing, Mutation rate, Temperature and Who breeds. Who breeds can only be 2, which means one queen.
