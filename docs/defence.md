# Fighting and defence

Proposal of 2026-12-28. Built since: the spider, spiders that come by themselves, war between two colonies with injuries and raids, and the beetle. Section 0 says what the code does. Sections 1 to 9 are the proposal, and where they differ, section 0 and [contract.md](contract.md) win. **Model** means a small throwaway simulation of these rules, 30+ runs per case, not the engine. Other numbers are design choices.

## 0. Built

**War (key 40, default peace).** Numbers are in [contract.md](contract.md), "War". Against the proposal:

- Courage to fight a rival is 0.7. The rivals close by are taken off the ant's own colony.
- A bite has a chance of 1 in 120 a tick, one in 4 s, not 25% each second.
- Raids are built: 1 food, never below a store of 30.

**Beetle (input 10).** The numbers of section 3 are used unchanged: courage 0.8, health 200, at most 16 holders, 8 stop it from eating, 40 brood or 60 s. It leaves no body as food, as the spider leaves none. Resting ants that sense it go for it.

**Not built:** alarm scent (the beetle's line was met without it on the training seeds), horned lizard, antlion, a start with more than two colonies, lone founding queens, the Arena world with predators. The Arena does not use war or the beetle. Living Colony has a war switch, off by default, and a Beetle tool. The nest picture shows the beetle at the entrance and a ring on each injured ant.

**Pass lines**, fixed before the first run. The script is [research/fights-run.mjs](research/fights-run.mjs). Numbers were tuned on seeds 201 to 220. War is on the Arena's Meadow with rules ants on both sides. The beetle comes at minute 10 of the Living Colony start. "No ant may fight" is key 13 at 0 from the start, so spiders are not fought either. The "40 against 10" runs use a 128 by 128 field with the nests 64 apart, because the engine cannot place ants. The 40 win if the 10 lose more ants (injured or dead) than the 40 in 30 s.

| Line | Needed of 20 | Training seeds 201 to 220 |
|---|---|---|
| The 40 win | 18 or more | 19 |
| The left colony ends bigger | 5 to 15 | 8 |
| Both colonies lose ants in fights | 16 or more | 20 |
| Both colonies alive after 5 minutes | 18 or more | 20 |
| Fight deaths under 30% of births | all | 20 |
| Beetle: at most 5 brood lost fighting, at least 20 not | 16 or more | 5 of 5 run (201 to 205) |
| Alive 10 minutes after the beetle | 19 or more | 5 of 5 run (201 to 205) |

What was tried: courage to fight a rival at 0.5, 0.6 and 0.7. At 0.5 the 40 won 17 of 20. At 0.7 they won 20 of 20 without raids and 19 with them. The beetle's numbers were not changed.

The test seeds 1 to 20 were run once, after the numbers were fixed. All seven lines pass.
The full output is [`research/fights.txt`](research/fights.txt).

| Line | Needed of 20 | Seeds 1 to 20 |
|---|---|---|
| The 40 win | 18 or more | 19 |
| Left colony ends bigger | 5 to 15 | 8 |
| Both colonies lose ants in fights | 16 or more | 20 |
| Both colonies alive after 5 minutes | 18 or more | 20 |
| Fight deaths under 30% of births (highest: 5.5%) | all | 20 |
| Beetle: at most 5 brood lost fighting, at least 20 not | 16 or more | 20 |
| Alive 10 minutes after the beetle | 19 or more | 20 |

| Seed | Lost in 30 s: the 10, the 40 | Ants at 5 minutes: left, right | Fight deaths: left, right | Brood the beetle ate: fought, not |
|---|---|---|---|---|
| 1 | 8, 2 | 1,150, 1,251 | 94, 97 | 0, 39 |
| 2 | 8, 2 | 1,195, 1,126 | 82, 75 | 0, 39 |
| 3 | 7, 5 | 1,150, 1,338 | 92, 92 | 0, 39 |
| 4 | 9, 2 | 1,111, 1,006 | 99, 122 | 0, 39 |
| 5 | 8, 10 (missed) | 1,113, 1,158 | 88, 85 | 0, 39 |
| 6 | 8, 4 | 1,101, 1,209 | 76, 110 | 0, 39 |
| 7 | 8, 6 | 1,141, 1,319 | 91, 95 | 0, 39 |
| 8 | 8, 4 | 1,313, 1,203 | 112, 85 | 0, 39 |
| 9 | 8, 4 | 1,133, 1,170 | 67, 117 | 0, 39 |
| 10 | 5, 4 | 797, 1,537 | 57, 81 | 0, 39 |
| 11 | 9, 4 | 1,115, 1,382 | 109, 100 | 0, 39 |
| 12 | 10, 1 | 1,165, 1,085 | 68, 75 | 0, 39 |
| 13 | 9, 4 | 1,148, 1,267 | 86, 82 | 0, 39 |
| 14 | 9, 2 | 1,228, 927 | 125, 69 | 0, 39 |
| 15 | 10, 3 | 1,578, 1,004 | 84, 55 | 0, 39 |
| 16 | 7, 0 | 1,125, 1,158 | 77, 72 | 0, 39 |
| 17 | 9, 2 | 1,185, 1,204 | 86, 100 | 0, 39 |
| 18 | 6, 3 | 1,154, 1,182 | 85, 111 | 0, 39 |
| 19 | 10, 2 | 1,226, 1,191 | 87, 81 | 0, 39 |
| 20 | 10, 4 | 1,268, 1,112 | 65, 98 | 0, 39 |

Two limits of the beetle:

- It ate 0 brood in every defended nest and exactly 39 in every undefended one. So the line tests whether the ants
  defend, not how hard the beetle is.
- It is weak against a big colony. The defending colonies had 789 to 1,204 adults at minute 10. 16 ants held it at
  once, it ate nothing, and it was gone after 21 or 22 s with its health near zero. Its numbers were not tuned.

**Assumed:** `docs/survival.md` keeps colonies alive, storing about 80 seconds of income. Numbers marked † depend on it. Founding is in `docs/founding.md`, and the gene rules are in `docs/inheritance-and-lab.md`.

## 1. Evidence

(A) abstract only, (E) search excerpt only; others read in part.

- **Nestmates:** ants compare body scent. Each recognises only some strangers, together most ([Esponda 2015](https://doi.org/10.1098/rspb.2014.2838)).
- **Alarm** scent calls nestmates and readies them to attack ([Kleineidam 2017](https://doi.org/10.1371/journal.pone.0183872)).
- **Company** makes ants fiercer; readiness differs ([Sakata 2001](https://doi.org/10.1046/j.1440-1703.2001.00404.x), A).
- **Home and numbers:** aggression rises near the nest. Doubling a side sometimes more than doubles its strength. Neighbours can fight long with few deaths ([review, 2024](https://doi.org/10.1093/jisesa/ieae064)).
- **Nest:** big-headed guards plugged their entrance, then counterattacked ([Huang 2010](https://doi.org/10.1673/031.010.0101), one raid). Army ants took about 75% of brood from three nests ([LaPolla 2002](https://doi.org/10.1007/s00040-002-8310-2), E).
- **Cost:** injured ants forced home alone died in 32% of cases ([Frank 2017](https://doi.org/10.1126/sciadv.1602187), A).
- **Predators:** mobbed horned lizards leave quickly ([2021 study](https://pmc.ncbi.nlm.nih.gov/articles/PMC8015224/)). An antlion pit slows escape over tenfold ([Devetak 2005](https://doi.org/10.1111/j.0307-6962.2005.00433.x), E).

I found no measured number of ants that kills a spider or beetle.

## 2. One ant

It senses predators within 24 units, rivals within 6, alarm underfoot, ants in its 48 × 48 patch, and distance home.

```
nerve   = boldness + a fixed personal offset of ±0.2, from its id
company = (own ants - rivals in patch) / 20, from -1 to 1
home    = 1 within 60 units of the nest, falling to 0 at 180
courage = nerve + 0.5 × company + 0.3 × home
```

1. **Fight:** enemy sensed, courage at least its **threat**. Charge at 1.3 × speed; within 6 units (rival: 4) hold on and bite.
2. **Flee:** enemy sensed, less courage. Run away, then home, frightened for 5 s.
3. **Help:** no enemy, but alarm above `0.005 + 0.045 × (1 - alarm sensitivity)`. Courage 0.8 or more: follow it to its source, even from rest in the nest. Less: go home.
4. **Ignore:** otherwise, normal life.

- **Calling.** Biting ants lay alarm, `0.2 × alarm strength` per tick. Frightened ants lay it too, fading over 5 s, and so carry the news home.
- **Alarm** halves in 3 s and spreads fast. Model: five callers reach 44 units in 5 s, and it is gone 10 s after they stop. A spider near the nest died in 27 of 30 runs with alarm, 14 without.
- **Injury.** Health is 1. At 0.5 an ant walks home at 0.6 speed, can't fight or work, and heals in the nest in 20 s for 0.25 food. At 0 it dies and drops its load where it lies.
- **Guards** are simply bold resting ants, who answer first.
- **Dead ants** are drawn for 20 s and give no food.

**Genes: boldness, alarm strength, alarm sensitivity**, 0 to 1. Each gets a spare gene, if they are ever built. Gene 67 is taken by the [reaction to foreign scent](foreign-scent.md). Founders start at 0.5 ± 0.08.

**The price of boldness.** Alarmed ants use energy 1.5 × as fast and gather nothing. Bold ants also die alone. Model, spider far from help, at boldness 0.2, 0.5 and 0.8: 10 scattered ants lost 6.6, 7.9 and 9.6; 20 ants close together killed it in 0, 6 and 30 of 30 runs.

## 3. Predators, ranked in build order

At most **8** at once. A bite takes 1 health per second.

| | 1. Spider | 2. Brood beetle | 3. Horned lizard | 4. Antlion |
|---|---|---|---|---|
| Role | **Numbers kill it** | **Attacks the nest** | Only driven off | Only avoided |
| Seeks | Nearest ant outside, within 70 | Nest with 100+ adults | Busy trail, 80+ from nests | Free spot, 100+ from nests |
| Units per tick | Wanders 1.0, dashes 2.4 | 0.9, less 12% per holder, at least 15% | 0.7, then sits | Still; pit radius 10 |
| Eats | Lone ant every 2 s | 1 brood a second; none with 8+ holders | 1 ant per 0.8 s, within 14 | 1 ant per 3 s; catches 90% entering |
| Strikes 1 holder a second, 90% hits (spider: replaced¹) | Kills | Injures | None | None |
| Health; most holders | 80¹; 24 | 200; 16 | None; 30 | None; 0 |
| Threat | 0.9 | 0.8 | 1.0 | Unseen; ants react to alarm |
| Leaves after | 8 ants, 90 s, or under 35% health with under 6 holders | 40 brood†, 60 s, or under 30% with under 8 | 120 ant-seconds of bites, 40 ants, 60 s | 12 ants, 90 s |
| Body, a food heap | 40¹ | 60 | None | None |

¹ Replaced for the built spider by the numbers in [contract.md](contract.md): health 50, one strike every 2 s, no body left as food. The built courage counts only the ant's own colony, without taking off rivals.

**Group sizes (model).** Attacking within 4 seconds, 8 or fewer ants all die, 12 usually drive the spider off, 16 kill it and lose 5 to 8. A trail of 80 always won, losing about 4. Against the beetle, 10 resting ants usually lost 40 brood, 15 drove it off, 20 killed it.

## 4. Colonies

**War is a switch.** In peace, colonies ignore each other. At war, rivals (threat 0.6) fight at food, on trails and at nests.

- **Biting:** each second, 25% chance to take 0.5 health. At most 3 bite one rival.
- **Ending:** injured ants leave; an outnumbered side loses courage. Model: 40 against 40 gave about 1 death and 59 injuries. Pursuit would add more.
- **Raids:** a searching rival inside a nest takes 1 food, never below a store of 30†. Colonies don't steal brood.
- **Recovery:** resting ants and the queen can't be attacked. With 30 food and one adult, laying goes on.

**More than two.** Plan for **8**.

- **Recognising costs the same for 2 or 8:** each 16 × 16 cell has one byte, a bit per colony. A foreign bit starts a search.
- **The search** grows with hostile colonies in the patch, at most 7, checking 16 ants per colony per cell.
- **Alarm** is one shared layer.
- **Food and home scent** really grow: 16 layers instead of 4. The founding design pays.

**Parent and daughter.** Kin were slightly gentler in [*Pheidole pallidula*](https://doi.org/10.1371/journal.pone.0156440) (E), not in [*Plagiolepis pygmaea*](https://www.sciencedirect.com/science/article/abs/pii/S0003347207004903) (E). Harvester ant daughters settle beyond their parent's foraging range ([Gordon 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11528356/), E).

Each pair has an **odour gap**: 0 for a daughter founded with old workers, 0.5 for a lone queen's, 1 for strangers. It rises by 0.2 a minute, up to 1. An ant treats another as foreign if its own fixed draw for that colony is below the gap. So at war, family peace fades ant by ant. The speed is a guess.

**Founding queens.** [Over 99% may fail](https://www.researchgate.net/publication/233494712_Ant_Predators_of_Founder_Queens_of_Solenopsis_invicta_Hymenoptera_Formicidae_in_Central_Texas) (E), and resident workers [kill or chase them](https://doi.org/10.1007/BF00300174) (E).

- **Hunters:** the spider prefers queens to workers. Lizard and antlion take one nearby. Rivals attack only at war.
- **Protection:** 4 health; always flees; lands 200+ units from nests; digs in within 15 s, sealed until workers hatch. Beetles ignore small nests; raids leave 30 food.
- **Escort:** 20 workers beat the spider in only 9 of 30 model runs. Take 40 (a guess), or hide.

## 5. The visitor

- **Tools:** release each predator; remove predator.
- **Slider "Predators"** (key 10), default 0.25. **Switch "Peace / War"**, default **peace**.
- **Gentle start:** the page keeps key 10 at 0 until minute 3, and while a starting colony has under 150 adults†, by recorded commands.
- **Readable fights:** health ring, alarm pulse, "23 ants killed a spider, 4 died".

**To draw:** predators (walk, strike, die), pit, biting, fleeing and injured ants, bodies, alarm, health ring, founding queen, raided nest. No meaning by colour alone; no flashing.

## 6. Arena

- **Predators on:** the "raid" world in `docs/arena-scoring.md` becomes **"hunted"**, key 10 at 0.5. The seed fixes arrivals, whatever the colony does.
- **War on** only in the house-rival world, which needs an ant limit per colony.
- **Score:** same formula. Fight deaths are early deaths, lost brood lowers size, predator bodies are food.
- **Hiding fails:** no food scores 0; beetles visit nests.
- **Aggression fails:** kills and raided food score nothing; fighting costs lives.
- Format 1 entries get 0.5 for these three genes.

## 7. Engine

**Settings, whole world:** 10 arrivals (0 to 1, `2 × value` a minute, default 0); 11 war (0 or 1, default 0); 12 alarm strength (0 to 1, default 1); 13 ants may fight (0 or 1, default 1).

**Inputs:** 6 spider, 7 beetle, 8 lizard, 9 antlion, `value` 1; false when 8 are present. 10 removes predators within a radius.

**Alarm:** `ant_read_field` channel 2, any colony. Each tick 0.2 goes to each neighbour, then 0.99233 is kept. Stored up to 4, shown up to 1.

```
ant_read_creatures(handle: u64, mut out: [f32]) -> u32
  // kind, x, y, heading, health 0 to 1 (-1 none), state, holders, eaten
ant_read_moods(handle: u64, mut out: [u8]) -> u32
  // per ant: 0 calm, 1 coming, 2 biting, 3 fleeing; +8 injured
ant_read_events(handle: u64, mut out: [f32]) -> u32
  // last 256: number, tick, kind, x, y, colony, value
ant_read_defence(handle: u64, colony: u32, mut out: [f32]) -> u32
  // killed by predators, killed by rivals, injured, brood lost,
  // predators killed, food raided, food lost, biting, fleeing, mean boldness
```

States: 0 roaming, 1 hunting, 2 feeding, 3 held, 4 leaving (spider: replaced by [contract.md](contract.md): 0 wandering, 1 hunting, 2 held). Events: 1 arrived, 2 ant killed, 3 predator killed, 4 driven off, 5 brood eaten, 6 food raided, 7 queen killed.

**Tick order:** rules 1 to 3 override turn and speed after `decide`. After movement, add up all bites, then apply them together. Then predators act, then pick-up.

**Repeatable:** new draws, the three genes included, use a second random stream; arrivals a third. `ant_hash` covers all new state.

**Speed:** each predator sets its bit in nearby cells. Ants with no predator bit, foreign bit or alarm skip everything. Unmeasured targets, added per tick at 20,000 ants: calm 0.15 ms; 8 predators and 500 fighters 1.0 ms; plus 8 colonies at war 1.5 ms.

## 8. Tests

10 seeds each, limits fixed now.

- **Group:** spider 40 units from the nest, key 5 at 1. 40 ants kill it in 9 or more; 6 ants in at most 1.
- **Alarm:** same spot, 70 ants, key 5 at 0.15. At least 3 more kills with key 12 at 1 than at 0.
- **Guarded nest:** beetle at minute 4†. In 9, at most 5 brood lost with key 13 at 1 and at least 20 at 0.
- **Unkillable:** 200 ants kill no lizard or antlion.
- **Price:** 10 scattered ants, one spider. Boldness 0.9 loses more than 0.2 in 8.
- **Fair sides:** war, equal colonies, sides swapped. Left ends bigger in 5 to 15 of 20.
- **No extinction:** 5 minutes of war†. Both alive in 9; fight deaths under 30% of births.
- **Family:** war, daughter with old workers. Under 10% of meetings are fights in minute 1, over 80% after minute 6.
- **Newcomer:** page defaults, 10 minutes†. Alive in 10, with at least 70% of the predator-free ant count.
- **Peace:** keys 10 and 11 at 0. Positions match the old engine for 9,000 ticks.
- **Repeat:** same seed and commands, same hash.

## 9. Build order

1. **Spider tool:** rules 1, 2 and 4, body as food.
2. **Alarm:** one ant brings the nest out.
3. **Beetle**, injuries, brood loss.
4. **Lizard, antlion**, arrivals, slider.
5. **War** and raids.
6. **Many colonies**, odour gap, founding queens.
7. **Arena** "hunted" world.

**In `docs/design.md`:** steps 1 to 4 become stage 2, after survival and before Fair Arena, because each season pins one engine. Steps 5 and 6 follow with founding. Stages 10 and 11 go.

**Least sure:** real group sizes; whether 1,000 ants win too easily†; whether boldness evolves.
