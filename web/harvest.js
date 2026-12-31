// Two harvests (engine keys 38 and 39, docs/contract.md): the switches in Settings, the panel under the field
// and the kind of every heap and load for the pictures. Which food harms is said only when the visitor asks.

import { ANT_STRIDE, THING_STRIDE } from "./engine.js";

const HARVEST_KEY = 38;
const LEARN_KEY = 39;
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
export function harvestKeys({ on, learn }, seed) {
  if (!on) return {};
  return { [HARVEST_KEY]: 1 + (seed & 1), ...(learn ? { [LEARN_KEY]: 1 } : {}) };
}

/** A recording's own keys for this, exactly as it holds them, so that it replays as it was made. */
export function pickHarvestKeys(keys) {
  return Object.fromEntries([HARVEST_KEY, LEARN_KEY].flatMap((k) => (k in keys ? [[k, keys[k]]] : [])));
}

export function answerText(mode) {
  if (mode === 1) return "The round gold grains make ants ill.";
  if (mode === 2) return "The purple diamonds make ants ill.";
  return "Neither food makes ants ill.";
}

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
  const store = `In store: ● ${Math.round(first)} gold, ◆ ${Math.round(second)} purple.`;
  return `${name}: ${ill ? "ill" : "not ill"}. ${loads}. ${store}`;
}

/**
 * The controls and the panel. `swap(mode)` sends the new value of key 38; `restart()` starts a new colony.
 */
export function createHarvest(doc, { swap, restart }) {
  const byId = (id) => doc.getElementById(id);
  const choice = { on: false, learn: true };
  const on = byId("check-harvest"), learn = byId("check-learning"), again = byId("btn-harvest-restart");
  const panel = byId("harvest-panel"), answer = byId("harvest-answer");
  const lines = [byId("harvest-line-0"), byId("harvest-line-1")];
  const read = new Float32Array(9);
  const shares = [createShare(), createShare()];
  const things = new Uint8Array(512);
  let ants = new Uint8Array(1024);
  const secondLoads = new Set();
  let mode = 0, epoch = -1;

  const say = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };
  const showChoice = () => {
    on.checked = choice.on;
    learn.checked = choice.learn;
    learn.disabled = on.disabled || !choice.on;
  };
  on.addEventListener("change", () => {
    choice.on = on.checked;
    showChoice();
  });
  learn.addEventListener("change", () => {
    choice.learn = learn.checked;
  });
  again.addEventListener("click", restart);
  byId("btn-harvest-swap").addEventListener("click", () => {
    if (mode !== 1 && mode !== 2) return;
    swap(mode === 1 ? 2 : 1);
    answer.textContent = "";
  });
  byId("btn-harvest-answer").addEventListener("click", () => say(answer, answerText(mode)));
  showChoice();

  return {
    keys: (seed) => harvestKeys(choice, seed),
    disable() {
      on.disabled = again.disabled = true;
      showChoice();
    },
    /** The input kind of the Food tool: the chosen food while there are two, else `plain`. */
    foodKind(plain) {
      return mode ? FIRST_FOOD_INPUT + Number(byId("harvest-food-second").checked) : plain;
    },
    /**
     * Read the world after a step and write the panel. Returns the kinds for the pictures (1 the first food,
     * 2 the second, 0 none) by thing and by ant, or nothing while there is one food.
     */
    look(world, { colonies, alive, tick, worldEpoch, thingsBuf, thingCount, antsBuf, antCount }) {
      const found = world.readHarvest(0, read) ? read[7] : 0;
      if (worldEpoch !== epoch || found !== mode) answer.textContent = "";
      if (worldEpoch !== epoch) shares.forEach((s, i) => (shares[i] = createShare()));
      epoch = worldEpoch;
      mode = found;
      panel.classList.toggle("hidden", !mode);
      secondLoads.clear();
      if (!mode) return null;
      lines.forEach((line, i) => {
        line.classList.toggle("hidden", i >= colonies);
        if (i >= colonies || !world.readHarvest(i, read)) return;
        say(line, colonyText(i ? "Colony B" : "Colony A", read, alive[i], shares[i].look(tick, read[2], read[3])));
      });
      if (antCount > ants.length) ants = new Uint8Array(antCount * 2);
      things.fill(0);
      ants.fill(0);
      world.readKinds(0, things.subarray(0, Math.min(things.length, thingCount)));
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
  for (let t = 0; t < thingCount; t++) if (things[t * THING_STRIDE] === 1) key += kinds[t];
  return key;
}
