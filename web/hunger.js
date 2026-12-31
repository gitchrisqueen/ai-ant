// Key 37: how fed a colony is, in words. The engine gives the share of a full meal a colony can give.

/** The settings a new colony on the page gets: hungry ants slow down, at a meal price of 1. */
export const LIVING_KEYS = { 25: 1, 37: 1 };

export const FED_WORDS = {
  fed: "Well fed",
  short: "Short of food: ants are slowing down",
  starving: "Starving",
};

/** The state for a share, given the last one. The gaps between the limits keep it from flickering. */
export function fedState(share, last) {
  if (share < 0.3 || (last === "starving" && share < 0.35)) return "starving";
  if (share >= 1) return "fed";
  if (last === "short" || last === "starving") return "short";
  return share < 0.95 ? "short" : "fed";
}

/**
 * The words under the field and under each colony's numbers in Settings. A screen reader hears a change of state once, and nothing about a
 * new world's first state.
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
