# Wipe a trail, drop a wall: is there a recovery to time?

[Issue 7](https://github.com/gitchrisqueen/ai-ant/issues/7) asks for two more ready disturbances in "break the
colony": wipe a trail, and drop a wall. Each needs a measured recovery first. This file has the plan, written
before the test seeds were run, and then the results. No page or engine change comes with it.

## Plan

**World.** The page's own new world: 1024 by 640, two colonies (rules and network), 100 starting adults each,
digging on. Food is what both colonies bring home, as on the page.

**Tick.** The disturbance is made at 120 simulated seconds (tick 3600).

**Wipe.** All scent on the whole field, with one "wipe scent" input. It is the largest wipe there is.

**Wall.** One for each colony, across its busiest trail. The rule:

1. For each food heap, count the colony's loaded ants within 20 units of the straight line from its nest to the heap.
2. The busiest trail is the line with the most. Of equals, the nearest heap.
3. The wall crosses that line at a right angle, 0.35 of the way from the nest to the heap. It is 160 units long:
   circles of radius 10, one every 14 units. The engine refuses a circle that would cover a nest.

The place and the length were chosen with seeds 201 to 206, not with the test seeds. Of 3 places (0.35, 0.5, 0.65)
and 3 lengths (80, 160, 240), this one had the most seeds with a drop (3 of 6, as did 0.5 with 160) and the lower
middle value of food in the first 30 seconds.

**Measure.** [`web/recovery.js`](../../web/recovery.js) counts food per 30 seconds and compares the colony with a
copy of itself that was left alone, with 90% as the line. It has no recovery time, so this note defines one with
those parts:

- **Drop:** in the first 30 seconds after the disturbance, the colony brings home less than 90% of what the copy does.
- **Recovery time:** the first second, after a drop, from which the last 30 seconds' food stays at 90% of the
  copy's or more for 30 seconds in a row. It counts if it is 180 or less.

**Controls.**

- Nothing done: a copy left alone. It must show no drop. The same seed is also run again in a world made new, and
  must give the same food at every second.
- One ant removed. Two copies drift apart after any change ([how much](break-the-colony.md)), so this shows how
  often drift alone looks like a drop. It was not asked for.

**Test seeds.** 301 to 320.

**Pass rule, for each disturbance.** At least 16 of the 20 seeds show a drop that the control does not show, and
more than half of those recover within 180 seconds. If removing one ant meets the same rule, the measure cannot
tell a disturbance from drift, and nothing passes.

**Also reported, not part of the rule:** food in the 180 seconds after, as a share of the copy's (the page's own
verdict for the ants it removes), and how often the first 30 seconds fall below 90% of the pace just before.
