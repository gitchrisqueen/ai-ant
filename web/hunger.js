// Key 37: how fed a colony is, in words. The engine gives the share of a full meal a colony can give.

/** The settings a new colony on the page gets: hungry ants slow down, at a meal price of 1. */
export const LIVING_KEYS = { 25: 1, 37: 1 };

export const FED_WORDS = {
  fed: "Well fed",
  smaller: "Meals are a little smaller",
  short: "Short of food: ants are slowing down",
  starving: "Starving",
};

// The share of a full meal under which each state after "Well fed" begins, and the gap back up. Under 0.75
// the mean energy of the grown ants is under 70%, where they slow down (docs/research/hunger.md).
const STATES = Object.keys(FED_WORDS);
const LIMITS = [0.95, 0.75, 0.3];
const GAP = 0.05;

/** The state for a share, given the last one. A colony gets better only past a gap, so it does not flicker. */
export function fedState(share, last) {
  const worst = LIMITS.filter((limit) => share < limit).length;
  const best = LIMITS.filter((limit) => share < limit + GAP).length;
  const before = last ? STATES.indexOf(last) : worst;
  return STATES[Math.min(Math.max(before, worst), best)];
}

/**
 * The words under the field and under each colony's numbers in Settings. A screen reader hears a change of
 * state once, and nothing about a new world's first state.
 */
export function createFedLines(doc) {
  const lines = [0, 1].map((c) => [`line-${c}-fed`, `c${c}-fed`].map((id) => doc.getElementById(id)));
  const said = doc.getElementById("fed-status");
  let world = null;
  let last = [];
  return {
    update(now, on) {
      if (now !== world) last = [];
      world = now;
      const changes = []; // said together, or the second colony's words would take the first's place
      lines.forEach((places, c) => {
        const hidden = !on || !now?.readShare;
        for (const place of places) place.hidden = hidden;
        if (hidden) return;
        const next = fedState(now.readShare(c), last[c]);
        if (next === last[c]) return;
        if (last[c]) changes.push(`Colony ${"AB"[c]}: ${FED_WORDS[next]}.`);
        for (const place of places) place.textContent = FED_WORDS[next];
        last[c] = next;
      });
      if (changes.length) said.textContent = changes.join(" ");
    },
  };
}
