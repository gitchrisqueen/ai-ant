// Break the colony: which circles remove half the ants outside, and how long food takes to come back.
// Everything is counted in simulated seconds, so one seed and one tick give one answer at any speed.
// No DOM here, so Node tests it.

export const SECOND = 30; // ticks
export const RATE_SECONDS = 10; // the rate is the food brought home in the last 10 seconds
export const BEFORE_SECONDS = 30; // "before" is the average over the 30 seconds before the cut
export const HOLD_SECONDS = 10; // back: the rate stays up this long
export const GIVE_UP_SECONDS = 180;
export const BACK_SHARE = 0.9;
export const ENOUGH_RATE = 10; // below this one load is more than a tenth of the rate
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

/** Food brought home by both colonies, noted at every whole second, and what one cut did to it. */
export function createFoodMeter() {
  const food = []; // by second: total delivered
  let cut = null; // { second, before }
  let latest = -1;
  const rate = (s) => food[s] - food[s - RATE_SECONDS];
  /** The average rate over the 30 seconds up to second `s`, or null if not all were seen. */
  const before = (s) =>
    food[s] === undefined || food[s - BEFORE_SECONDS] === undefined
      ? null
      : (food[s] - food[s - BEFORE_SECONDS]) / (BEFORE_SECONDS / RATE_SECONDS);
  return {
    before,
    sample(tick, delivered) {
      if (tick % SECOND !== 0) return;
      latest = tick / SECOND;
      food[latest] = delivered;
    },
    get latest() {
      return latest;
    },
    get cut() {
      return cut;
    },
    /** Note a cut made now, at a whole second. */
    cutNow() {
      cut = { second: latest, before: before(latest) };
    },
    /** Null while measuring, else { seconds }, where seconds is null if the rate did not come back in time. */
    result() {
      if (!cut) return null;
      const least = BACK_SHARE * cut.before;
      let held = 0;
      for (let s = cut.second; s <= latest && s - cut.second <= GIVE_UP_SECONDS + HOLD_SECONDS; s++) {
        held = rate(s) >= least ? held + 1 : 0;
        if (held > HOLD_SECONDS) return { seconds: s - HOLD_SECONDS - cut.second };
      }
      return latest - cut.second >= GIVE_UP_SECONDS + HOLD_SECONDS ? { seconds: null } : null;
    },
    /** The rate around the cut, as [seconds since the cut, rate], until the answer is in. */
    series() {
      const out = [];
      if (!cut) return out;
      const answer = this.result();
      const last = answer ? cut.second + Math.max(60, (answer.seconds ?? GIVE_UP_SECONDS) + HOLD_SECONDS) : latest;
      for (let s = cut.second - BEFORE_SECONDS; s <= Math.min(last, latest); s++) {
        if (food[s - RATE_SECONDS] !== undefined) out.push([s - cut.second, rate(s)]);
      }
      return out;
    },
  };
}
