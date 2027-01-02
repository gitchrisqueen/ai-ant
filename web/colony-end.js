// The end of a colony: says that it died out, and stops the page's work when none is left.
// A colony is dead with no living ant and no egg, larva or pupa. Brood still counts as alive, because the
// engine develops and hatches it with no adult (core/step.blood). Read from the engine's stats only.

import { readColonies } from "./founding.js";

// Places in the stats record (core/main.blood, read_stats_into)
const TICK = 0, ALIVE = 1, EGGS = 2, LARVAE = 3, PUPAE = 4, STORED = 5;
const NAMES = ["Colony A", "Colony B"];
// What can change the picture or what is read from it, while nothing else is drawing
const REDRAW_ON = [
  "pointerdown", "pointerup", "pointercancel", "pointermove", "wheel", "keydown", "keyup", "click", "input", "change",
  "resize",
];

export function isDead(stats) {
  return [ALIVE, EGGS, LARVAE, PUPAE].every((at) => Math.round(stats[at]) === 0);
}

/** What the page says. `deaths` has one entry per colony: null, or { tick, noFood }. */
export function colonyEndText(deaths, formatTime) {
  const gone = deaths.flatMap((death, colony) => (death ? [{ ...death, colony }] : []));
  if (!gone.length) return "";
  const when = ({ tick }) => `by ${formatTime(tick)}`;
  const over = gone.length === deaths.length;
  if (over && gone.length > 1) {
    const each = gone.map((d) => {
      const food = d.noFood ? ", food store empty" : "";
      return `${NAMES[d.colony]}: no ants, eggs or young left ${when(d)}${food}.`;
    });
    return `Both colonies have died out. ${each.join(" ")} The simulation has stopped.`;
  }
  const [death] = gone;
  const who = deaths.length > 1 ? NAMES[death.colony] : "The colony";
  const food = death.noFood ? " Its food store was empty." : "";
  const next = over ? "The simulation has stopped." : `${NAMES[1 - death.colony]} goes on.`;
  return `${who} has died out. No ants, eggs or young were left ${when(death)}.${food} ${next}`;
}

/** The same with New nests on, when none of the nests is left. They ended at different times: the last one counts. */
export function nestsEndText(deaths, formatTime) {
  const end = formatTime(Math.max(...deaths.map((death) => death.tick)));
  return `Every nest has died out. No ants, eggs or young were left by ${end}. The simulation has stopped.`;
}

/**
 * box, text, button: the notice. status: a live region that is always in the page. field: the canvas.
 * loop: one frame of the page. It asks for the next one with next().
 * check(world, colonies, live, tick) reads the colonies and returns whether everything has stopped. `live` is false
 * for a match or a replay, which run to their own end. `tick` is the world's tick: an empty place writes no stats.
 */
export function createColonyEnd({
  box, text, button, status, field, events, loop, formatTime, statsLength,
  onStop, onResume, onRestart, request = (frame) => requestAnimationFrame(frame),
}) {
  const worlds = new WeakMap(); // what is known of each world, so that it is said once
  const stats = new Float32Array(statsLength);
  let stopped = false;
  let asked = false; // a frame is on its way

  function frame() {
    if (asked) return;
    asked = true;
    request((now) => {
      asked = false;
      loop(now);
    });
  }

  for (const type of REDRAW_ON) {
    events.addEventListener(type, (ev) => {
      if (!stopped) return;
      // A pointer that only passes over the page changes nothing.
      if (type === "pointermove" && !ev.buttons && ev.target !== field) return;
      frame();
    }, { capture: true, passive: true });
  }
  field.addEventListener("pointerleave", () => { if (stopped) frame(); });
  button.addEventListener("click", () => onRestart());

  function check(world, colonies, live = true, worldTick = undefined) {
    let known = worlds.get(world);
    if (!known) worlds.set(world, (known = { born: [], deaths: [], said: "" }));
    const deaths = [];
    let nestsGone = false; // no nest is left in a world with New nests on
    for (let colony = 0; live && colony < colonies; colony++) {
      if (world.readStats(colony, stats) === 0) {
        // An empty place writes nothing (key 45). Another nest lives: the world goes on. None is left: it is over.
        if (readColonies(world)) {
          deaths.push(known.deaths[colony] ?? null);
          continue;
        }
        nestsGone = true;
        stats.fill(0);
        stats[TICK] = worldTick ?? 0;
      }
      const tick = Math.round(stats[TICK]);
      if (!isDead(stats)) {
        known.born[colony] = true;
        known.deaths[colony] = null;
      } else if (known.born[colony] || tick > 0) {
        // At tick 0 a colony that never had ants has not started yet.
        known.deaths[colony] ??= { tick, noFood: stats[STORED] <= 0 };
      }
      deaths.push(known.deaths[colony] ?? null);
    }

    const over = deaths.length > 0 && deaths.every(Boolean);
    const message = (nestsGone && over ? nestsEndText : colonyEndText)(deaths, formatTime);
    if (text.textContent !== message) text.textContent = message;
    box.hidden = !message;
    button.hidden = !over;
    if (!message) status.textContent = "";
    else if (known.said !== message) status.textContent = known.said = message;

    if (over !== stopped) {
      stopped = over;
      if (over) onStop();
      else {
        onResume();
        frame();
      }
    }
    return stopped;
  }

  return {
    check,
    start: frame,
    /** Asks for the frame after this one. None once everything has died. */
    next() {
      if (!stopped) frame();
    },
    redraw() {
      if (stopped) frame();
    },
    get stopped() {
      return stopped;
    },
  };
}
