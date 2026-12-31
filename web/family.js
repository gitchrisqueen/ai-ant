// The family tree of nests (issue 5), without the page: what is kept from the engine's reads, and what is said of it.
// The engine's family record (docs/contract.md, ant_read_family) gives every colony, its mother, its start, its end
// and its number of queens. The page adds what the record has no room for: the ants over time, the tick at which
// a queen count went up, the place a nest had (for its colour), and whether it had a queen when last seen.

const FIELDS = 8;
const FIRST_GAP = 60;

/** `limit` is the most points kept of one colony: past it, every other point goes and the gap doubles. */
export function createFamily(limit = 240) {
  const kept = new Map();
  let gap = FIRST_GAP;
  let now = 0;
  let last = -Infinity;
  let record = [];

  const of = (number) => {
    const fresh = { slot: null, points: [], live: 0, rings: [], queenless: false, genes: null };
    if (!kept.has(number)) kept.set(number, fresh);
    return kept.get(number);
  };

  /** `family` and `count` are what readFamily filled and returned, `nests` what readColonies returned. */
  function sample(tick, family, count, nests) {
    now = tick;
    record = Array.from({ length: count }, (_, i) => Array.from(family.subarray(i * FIELDS, (i + 1) * FIELDS)));
    for (const nest of nests) {
      const colony = of(nest.number);
      colony.slot = nest.slot;
      colony.live = Math.round(nest.ants);
      colony.queenless = nest.queenless;
    }
    for (const [number, , , born, ended, , queens] of record) {
      const colony = of(number);
      while (colony.rings.length < queens - 1) colony.rings.push(tick);
      if (ended < 0 && !colony.points.length) colony.points.push([born, colony.live]);
    }
    if (tick - last < gap) return;
    last = tick;
    let full = false;
    for (const [number, , , , ended] of record) {
      if (ended >= 0) continue;
      const colony = of(number);
      colony.points.push([tick, colony.live]);
      full ||= colony.points.length > limit;
    }
    if (!full) return;
    gap *= 2;
    for (const colony of kept.values()) {
      const end = colony.points.length - 1;
      colony.points = colony.points.filter((_, i) => i % 2 === 0 || i === end);
    }
  }

  function model() {
    return {
      now,
      colonies: record.map(([number, mother, , born, ended, , queens, most]) => {
        const colony = of(number);
        const alive = ended < 0;
        const points = colony.points.filter(([tick]) => alive || tick < ended);
        points.push(alive ? [now, colony.live] : [ended, 0]);
        return {
          number, mother, born, most, queens,
          ended: alive ? null : ended,
          slot: colony.slot,
          rings: [...colony.rings],
          // The only cause the engine's numbers show: the nest had no queen when the page last saw it
          cause: alive ? null : colony.queenless ? "no queen left" : "ended",
          ants: alive ? colony.live : 0,
          points,
          genes: colony.genes,
        };
      }),
    };
  }

  return { sample, model, keepGenes: (number, genes) => void (of(number).genes = genes) };
}

/** Minutes and seconds of the world, as the clock under the field says them. */
export function worldTime(tick) {
  const seconds = Math.floor(tick / 30);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** One colony in words, for the list a screen reader reads and for the line over its genes. */
export function familySentence({ number, mother, born, ended, cause, ants, most, rings }) {
  const from = mother ? `left nest ${mother} at ${worldTime(born)}` : "there from the start";
  const queens = rings.length ? `, new queen at ${rings.map(worldTime).join(" and ")}` : "";
  let end = `${ants} ants now, ${most} at most`;
  if (ended !== null) {
    const how = cause === "ended" ? "ended" : `ended, ${cause},`;
    end = `${how} at ${worldTime(ended)}, ${most} ants at most`;
  }
  return `Nest ${number}: ${from}${queens}, ${end}.`;
}

/** Where everything goes in a picture `width` wide: one row for each colony, time from left to right. */
export function familyLayout({ now, colonies }, width, row = 44) {
  const left = 30;
  const right = 12;
  const x = (tick) => left + (Math.max(0, tick) / Math.max(1, now)) * (width - left - right);
  const widest = Math.max(1, ...colonies.map((c) => c.most));
  const thick = (ants) => Math.max(2, (ants / widest) * (row - 14));
  const middle = new Map(colonies.map((c, i) => [c.number, i * row + row / 2]));
  return {
    height: colonies.length * row,
    bars: colonies.map((c) => {
      const y = middle.get(c.number);
      const top = c.points.map(([tick, ants]) => `${x(tick).toFixed(1)},${(y - thick(ants) / 2).toFixed(1)}`);
      const bottom = c.points.map(([tick, ants]) => `${x(tick).toFixed(1)},${(y + thick(ants) / 2).toFixed(1)}`);
      return {
        number: c.number,
        y,
        shape: [...top, ...bottom.reverse()].join(" "),
        start: x(c.born),
        branch: middle.has(c.mother) ? { x: x(c.born), from: middle.get(c.mother) } : null,
        rings: c.rings.map(x),
        cross: c.ended === null ? null : x(c.ended),
      };
    }),
  };
}

/** The brain of a colony: a daughter has her mother's, back to one of the two the world started with. */
export function brainOf(number, colonies, brains) {
  let at = number;
  for (let mother; (mother = colonies.find((c) => c.number === at)?.mother); ) at = mother;
  return brains[at - 1] ?? 0;
}
