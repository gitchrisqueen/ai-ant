# Pass test of the settings guide (issue 76, point 5)

Three AI assistants each get only [`web/settings.json`](../web/settings.json) and the ten questions below. The pass
mark is nine correct answers for each. The maintainer's agent runs the test and scores it against the answer key.
The three of the newest run are Claude models.

| Run | File | Correct, of 10 |
|---|---|---|
| 2026-12-30 | SHA-256 `8cdcea5dc0f1fa92ad9a3dd5af196309a1bc02bc74d742acf355fbede6f66d9b` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10 |
| 2026-12-29 | Commit `bdac966`, an earlier guide | Claude Sonnet 10, Codex 10, Gemini 10. The replies were not kept, so nobody can check this run |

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

1. Scent fading sets how long trails last, from 0 (never) to 1. At 1 the runs showed no clear effect.
2. Set New food appearing to 0, which means no new heap ever appears.
3. At 1, compared with the start of 0.4, the runs showed more ants alive (about 4,292 against 1,598), more food brought home (about 20,001 against 10,211) and more deaths (about 8,960 against 5,638).
4. Share outside nest starts at 0.35. At 0 no adults were left, so the colony died out.
5. No. The page has no control for it and it can only change before the first step. A recording or link can carry it.
6. The highest Scent strength is 2 (double). The simulation cuts a higher value to 2, but a setup file that asks for 3 is refused.
7. At 0 for Food fed to brood, no adults were left. At 0 the larvae also starve.
8. Speed is gene 0. Turning it up to 1 showed more deaths, and the runs showed no clear rise in food brought home.
9. Ants that lay scent put the trail back, often within seconds. Ants also know the way home without scent, so the trail returns even after a wipe.
10. A link can carry scent fading, new food appearing, mutation rate, temperature and who breeds.

### Claude Sonnet

1. Scent fading controls how long trails stay. Its highest value is 1, and it starts at 0.04.
2. Set New food appearing to 0. In the runs, no adults were left at 0 and the colony died out.
3. At 1, about 4292 ants stayed alive, against 1598 at the start value. Food brought home was about 20001 against 10211, and deaths were about 8960 against 5638.
4. Share outside nest starts at 0.35. At 0, no adults were left, and no food was brought home.
5. No. Ants at the start can only be set before the first step, and the page has no control for it. A recording or a link can carry it.
6. The highest Scent strength is 2. A setup file that asks for 3 is refused. The simulation itself cuts the value to 2.
7. At 0. The larvae starve, so no adults were left.
8. Speed is gene 0. Turning it up to 1 did not clearly bring home more food: about 10573 against 10391 at the start value, a gap smaller than the spread between worlds. It only showed more deaths.
9. Ants that lay scent put the trail back, often within seconds. Ants also know the way home without scent, so wiping it changes little.
10. A link to a match can carry scent fading, new food, mutation rate, temperature and who breeds.

### Claude Opus

1. Scent fading. Its highest value is 1, which makes trails vanish fastest; at 0 they never fade.
2. Set New food appearing to 0; you can do this at any time. Heaps already on the field stay, but in the test runs at 0 no adults were left after 10 simulated minutes.
3. At 1 there were more ants alive (about 4,292 against 1,598 at the start value of 0.4) and more food brought home (about 20,001 against 10,211). There were also more deaths (about 8,960 against 5,638).
4. It starts at 0.35. At 0, no food was brought home and no adults were left.
5. No, it can only be set before the first step. The page has no control for it, but a recording or a link can carry it.
6. The highest is 2, which is double scent. A setup file that asks for 3 is refused.
7. At 0, because the larvae starve.
8. Speed is gene 0. Turning it up to 1 showed no clear gain in food brought home, only more deaths.
9. Ants that lay scent put the trail back, often within seconds. They also know the way home without scent, so they keep walking and marking.
10. Scent fading, New food appearing, Mutation rate, Temperature and Who breeds (which is always 2, meaning one queen).
