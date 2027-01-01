# Which features the Arena should use

The lists behind [world-pressure.md](world-pressure.md), 2026-12-31. Verdicts are judgements unless a number is given.
The numbers come from each feature's own note or issue.
This is the state on that day. War, the beetle, new nests, hunger, spiders that come by themselves and two harvests were built later.

## Which feature goes where

| Feature | Why it stopped | Verdict | First it needs |
|---|---|---|---|
| Body, nurses and meal price | Passed | **In** | Nothing |
| Digging, food places | Passed | **On trial** | Cost everyone alike in the pilot |
| One spider, by hand | Passed | **Out of the Arena** | Replaced by the next line |
| Spiders that come by themselves ([153](https://github.com/gitchrisqueen/ai-ant/issues/153)) | Built | **On trial** | First guess: first at 20 s, then every 20 s, range 100. Every 40 s near the nest was weak here |
| Hunger ([156](https://github.com/gitchrisqueen/ai-ant/issues/156)) | Built | **On trial from the start** | Its own test |
| Reaction to foreign scent | Passed | **Later** | A rival; alone it does nothing |
| Best setup depends on the world | 4.8% and 2.2%, 5% needed | **In, as the question** | Two harvests was tried and passed: see [two-harvests.md](two-harvests.md) |
| Cold spells, seasons | Not built; cold is a key | **Cold out, seasons later** | It made "most ants" stronger |
| Job switching | Badly built test (the "off" case refilled too) and a fault: a hungry colony kept its store | **Later** | Fix the fault, a new "off" case |
| Two types of ant; queen chooses | Two bodies 2.7%, 3% needed; her choice 0.1% | **Types later, choice out** | A world where one body is not enough |
| Big and small ants | Model: did not pay | **Later** | Attacks on the nest |
| More predators, fights, raids ([18](https://github.com/gitchrisqueen/ai-ant/issues/18)) | Not built | **Later**; since the owner's decision of 2026-12-31, **on trial** | Its own test |
| Valleys | No effect strong enough: 15 of 20, 16 needed | **Out of the Arena** | Another question: inheritance |
| Best carriers breed | 0.019, 0.05 needed; not how ants breed | **Out** | |
| Founding, several colonies | Not built | **Out** | Longer matches |
| Home sense with errors | New ants still found food (79%, 82%; 71% allowed) | **Out** | A measured error of a real ant |
| Scents that weaken each other | Ants walked as before | **Out** | |
| Brood places, carrying nurses, rooms by stage | Brood places broke the model colony; carrying 7 of 10; rooms no effect | **Out** | A new design |
| Tunnels that meet; crowded ants go out | 2 of 10 nests; 3 and 5 of 10 worlds | **Out** | Another rule |
| Nest as a network | No gain over random passing | **Out** | |
| Leaves; puddles | 4 of 10, 8 needed | **Leaves out, puddles later** | Leaves can't change a score |
| Water, falling tunnels | Model: 2 of 10; no source for a limit | **Out** | |
| Wiped trail; wall | 0 and 5 of 20, 16 needed | **Out; wall in** | The wall is Two routes |

**Spiders were the wrong choice if** taking them out moves measure 1 by under 5 points, or the default colony dies in more than 1 of 20 seeds.

**Hunger** (judgement, not measured). It *multiplies* distance, spiders and harmful food: a weak ant walks slower, so the next meal
comes later. It *repeats* the meal price and nurses: all three hold back meals or larvae. Removing one feature
at a time can't show this. It needs pairs: does a pressure cost more with hunger than without it? Multiplies: at least
5 points more. Repeats: less. Put it in the next rules version's trial from the start; rank with it only if it passes.

| Pressure | Plan it punishes |
|---|---|
| Prices | Fast, far-seeing, everything at maximum (measured) |
| Nurses | Everyone outside (measured, with the other prices) |
| Hidden food | Any fixed choice, and "most ants": more ants bring more poison (expected) |
| Hunger, with spiders | Many cheap ants without a store (expected) |

## Other hidden rules, judged

| Rule that could differ by world | Found only by acting? | Where it could be kept | Verdict (judgement) |
|---|---|---|---|
| **Which food harms** | Yes: carry, eat, feel | One ant, two numbers | **First** |
| Spider comes to loud trails | Partly: losses rise, the cause is unclear | Colony, by losses | Second: it punishes "most scent" |
| Scent calls a predator | The same rule again | The same | Drop |
| Wall opens when many push | Yes, but no ant can push | Trail | Later: needs a new act |
| Digging floods or caves in | Yes, but few ants see it | Nest | No: no source for the limit |
| Gap that closes | Seen at once, by bumping | Trail | Already in Two routes |
| Cold, distance, hunger | Felt, not a hidden rule | None needed | Pressure only |
