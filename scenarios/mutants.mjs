// Engines with one behaviour taken away. selftest.mjs checks that each rule
// fails on them. Nothing here is used by a normal run.

import { INPUT, SETTING, STAT, THING_KIND, THING_STRIDE, ANT_STRIDE } from "./host.mjs";
import { DROPPED_FOOD } from "./lib.mjs";

/** Wraps every new world; `hooks(world)` returns the methods to replace. */
function mutant(hooks) {
  return (engine) => ({
    ...engine,
    create(opts) {
      const w = engine.create(opts);
      if (!w) return w;
      const base = {
        width: w.width,
        height: w.height,
        colonies: w.colonies,
      };
      for (const name of [
        "step", "readAnts", "readThings", "readField", "readStats", "readGenes",
        "readQueen",
        "input", "set", "setFounder", "hash", "free",
      ]) {
        base[name] = (...args) => w[name](...args);
      }
      return { ...base, ...hooks(w) };
    },
  });
}

export const MUTANTS = {
  // The hash depends on how the steps were split.
  splitStepHash: mutant((w) => {
    let calls = 0;
    return {
      step: (n) => (calls++, w.step(n)),
      hash: () => w.hash() + BigInt(calls),
    };
  }),

  // Ants never follow scent, but the field still looks written.
  noScent: mutant((w) => {
    let asked = 0;
    return {
      set: (c, key, v) => {
        if (key !== SETTING.SCENT_STRENGTH) return w.set(c, key, v);
        asked = v;
        return w.set(c, key, 0);
      },
      readField: (c, ch, out) => {
        const n = w.readField(c, ch, out);
        if (asked > 0) out[0] = 1;
        return n;
      },
    };
  }),

  // Walls are reported but not solid: ants walk straight through.
  ghostWalls: mutant((w) => {
    const ghosts = [];
    return {
      input: (kind, x, y, v) =>
        kind === INPUT.ADD_WALL ? (ghosts.push([x, y, v]), true) : w.input(kind, x, y, v),
      readThings: (out) => {
        let n = w.readThings(out);
        for (const [x, y, r] of ghosts) {
          if ((n + 1) * THING_STRIDE > out.length) break;
          out.set([THING_KIND.WALL, x, y, r, -1], n * THING_STRIDE);
          n++;
        }
        return n;
      },
    };
  }),

  // The second food heap is nearly empty, so trips do not move to it.
  noFoodAtB: mutant((w) => {
    let foods = 0;
    let fake = null;
    return {
      input: (kind, x, y, v) => {
        if (kind !== INPUT.ADD_FOOD || ++foods !== 2) return w.input(kind, x, y, v);
        fake = { x, y, v };
        return w.input(kind, x, y, 30);
      },
      readThings: (out) => {
        const n = w.readThings(out);
        for (let i = 0; fake && i < n; i++) {
          const o = i * THING_STRIDE;
          if (out[o] === THING_KIND.FOOD && Math.hypot(out[o + 1] - fake.x, out[o + 2] - fake.y) < 3) out[o + 3] = fake.v;
        }
        return n;
      },
    };
  }),

  // Food never comes back after a cut, but a dead ant's load lies on the field.
  onlyDropsReturn: mutant((w) => {
    let back = false;
    return {
      set: (c, key, v) => {
        if (key !== SETTING.FOOD_SPAWN) return w.set(c, key, v);
        back = v > 0;
        return w.set(c, key, 0);
      },
      readThings: (out) => {
        const n = w.readThings(out);
        if (!back || (n + 1) * THING_STRIDE > out.length) return n;
        out.set([THING_KIND.FOOD, 40, 40, 1, DROPPED_FOOD], n * THING_STRIDE);
        return n + 1;
      },
    };
  }),

  // The queen never lays.
  noBrood: mutant((w) => ({
    step: (n) => (w.set(0, SETTING.BROOD_FEED, 0), w.step(n)),
  })),

  // Laying stops for good once ants have been removed.
  noBroodAfterRemoval: mutant((w) => ({
    input: (kind, x, y, v) => {
      if (kind === INPUT.REMOVE_ANTS) w.set(0, SETTING.BROOD_FEED, 0);
      return w.input(kind, x, y, v);
    },
  })),

  // The store reads 500 higher than it is once the run is under way.
  foodFromNowhere: mutant((w) => ({
    readStats: (c, out) => {
      const ok = w.readStats(c, out);
      if (out[STAT.TICK] > 0) out[STAT.FOOD_STORED] += 500;
      return ok;
    },
  })),

  // No ant ever looks hungry, so no death can be a hunger death.
  noHunger: mutant((w) => ({
    readAnts: (out) => {
      const n = w.readAnts(out);
      for (let i = 0; i < n; i++) out[i * ANT_STRIDE + 6] = 1;
      return n;
    },
  })),

  // The population never changes, whatever happens to the food.
  frozenPopulation: mutant((w) => ({
    readStats: (c, out) => {
      const ok = w.readStats(c, out);
      out[STAT.ANTS_ALIVE] = 500;
      return ok;
    },
  })),

  // Ants keep being born after the food has gone.
  birthsNeverStop: mutant((w) => ({
    readStats: (c, out) => {
      const ok = w.readStats(c, out);
      out[STAT.TOTAL_BIRTHS] += Math.floor(out[STAT.TICK] / 300);
      return ok;
    },
  })),

  // Nobody seems to die once the run is under way.
  nobodyDies: mutant((w) => ({
    readStats: (c, out) => {
      const ok = w.readStats(c, out);
      if (out[STAT.TICK] > 0) out[STAT.ANTS_ALIVE] = 3000;
      return ok;
    },
  })),

  // The nest reads as full to the ant limit, as when a colony has hit it.
  fullNest: mutant((w) => ({
    readStats: (c, out) => {
      const ok = w.readStats(c, out);
      if (out[STAT.TICK] > 0) out[STAT.EGGS] += 20000;
      return ok;
    },
  })),

  // Mutation is three times stronger than the setting says.
  wildMutation: mutant((w) => ({
    set: (c, key, v) => w.set(c, key, key === SETTING.MUTATION_RATE ? Math.min(1, v * 3) : v),
  })),

  // Mutation cannot be switched off, so late children are not pure crossover.
  stuckMutation: mutant((w) => ({
    set: (c, key, v) => (key === SETTING.MUTATION_RATE && v === 0 ? true : w.set(c, key, v)),
  })),

  // An ant alive after the start has a worker for a parent, not the queen.
  workersBreed: mutant((w) => ({
    readStats: (c, out) => {
      const ok = w.readStats(c, out);
      if (out[STAT.TICK] > 0) out[STAT.HIGHEST_GENERATION] = 1;
      return ok;
    },
  })),

  // Every young ant gets the same half of the queen's genes, never a mix.
  noCrossover: mutant((w) => ({
    readGenes: (id, out) => {
      const q = new Float32Array(216);
      w.readQueen(0, q);
      for (let k = 0; k < 72; k++) out[k] = Math.fround(q[k] + q[144 + k]) * 0.5;
      return 1;
    },
  })),

  // One gene is not a number.
  badGene: mutant((w) => ({
    readGenes: (id, out) => {
      const ok = w.readGenes(id, out);
      out[10] = NaN;
      return ok;
    },
  })),

  // The queen's first number is different once the run is under way.
  queenChanges: mutant((w) => {
    let stepped = false;
    return {
      step: (n) => ((stepped = true), w.step(n)),
      readQueen: (c, out) => {
        const ok = w.readQueen(c, out);
        if (ok && stepped) out[0] += 1 / 1024;
        return ok;
      },
    };
  }),

  // Every ant's speed gene reads higher once the run is under way.
  genesDrift: mutant((w) => {
    let stepped = false;
    return {
      step: (n) => ((stepped = true), w.step(n)),
      readGenes: (id, out) => {
        const ok = w.readGenes(id, out);
        if (ok && stepped) out[0] += 1 / 64;
        return ok;
      },
    };
  }),
};
