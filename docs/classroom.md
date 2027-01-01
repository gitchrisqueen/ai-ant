# Three experiments for a class

Each experiment asks one question about a colony of simulated ants. You need a web browser and paper.
There is no sign-up. Open [the simulation](https://gitchrisqueen.github.io/ai-ant/simulation/).

These are hand versions of three [behaviour tests](../scenarios/scenarios.mjs). A test runs many seeds and
follows exact rules. Your run is one try. A classmate's numbers will differ from yours, because you place
food and walls by hand, at other places and times.

The version of the page you open is in
[version.json](https://gitchrisqueen.github.io/ai-ant/simulation/version.json). The three tests run
automatically, but nobody has followed these hand versions from start to end in a class yet. You need to see
the field, and a mouse, a trackpad or a touch screen.

## Where the controls are

| Control | Where it is | On a phone |
|---|---|---|
| **4×**, **Pause**, **Resume** | Top bar | Top bar |
| **Restart** | Top bar | Press **Menu** first |
| **Settings** | Top bar | Press **Menu** first |
| **Seed**, **1 colony** (under **Colonies & Brains**) | In **Settings** | In **Settings** |
| **New food appearing** | In **Settings**, open **Environment** | The same |
| **Add food**, **Add wall** | Under the field | **Food** and **Wall**, under the field |
| **Erase**, **Remove ants**, **Brush size** | Under the field | Further down, below the colony's numbers |
| **ants**, **food brought home** | In the colony's line under the field | The same line, below the nest picture |

**Settings** opens beside the field, or over the foot of the screen on a phone or tablet. Press the **Close** beside its title to see
the whole page again.

The clock is below the colony's line. It shows simulated time, as minutes and seconds. Read the times from
that clock, not from your watch. At **4×**, half a minute on that clock takes about 8 seconds. Pausing within
10 seconds of the time on that clock is fine, which is 2 or 3 seconds of your own time. Write down the time
you really read, next to the number.

## Set up (for every experiment)

1. Open **Settings** and press **1 colony**.
2. In **Settings**, open **Environment** and drag **New food appearing** to 0. Then open **Spiders** and clear **Spiders come by themselves**. Without this, a spider comes at 3:00 of simulated time, the end of each experiment.
3. In **Settings**, type the experiment's number in **Seed**. Press **Close** at the top of **Settings**, then **Restart**.
   Under the nest picture press **Restart without digging**, then **Pause** at once. The three tests run without
   digging, so your colony then lives by the same rules.
4. You now see one nest, a ring marked **A**, and small yellow heaps of food. Choose **Erase** and set
   **Brush size** to 80. Click or tap each heap once, until no yellow is left.
5. Choose **Add food**. Click or tap one spot 15 times, about halfway between the nest and the right edge of
   the field. This makes one large heap. The heaps you erased were too small for these experiments.
6. Press **4×**, then **Resume**.

## 1. A wall across the trail

**Question:** If a wall blocks their trail, do the ants still bring food home?

**Seed:** 101

1. Do the set up.
2. At 1:00, write down **food brought home**. At 1:30, press **Pause** and write it down again.
3. Draw the trail and the food on your paper.
4. Choose **Add wall** (on a phone, **Wall**) and set **Brush size** to 16. Drag a short line across the trail, halfway between the
   nest and the food.
5. Press **Resume**. Write down **food brought home** at 2:00, 2:30 and 3:00.
6. At 3:00, press **Pause** and draw the trail again.

**Work out:** how many loads arrived in each 30 seconds? Compare before and after the wall.

**Then:** do it again with the same seed and no wall. What differs?

## 2. The food moves

**Question:** When the food moves to a new place, do the ants follow?

**Seed:** 102

1. Do the set up.
2. At 1:30, press **Pause**. Write down **food brought home** and draw where the ants walk.
3. Choose **Erase**, set **Brush size** to 80 and click or tap the heap once.
4. Choose **Add food** (on a phone, **Food**) and click or tap 15 times on one spot on the other side of the nest.
5. Press **Resume**. At 2:00, 2:30 and 3:00, write down **food brought home** and which way most ants walk.

**Work out:** did ants find the new heap? If so, when did you first see them go there? What did **food brought home**
do after the move?

## 3. Half the ants are gone

**Question:** After a colony loses half its ants, does their number come back?

**Seed:** 103

1. Do the set up.
2. At 1:30, press **Pause**. Write down **ants**.
3. Choose **Remove ants** and set **Brush size** to 16. Click or tap the nest. Repeat on and near the nest
   until **ants** is about half of what you wrote down. Write down the new number.
4. Press **Resume**. Write down **ants** at 2:00, 2:30 and 3:00.

**Work out:** draw a line graph of **ants** against time.

**Then:** do it again with the same seed and remove no ants. A colony that loses nothing also changes. Compare
the two graphs, not only the start and end of one.

## Talk about it

- What did each ant have to know for this to happen?
- What would you change to test your answer? Change one thing and keep the seed.
- What can one run not tell you?

In the simulation each colony has one queen. She lays every egg, and workers never breed. The
[notes on real ants](research/ants.md) give sources for comparing it with living colonies.
