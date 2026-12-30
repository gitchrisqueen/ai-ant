// Break the colony: which circles remove half the ants outside, and what that cost, measured against
// a copy of the same colony that was left alone.
// Everything is counted in simulated seconds, so one seed and one tick give one answer at any speed.
// No DOM here, so Node tests it.

export const SECOND = 30; // ticks
export const WINDOW_SECONDS = 30; // food is counted per 30 seconds
export const COMPARE_SECONDS = 180;
export const SMALL_COST = 0.9; // the research note counts the runs at this share of the copy's total or more
export const ENOUGH_FOOD = 30; // in 30 seconds: below this a few loads decide the answer
const ANT = 8; // floats in an ant record
const RESTING = 2; // the state of an ant inside its nest
const CIRCLES = 4; // per colony, so a cut is at most 8 remove commands
export const ENOUGH_OUTSIDE = 10; // fewer ants outside than this make no fair cut

/**
 * At most `CIRCLES` circles for each colony that together hold about half of the ants outside. Returns
 * { commands, outside, removed }, or { refused }: "few" if too few ants are outside, "unfair" if no such
 * circles take close to half of them. The engine's remove command takes every ant in its circle, of either colony
 * and resting or not, so each circle stops short of the nearest resting ant and counts whoever is outside
 * in it. A circle is round the colony's ant outside that is farthest from its nest. One pass, no search.
 * `ants` and `count` are what readAnts filled in.
 */
export function planCut(ants, count) {
  const resting = [];
  let left = [];
  const nests = [{ x: 0, y: 0, n: 0 }, { x: 0, y: 0, n: 0 }];
  for (let o = 0; o < count * ANT; o += ANT) {
    const ant = { x: ants[o], y: ants[o + 1], colony: ants[o + 4] < 0.5 ? 0 : 1 };
    if (ants[o + 3] !== RESTING) left.push(ant);
    else {
      resting.push(ant);
      const nest = nests[ant.colony];
      nest.x += ant.x;
      nest.y += ant.y;
      nest.n++;
    }
  }
  const outside = left.length;
  if (outside < ENOUGH_OUTSIDE) return { refused: "few" };
  const targets = [Math.floor(left.filter((a) => a.colony === 0).length / 2), Math.floor(outside / 2)];
  const commands = [];
  for (const colony of [0, 1]) {
    const nest = nests[colony].n ? { x: nests[colony].x / nests[colony].n, y: nests[colony].y / nests[colony].n } : null;
    for (let circle = 0; circle < CIRCLES && outside - left.length < targets[colony]; circle++) {
      let farthest = null;
      let most = -1;
      for (const ant of left) {
        const d = ant.colony === colony ? Math.hypot(ant.x - (nest?.x ?? ant.x), ant.y - (nest?.y ?? ant.y)) : -1;
        if (d > most) [farthest, most] = [ant, d];
      }
      if (!farthest) break;
      // Two decimals keep a shared link short
      const x = Math.round(farthest.x * 100) / 100;
      const y = Math.round(farthest.y * 100) / 100;
      let limit = 1000; // the largest circle a recording may hold
      for (const ant of resting) limit = Math.min(limit, Math.hypot(ant.x - x, ant.y - y) - 0.01);
      const near = Float64Array.from(left, (a) => Math.hypot(a.x - x, a.y - y)).sort();
      const need = targets[colony] - (outside - left.length);
      let held = 0;
      while (held < near.length && held < need && near[held] <= limit) held++;
      if (!held) break;
      const value = Math.max(0.01, Math.min(limit, Math.ceil(near[held - 1] * 100) / 100));
      commands.push({ type: "input", kind: 4, x, y, value });
      left = left.filter((a) => Math.hypot(a.x - x, a.y - y) > value);
    }
  }
  const share = (outside - left.length) / outside;
  return share >= 0.4 && share <= 0.6 ? { commands, outside, removed: outside - left.length } : { refused: "unfair" };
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
      // The copy is this colony as it is now: an older copy's food has no part in this comparison
      left.length = 0;
      mine.forEach((total, second) => (left[second] = total));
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
