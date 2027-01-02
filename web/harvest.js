// Two harvests (engine key 38, docs/contract.md): the switch in Settings, the panel under the field
// and the kind of every heap and load for the pictures. Which food harms is said only when the visitor asks.

import { ANT_STRIDE, THING_STRIDE } from "./engine.js";

const HARVEST_KEY = 38;
const FIRST_FOOD_INPUT = 7; // input kind 7 adds the first food, 8 the second
const WINDOW_TICKS = 900; // the share of good loads is over the last 30 simulated seconds
const ILL_SHARE = 0.25; // the page calls a colony ill when this share of its ants has been hurt
export const SECOND_KIND = 8; // our flag on a nest ant whose load is the second food

/** The second food is drawn as a purple diamond. The first one stays the gold grain. */
export const SECOND_FOOD = {
  light: { fill: "#8e4c9e", edge: "#45204f" },
  dark: { fill: "#c792d8", edge: "#4a2556" },
};

/** The keys of a choice for a new colony. The seed picks the food that harms. */
export function harvestKeys({ on }, seed) {
  if (!on) return {};
  return { [HARVEST_KEY]: 1 + (seed & 1) };
}

/** A recording's own keys for this, exactly as it holds them, so that it replays as it was made. */
export function pickHarvestKeys(keys) {
  return HARVEST_KEY in keys ? { [HARVEST_KEY]: keys[HARVEST_KEY] } : {};
}

export function answerText(mode) {
  if (mode === 1) return "The round gold grains make ants ill.";
  if (mode === 2) return "The purple diamonds make ants ill.";
  return "Neither food makes ants ill.";
}

const ASK = "Watch, then check your guess.";
const SWAPPED = "Swapped. The other food makes ants ill now.";

/** The share of good loads among those picked up in the last 30 seconds, from the two running counts. */
export function createShare() {
  let seen = [];
  return {
    look(tick, good, bad) {
      const last = seen[seen.length - 1];
      if (last && tick < last[0]) seen = [];
      if (!seen.length || tick - seen[seen.length - 1][0] >= 30) seen.push([tick, good, bad]);
      while (seen.length > 1 && tick - seen[1][0] >= WINDOW_TICKS) seen.shift();
      const g = good - seen[0][1], b = bad - seen[0][2];
      return g + b > 0 ? g / (g + b) : null;
    },
  };
}

/** One colony's line. `read` is what ant_read_harvest gives. */
export function colonyText(name, read, alive, share) {
  const [first, second] = read, hurt = read[6];
  const ill = alive > 0 && hurt / alive >= ILL_SHARE;
  const good = share === null ? null : `${Math.round(share * 100)}% of new loads are good`;
  const loads = good ?? "no loads picked up lately";
  // Spaces that do not break: a symbol stays on the line of its number.
  const store = `In store: ●\u00a0${Math.round(first)}\u00a0gold, ◆\u00a0${Math.round(second)}\u00a0purple.`;
  return `${name}: ${ill ? "ill" : "not ill"}. ${loads}. ${store}`;
}

/**
 * The controls and the panel. `swap(mode)` sends the new value of key 38. `choose(on)` turns the two foods on or
 * off in the running colony, and answers false if the engine refused.
 */
export function createHarvest(doc, { swap, choose }) {
  const byId = (id) => doc.getElementById(id);
  const choice = { on: false };
  const on = byId("check-harvest");
  const panel = byId("harvest-panel"), answer = byId("harvest-answer");
  const lines = [byId("harvest-line-0"), byId("harvest-line-1")];
  const read = new Float32Array(9);
  const shares = new Map();
  let things = new Uint8Array(1024);
  let ants = new Uint8Array(1024);
  const secondLoads = new Set();
  let mode = 0, epoch = -1, note = ""; // what the answer line says when the rule has changed

  const say = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };
  const reply = (text) => {
    say(answer, text || ASK);
    answer.classList.toggle("is-said", Boolean(text));
  };
  on.addEventListener("change", () => {
    const wanted = on.checked;
    if (choose?.(wanted) !== false) choice.on = wanted;
  });
  byId("btn-harvest-swap").addEventListener("click", () => {
    if (mode !== 1 && mode !== 2) return;
    note = SWAPPED; // before the swap, which reads the world again at once
    swap(mode === 1 ? 2 : 1);
    note = "";
  });
  byId("btn-harvest-answer").addEventListener("click", () => reply(answerText(mode)));
  on.checked = choice.on;

  return {
    keys: (seed) => harvestKeys(choice, seed),
    disable() {
      on.disabled = true;
    },
    /** Put the switch where the world is. The choice for a new colony stays the visitor's. */
    show(two) {
      on.checked = two;
    },
    /** The input kind of the Food tool: the chosen food while there are two, else `plain`. */
    foodKind(plain) {
      return mode ? FIRST_FOOD_INPUT + Number(byId("harvest-food-second").checked) : plain;
    },
    /**
     * Read the world after a step and write the panel. Returns the kinds for the pictures (1 the first food,
     * 2 the second, 0 none) by thing and by ant, or nothing while there is one food.
     */
    look(world, { colonies, alive, nests, tick, worldEpoch, thingsBuf, thingCount, antsBuf, antCount }) {
      // The world of a watched Arena match has no such read: it has one food
      const found = world.readHarvest?.(0, read) ? read[7] : 0;
      if (worldEpoch !== epoch) note = "";
      if (worldEpoch !== epoch || found !== mode) {
        reply(note);
        note = "";
      }
      if (worldEpoch !== epoch) shares.clear();
      epoch = worldEpoch;
      mode = found;
      panel.classList.toggle("hidden", !mode);
      secondLoads.clear();
      if (!mode) return null;
      // With new nests (key 45) every living nest has its line, by its number. Else the two colonies.
      const rows = nests
        ? nests.map(({ slot, number, ants: size }) => ({ slot, number, name: `Nest ${number}`, size }))
        : lines.slice(0, colonies).map((_, i) => ({ slot: i, number: i, name: `Colony ${"AB"[i]}`, size: alive[i] }));
      const said = rows.flatMap(({ slot, number, name, size }) => {
        if (!world.readHarvest(slot, read)) return [];
        if (!shares.has(number)) shares.set(number, createShare());
        return [colonyText(name, read, size, shares.get(number).look(tick, read[2], read[3]))];
      });
      say(lines[0], nests ? said.join("\n") : said[0] ?? "");
      say(lines[1], nests ? "" : said[1] ?? "");
      lines[1].classList.toggle("hidden", Boolean(nests) || colonies < 2);
      if (thingCount > things.length) things = new Uint8Array(thingCount * 2);
      if (antCount > ants.length) ants = new Uint8Array(antCount * 2);
      things.fill(0);
      ants.fill(0);
      world.readKinds(0, things.subarray(0, thingCount));
      world.readKinds(1, ants.subarray(0, antCount));
      for (let i = 0; i < antCount; i++) if (ants[i] === 2) secondLoads.add(antsBuf[i * ANT_STRIDE + 7]);
      return { things, ants, secondLoads };
    },
  };
}

/** Which heaps hold the second food, as a short text for a picture's cache key. */
export function kindKey(kinds, thingCount, things) {
  if (!kinds) return "";
  let key = "";
  for (let t = 0; t < thingCount; t++) {
    if (things[t * THING_STRIDE] === 1 && things[t * THING_STRIDE + 4] !== -3) key += kinds[t];
  }
  return key;
}
