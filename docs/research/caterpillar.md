# Caterpillars

## Question

Which of the three questions in [`docs/scope.md`](../scope.md) it helps with: the first. Can ants with simple rules
cope with a rival that is also a moving wall, and use what it leaves? ([Issue 223](https://github.com/gitchrisqueen/ai-ant/issues/223).)

## Pass lines

Copied from the issue. They were written before the first run and were not moved.

1. In 20 of 20 worlds no ant is ever inside a body, and no step of an ant crosses one.
2. In 20 of 20 worlds the food in a fresh body equals the food that caterpillar ate, to the load.
3. In 20 of 20 worlds food is neither made nor lost: heaps, loads, stores, bodies, living caterpillars and meals add up.
4. A dead body next to a colony is carried home, and the way through it opens.
5. The default colony is alive after 10 minutes with a caterpillar every 3 minutes, in at least 19 of 20 worlds.
6. In at least 15 of 20 worlds it brings home less food in those 10 minutes than without caterpillars, counted
   without the loads from bodies.
7. With no caterpillar ever released, every result is the same as before, bit for bit.
8. The same seed and inputs give the same world.

## How they are measured

[`caterpillar-run.mjs`](caterpillar-run.mjs) measures lines 1 to 6 on seeds 301 to 320. Seeds 101 to 120 were for
tuning. It runs three worlds for each seed:

- `plain`: the default colony for 10 minutes, without and with a caterpillar every 3 minutes.
- `closed`: no new food, six more heaps of 200 and a caterpillar every 30 s, for 5 minutes. All food is then countable.
- `body`: one heap of 2,500 next to the nest and one caterpillar at it, for 10 minutes.

A step crosses a body if it goes into a part from outside it, or over the line from one part to the next.

```bash
./dev wasm
node docs/research/caterpillar-run.mjs --out part.jsonl
node docs/research/caterpillar-run.mjs --report part.jsonl --write
```

## Result

Engine built from this change, module SHA-256
`82ced96e831a5e0e3466fc893c7b97353927667c67193a3894c9f2d13f1cc9a0`, seeds 301 to 320
([`caterpillar.txt`](caterpillar.txt)). An earlier build, from before the fixes of issues 232 and 240, gave the same numbers.

| Line | Result | Numbers |
|---|---|---|
| 1 | pass | 20 of 20 worlds: no ant inside a body, no crossing step |
| 2 | pass | 20 of 20 worlds: every fresh body held what that caterpillar had eaten |
| 3 | pass | 20 of 20 closed worlds: the count was exact in every tick |
| 4 | pass | 20 of 20 worlds: 1,528 to 1,701 loads, 44 to 125 units from the nest, all gone by tick 6,799, at least 96.8% brought home |
| 5 | pass | 20 of 20 worlds alive, at the least 2,451 ants and young |
| 6 | pass | 20 of 20 worlds brought home 227 to 1,977 loads less |
| 7 | pass | See below |
| 8 | pass | See below |

Line 7: the existing Blood tests pass unchanged. In five set-ups (walls, spider and beetle; two harvests; digging and
visits; war; new nests) `ant_hash` equalled that of the module built from `main` at `3ff8092`.
With the module of `main` at `03a5766`, 128 worlds of 7,200 ticks gave 30,720 equal hashes out of 30,720, without a
caterpillar in any of them.

Line 8: a Blood test runs one seed and input list twice and compares the hashes. Also, the 60 runs on the test seeds
were done twice, before and after a speed-up that changes no result, and all 60 rows were alike.

## Cost

[`caterpillar-cost.mjs`](caterpillar-cost.mjs) times a tick with about 1,000 ants, with and without 4 caterpillars of
28 parts. The limit of the issue's task is 15% more.

| Seed | Ants, without and with | ms a tick without | with | more |
|---|---|---|---|---|
| 1 | 845, 838 | 0.465 | 0.508 | 9.3% |
| 2 | 1,134, 1,133 | 0.474 | 0.490 | 3.3% |
| 3 | 818, 818 | 0.447 | 0.453 | 1.3% |

Over the three seeds: 4.7% more on a shared Linux server and 6.3% more on a MacBook Pro (MacBookPro15,1), the fastest
of 5 runs each. The first version cost 18.7% on seed 1. Most of that went with a cheap box test for each piece of a
body before the exact one.

The page in Chrome on that MacBook Pro, 1440 × 900, about 670 ants: 60 frames a second with and without four
caterpillars. A frame took 1.97 and 1.80 ms of work with them, 0.48 and 0.43 ms without, over 8 seconds each.

## Tuning

Seeds 101 to 120 were for this. One number of the rules was changed: a bite takes 2 ticks, not 15. At 15 ticks a
caterpillar ate about 300 loads in the `plain` world of seed 101, against about 9,000 brought home, and that world
missed line 6. At 5 ticks 4 of 6 tuning worlds met it, and at 2 ticks 6 of 6.

The heap of the `body` world was raised from 400 to 2,500 before the run on the test seeds. With 400 the caterpillar
emptied it early and died far from the nest (487 units on seed 101), so line 4 was not what was measured.

## Limits

- The `body` world gets no new food, so its colony starves after the body is gone. Line 4 says nothing about survival.
- "The way opens" means that an ant stood within 3 units of where a part had been, once the whole body was gone.
- Line 1 looks at the ants once a tick.
- The behaviour scenarios on 10 seeds were not run for this note. CI runs them.
