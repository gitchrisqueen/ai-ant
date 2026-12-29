# Three experiments for a class

Each experiment asks one question about a colony of simulated ants. You need a web browser and paper.
There is no sign-up. Open [the simulation](https://gitchrisqueen.github.io/ai-ant/simulation/).

These are hand versions of three [behaviour tests](../scenarios/scenarios.mjs). A test runs many seeds and
follows exact rules. Your run is one try. A classmate's numbers will differ from yours, because you place
food and walls by hand, at other places and times.

The button names below are those of release 0.2.0. The version of the page you open is in
[version.json](https://gitchrisqueen.github.io/ai-ant/simulation/version.json). The three tests run
automatically, but nobody has followed these hand versions from start to end in a class yet. You need to see
the field, and a mouse, a trackpad or a touch screen.

## Where the controls are

| Control | Where it is |
|---|---|
| **4×**, **Pause**, **Resume** | Top bar |
| **Seed**, **Restart** | Top bar. On a phone, press **Menu** first |
| **1 colony**, **Ants**, **Delivered** | **Colonies & Brains** |
| **New food appearing** | Open **Environment** |
| **Add food**, **Add wall** | **World Tools**. On a phone: **Food** and **Wall**, under the field |
| **Erase**, **Remove ants** | **World Tools** |
| **Brush size / food amount** | **World Tools** |

On a phone, **World Tools** and **Colonies & Brains** are below the field.

The clock under the field shows simulated time, as minutes and seconds. Read the times from that clock, not
from your watch. At **4×**, half a minute on that clock takes about 8 seconds. Pausing within 10
seconds of the time on that clock is fine, which is 2 or 3 seconds of your own time. Write down the time you
really read, next to the number.

## Set up (for every experiment)

1. Press **1 colony**.
2. Open **Environment** and drag **New food appearing** to 0.
3. Type the experiment's number in **Seed**, then press **Restart**. Press **Pause** at once.
4. You now see one nest, a ring marked **A**, and small yellow heaps of food. Choose **Erase** and set
   **Brush size / food amount** to 80. Click or tap each heap once, until no yellow is left.
5. Choose **Add food**. Click or tap one spot 15 times, about halfway between the nest and the right edge of
   the field. This makes one large heap. The heaps you erased were too small for these experiments.
6. Press **4×**, then **Resume**.

## 1. A wall across the trail

**Question:** If a wall blocks their trail, do the ants still bring food home?

**Seed:** 101

1. Do the set up.
2. At 1:00, write down **Delivered**. At 1:30, press **Pause** and write it down again.
3. Draw the trail and the food on your paper.
4. Choose **Add wall** and set the brush size to 16. Drag a short line across the trail, halfway between the
   nest and the food.
5. Press **Resume**. Write down **Delivered** at 2:00, 2:30 and 3:00.
6. At 3:00, press **Pause** and draw the trail again.

**Work out:** how many loads arrived in each 30 seconds? Compare before and after the wall.

**Then:** do it again with the same seed and no wall. What differs?

## 2. The food moves

**Question:** When the food moves to a new place, do the ants follow?

**Seed:** 102

1. Do the set up.
2. At 1:30, press **Pause**. Write down **Delivered** and draw where the ants walk.
3. Choose **Erase**, set the brush size to 80 and click or tap the heap once.
4. Choose **Add food** and click or tap 15 times on one spot on the other side of the nest.
5. Press **Resume**. At 2:00, 2:30 and 3:00, write down **Delivered** and which way most ants walk.

**Work out:** did ants find the new heap? If so, when did you first see them go there? What did **Delivered**
do after the move?

## 3. Half the ants are gone

**Question:** After a colony loses half its ants, does their number come back?

**Seed:** 103

1. Do the set up.
2. At 1:30, press **Pause**. Write down **Ants**.
3. Choose **Remove ants** and set the brush size to 16. Click or tap the nest. Repeat on and near the nest
   until **Ants** is about half of what you wrote down. Write down the new number.
4. Press **Resume**. Write down **Ants** at 2:00, 2:30 and 3:00.

**Work out:** draw a line graph of **Ants** against time.

**Then:** do it again with the same seed and remove no ants. A colony that loses nothing also changes. Compare
the two graphs, not only the start and end of one.

## Talk about it

- What did each ant have to know for this to happen?
- What would you change to test your answer? Change one thing and keep the seed.
- What can one run not tell you?

In the simulation each colony has one queen. She lays every egg, and workers never breed. The
[notes on real ants](research/ants.md) give sources for comparing it with living colonies.
