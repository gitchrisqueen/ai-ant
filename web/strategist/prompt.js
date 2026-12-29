// Colony 0 stats (20 floats) and recent history (up to 12 entries) helpers for scripted.js.
// Stats layout from docs/contract.md:
//   0 tick, 1 ants alive, 2 eggs, 3 larvae, 4 pupae, 5 food stored,
//   6 total births, 7 total deaths, 8 mean generation, 9 highest generation,
//   10 total food delivered, 11..18 mean of genes 0..7, 19 ants carrying.

export const STATS_LENGTH = 20;
export const TICKS_PER_SECOND = 30;

function finiteOrZero(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function round(v, digits = 2) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

/**
 * Safely read the 20-float stats record (Float32Array or Array) into named fields.
 */
export function parseStats(stats) {
  const a = stats && typeof stats.length === "number" ? stats : [];
  const tick = Math.max(0, Math.round(finiteOrZero(a[0])));
  const ants = Math.max(0, Math.round(finiteOrZero(a[1])));
  const eggs = Math.max(0, Math.round(finiteOrZero(a[2])));
  const larvae = Math.max(0, Math.round(finiteOrZero(a[3])));
  const pupae = Math.max(0, Math.round(finiteOrZero(a[4])));
  const food = Math.max(0, finiteOrZero(a[5]));
  const births = Math.max(0, Math.round(finiteOrZero(a[6])));
  const deaths = Math.max(0, Math.round(finiteOrZero(a[7])));
  const meanGen = Math.max(0, finiteOrZero(a[8]));
  const maxGen = Math.max(0, Math.round(finiteOrZero(a[9])));
  const delivered = Math.max(0, finiteOrZero(a[10]));
  const genes = [
    finiteOrZero(a[11]), // 0 speed
    finiteOrZero(a[12]), // 1 sensing distance
    finiteOrZero(a[13]), // 2 sensing angle
    finiteOrZero(a[14]), // 3 turn rate
    finiteOrZero(a[15]), // 4 wander
    finiteOrZero(a[16]), // 5 scent laid
    finiteOrZero(a[17]), // 6 pull toward scent
    finiteOrZero(a[18]), // 7 trail chance
  ];
  const carrying = Math.max(0, Math.round(finiteOrZero(a[19])));
  const brood = eggs + larvae + pupae;
  const foodPerAnt = ants > 0 ? food / ants : food;
  const carryingRatio = ants > 0 ? carrying / ants : 0;

  return {
    tick,
    seconds: round(tick / TICKS_PER_SECOND, 1),
    ants,
    eggs,
    larvae,
    pupae,
    brood,
    food: round(food, 1),
    foodPerAnt: round(foodPerAnt, 2),
    births,
    deaths,
    meanGen: round(meanGen, 2),
    maxGen,
    delivered: round(delivered, 1),
    carrying,
    carryingRatio: round(carryingRatio, 2),
    genes,
  };
}

/**
 * Summarize oldest-first history (up to 12 entries of { tick, stats }) into deltas + recent points.
 */
export function summarizeHistory(current, history) {
  if (!Array.isArray(history) || history.length === 0) return null;

  const valid = [];
  for (const item of history.slice(-12)) {
    if (item && item.stats && typeof item.stats.length === "number") {
      const parsed = parseStats(item.stats);
      const tick = typeof item.tick === "number" && Number.isFinite(item.tick)
        ? Math.round(item.tick)
        : parsed.tick;
      valid.push({ ...parsed, tick });
    }
  }
  if (valid.length === 0) return null;

  const oldest = valid[0];
  const dtTicks = Math.max(1, current.tick - oldest.tick);
  const dtSec = dtTicks / TICKS_PER_SECOND;
  const dAnts = current.ants - oldest.ants;
  const dBrood = current.brood - oldest.brood;
  const dFood = round(current.food - oldest.food, 1);
  const dDelivered = round(current.delivered - oldest.delivered, 1);
  const dDeaths = current.deaths - oldest.deaths;
  const dBirths = current.births - oldest.births;
  const deliveryPerSec = dtSec > 0 ? round(dDelivered / dtSec, 2) : 0;

  const recentTail = valid.slice(-3).map((h) =>
    `t${h.tick}:a${h.ants}/c${h.carrying}/b${h.brood}/f${Math.round(h.food)}`
  );

  return {
    windowSec: round(dtSec, 1),
    dAnts,
    dBrood,
    dFood,
    dDelivered,
    dBirths,
    dDeaths,
    deliveryPerSec,
    recentTail,
  };
}
