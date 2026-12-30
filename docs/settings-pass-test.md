# Pass test of the settings guide (issue 76, point 5)

Three AI assistants each get only [`web/settings.json`](../web/settings.json) and the ten questions below. The pass
mark is nine correct answers for each. The maintainer's agent runs the test and scores it against the answer key.

| Run | File | Correct, of 10 |
|---|---|---|
| 2026-12-30 | SHA-256 `b8708130327aed113135c02eb09b3ffec9de641b53b0cf92be3d239184da962c` | Claude Haiku 10, Claude Sonnet 10, Claude Opus 10 |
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

1. Scent fading sets how long trails stay. Its highest value is 1, and at 1 the file shows no clear effect.
2. Set New food appearing to 0, which means never. At 0 the file says no adults were left, so the run died out.
3. At 1, the run showed more ants (4292 against 1598.1 at the start), more food brought home (20001.1 against 10211.3) and more deaths (8960.4 against 5638.4). These are averages over 10 seeds.
4. Share outside nest starts at 0.35. At 0 no adults were left (ants 0, food 0, deaths 255.9).
5. No. The page has no control for Ants at the start, and it can be set only before the first step, through a recording or a link.
6. The highest Scent strength is 2 (double). A setup file that asks for 3 is refused.
7. At 0, no adults were left.
8. Speed is gene 0. At 1 the run showed food of 10572.6 against 10390.6 at the start, a rise of about 180 that the file does not call a gain. Its only stated effect at 1 is more deaths.
9. Ants that lay scent put the trail back, often within seconds. Ants also know the way home without scent, so the wipe is not permanent.
10. Scent fading, New food appearing, Mutation rate, Temperature and Who breeds.

### Claude Sonnet

1. Scent fading sets how long trails stay. Its highest value is 1.
2. Set New food appearing to 0, which means never. Heaps also stop appearing while there are 16 on the field.
3. At 1 the run showed more ants alive (4292 against 1598.1), more food brought home (20001.1 against 10211.3) and more deaths (8960.4 against 5638.4).
4. Share outside nest starts at 0.35. At 0, no adults were left.
5. No. Ants at the start can be set only before the first step, and the page has no control for it. A recording or a link can carry it.
6. The highest Scent strength is 2. A setup file that asks for 3 is refused, because setup files, links and recordings refuse out-of-range values. The simulation itself cuts the value to the nearest end.
7. No adults were left at 0. At the start value of 0.5 and at 1, the runs matched.
8. Speed is gene 0. Turning it up to 1 showed no clear gain in food (10572.6 against 10390.6 at the start). The only clear effect was more deaths.
9. Ants that lay scent put the trail back, often within seconds.
10. A link to a match can carry scent fading, new food, mutation rate, temperature and who breeds.

### Claude Opus

1. Scent fading changes how long trails stay. Its highest value is 1 (range 0 to 1, start 0.04), where scent disappears fastest; 0 means it never fades.
2. Set New food appearing to 0 (never); you can do this at any time. In the runs at 0, no adults were left after 10 simulated minutes.
3. At 1 there were more ants alive (average 4292 against 1598.1), more food brought home (20001.1 against 10211.3) and more deaths (8960.4 against 5638.4) than at the start value of 0.4.
4. It starts at 0.35. At 0, no adults were left and no food was brought home.
5. No, it can be set only before the first step. The page has no control for it, but a recording or a link can carry it.
6. The highest is 2 (double). A setup file that asks for 3 is refused, not cut to 2.
7. At 0, where the larvae starve.
8. Speed is gene 0. Turning it up to 1 showed no clear gain in food: the average was slightly higher (10572.6 against 10390.6), but the only effect the file counts is more deaths.
9. Ants that lay scent put the trail back, often within seconds. Wipe scent only removes the scent near your click at that moment.
10. Scent fading, new food appearing, mutation rate, temperature and who breeds (which is always 2, one queen).
