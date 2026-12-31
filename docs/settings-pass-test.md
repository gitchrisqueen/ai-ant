# Pass test of the settings guide (issue 76, point 5)

Three AI assistants each get only [`web/settings.json`](../web/settings.json) and the ten questions below. The pass
mark is nine correct answers for each. The maintainer's agent runs the test and scores it against the answer key.
The three of the newest run are Claude models.

| Run | File | Correct, of 10 |
|---|---|---|
| 2026-12-31 | SHA-256 `60b29288a0ef8b1033c314535c63cd6596bf0c16b6a42ac8335591431384907c` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10 |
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

1. Scent fading sets how long trails stay. Its highest value is 1, which makes scent fade fastest, while the start is 0.04 (about 29 seconds to halve). In these runs, neither 0 nor 1 showed a clear effect.
2. Set New food appearing to 0, which means never. It is a live world setting, so you can change it at any time. The 16-heap cap is separate and only stops new heaps while 16 exist.
3. At 1, against a start of 0.4, living ants rose from about 1,598 to 4,292, food brought home rose from about 10,211 to 20,001, and deaths rose from about 5,638 to 8,960.
4. Share outside nest starts at 0.35. At 0, no adults were left: the average ant count and food brought home were both 0, and deaths averaged about 256.
5. No. Ants at the start can only be set before the first step, and the page has no control for it. Only a recording or a link can carry it.
6. The highest Scent strength is 2 (double). A setup file asking for 3 is refused, because setup files, links and recordings refuse values outside the range.
7. At 0, no adults were left.
8. Speed is gene 0. Turning it up to 1 did not clearly bring more food: food averaged about 10,573 against 10,391 at the start, within the spread, and deaths rose. The clear food drop came at 0, which fell to about 3,357.
9. Wiping removes scent only once, and the ants that lay scent lay it again, often within seconds. Ants also know the way home without scent, so the trail returns.
10. A link to a match can carry scent fading, new food appearing, mutation rate, temperature and who breeds, as one group. Who breeds is always 2, so carrying it changes nothing.

### Claude Sonnet

1. Scent fading controls how long trails stay on the field, and its highest value is 1. Its start value is 0.04, and these runs found no clear effect at either 0 or 1.
2. Set New food appearing to 0, which means never. In the runs at 0, no adults were left, so the colony died out.
3. At 1, the runs had more ants alive (about 4292 against 1598), more food brought home (about 20001 against 10211) and more deaths (about 8960 against 5638). The start value is 0.4.
4. The start value of Share outside nest is 0.35. At 0, no adults were left.
5. No. Ants at the start can only be set before the first step, and the page has no control for it. A recording or a link can carry it.
6. The highest Scent strength is 2. Setup files, links and recordings refuse a value outside the range, so a setup file asking for 3 is refused, while the simulation itself cuts it to the nearest end.
7. Food fed to brood was 0 when no adults were left. At 0 the larvae starve.
8. Speed is gene 0 (the first of the eight traits). At 1 the run showed more deaths but no clear gain in food brought home, though the average was slightly higher (about 10573 against 10391 at the start value).
9. Wiping scent does not stop the trail from returning. Ants that lay scent put the trail back, often within seconds, and ants also know the way home without scent.
10. A link to a match can carry scent fading, new food, mutation rate, temperature and who breeds. Both colonies in the match get the same world settings.

### Claude Opus

1. Scent fading changes how long trails stay, and its highest value is 1, which is the fastest fading. At 0 the scent never disappears, and it starts at 0.04, where scent halves in about 29 seconds.
2. Set New food appearing to 0, which means never. You can do this at any time, but in the test runs at 0 no adults were left after 10 simulated minutes.
3. At 1, compared with the start value of 0.4, there were more ants alive (about 4,292 against 1,598), more food brought home (about 20,001 against 10,211) and more deaths (about 8,960 against 5,638). These are averages over 10 worlds with one colony, a small field and 10 simulated minutes.
4. Share outside nest starts at 0.35. At 0 no adults were left, and no food was brought home.
5. No, Ants at the start can only be set before the first step. The page also has no control for it, but a recording or a link can carry it.
6. The highest Scent strength is 2, which is double. A setup file that asks for 3 is refused, while the simulation itself would cut the value to 2.
7. No adults were left at 0, where the larvae starve.
8. Speed is gene 0. Turning it up to 1 did not clearly bring home more food: the average was slightly higher (about 10,573 against 10,391), but too close to count, and the only clear effect was more deaths.
9. Ants that lay scent put the trail back, often within seconds. Wipe scent only removes the scent near your click at that moment, and does not stop ants laying more.
10. A link to a match can carry five world settings: Scent fading, New food appearing, Mutation rate, Temperature and Who breeds. Both colonies in the match get the same ones.
