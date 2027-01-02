# Ant Biology and Local Rules for Colony Simulation

Sourced biological notes for the prototype defined in [docs/contract.md](../contract.md) and the versions after it. Every source below was opened via free Europe PMC / PMC archives unless explicitly marked **abstract only** or **unverified**.

---

## 1. Mechanisms Worth Simulating

Each mechanism below reduces to one or two local rules an individual ant can run without global knowledge.

| Mechanism | Local rule (1–2 lines) | Usable real ranges | Primary source |
|---|---|---|---|
| **Food scent** | Returning fed ants drop scent on the ground; searching ants turn proportionally to `(L − R) / (L + R)` inside a forward sensing cone plus directional noise. | Sensing radius `~1 cm` ahead; speed `~2 cm/s` (up to `6 cm/s`); half-life `~30 min` (*Linepithema humile*) or `0.4%/s` (`~45 min` fade, *Lasius niger*). | [Perna et al. 2012](https://doi.org/10.1371/journal.pcbi.1002592) (PMC3400603); [Grüter et al. 2012](https://doi.org/10.1371/journal.pone.0044501) (PMC3440389) |
| **Alarm scent** | Disturbed or injured ants release fast-fading volatile scent; nearby ants raise speed and either flee/evacuate or attack/block depending on threat context. | Response peaks within `2 min` of release (`~3.2 µg` 4-methyl-3-heptanone + `0.65 µg` 4-methyl-3-heptanol per head in *Ooceraea biroi*). Exact active-space radius in cm: **unverified** (classic Wilson & Bossert 1963 paywalled). | [Lopes et al. 2023](https://doi.org/10.1007/s10886-023-01407-4) (PMC9941220); [Mizunami et al. 2010](https://doi.org/10.3389/fnbeh.2010.00028) (PMC2912167) |
| **Recruitment** | Finder leads 1 nestmate by contact (tandem run) in small colonies, or lays a trail back to the nest/nearby trail in large colonies so recruits become recruiters. | Solitary `<~10s`, tandem/group in small–medium colonies (`~10s–100` workers), mass pheromone trails in large colonies (`>100s–1000s`). | [Planqué et al. 2010](https://doi.org/10.1371/journal.pone.0011664) (PMC2915909); [Flanagan et al. 2013](https://doi.org/10.1371/journal.pone.0070888) (PMC3743883) |
| **Homing** | Track a 2D home vector from heading and steps walked (path integration); blend with learned visual views or home scent near the nest. | Horizontal 2D vector works over `6–12 m` lab channels and up to `1,200 m` desert trips (*Cataglyphis*); does not track 3D elevation. | [Ronacher 2020](https://doi.org/10.1007/s00359-020-01401-1) (PMC7192874); [Wahl et al. 2015](https://doi.org/10.1007/s00359-015-0999-2) (PMC4439428) |
| **Division of labour** | Each ant has task thresholds (or reacts to local encounter rates); idle ants stay in reserve and switch into a task when its stimulus rises or active workers disappear. | *Temnothorax rugatulus*: `40.8%` inactive, `32.6%` walkers, `16.8%` nurses, `9.8%` foragers. *Pogonomyrmex* outgoing foraging tracks return rate (`0.15–1.2 ants/s`). | [Charbonneau et al. 2017](https://doi.org/10.1371/journal.pone.0184074) (PMC5587300); [Prabhakar et al. 2012](https://doi.org/10.1371/journal.pcbi.1002670) (PMC3426560); [Gordon 2016](https://doi.org/10.1007/s00265-015-2045-3) (PMC4917577) |
| **Brood care** | Inside workers feed larvae, groom eggs/pupae, destroy infected brood, and carry brood toward optimal temperature/humidity spots; relocated brood triggers digging. | Optimal brood temperature `~25–26 °C` (*Linepithema humile*, *Temnothorax*); infected pupae destroyed to stop fungal spread. | [Römer & Roces 2014](https://doi.org/10.1371/journal.pone.0097872) (PMC4022738); [Pull et al. 2018](https://doi.org/10.7554/eLife.32073) (PMC5760203) |
| **Queen laying** | Queen converts colony-fed food into eggs at a rate set by temperature, nutrition, and colony size; more workers bring more food, creating positive growth feedback. | Small-colony *Cardiocondyla obscurior*: median `220` eggs over `25` weeks (`~8–9 eggs/week`), rising with queen age; *L. humile* oviposition peaks at `28 °C`. Large-colony rates (hundreds/day in *Solenopsis*): **unverified** (paywalled). | [Heinze & Schrempf 2012](https://doi.org/10.1371/journal.pone.0035201) (PMC3324418); [Kramer et al. 2015](https://doi.org/10.1371/journal.pone.0137969) (PMC4575186); [Abril et al. 2010](https://doi.org/10.1673/031.010.9701) (PMC3383432) |
| **Egg to adult** | Fixed stage sequence: egg → larva (needs food) → pupa (no food) → adult. Development speed increases with warmth and fails below cold or above heat limits. | *Monomorium pharaonis*: `45 d` total (`~10 d` egg). *L. humile*: egg `58 d` at `18 °C` (`1.7%` hatch) down to `<15 d` at `30 °C`; pupa `~25 d` (`21 °C`) to `~8 d` (`30 °C`); peak survival `26 °C` (`16%`), `0%` egg survival at `32 °C`. | [Rajakumar et al. 2024](https://doi.org/10.1002/jez.b.23278) (PMC13001701); [Abril et al. 2010](https://doi.org/10.1673/031.010.9701) (PMC3383432) |
| **Lifespan** | Workers age and die much faster than queens because risky outside foraging selects against costly somatic repair; older or smaller workers die sooner. | *Lasius niger* queens live up to `29 years` vs workers `1–2 years` (lab); *C. obscurior* queens median `25–26 weeks`; large workers live `~50%` longer than minors at `24 °C` but cost `~4×` metabolically. | [Lucas et al. 2016](https://doi.org/10.18632/aging.101027) (PMC5076446); [Kramer & Schaible 2013](https://doi.org/10.1371/journal.pone.0061813) (PMC3626611) |
| **Food sharing (trophallaxis)** | Returning foragers pass liquid food mouth-to-mouth; recipient crop fullness limits transfer volume, and forager crop emptiness sets when the forager leaves again. | Interactions `<2 s` rarely transfer food; transfer volume follows an exponential decay with recipient fill; foraging trip rate grows linearly with colony empty space `1 − F` (`R² = 0.98`). | [Greenwald et al. 2018](https://doi.org/10.7554/eLife.31730) (PMC5862530); [LeBoeuf et al. 2016](https://doi.org/10.7554/eLife.20375) (PMC5153251) |
| **Corpse removal (necrophoresis)** | When a dead ant loses life-associated cuticular cues, older/undertaker workers pick it up and drop it outside far from brood, preferring piles of existing corpses. | Blocking removal cuts adult survival significantly from Day `8` onward over `50 d` (*Myrmica rubra*). Exact life-cue fade time (`~1 h`, [Choe et al. 2009](https://doi.org/10.1073/pnas.0901270106), PMC2688878) and cluster pickup/drop constants ([Theraulaz et al. 2002](https://doi.org/10.1073/pnas.152302199), PMC124961): **abstract only, full-text numbers unverified**. | [Diez et al. 2014](https://doi.org/10.1098/rsbl.2014.0306) (PMC4126623); [Avanzi et al. 2024](https://doi.org/10.1098/rsos.240764) (PMC11632371) |
| **Nest choice** | Scouts inspect candidate sites, wait longer before recruiting to worse sites, recruit slowly (tandem runs), and switch to fast carrying once local nestmate count hits a quorum. | Quorum scales linearly with active colony size: `Quorum ≈ 2.42 + 1.06 × ants` (`r² = 0.82`, *Temnothorax albipennis*); quorum drops under harsh conditions ([Franks et al. 2003](https://doi.org/10.1098/rspb.2003.2527), PMC1691524, **abstract only**). | [Stroeymeyt et al. 2010](https://doi.org/10.1371/journal.pone.0013059) (PMC2947506); [Franks et al. 2015](https://doi.org/10.1038/srep11890) (PMC4495386) |
| **Founding new colonies** | Mated queen seals a chamber and raises the first small workers on body reserves alone (claustral, `~1 month`), or co-founds with other queens until workers emerge and kill extras. | *Solenopsis invicta* claustral period `~1 month` at `28 °C` with no food/water; pleometrotic pairs fight until `1` winner survives. Wild founding mortality (`>99%`): **unverified** (paywalled). | [Manfredini et al. 2013](https://doi.org/10.1371/journal.pgen.1003633) (PMC3738511); [Pull & Cremer 2017](https://doi.org/10.1186/s12862-017-1062-4) (PMC5639488) |

### At an edge, and how far ants go from home

Measured on real ants:

- **Borders attract ants.** In a box of 15 × 21 cm, single *Anoplolepis gracilipes* workers were most often found at the walls, and there they mostly walked along the wall ([Featherstone et al. 2026](https://doi.org/10.1371/journal.pcbi.1014069)). *Temnothorax albipennis* ants also follow walls in new nest sites ([Hunt et al. 2014](https://doi.org/10.1098/rsbl.2014.0945)).
- **The attraction of one ant is weak.** *Lasius niger* colonies nearly always chose the branch of a bridge that had a wall. The authors explain this with a weak habit of each ant that the scent trail makes stronger ([Dussutour et al. 2005](https://doi.org/10.1098/rspb.2004.2990), **abstract only**).
- **The size of the space does not set the crowd at the border.** For *Messor sanctus*, the ratio of ants at the border and in the centre depends only on how much they follow walls ([Casellas et al. 2008](https://doi.org/10.1016/j.jtbi.2007.10.011), **abstract only**).
- **Ants turn in steps and can turn on the spot.** *Melophorus bagoti* ants that stop to look around turn their body in steps, most often just under 45° ([Deeti et al. 2023](https://doi.org/10.1007/s00359-023-01628-8)).
- **Lost ants search in loops around the place where they expect the nest.** They come back to the start between loops, and the loops grow with time ([Waldner & Merkle 2018](https://doi.org/10.1007/s00359-018-1297-6)). *Cataglyphis fortis* ants searched a median area of 38 m² after a trip of 5 m and 78 m² after a trip of 20 m ([Merkle et al. 2006](https://doi.org/10.1242/jeb.02395)).
- **Searching ants lean back to their start.** *Lasius niger* ants turn less when they head back to the point where they started ([Bonavita et al. 2026](https://doi.org/10.1371/journal.pone.0327957)).
- **New foragers stay near home.** *Cataglyphis fortis* ants stay within 0.3 m of the nest on their first walk. They go further with each walk, and begin to forage after three to seven walks ([Fleischmann et al. 2016](https://doi.org/10.1242/jeb.140459)).

Our choices, not measured on ants:

- **How fast an ant turns.** We found no measured turning speed in the sources we could open. The engine's 0.05 to 0.29 radians a tick is a choice.
- **Turning round in one tick at food and in the nest.** Real ants need time to turn. We keep the jump there because a slow turn made colonies about 29% smaller ([test notes](../../scenarios/README.md), `turn-at-edges`).
- **No attraction to edges.** The engine has none. Ants stay longer at an edge only because they need time to turn.
- **No home range.** Ants do not turn back because they are far from home. In the test `turn-at-edges` ants are within 20 units of the edge for 3.99% of their time, where an even spread is 9.91% (that strip is 1 - (984 x 600) / (1024 x 640) of the map), so the edge is not crowded.

---

## 2. Visible Emergent Effects and Pass/Fail Tests

Each effect can be tested automatically in `scenarios/` using deterministic seeds and compared against a stripped control.

| Emergent effect | Smallest rule set that produces it | Pass / fail test |
|---|---|---|
| **Trail forming** | (1) Searching ants wander + turn toward food scent `(L − R)/(L + R)` with noise; (2) fed ants head home while dropping food scent; (3) scent decays exponentially. ([Perna et al. 2012](https://doi.org/10.1371/journal.pcbi.1002592)) | Place one food source `250 px` from nest. **Pass:** after `900` ticks (`30 s`), `≥60%` of foraging ants lie within a `24 px` corridor along the nest–food path AND total food delivered is `≥2×` a control with `key 6 = 0` (no scent). |
| **Shorter path chosen** | Same as trail forming, with **two unequal paths** (e.g. wall obstacle creating a `1×` short branch and a `1.8×` long branch). Earlier returners reinforce the short branch first; noise amplifies the lead into a majority choice. ([Perna et al. 2012](https://doi.org/10.1371/journal.pcbi.1002592); Deneubourg et al. 1990 `k≈20, n≈2` **unverified** directly, derived in Perna et al.) | Double-bridge wall layout between nest and food. **Pass:** over `10` seeds after `1,800` ticks (`60 s`), `≥70%` of traffic uses the shorter branch on at least `8/10` seeds. |
| **Re-routing** | Trail rules **plus** non-zero trail-leaving/exploration (`gene 7 > 0`), and ideally crowding negative feedback (`obs[9]`). Scent decay (`key 1 > 0`) is a help, not a need: in the model of Grüter et al. faster decay made the switch to a better patch faster, but colonies switched with no decay on the old branch too. ([Chandrasekhar et al. 2018](https://doi.org/10.1038/s41598-018-27160-3); [Grüter et al. 2012](https://doi.org/10.1371/journal.pone.0044501)) | Let a strong trail form for `900` ticks, then drop a wall across its midpoint (or erase the food and place a richer one `90°` away). **Pass:** delivery rate recovers to `≥50%` of pre-block rate within `1,200` ticks (`40 s`), and old-trail scent drops below `20%` of peak. The second part measures fading, not the switch. |
| **Task change after losing workers** | Inactive reserve workers inside the nest + local task trigger (response threshold or return-rate cue) instead of a fixed external fraction. ([Charbonneau et al. 2017](https://doi.org/10.1371/journal.pone.0184074); [Prabhakar et al. 2012](https://doi.org/10.1371/journal.pcbi.1002670)) | Let colony stabilize, then remove `50%` of outside foragers via `ant_input` kind `4`. **Pass:** inside-reserve count drops and outside forager count recovers to `≥70%` of pre-removal level within `600` ticks (`20 s`), before new pupae eclose. *(Not met by prototype's static `key 5` without a task rule — Next Step 1.)* |
| **Growth and collapse** | Food delivery → stored food → fed larvae → pupae → adults, plus adult aging/hunger death and finite food renewal (`key 2`). ([Kramer et al. 2015](https://doi.org/10.1371/journal.pone.0137969)) | **Growth pass:** with steady food (`key 2 = 0.4`), population increases `≥1.5×` over `3,600` ticks (`2 min`) and mean generation rises `≥2.0`. **Collapse pass:** set `key 2 = 0` and erase food; brood stalls, deaths exceed births, and colony shrinks `<25%` of peak within `3,600` ticks. |

**Scent decay in this program.** In our runs with fading switched off, trails still formed, the nearer food was still
chosen and a new route was still found. So fading was not shown to be needed ([`rules-table.md`](rules-table.md)).
Those runs were short and tested one rule at a time. A visitor ran three studies of 20 seeds each on engine v0.32.0
([issue 222](https://github.com/gitchrisqueen/ai-ant/issues/222)). Food was moved, or nearer food was added, and loads
were counted for 3 minutes. In two comparisons the median with fading was about 8% lower, with no seed higher. In the
study with nearer food the two were about equal. It was one world and one pair of distances. We have not repeated these runs.

---

## 3. How Real Colonies Respond to Environmental Shocks

| Shock | Real colony response & mechanism | Primary source |
|---|---|---|
| **Moved food** | Strong trails can hold colonies on a poorer spot. Crowding at the food frees ants to find a better one, and the switch "does not require the decay of trail pheromones" (Grüter et al. 2012), though faster decay speeds it up; colonies with persistent trunk trails recruit straight from the nearest trail to the new patch, accelerating buildup. Workers also extinguish learned odor memories when unrewarded. | [Grüter et al. 2012](https://doi.org/10.1371/journal.pone.0044501) (PMC3440389); [Flanagan et al. 2013](https://doi.org/10.1371/journal.pone.0070888) (PMC3743883); [Piqueret et al. 2019](https://doi.org/10.1098/rsos.190778) (PMC6599790) |
| **Obstacles** | When a trail link breaks, ants raise local exploration (`q_explore`), bridge around the gap, and let exponential decay prune dead ends and loops into a new consensus detour. Visually navigating ants update routes by balancing aversive and appetitive view memories. | [Chandrasekhar et al. 2018](https://doi.org/10.1038/s41598-018-27160-3) (PMC6006367); [Lionetti et al. 2023](https://doi.org/10.3758/s13420-023-00595-z) (PMC10716056) |
| **Drought** | Low humidity reduces how strongly returning foragers stimulate waiting nestmates to leave, cutting water loss outside; colonies vary consistently in how cautiously they throttle foraging in dry air. | [Gordon et al. 2013](https://doi.org/10.1371/journal.pone.0063363) (PMC3662670) |
| **Cold** | Walking speed drops sharply (in *Cataglyphis fortis*, cooling to `10–15 °C` slows ants down to `~4.5 mm/s` vs up to `~597 mm/s` warm); brood development stretches (`58 d` egg stage at `18 °C` with `<2%` hatch in *L. humile*) and colonies contract into fewer winter aggregations. | [Wahl et al. 2015](https://doi.org/10.1007/s00359-015-0999-2) (PMC4439428); [Abril et al. 2010](https://doi.org/10.1673/031.010.9701) (PMC3383432); [Flanagan et al. 2013](https://doi.org/10.1371/journal.pone.0070888) (PMC3743883) |
| **Flood** | Floodplain ants self-assemble into floating rafts by linking bodies (`up to 45 cm` wide in *Solenopsis invicta*); *Formica selysi* places `100%` of buoyant brood on the raft base and the queen in the center, achieving `~79–83%` brood survival after `3 h` rafting and fewer unresponsive workers (`0.6` vs `3.0` of `60`). | [Adams et al. 2011](https://doi.org/10.1673/031.011.17101) (PMC3462402); [Purcell et al. 2014](https://doi.org/10.1371/journal.pone.0089211) (PMC3929613); [Mlot et al. 2011](https://doi.org/10.1073/pnas.1016658108) (PMC3093451, **abstract only**) |
| **Predators** | Volatile alarm pheromones trigger rapid evacuation or defense within `~2 min`; specialized species combine entrance blockades (e.g., *Pheidole obtusospinosa* super-majors plugging a `12×9 mm` entrance with `2–3 mm` heads for `30–45 min`), counterattacks, and nest evacuation. | [Lopes et al. 2023](https://doi.org/10.1007/s10886-023-01407-4) (PMC9941220); [Huang 2010](https://doi.org/10.1673/031.010.0101) (PMC3014660) |
| **Rival colonies** | Workers compare cuticular hydrocarbon (CHC) profiles homogenized by trophallaxis and grooming against their nest template; non-nestmates trigger aggression shaped by genetic/chemical similarity, spatial distance, and carbohydrate energy reserves. | [Frizzi et al. 2015](https://doi.org/10.1371/journal.pone.0137919) (PMC4596555); [Grover et al. 2007](https://doi.org/10.1098/rspb.2007.1065) (PMC2291163, **abstract only**) |

### Foreign scent: what is measured, and what is our own rule

| Question | Measured in real ants | Source |
|---|---|---|
| Avoid? | *Lasius niger* avoided the footprints of other colonies of its own species, and tended to avoid those of two other species. | [Wüst and Menzel, *Oikos*](https://doi.org/10.1111/oik.03332), **abstract only** |
| Does it change? | Untrained *L. niger* chose the arm with footprints of two invasive species in `42.9%` of cases (chance is `50%`). After fights it was `35.3%`, after food `62%`. | [Menzel et al. 2025](https://doi.org/10.1002/oik.11408), **abstract only** |
| Follow? | *L. niger* followed a mix of six species' trail scents for longer than its own trail scent alone. Three other species approached foreign footprints. | [Chalissery et al. 2019](https://doi.org/10.3390/insects10110383) (PMC6921000); [Wüst and Menzel](https://doi.org/10.1111/oik.03332), **abstract only** |
| Ignore? | *Camponotus modoc* followed the mix and its own trail scent equally far. The foreign scents did it no harm. | [Chalissery et al. 2019](https://doi.org/10.3390/insects10110383) (PMC6921000) |
| Attack? | *Oecophylla longinoda* tells its own marks from another colony's. On foreign marks it showed more avoiding and more aggressive behaviour, and later brought more nestmates. | [Hölldobler and Wilson 1977](https://doi.org/10.1073/pnas.74.5.2072) (PMC431076), **abstract only** |
| Can a scent disturb a trail? | A large dose of the Argentine ant's **own** trail scent, spread by people, cut its foraging. That is not the scent of another colony. | [Westermann et al. 2014](https://doi.org/10.1371/journal.pone.0090173) (PMC3942413) |
| How does strength count? | Argentine ants turn by the difference between left and right divided by the sum. | [Perna et al. 2012](https://doi.org/10.1371/journal.pcbi.1002592) (PMC3400603) |

**We found no source that shows one ant scent destroying, covering or weakening the scent of another colony.** A rule
of that kind was tried and not added. The engine has an inherited reaction instead: gene 67, avoid, ignore or
approach. That ants react to foreign marks is measured. That this is one inherited number, and that it works on trail
scent, is a simplification of this simulation: the studies of avoiding used footprints, and one shows that experience
changes the reaction. Results: [`../foreign-scent.md`](../foreign-scent.md).

---

## 4. Inheritance vs. Colony Memory: Being Honest About "Memories Passed Down"

Real ants **do not** pass learned food locations, obstacle detours, or individual experiences through DNA:
- Workers are sterile females in almost all ant species; a worker that finds a rich food patch never passes her DNA to the next egg.
- Even between queens and offspring, adaptive differences across environments come from **genetic selection**, not inherited learned memories. In acorn ants (*Temnothorax curvispinosus*) reared across two lab generations, urban–rural thermal tolerance divergence persisted in F2 workers from lab-born queens, showing **genetic evolution rather than transgenerational plasticity** ([Martin et al. 2019](https://doi.org/10.1111/eva.12826), PMC6708418).

What ants **do** inherit vs. how they pass information across time:

| Channel | Carrier | Timescale | What is actually passed | Source |
|---|---|---|---|---|
| **DNA (genetic inheritance)** | Diploid queens + haploid winged males (haplodiploidy) | Generations (years) | Innate wiring: sensory/response thresholds, thermal tolerance, pheromone chemistry, caste/size tendencies. Multiple mating (polyandry) adds genetic diversity that shifts colony foraging, nest work, and aggression. | [Saar et al. 2018](https://doi.org/10.1038/s41598-018-32064-3) (PMC6138738); [Martin et al. 2019](https://doi.org/10.1111/eva.12826) (PMC6708418); [Hughes et al. 2003](https://doi.org/10.1073/pnas.1633701100) (PMC170929, **abstract only**) |
| **External memory (stigmergy)** | Ground scent trails, nest tunnels, refuse piles | Minutes to months | Spatial maps of food, home, and safe chambers stored *in the world*, outliving individual foraging trips. | [Perna et al. 2012](https://doi.org/10.1371/journal.pcbi.1002592) (PMC3400603); [Flanagan et al. 2013](https://doi.org/10.1371/journal.pone.0070888) (PMC3743883) |
| **Social transfer** | Nestmate contact, tandem runs, trophallaxis | Seconds to days | Food availability cues, food odors, colony odor templates, and larval-growth hormones/proteins passed mouth-to-mouth. | [Greenwald et al. 2018](https://doi.org/10.7554/eLife.31730) (PMC5862530); [LeBoeuf et al. 2016](https://doi.org/10.7554/eLife.20375) (PMC5153251) |
| **Individual learning** | Single worker brain (mushroom bodies) | Hours to days | Associative odor and visual route memories (up to `~3 days` in *Formica fusca*, updated by extinction); dies with the worker unless reinforced on trails. | [Piqueret et al. 2019](https://doi.org/10.1098/rsos.190778) (PMC6599790); [Lionetti et al. 2023](https://doi.org/10.3758/s13420-023-00595-z) (PMC10716056) |

**How the simulation should show this honestly:**
1. **Separate the two labels in the UI:** call genes (`0..67`) **Colony DNA (instincts evolved across generations)** and call scent trails + nestmate sharing **Colony Memory (shared in the world and between nestmates)**.
2. **Say what one queen does not show** (as required by `docs/contract.md`): one queen lays every egg and workers never breed, so nothing evolves inside one colony. Queen and male lineages are built with key 45, and the page shows the family tree. Lone queens are not built.

---

## 5. Prototype Numbers Now, and Next Three Steps

### Prototype starting numbers (mapped to `docs/contract.md`)

Biological values above are measured in centimeters and days–years. The contract scales the world to `1024 × 640 px` (`256 × 160` scent cells of `4 × 4 px`), `30 ticks/s`, and `~60 s` (`1,800 ticks`) per generation. The table below gives **scaled prototype defaults** chosen to preserve the real biological ratios and produce all prototype emergent effects reliably.

#### Trait genes (`genes[0..7]`, each `0..1`)

| Index | Gene | Default | Safe range | Suggested physical mapping (at `30 ticks/s`, `1 cm ≈ 5 px`) | Biological basis |
|---:|---|---:|---:|---|---|
| `0` | Speed | `0.50` | `0.35–0.70` | `0.6–2.0 px/tick` (`~18–60 px/s`; default `~1.3 px/tick`) | *L. humile* mean `~2 cm/s`, max `6 cm/s` (PMC3400603), sped up ~3× for arena transit. |
| `1` | Sensing distance | `0.45` | `0.30–0.65` | `8–32 px` (`2–8` cells; default `~19 px`) | `~1 cm` forward sector ahead of head (PMC3400603), scaled to `4 px` cells. |
| `2` | Sensing angle | `0.50` | `0.35–0.65` | `±15°` to `±75°` off heading (default `±45°`, `0.79 rad`) | Left/right forward antenna sectors (PMC3400603). |
| `3` | Turn rate | `0.45` | `0.30–0.65` | `0.06–0.30 rad/tick` (default `~0.17 rad/tick`) | Smooth Weber-law steering `(L − R)/(L + R)` without orbiting a `4–8 px` trail. |
| `4` | Wander | `0.30` | `0.20–0.45` | Directional noise `±0.05–0.35 rad/tick` (default `~0.14 rad/tick`) | Directional noise is required to turn linear Weber sensing into sigmoidal trail choice (PMC3400603). |
| `5` | Scent laid | `0.50` | `0.35–0.70` | Deposit scaled so `~6–10` passes saturate a `u8` cell (`255`) | Prevents 1 ant from locking a trail; enables positive-feedback buildup. |
| `6` | Pull toward scent | `0.65` | `0.50–0.85` | Weight on `(L − R)/(L + R)` vs wander | Strong enough to hold trails; weak enough to allow detours. |
| `7` | Chance to leave a trail | `0.15` | `0.08–0.30` | Maps to `0.00–0.20` per second (`~0.03/s` default) | Matches `q_explore` trail-repair and shortcut discovery (PMC6006367). |

#### World and colony settings (`ant_set` keys `1..7`)

| Key | Setting | Range | Default | Recommended engine behavior | Biological basis |
|---:|---|---:|---:|---|---|
| `1` | Scent fading (world) | `0..1` | `0.35` | Half-life `~25–35 s` (`750–1,050` ticks; fade `~0.06–0.09%/tick`) at `0.35`; `0` = no decay, `1` = `<3 s` half-life | Real trails fade over about `30–45 min`: half-life `~30 min` (PMC3400603), or `~45 min` until the ants no longer sense the trail (PMC3440389). Compressed `~60×` for a 1-minute generation. |
| `2` | New food appearing (world) | `0..1` | `0.40` | Spawns enough food to sustain `~300–800` ants per colony without eliminating competition | Keeps colony growth bounded so foraging efficiency matters. |
| `3` | Mutation rate (world) | `0..1` | `0.10` | Per-gene Gaussian step `σ ≈ 0.05` on traits (`0..7`) and `σ ≈ 0.2` on weights (`8..66`) at `0.10`; `0` = clonal control | Allows visible trait drift over `5–15` generations without breaking survival in generation `1`. |
| `4` | Temperature (world) | `0..1` | `0.65` | Maps `0..1` to `~10–35 °C`; optimum `0.65` (`~26 °C`); cold (`<0.25`) cuts speed `>50%` and stalls brood; extreme heat (`>0.90`) hurts egg survival | *L. humile* peak brood survival `26 °C`, `<2%` hatch at `18 °C`, `0%` at `32 °C` (PMC3383432); *Cataglyphis* cold slowing (PMC4439428). |
| `5` | Share of ants outside (colony) | `0..1` | `0.35` | `35%` foraging outside, `65%` inside nest | Between `~10%` dedicated foragers in *T. rugatulus* (PMC5587300) and `~33%` in *M. rubra* (PMC11632371). |
| `6` | Scent strength (colony) | `0..2` | `1.00` | Multiplier on gene `5` scent deposit | Neutral baseline; raising above `1.5` visually demonstrates trail lock-in. |
| `7` | Share of food fed to brood (colony) | `0..1` | `0.50` | `50%` of stored food feeds larvae, `50%` maintains adults | Balances colony maintenance and reproduction (PMC4575186). |

#### Life-cycle timing (scaled to contract's ~60 s generation at `key 4 = 0.65`)

Real immature proportions are roughly `~22–25%` egg, `~45%` larva, `~30%` pupa ([Rajakumar et al. 2024](https://doi.org/10.1002/jez.b.23278); [Abril et al. 2010](https://doi.org/10.1673/031.010.9701)), with adult worker lifespan `~2–4×` total development time (keeping overlapping generations alive). Scaled to `30 ticks/s`:
- **Egg:** `10 s` (`300` ticks) — no food needed.
- **Larva:** `18 s` (`540` ticks) — consumes stored food (`key 7`).
- **Pupa:** `12 s` (`360` ticks) — no food needed. *(Total egg-to-adult: `40 s` / `1,200` ticks; ~`60 s` per generation including adult foraging before next brood.)*
- **Adult worker lifespan:** `120 s` (`3,600` ticks, range `90–150 s`), shortened by starvation or low energy.

### Next three steps after the prototype (in order)

Status on 2027-01-01: step 1 was tried and failed ([`jobs.md`](../jobs.md)). Step 2 is built except lone queens. Step 3 is built as war and the beetle only; alarm scent and corpse removal are not.

1. **First — Local task switching, reserve workers, and crowding feedback:**
   Replace the fixed external fraction (`key 5`) with an inactive nest reserve whose workers leave when returning-forager contact rate rises or active foragers are lost, and add crowding negative feedback (`obs[9]`) that suppresses trail laying at congested food patches.
   *What it makes visible:* erasing half the foragers wakes resting nest workers within seconds ([Charbonneau et al. 2017](https://doi.org/10.1371/journal.pone.0184074)); colonies abandon a crowded/weak food patch for a richer newly placed one instead of staying locked on old trails ([Grüter et al. 2012](https://doi.org/10.1371/journal.pone.0044501)).
2. **Second — True queen-and-male reproduction + nestmate food sharing (trophallaxis):**
   Give each colony a long-lived queen (`~10×` worker lifespan), produce winged queens and males when food and colony size pass a threshold so new colonies found and inherit genes honestly, and pass liquid food locally from forager crops to nestmates instead of one global food pool.
   *What it makes visible:* adds to the one queen of today, so that visitors can see **real genetic evolution across colonies** alongside **fast non-genetic food/memory sharing inside a colony** ([Greenwald et al. 2018](https://doi.org/10.7554/eLife.31730); [Manfredini et al. 2013](https://doi.org/10.1371/journal.pgen.1003633); [Martin et al. 2019](https://doi.org/10.1111/eva.12826)).
3. **Third — Alarm scent, corpse removal, and rival-colony defense:**
   Add a fast-fading alarm channel (`~2–5 s` scaled half-life), persistent dead-ant items carried out of the nest into refuse clusters, and colony-odor recognition that triggers border fighting or retreat against rival colonies.
   *What it makes visible:* predators, visitor removals, and rival encounters cause sudden defensive bursts or evacuations ([Lopes et al. 2023](https://doi.org/10.1007/s10886-023-01407-4); [Huang 2010](https://doi.org/10.1673/031.010.0101)), dead ants self-organize into cemeteries away from brood ([Diez et al. 2014](https://doi.org/10.1098/rsbl.2014.0306)), and two colonies carve contested territories instead of passing through each other ([Frizzi et al. 2015](https://doi.org/10.1371/journal.pone.0137919)).
