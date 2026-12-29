// Break the colony: which circles remove half the ants outside, and what that cost, measured against
// a copy of the same colony that was left alone.
// Everything is counted in simulated seconds, so one seed and one tick give one answer at any speed.
// No DOM here, so Node tests it.

export const SECOND = 30; // ticks
export const WINDOW_SECONDS = 30; // food is counted per 30 seconds
export const COMPARE_SECONDS = 180;
export const SMALL_COST = 0.9; // at this share of the untouched total or more, the cost was less than a tenth
export const ENOUGH_FOOD = 30; // in 30 seconds: below this a few loads decide the answer
const ANT = 8; // floats in an ant record
const RESTING = 2; // the state of an ant inside its nest

const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The fewest circles found, greedily, that together hold half of each colony's ants outside and no other ant.
 * A circle is the engine's own "remove ants" input, so a recording holds the cut like any other change.
 * `ants` and `count` are what readAnts filled in.
 */
export function planCut(ants, count) {
  const all = [];
  for (let i = 0; i < count; i++) {
    const o = i * ANT;
    all.push({ x: ants[o], y: ants[o + 1], colony: ants[o + 4], out: ants[o + 3] !== RESTING });
  }
  const commands = [];
  let outside = 0;
  let removed = 0;
  for (const colony of [0, 1]) {
    let left = all.filter((a) => a.out && a.colony === colony);
    const kept = all.filter((a) => !a.out || a.colony !== colony); // no circle may hold one of these
    let need = Math.floor(left.length / 2);
    outside += left.length;
    while (need > 0) {
      let best = null;
      for (const ant of left) {
        const centre = { x: Math.round(ant.x), y: Math.round(ant.y) };
        let limit = 1000; // the largest circle a recording may hold
        for (const other of kept) limit = Math.min(limit, far(centre, other));
        const near = left.map((a) => far(centre, a)).sort((a, b) => a - b);
        let held = 0;
        while (held < near.length && held < need && near[held] < limit - 0.02) held++;
        if (!held || (best && held <= best.held)) continue;
        // Between the last ant held and the next one, so that rounding in the engine changes nothing
        const edge = held < near.length ? (near[held - 1] + near[held]) / 2 : near[held - 1] + 0.5;
        best = { ...centre, held, value: Math.round(100 * Math.min(edge, limit - 0.01)) / 100 };
      }
      if (!best) break;
      commands.push({ type: "input", kind: 4, x: best.x, y: best.y, value: best.value });
      const after = left.filter((a) => far(a, best) > best.value);
      need -= left.length - after.length;
      removed += left.length - after.length;
      left = after;
    }
  }
  return { commands, outside, removed };
}

/**
 * Food brought home at every whole second, by this colony and by its untouched copy, and what one cut cost.
 * Until a cut the two are the same colony, so one number stands for both.
 */
export function createFoodMeter() {
  const mine = []; // by second: total delivered
  const left = []; // the same for the copy that was left alone
  let cut = null; // { second, answer }
  let latest = -1;
  const per = (food, s) => (food[s - WINDOW_SECONDS] === undefined ? null : food[s] - food[s - WINDOW_SECONDS]);

  return {
    /** Food in the 30 seconds up to the latest one, or null if not all were seen. */
    before: () => per(mine, latest),
    sample(tick, delivered, untouched = delivered) {
      if (tick % SECOND !== 0) return;
      latest = tick / SECOND;
      mine[latest] = delivered;
      left[latest] = untouched;
    },
    get latest() {
      return latest;
    },
    get cut() {
      return cut;
    },
    /** Note a cut made now, at a whole second. */
    cutNow() {
      cut = { second: latest, answer: null };
    },
    /** The comparison was ended before its answer. */
    drop() {
      if (cut && !cut.answer) cut = null;
    },
    /**
     * Null while comparing. Then what each brought home in the 3 minutes after the cut: { mine, left, end }.
     * The first answer is kept.
     */
    result() {
      if (!cut) return null;
      const end = cut.second + COMPARE_SECONDS;
      if (!cut.answer && latest >= end) cut.answer = { mine: mine[end] - mine[cut.second], left: left[end] - left[cut.second], end };
      return cut.answer;
    },
    /** Around the cut, as [seconds since it, this colony's food per 30 s, the untouched one's]. */
    series() {
      const out = [];
      if (!cut) return out;
      const last = cut.answer?.end ?? latest;
      for (let s = cut.second - WINDOW_SECONDS; s <= Math.min(last, latest); s++) {
        if (per(mine, s) !== null) out.push([s - cut.second, per(mine, s), per(left, s)]);
      }
      return out;
    },
  };
}
