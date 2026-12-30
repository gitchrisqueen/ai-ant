# Pass test of the settings guide (issue 76, point 5)

Three AI assistants each get only [`web/settings.json`](../web/settings.json) and the ten questions below. The pass
mark is nine correct answers for each. The maintainer's agent runs the test and scores it against the answer key.
The three of the newest run are Claude models.

| Run | File | Correct, of 10 |
|---|---|---|
| 2026-12-30, second run | SHA-256 `888c6cf4c7524859427a611706c690b44953ac39f392880fb3d6e5f82c97bf07` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10 |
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

1. Scent fading sets how fast scent disappears. Its highest value is 1, which is also its lowest-possible end at 0 means scent never fades. In these runs, neither 0 nor 1 showed a clear effect against the start value of 0.04.
2. Set New food appearing to 0, which means never. Its range is 0 to 1.
3. At 1, the runs showed a clear difference from the start value of 0.4. Food brought home rose from about 10,200 to about 20,000, and living ants from about 1,600 to about 4,300. Deaths also rose, from about 5,600 to about 9,000.
4. Share outside nest starts at 0.35. At 0, no adults were left in these runs.
5. No. Ants at the start can only be set before the first step, and the page has no control for it. A recording or a link can carry it.
6. The highest Scent strength is 2, which means double. A setup file asking for 3 is refused, because setup files, links and recordings refuse values outside the range.
7. At 0, no adults were left in these runs. At 0 the larvae also starve.
8. Speed is gene 0, and it starts around 0.6. Turning it up to 1 did not bring home clearly more food (about 10,570 against 10,390, within the spread), but it did cause more deaths.
9. Ants that lay scent put the trail back, often within seconds. Ants also know the way home without scent, so wiping only clears the trail for a short time.
10. A link to a match can carry scent fading, new food appearing, mutation rate, temperature and who breeds.

### Claude Sonnet

1. Scent fading sets how long trails stay. Its highest value is 1, where scent fades fastest. At the start value of 0.04, scent halves in about 29 seconds.
2. Set New food appearing to 0. At 0 no new heaps appear, and in the runs no adults were left.
3. At 1, more ants were alive (about 4292 against 1598 at the start). More food was brought home (about 20001 against 10211) and there were more deaths (about 8960 against 5638).
4. Share outside nest starts at 0.35. At 0, no adults were left, with 0 ants and 0 food brought home.
5. No. Ants at the start can only be set before the first step, and the page has no control for it. A recording or a link can carry it.
6. The highest Scent strength is 2 (double). A setup file that asks for 3 is refused, because setup files, links and recordings refuse a value outside the range. The simulation itself cuts it to 2.
7. At 0. At that value the larvae starve and no adults were left.
8. Speed is gene 0. Turning it up to 1 did not clearly bring home more food: the average was about 10573 against 10391 at the start, within the spread between worlds. The only clear effect at 1 was more deaths.
9. Ants that lay scent put the trail back, often within seconds. The ants also know the way home without scent.
10. A link to a match can carry scent fading, new food, mutation rate, temperature and who breeds. Both colonies of the match get the same world settings.

### Claude Opus

1. Scent fading changes how long trails stay. Its highest value is 1, where scent fades fastest; at 0 it never fades.
2. Set New food appearing to 0, which means never. You can do this at any time. In the test runs at 0, no adults were left after 10 simulated minutes.
3. The run showed more ants alive, more food brought home and more deaths than at the start value of 0.4. On average there were about 4,292 ants instead of 1,598, and about 20,001 food brought home instead of 10,211. Deaths were about 8,960 instead of 5,638.
4. It starts at 0.35. At 0, no adults were left and no food was brought home.
5. No, it can only be set before the first step. The page has no control for it, but a recording or a link can carry it.
6. The highest Scent strength is 2, which is double. A setup file that asks for 3 is refused.
7. At 0, no adults were left, because the larvae starve.
8. Speed is gene 0. Turning it up to 1 showed no clear gain in food brought home. The only clear effect was more deaths.
9. Ants that lay scent put the trail back, often within seconds. Wiping only removes the scent that is there near your click.
10. A link to a match can carry Scent fading, New food appearing, Mutation rate, Temperature and Who breeds. Who breeds is always 2, so it cannot be changed.
