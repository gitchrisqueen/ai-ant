// Deterministic fake engine for arena tests, matching the loadEngine() contract
// defined in docs/contract.md ("One JavaScript loader"):
//   export async function loadEngine(bytes)
//   engine.create({ seed, width, height, maxAnts, colonies, brain0, brain1 }) -> world | null
//   world: step(n), readAnts(f32), readThings(f32), readField(colony, channel, u8),
//          readStats(colony, f32), readGenes(id, f32), input(kind, x, y, value),
//          set(colony, key, value), setFounder(colony, f32), hash(), free()

import { sha256Hex } from "../index.js";

const GENE_COUNT = 72;
const STATS_COUNT = 20;
const TICKS_PER_SEC = 30;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function seedMix(seed) {
  let z = ((seed >>> 0) + 0x9e3779b9) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  return (z ^ (z >>> 16)) >>> 0 || 0x6d2b79f5;
}

function nextRand(state) {
  let r = state >>> 0;
  if (r === 0) r = 0x6d2b79f5;
  r = (r ^ (r << 13)) >>> 0;
  r = (r ^ (r >>> 17)) >>> 0;
  r = (r ^ (r << 5)) >>> 0;
  return r >>> 0;
}

function randFloat(state) {
  return (state >>> 0) / 4294967296;
}

function defaultGenes(brain) {
  const g = new Float32Array(GENE_COUNT);
  // Neutral defaults for trait genes 0..7
  g[0] = 0.5; // speed
  g[1] = 0.5; // sensing distance
  g[2] = 0.5; // sensing angle
  g[3] = 0.5; // turn rate
  g[4] = 0.35; // wander
  g[5] = 0.5; // scent strength
  g[6] = 0.5; // pull toward scent
  g[7] = 0.5; // scent output
  if (brain === 1) {
    // Simple hand-tuned default network weights roughly mimicking basic foraging.
    // Hidden 0 responds to food scent ahead (obs[1]) and visible food (obs[6]).
    g[8 + 0 * 10 + 1] = 1.2;
    g[8 + 0 * 10 + 6] = 1.5;
    g[48 + 0] = 0.2;
    // Hidden 1 responds to scent left vs right (obs[0] vs obs[2]).
    g[8 + 1 * 10 + 0] = -1.4;
    g[8 + 1 * 10 + 2] = 1.4;
    // Hidden 2 responds to energy (obs[8]) and carrying (obs[7]).
    g[8 + 2 * 10 + 7] = 0.8;
    g[8 + 2 * 10 + 8] = 0.9;
    // Output 0 (turn): from hidden 1
    g[52 + 0 * 4 + 1] = 1.2;
    // Output 1 (speed): from hidden 0 and 2
    g[52 + 1 * 4 + 0] = 0.8;
    g[52 + 1 * 4 + 2] = 0.6;
    g[64 + 1] = 0.2;
    // Output 2 (scent): from hidden 0 and 2
    g[52 + 2 * 4 + 0] = 0.7;
    g[52 + 2 * 4 + 2] = 0.5;
  }
  return g;
}

// Evaluates the contract's 10-4-3 tanh neural network on a canonical probe set
// to produce deterministic [turnQuality, speedAct, scentAct].
function evalNetworkScore(genes) {
  const probes = [
    // Searching, scent right, food ahead-right
    [0.1, 0.4, 0.8, -0.3, 0.5, 0.4, 0.7, 0.0, 0.8, 0.2],
    // Carrying, scent left, nest ahead-left
    [0.7, 0.5, 0.1, -0.5, 0.8, 0.0, 0.0, 1.0, 0.6, 0.3],
    // Exploring, low scent, moderate energy
    [0.2, 0.2, 0.2, 0.1, -0.4, 0.0, 0.0, 0.0, 0.5, 0.1],
  ];
  const expectedTurns = [0.6, -0.6, 0.0];
  let turnAcc = 0;
  let speedAcc = 0;
  let scentAcc = 0;

  for (let p = 0; p < probes.length; p++) {
    const obs = probes[p];
    const hidden = new Float64Array(4);
    for (let h = 0; h < 4; h++) {
      let sum = genes[48 + h];
      for (let i = 0; i < 10; i++) {
        sum += genes[8 + h * 10 + i] * obs[i];
      }
      hidden[h] = Math.tanh(sum);
    }
    const out = new Float64Array(3);
    for (let o = 0; o < 3; o++) {
      let sum = genes[64 + o];
      for (let h = 0; h < 4; h++) {
        sum += genes[52 + o * 4 + h] * hidden[h];
      }
      const t = Math.tanh(sum);
      out[o] = o === 0 ? t : (t + 1) * 0.5;
    }
    turnAcc += Math.max(0, 1 - Math.abs(out[0] - expectedTurns[p]));
    speedAcc += out[1];
    scentAcc += out[2];
  }
  return {
    turnQuality: turnAcc / probes.length,
    speedAct: speedAcc / probes.length,
    scentAct: scentAcc / probes.length,
  };
}

function fnvMix64(hash, value) {
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  return (((hash ^ BigInt.asUintN(64, BigInt(value))) * prime) & mask);
}

function fnvMixFloat(hash, num) {
  const f = Math.fround(num);
  const buf = new ArrayBuffer(4);
  new Float32Array(buf)[0] = f;
  const u = new Uint32Array(buf)[0];
  return fnvMix64(hash, u);
}

export async function loadEngine(_bytes, fakeOptions = {}) {
  const sideBias = Number(fakeOptions.sideBias ?? 0);
  const sha256 = sha256Hex(`ai-ant-fake-engine:v1:sideBias=${sideBias}`);

  return {
    sha256,
    create(opts = {}) {
      const {
        seed = 1,
        width = 1024,
        height = 640,
        maxAnts = 1000,
        colonies = 2,
        brain0 = 0,
        brain1 = 0,
      } = opts;

      if (
        !Number.isInteger(width) || width < 4 || width % 4 !== 0 ||
        !Number.isInteger(height) || height < 4 || height % 4 !== 0 ||
        !Number.isInteger(maxAnts) || maxAnts < 1 || maxAnts > 20000 ||
        (colonies !== 1 && colonies !== 2) ||
        (brain0 !== 0 && brain0 !== 1) ||
        (brain1 !== 0 && brain1 !== 1)
      ) {
        return null;
      }

      let freed = false;
      let tick = 0;
      let rng = seedMix(seed);

      // World settings (keys 1..4, 9)
      const worldCfg = {
        1: 0.1, // scent fading
        2: 0.5, // new food appearing
        3: 0.1, // mutation rate
        4: 0.7, // temperature
        9: 0,   // who breeds (0 best carriers, 1 random, 2 one queen)
      };

      // Per-seed random shared food pool and small spatial asymmetry (mirrors real 2D maps).
      rng = nextRand(rng);
      const mapFoodBias = (randFloat(rng) - 0.5) * 0.18; // [-0.09, +0.09] favor left or right on this seed
      rng = nextRand(rng);
      let sharedFood = 400 + Math.floor(randFloat(rng) * 200);

      function makeColony(idx, brain) {
        return {
          idx,
          brain,
          genes: defaultGenes(brain),
          settings: {
            5: 0.7, // share outside nest
            6: 1.0, // scent strength
            7: 0.5, // share of food fed to brood
            8: 100, // starting adults
          },
          adults: 100,
          eggs: 0,
          larvae: 0,
          pupae: 0,
          eggFrac: 0,
          larvaFood: 0,
          pupaFrac: 0,
          adultAgeSum: 0,
          foodStored: 200,
          totalBirths: 0,
          totalDeaths: 0,
          totalFoodDelivered: 0,
          meanGen: 0,
          highestGen: 0,
          carrying: 0,
          scentLevel: 0.1,
        };
      }

      const cols = [];
      for (let c = 0; c < colonies; c++) {
        cols.push(makeColony(c, c === 0 ? brain0 : brain1));
      }

      function colonyForagingRate(c) {
        const g = c.genes;
        const speed = g[0];
        const senseDist = g[1];
        const senseAngle = g[2];
        const turnRate = g[3];
        const wander = g[4];
        const scentGene = g[5];
        const pull = g[6];
        const trailAmt = g[7];

        const foragerShare = c.settings[5];
        const scentSetting = c.settings[6];
        const tempFactor = 0.25 + 0.75 * worldCfg[4];

        let brainFactor;
        let effectiveSpeed;
        let scentOutput;

        if (c.brain === 0) {
          // Rules: balanced sensing, trail following, and moderate wander perform well.
          const wanderOpt = 1 - Math.abs(wander - 0.28);
          const angleOpt = 1 - Math.abs(senseAngle - 0.55) * 0.5;
          brainFactor =
            0.35 +
            0.25 * senseDist +
            0.20 * pull +
            0.15 * wanderOpt +
            0.10 * turnRate +
            0.10 * angleOpt;
          effectiveSpeed = speed;
          scentOutput = trailAmt;
        } else {
          const net = evalNetworkScore(g);
          brainFactor = 0.30 + 0.55 * net.turnQuality + 0.20 * senseDist;
          effectiveSpeed = speed * (0.3 + 0.7 * net.speedAct);
          scentOutput = net.scentAct;
        }

        // Scent laid per contract: output2 * gene5 * key6
        const scentAdded = scentOutput * scentGene * scentSetting * foragerShare;
        const fadeKeep = 1 - 0.02 * worldCfg[1];
        c.scentLevel = clamp(c.scentLevel * fadeKeep + scentAdded * 0.015, 0, 2);

        const trailBonus = 1 + 0.35 * Math.tanh(c.scentLevel) * (0.4 + 0.6 * pull);
        const speedFactor = effectiveSpeed * (1.15 - 0.35 * effectiveSpeed); // diminishing returns at extreme speed

        const sideFactor =
          c.idx === 0
            ? 1 + mapFoodBias + sideBias
            : 1 - mapFoodBias - sideBias;

        return Math.max(0, foragerShare * speedFactor * brainFactor * trailBonus * tempFactor * sideFactor);
      }

      function stepOne() {
        tick += 1;
        rng = nextRand(rng);
        const tickNoise = (randFloat(rng) - 0.5) * 0.02;

        // World food regeneration (key 2).
        sharedFood = Math.min(2500, sharedFood + worldCfg[2] * 0.45);

        // Compute foraging demand for both colonies simultaneously (symmetric order).
        const rates = cols.map((c) => (c.adults > 0 ? c.adults * colonyForagingRate(c) : 0));
        const totalRate = rates.reduce((a, b) => a + b, 0);
        const foodBeforeTick = sharedFood;
        let totalConsumed = 0;

        for (let i = 0; i < cols.length; i++) {
          const c = cols[i];
          if (c.adults + c.eggs + c.larvae + c.pupae <= 0) continue;

          // 1. Foraging & delivery
          const desired = rates[i] * (0.0022 * (1 + tickNoise));
          const availableShare = totalRate > 0 ? foodBeforeTick * (rates[i] / totalRate) : 0;
          const delivered = Math.min(desired, availableShare);
          totalConsumed += delivered;
          c.foodStored += delivered;
          c.totalFoodDelivered += delivered;
          c.carrying = c.adults > 0 ? Math.min(c.adults, Math.round(delivered * 25)) : 0;

          // 2. Adult energy upkeep (refill 0.25 food every 60s = 1800 ticks, scaled by activity & speed)
          const activityCost = 0.35 + 0.65 * c.settings[5] * (0.4 + 0.8 * c.genes[0]);
          const upkeepPerTick = (c.adults * 0.25 * activityCost) / (60 * TICKS_PER_SEC);
          if (c.foodStored >= upkeepPerTick) {
            c.foodStored -= upkeepPerTick;
          } else {
            // Starvation kills adults when food store runs dry.
            const deficit = upkeepPerTick - c.foodStored;
            c.foodStored = 0;
            const starved = Math.min(c.adults, Math.max(1, Math.ceil(deficit * 4)));
            c.adults -= starved;
            c.totalDeaths += starved;
          }

          // 3. Natural ageing (this stand-in's own rate, faster after 144 s; the engine's adults live 90 to 150 s)
          const ageDeathRate = tick > 144 * TICKS_PER_SEC ? 1 / (50 * TICKS_PER_SEC) : 1 / (360 * TICKS_PER_SEC);
          c.adultAgeSum += c.adults * ageDeathRate;
          if (c.adultAgeSum >= 1 && c.adults > 0) {
            const died = Math.min(c.adults, Math.floor(c.adultAgeSum));
            c.adultAgeSum -= died;
            c.adults -= died;
            c.totalDeaths += died;
          }

          // 4. Queen lays 1 egg/sec while store >= 10, room, and adult alive.
          const totalPop = cols.reduce((acc, col) => acc + col.adults + col.eggs + col.larvae + col.pupae, 0);
          if (c.adults > 0 && c.foodStored >= 10 && totalPop < maxAnts) {
            c.eggFrac += (1 / TICKS_PER_SEC) * (0.4 + 0.6 * worldCfg[4]);
            if (c.eggFrac >= 1) {
              const laid = Math.floor(c.eggFrac);
              c.eggFrac -= laid;
              c.eggs += laid;
            }
          }

          // 5. Egg -> larva (10s), larva -> pupa (15s, needs 1 food from key 7 share), pupa -> adult (10s)
          const broodSpeed = 0.3 + 0.7 * worldCfg[4];
          if (c.eggs > 0 && tick % (10 * TICKS_PER_SEC) === 0) {
            const hatch = Math.max(1, Math.floor(c.eggs * 0.5 * broodSpeed));
            c.eggs -= hatch;
            c.larvae += hatch;
          }
          if (c.larvae > 0) {
            const feedBudget = c.foodStored * c.settings[7] * 0.01;
            const fed = Math.min(c.larvae / (15 * TICKS_PER_SEC), feedBudget);
            c.foodStored -= fed;
            c.larvaFood += fed;
            if (c.larvaFood >= 1 && c.larvae > 0) {
              const pupated = Math.min(c.larvae, Math.floor(c.larvaFood));
              c.larvaFood -= pupated;
              c.larvae -= pupated;
              c.pupae += pupated;
            }
          }
          if (c.pupae > 0) {
            c.pupaFrac += (c.pupae / (10 * TICKS_PER_SEC)) * broodSpeed;
            if (c.pupaFrac >= 1) {
              const emerged = Math.min(c.pupae, Math.floor(c.pupaFrac));
              c.pupaFrac -= emerged;
              c.pupae -= emerged;
              c.adults += emerged;
              c.totalBirths += emerged;
            }
          }
        }
        sharedFood = Math.max(0, sharedFood - totalConsumed);
      }

      return {
        step(n) {
          if (freed) return 0;
          const count = Math.max(0, n >>> 0);
          for (let i = 0; i < count; i++) stepOne();
          return tick;
        },

        readAnts(f32) {
          if (freed || !(f32 instanceof Float32Array)) return 0;
          return 0;
        },

        readThings(f32) {
          if (freed || !(f32 instanceof Float32Array)) return 0;
          return 0;
        },

        readField(colony, channel, u8) {
          if (freed || colony >= cols.length || (channel !== 0 && channel !== 1)) return 0;
          const cells = (width / 4) * (height / 4);
          if (!(u8 instanceof Uint8Array) || u8.length < cells) return 0;
          u8.fill(0, 0, cells);
          return cells;
        },

        readStats(colony, f32) {
          if (freed || colony < 0 || colony >= cols.length) return 0;
          if (!(f32 instanceof Float32Array) || f32.length < STATS_COUNT) return 0;
          const c = cols[colony];
          f32[0] = tick;
          f32[1] = c.adults;
          f32[2] = c.eggs;
          f32[3] = c.larvae;
          f32[4] = c.pupae;
          f32[5] = c.foodStored;
          f32[6] = c.totalBirths;
          f32[7] = c.totalDeaths;
          f32[8] = c.meanGen;
          f32[9] = c.highestGen;
          f32[10] = c.totalFoodDelivered;
          for (let i = 0; i < 8; i++) f32[11 + i] = c.genes[i];
          f32[19] = c.carrying;
          return 1;
        },

        readGenes(_id, f32) {
          if (freed || !(f32 instanceof Float32Array) || f32.length < GENE_COUNT) return 0;
          return 0;
        },

        input(_kind, _x, _y, _value) {
          return !freed;
        },

        set(colony, key, value) {
          if (freed || !Number.isFinite(value)) return false;
          if (key === 1 || key === 2 || key === 3 || key === 4) {
            worldCfg[key] = clamp(value, 0, 1);
            return true;
          }
          // Two harvests and war, as the engine takes them. Nothing here acts on them.
          if (key === 38 || key === 40) {
            if (!Number.isInteger(value) || value < 0 || value > (key === 38 ? 3 : 1)) return false;
            worldCfg[key] = value;
            return true;
          }
          if (key === 9) {
            if (value !== 0 && value !== 1 && value !== 2) return false;
            // Queens come or go only before the first step, as in the engine.
            if (tick > 0 && (value === 2) !== (worldCfg[9] === 2)) return false;
            worldCfg[9] = value;
            return true;
          }
          if (colony < 0 || colony >= cols.length) return false;
          const c = cols[colony];
          if (key === 5 || key === 7) {
            c.settings[key] = clamp(value, 0, 1);
            return true;
          }
          if (key === 6) {
            c.settings[key] = clamp(value, 0, 2);
            return true;
          }
          if (key === 8) {
            if (tick > 0) return false;
            const n = Math.round(clamp(value, 1, 10000));
            c.settings[8] = n;
            c.adults = n;
            return true;
          }
          return false;
        },

        setFounder(colony, f32) {
          if (freed || tick > 0 || colony < 0 || colony >= cols.length) return false;
          if (!(f32 instanceof Float32Array) || f32.length !== GENE_COUNT) return false;
          for (let i = 0; i < GENE_COUNT; i++) {
            if (!Number.isFinite(f32[i])) return false;
          }
          const target = cols[colony].genes;
          for (let i = 0; i <= 7; i++) target[i] = clamp(f32[i], 0, 1);
          for (let i = 8; i <= 66; i++) target[i] = clamp(f32[i], -4, 4);
          for (let i = 67; i < GENE_COUNT; i++) target[i] = 0;
          return true;
        },

        hash() {
          if (freed) return 0n;
          let h = 0xcbf29ce484222325n;
          h = fnvMix64(h, tick);
          h = fnvMix64(h, rng);
          h = fnvMixFloat(h, sharedFood);
          for (const k of [1, 2, 3, 4, 9]) h = fnvMixFloat(h, worldCfg[k]);
          for (const c of cols) {
            h = fnvMix64(h, c.brain);
            h = fnvMix64(h, c.adults);
            h = fnvMix64(h, c.eggs);
            h = fnvMix64(h, c.larvae);
            h = fnvMix64(h, c.pupae);
            h = fnvMixFloat(h, c.foodStored);
            h = fnvMixFloat(h, c.totalFoodDelivered);
            h = fnvMix64(h, c.totalBirths);
            h = fnvMix64(h, c.totalDeaths);
            for (const k of [5, 6, 7, 8]) h = fnvMixFloat(h, c.settings[k]);
            for (let i = 0; i < GENE_COUNT; i++) h = fnvMixFloat(h, c.genes[i]);
          }
          return h;
        },

        free() {
          freed = true;
          return true;
        },
      };
    },
  };
}
