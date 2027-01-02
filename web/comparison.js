// "Break the colony": when the food is noted, when the world is copied and the cut made, when the copy
// steps, and when it is freed. No DOM here, so the page and the tests use the same steps.

import { isDead } from "./colony-end.js";
import { COLONY_SLOTS, NEST_RECORD_LEN } from "./engine.js";
import { COMPARE_SECONDS, createFoodMeter, ENOUGH_FOOD, ENOUGH_OUTSIDE, planCut, SECOND } from "./recovery.js";

export const IDLE = 
  "Takes away about half of the ants that are outside the nest, then compares the food your ants bring home with an untouched copy, for 3 minutes.";
export const CHANGED = "You changed the colony, so the comparison stopped.";
export const MATCH = "A match was opened, so the comparison stopped.";
export const TOO_FEW = `Fewer than ${ENOUGH_OUTSIDE} ants are outside, too few for a fair test. Nothing was removed.`;
export const NO_FAIR_CUT =
  "The ants outside stand too close to each other, or to ants in the nest, to take away about half of them. Nothing was removed.";
export const FAILED = "Something went wrong while taking the ants away, so there is no comparison.";
export const REFUSED = "The simulation did not allow the removal, so there is no comparison.";
export const NO_COPY = "The world could not be copied, so nothing was removed.";
export const DIED_BEFORE = "Your ants died out first. Nothing was removed.";
const COPY_GONE = "The untouched copy died out before the end, so these totals do not compare two living colonies.";
const COPY_PARTLY = "A colony of the untouched copy died out before the end, so these totals do not compare like with like.";
const DRIFT = "Two copies drift apart after any change, even one ant, so one run proves little. Press New seed for another world and try again.";
const RESTING = 2;

/** What the two food totals of the 3 minutes say: the visitor's ants' and the untouched copy's.
 * "Your ants" is right for one colony on the field and for two. */
export function verdict(mine, left) {
  if (!mine && !left) return "Neither brought home any food, so this run says nothing about the cost.";
  if (!left) return "The untouched copy brought home no food, so there is no share to work out.";
  if (mine > left) return "Your ants brought home more than the untouched copy.";
  if (mine === left) return "Your ants brought home exactly as much as the untouched copy.";
  // What was measured, and no cause: two copies drift apart whatever was removed
  const less = (100 * (left - mine)) / left;
  const shown = less < 1 ? "less than 1%" : `${Math.min(99, Math.round(less))}%`;
  return mine ? `Your ants brought home ${shown} less food than the untouched copy.` : "Your ants brought home no food, and the untouched copy did.";
}

/**
 * `apply(command, tick)` puts one command into the living world at `tick` and returns whether the engine
 * took it. The tick comes from here: a cut can happen inside step(), before the caller has the new one.
 * `say(text)` gets every change of the one line that says how it goes.
 */
export function createComparison({ apply, say = () => {} }) {
  const meters = new WeakMap(); // by world, so that a match on the field does not lose the colony's history
  const ants = new Float32Array(20000 * 8);
  const stats = new Float32Array(20);
  let world = null;
  let colonies = 2;
  let tick = 0;
  let twin = null; // the same colony, left alone
  let asked = false; // the cut waits for the next whole second
  let cutting = false; // the cut's own commands, which do not end the comparison
  let removed = "";
  let atCut = 0; // food brought home when the copy was taken, the same for both

  const meter = () => meters.get(world) ?? meters.set(world, createFoodMeter()).get(world);
  const nestsBuf = new Float32Array(COLONY_SLOTS * NEST_RECORD_LEN);
  const tallies = new WeakMap(); // by world: what each nest had brought home at the last look
  // The places to read: every living nest by its number (key 45), else the start colonies
  const places = (of) => {
    const count = of.readNests?.(nestsBuf) ?? 0;
    if (!count) return Array.from({ length: colonies }, (_, slot) => ({ slot, key: `place ${slot}` }));
    return Array.from({ length: count }, (_, i) => {
      const at = i * NEST_RECORD_LEN;
      return { slot: nestsBuf[at], key: nestsBuf[at + 1], nests: true };
    });
  };
  // One entry per living nest. An ended nest's place is empty and writes nothing.
  const look = (of) => places(of).flatMap(({ slot, key, nests }) => {
    if (of.readStats(slot, stats) === 0) return [];
    return [{ key, nests, delivered: stats[10], dead: isDead(stats) }];
  });
  // Food brought home by every nest there has been, counted by nest number: only increases are added, so the
  // food of a nest that ended stays in, and a place that a new nest took does not make it fall.
  const delivered = (of) => {
    const tally = tallies.get(of) ?? tallies.set(of, { last: new Map(), sum: 0, nests: false }).get(of);
    for (const { key, nests, delivered: food } of look(of)) {
      tally.sum += Math.max(0, food - (tally.last.get(key) ?? 0));
      tally.last.set(key, food);
      tally.nests ||= Boolean(nests);
    }
    return tally.sum;
  };
  // How many of the nests have no ant and no brood left
  const dead = (of) => look(of).filter((nest) => nest.dead).length;
  // Whether every nest is gone or has no ant and no brood left
  const allDead = (of) => look(of).every((nest) => nest.dead);
  const outside = () => {
    const count = world.readAnts(ants);
    let n = 0;
    for (let o = 0; o < count * 8; o += 8) if (ants[o + 3] !== RESTING) n++;
    return n;
  };

  function free() {
    const copy = twin;
    twin = null;
    copy?.free();
  }

  /** End what is under way and free the copy. `why` is said only if there was something to end. */
  function stop(why) {
    const was = asked || twin !== null;
    asked = false;
    if (world) meters.get(world)?.drop();
    free();
    if (why && was) say(why);
  }

  /**
   * If the living colony has died out, a comparison under way or waiting ends here, with what there is up to
   * this tick. Returns whether it did. `changed` is for a death that the visitor's own change made.
   */
  function died(changed = false) {
    if (!(asked || twin) || !allDead(world)) return false;
    if (!twin) {
      stop(DIED_BEFORE);
      return true;
    }
    const mine = delivered(world) - atCut;
    const left = delivered(twin) - atCut;
    const too = allDead(twin) ? " The untouched copy died out too." : "";
    const how = changed ? "You then changed the colony, and your ants died out" : "Your ants died out";
    stop();
    say(`${removed} ${how}, so the comparison ended early. After the removal they brought home ${mine} food and the untouched copy ${left}.${too}`);
    return true;
  }

  // False, with the reason said, when too little food comes in to measure
  function enoughFood() {
    const food = meter().before();
    if (food === null) say("It needs 30 seconds of food coming in first. Nothing was removed.");
    else if (food < ENOUGH_FOOD) {
      say(`Too little food is coming in to measure: ${food} in the last 30 seconds, and it needs ${ENOUGH_FOOD}. Nothing was removed.`);
    } else return true;
    return false;
  }

  // The copy is taken at the tick of the cut, before it
  function cut() {
    asked = false;
    if (!enoughFood()) return;
    const plan = planCut(ants, world.readAnts(ants));
    if (plan.refused) return say(plan.refused === "few" ? TOO_FEW : NO_FAIR_CUT);
    try {
      twin = world.copy();
    } catch {
      return say(NO_COPY);
    }
    let done = false;
    try {
      const before = outside();
      atCut = delivered(world);
      const taken0 = tallies.get(world);
      tallies.set(twin, { ...taken0, last: new Map(taken0.last) }); // the copy goes on from the same count
      let taken = true;
      cutting = true;
      for (const command of plan.commands) taken = apply(command, tick) && taken;
      cutting = false;
      const gone = before - outside();
      removed = `${gone} of ${before} ants outside removed.`;
      if (!taken || !gone) {
        free();
        say(gone ? `${removed} ${REFUSED}` : `${REFUSED} Nothing was removed.`);
      } else {
        meter().cutNow();
        say(`${removed} Comparing for ${COMPARE_SECONDS / 60} minutes with a copy left alone…`);
      }
      done = true;
    } finally {
      cutting = false;
      if (!done) {
        meter().drop();
        free();
        say(FAILED);
      }
    }
  }

  // At every whole second: note the food, make a cut that waits, and end a comparison that has its answer
  function note() {
    if (tick % SECOND !== 0) return;
    const mine = delivered(world);
    meter().sample(tick, mine, twin ? delivered(twin) : mine);
    if (asked) return cut();
    const answer = twin && meter().result();
    if (!answer) return;
    const gone = dead(twin);
    const every = allDead(twin);
    free();
    const who = tallies.get(world)?.nests ? " (all nests)" : colonies > 1 ? " (both colonies)" : "";
    const totals = `In ${COMPARE_SECONDS / 60} minutes your ants${who} brought home ${answer.mine} food, ` +
      `the untouched copy ${answer.left}.`;
    // A copy with a dead colony is no measure, so neither is called better
    const said = gone || every ? (every ? COPY_GONE : COPY_PARTLY) : verdict(answer.mine, answer.left);
    say(`${removed} ${totals} ${said} ${DRIFT}`);
  }

  return {
    /** The living colony is now `next`, at tick `at`. Another world ends a comparison and frees its copy. */
    watch(next, colonyCount, at = 0) {
      if (next !== world) stop();
      world = next;
      colonies = colonyCount;
      tick = at;
      say(IDLE);
      note();
    },
    /** Step the living world, and the copy with it. Returns the tick. A fault in either frees the copy. */
    step(ticks) {
      let done = false;
      try {
        tick = Number(world.step(ticks));
        twin?.step(ticks);
        note();
        done = true;
        return tick;
      } finally {
        if (!done) {
          cutting = false;
          stop();
        }
      }
    },
    /**
     * How many ticks may run at once: up to the next whole second, and only one while there are two worlds,
     * so that the page looks at its clock after every tick of the pair.
     */
    room: () => (twin ? 1 : SECOND - (tick % SECOND)),
    /** The press. Returns whether a cut was made or is about to be. A second press does nothing. */
    ask() {
      if (asked || twin || !enoughFood()) return false;
      if (!world.copy) {
        say("The real simulation did not load, so nothing was removed. Reload the page to try again.");
        return false;
      }
      asked = true;
      say("About half of the ants outside go at the next whole second.");
      if (tick % SECOND === 0) cut();
      return asked || twin !== null;
    },
    /** The visitor changed the colony: the copy would no longer be the same one left alone. */
    changed() {
      if (!cutting && !died(true)) stop(CHANGED);
    },
    died: () => died(),
    stop,
    /** For the page to draw: whether a press must wait, and the two lines of food around the cut. */
    view: () => ({ busy: asked || twin !== null, series: meters.get(world)?.series() ?? [] }),
  };
}
