# How long should an Arena match be?

**7,200 ticks (4 simulated minutes).** It is the shortest length that passes all four lines of
[issue 183](https://github.com/gitchrisqueen/ai-ant/issues/183), and the league already uses it. The order line is noisy
with 8 seeds, so this is the best reading of a small run, not a sharp limit.

## Question

A match must be long enough that the leader would also win a much longer one, and that a plan without young does not
pay. More ticks than that only cost processor time.

## Lines, fixed before the run

1. The leader at that length wins the 18,000-tick match in at least 90% of the matches that are not a draw.
2. The plan without brood gets at most 5 points (percent) more than in the long match.
3. The left side wins 45% to 55% of the games between equal entries.
4. Two halves of the seeds put the entries in the same order, or differ only in neighbours.

A match here is the league's: four worlds, both sides, rules 2. Draws at either length are left out of line 1.

## Result

3,200 games: 10 entries (the six shipped, three example strategies, one without brood), seeds 1 to 8, each played to
18,000 ticks. This is a choice of rows. [match-length.txt](match-length.txt) has every length.

| Ticks | 1. Agrees with the long match | Single games by food agree | 2. No-brood plan, points more | 3. Left wins (95%) | 4. Largest move | Games where a colony had died out | Fails |
|---|---|---|---|---|---|---|---|
| 1,800 | 31.6% | 22.2% | 27.8 | 53.1% ± 4.6 | 3 | 0% | agreement, no brood, order |
| 3,600 | 81.6% | 31.2% | 42.4 | 50.0% ± 15.2 | 1 | 0% | agreement, no brood |
| 4,500 | 88.3% | 37.5% | 20.1 | 48.1% ± 14.9 | 1 | 0% | agreement, no brood |
| 5,400 | 95.5% | 47.6% | 2.1 | 49.7% ± 14.6 | 2 | 0% | order |
| 6,300 | 97.5% | 70.2% | 0.0 | 48.1% ± 14.3 | 2 | 8% | order |
| 7,200 | 98.7% | 83.0% | 0.0 | 49.1% ± 14.4 | 1 | 36% | passes |
| 8,100 | 99.4% | 84.4% | 0.0 | 50.2% ± 14.0 | 2 | 36% | order |
| 9,000 | 99.4% | 85.6% | 0.0 | 49.2% ± 13.2 | 1 | 36% | passes |
| 10,800 | 98.8% | 88.0% | 0.0 | 49.4% ± 12.5 | 0 | 40% | passes |
| 18,000 | 100.0% | 100.0% | 0.0 | 49.1% ± 12.3 | 0 | 73% | passes |

- **5,400, the old start value of the command line,** fails only line 4: an entry moves by 2 places. Agreement is 95.5%.
- **3,600, the old start value of the page,** fails lines 1 and 2. The plan without brood gets 42.4 points more than in the long match.
- **Line 4 is noisy.** 8,100 fails it too, between two lengths that pass. With 4 seeds in each half, one close pair can decide it.

## Limits

- **8 seeds.** 20 were planned. The run was cut to 8 to keep it to hours. The lines did not change.
- **Sides.** The 95% range at 7,200 is 14.4 points to either side, wider than the line itself. The run does not show that the sides are
  equal. It only shows no sign that they are not.
- **Colonies die.** By 18,000 ticks a colony had died out in 2,321 of 3,200 games, and in every league match at least one had. So the long
  match often says who lasted longest, and agreement could not be checked on matches where nobody died.
- **Single games.** The command line and "Run match" on the page play one ordinary world and count food. Those were not measured.
  In the league's worlds, single games by food agree in only 83.0% at 7,200 and pass 90% from 11,700 on. One such game is weak evidence at 7,200 ticks.
- **Engine.** The 3,200 games ran on module `041e83c8b7a2`: main at #181 plus two test keys at 1, with the same position
  hashes as main on 10 seeds. Hunger, new nests, war and the second harvest came later. The 400 games of seed 1 were
  played again on module `39acf5011897`, which has them, switched off as the league plays. [All 400 are the
  same](match-length-repeat.test.mjs) in every saved value. The other seven seeds were not played again.
- **Life and speed.** They were measured on the same engine and [stay as they are](life-speed.md).
- **Longer worlds.** The league's worlds were carried on past 7,200 ticks. Far side gets no new food, and the crumbs of Feast and famine lie elsewhere
  than in the shorter world of the same seed.

## Do it again

```bash
./dev wasm
node docs/research/match-length.mjs --seeds 1-8 --shard 0/8   # and 1/8 to 7/8; run a line again after a stop
node docs/research/match-length.mjs --seeds 1-8 --join
```

The saved run took 20 processor seconds a game, 2.2 processor hours a seed. Its 3,200 games are in
[match-length-games.jsonl.gz](match-length-games.jsonl.gz), one line for each game. This makes the table again from them, in seconds:

```bash
node docs/research/match-length.mjs --seeds 1-8 --join --dir docs/research
```
