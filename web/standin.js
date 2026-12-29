// JavaScript stand-in exporting `loadEngine` with the exact same interface as scenarios/host.mjs
// per docs/contract.md. Deterministic xorshift32 PRNG, zero per-tick allocations.

const GENES = 72;
const ANT_STRIDE = 8;
const THING_STRIDE = 5;
const STATS_LEN = 20;
const MAX_THINGS = 256;
const FOOD_DROPPED = -2;
const DROP_CAP = 64;
const MAX_HEAP = 65536;
const CELL_SIZE = 4;
const TICKS_PER_SEC = 30;
const TWO_PI = Math.PI * 2;
const MAX_BROOD = 512;

function nextRand(r) {
  r = (r ^ (r << 13)) >>> 0;
  r = (r ^ (r >>> 17)) >>> 0;
  r = (r ^ (r << 5)) >>> 0;
  return r === 0 ? 0x9e3779b9 : r;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function foodRadius(amount) {
  return clamp(2 * Math.sqrt(Math.max(0, amount)), 4, 40);
}

function initFounderGenes(kind, out, offset, rngState) {
  let r = rngState || 1;
  const rf = () => {
    r = nextRand(r);
    return (r >>> 0) / 4294967296;
  };
  // Trait genes 0..7: speed, senseDist, senseAngle, turnRate, wander, scentLaid, scentPull, leaveTrail
  const defaults = [0.55, 0.55, 0.45, 0.55, 0.25, 0.68, 0.72, 0.14];
  for (let i = 0; i < 8; i++) {
    out[offset + i] = clamp(defaults[i] + (rf() - 0.5) * 0.12, 0.05, 0.95);
  }
  for (let i = 8; i < GENES; i++) out[offset + i] = 0;

  if (kind === 1) {
    // 10->4->3 tanh network layout per docs/contract.md:
    // hidden h reads input i via gene 8 + h*10 + i, bias 48 + h
    // output o reads hidden h via gene 52 + o*4 + h, bias 64 + o
    const W1 = offset + 8;
    const B1 = offset + 48;
    const W2 = offset + 52;
    const B2 = offset + 64;

    // h0: turn from scent (R - L, positive = turn right) + visible foodSin
    out[W1 + 0 * 10 + 0] = -2.1;
    out[W1 + 0 * 10 + 2] = 2.1;
    out[W1 + 0 * 10 + 5] = 2.8;
    out[W1 + 0 * 10 + 9] = -0.2;

    // h1 & h2: gated nest homing active only when carrying === 1 (h1 - h2 ~ 0 when searching)
    out[W1 + 1 * 10 + 3] = 1.6;
    out[W1 + 1 * 10 + 7] = 3.2;
    out[B1 + 1] = -2.8;

    out[W1 + 2 * 10 + 3] = -1.6;
    out[W1 + 2 * 10 + 7] = 3.2;
    out[B1 + 2] = -2.8;

    // h3: speed & scent drive
    out[W1 + 3 * 10 + 1] = 0.7;
    out[W1 + 3 * 10 + 6] = 0.6;
    out[W1 + 3 * 10 + 7] = 1.1;
    out[W1 + 3 * 10 + 8] = 0.5;
    out[B1 + 3] = 0.25;

    // Output 0: turn (-1..1)
    out[W2 + 0 * 4 + 0] = 1.15;
    out[W2 + 0 * 4 + 1] = 0.95;
    out[W2 + 0 * 4 + 2] = -0.95;

    // Output 1: speed (0..1 via (tanh+1)/2)
    out[W2 + 1 * 4 + 3] = 0.95;
    out[B2 + 1] = 0.45;

    // Output 2: scent laid (0..1 via (tanh+1)/2)
    out[W2 + 2 * 4 + 3] = 1.1;
    out[B2 + 2] = 0.15;

    for (let i = 8; i <= 66; i++) {
      out[offset + i] = clamp(out[offset + i] + (rf() - 0.5) * 0.14, -4, 4);
    }
  }
  return r;
}

// Reusable scratch arrays for brain evaluation (no per-tick allocation)
const obsScratch = new Float32Array(10);
const hidScratch = new Float32Array(4);
const actScratch = new Float32Array(3);

function decideRules(genes, gOff, obs, act) {
  const left = obs[0];
  const ahead = obs[1];
  const right = obs[2];
  const nestSin = obs[3];
  const foodSin = obs[5];
  const foodCos = obs[6];
  const carrying = obs[7];

  const scentPull = genes[gOff + 6];
  const leaveAmount = genes[gOff + 7];

  let turn = 0;
  if (carrying > 0.5) {
    const scentSteer = (right - left) * 2.1 * scentPull;
    turn = nestSin * 1.2 + scentSteer;
  } else if (foodSin !== 0 || foodCos !== 0) {
    turn = foodSin * 1.85;
  } else {
    const scentSum = left + ahead + right;
    if (scentSum > 0.015) {
      if (ahead >= left && ahead >= right) {
        turn = (right - left) * 1.15 * scentPull;
      } else {
        turn = (right - left) * 2.75 * scentPull;
      }
    }
  }

  act[0] = clamp(turn, -1, 1);
  act[1] = carrying > 0.5 ? 0.88 : 0.82;
  // Contract: "The rules put gene 7 into output 2 as an amount. Nobody rolls dice for it."
  act[2] = clamp(carrying > 0.5 ? 0.55 + leaveAmount * 0.45 : 0.35 + leaveAmount * 0.45, 0, 1);
}

function decideNetwork(genes, gOff, obs, act) {
  const W1 = gOff + 8;
  const B1 = gOff + 48;
  const W2 = gOff + 52;
  const B2 = gOff + 64;

  for (let h = 0; h < 4; h++) {
    const row = W1 + h * 10;
    let sum = genes[B1 + h];
    for (let i = 0; i < 10; i++) {
      sum += genes[row + i] * obs[i];
    }
    hidScratch[h] = Math.tanh(sum);
  }
  for (let o = 0; o < 3; o++) {
    const row = W2 + o * 4;
    let sum = genes[B2 + o];
    for (let h = 0; h < 4; h++) {
      sum += genes[row + h] * hidScratch[h];
    }
    const y = Math.tanh(sum);
    act[o] = o === 0 ? y : (y + 1) * 0.5;
  }
}

function createColony(id, x, y, brainKind) {
  return {
    id,
    nestX: x,
    nestY: y,
    nestRadius: 24,
    brain: brainKind | 0,
    foodStored: 200,
    totalFoodDelivered: 0,
    totalBirths: 0,
    totalDeaths: 0,
    // Per-colony settings (keys 5, 6, 7, 8)
    foragerShare: 0.85,
    scentStrength: 1.0,
    broodFeed: 0.7,
    startAdults: 100,
    hasFounder: false,
    founderGenes: new Float32Array(GENES),
    eggAccum: 0,
    // Fixed-size brood slots: stage 0=empty, 1=egg, 2=larva, 3=pupa
    broodStage: new Uint8Array(MAX_BROOD),
    broodProgress: new Float32Array(MAX_BROOD),
    broodFood: new Float32Array(MAX_BROOD),
    broodGen: new Float32Array(MAX_BROOD),
    broodGenes: new Float32Array(MAX_BROOD * GENES),
    broodCount: 0,
  };
}

function createWorldInstance(opts) {
  const seed = (opts.seed >>> 0) || 1;
  const width = opts.width | 0;
  const height = opts.height | 0;
  const maxAnts = opts.maxAnts | 0;
  const coloniesCount = opts.colonies | 0;
  const brain0 = opts.brain0 | 0;
  const brain1 = opts.brain1 | 0;

  if (width < 16 || height < 16 || (width & 3) !== 0 || (height & 3) !== 0) return null;
  if (maxAnts < 1 || maxAnts > 20000) return null;
  if (coloniesCount !== 1 && coloniesCount !== 2) return null;
  // Same rule as the engine: only kinds 0 and 1 exist.
  if (brain0 < 0 || brain0 > 1 || brain1 < 0 || brain1 > 1) return null;

  const fieldW = width >> 2;
  const fieldH = height >> 2;
  const fieldLen = fieldW * fieldH;

  const colList =
    coloniesCount === 1
      ? [createColony(0, width * 0.5, height * 0.5, brain0)]
      : [
          createColony(0, width * 0.25, height * 0.5, brain0),
          createColony(1, width * 0.75, height * 0.5, brain1),
        ];

  const world = {
    freed: false,
    initialized: false,
    seed,
    rng: seed || 1337,
    width,
    height,
    fieldW,
    fieldH,
    fieldLen,
    maxAnts,
    tick: 0,
    aliveCount: 0,
    allocCursor: 0,
    nextAntId: 1,
    colonies: colList,
    // World settings (keys 1..4, 9)
    scentFading: 0.1,
    foodSpawnRate: 0.3,
    mutationRate: 0.12,
    temperature: 0.65,
    parentMode: 0, // 0 = best carriers, 1 = random control
    // Ant arrays
    antAlive: new Uint8Array(maxAnts),
    antId: new Uint32Array(maxAnts),
    antColony: new Uint8Array(maxAnts),
    antX: new Float32Array(maxAnts),
    antY: new Float32Array(maxAnts),
    antHeading: new Float32Array(maxAnts),
    antState: new Uint8Array(maxAnts),
    antAge: new Float32Array(maxAnts),
    antMaxAge: new Float32Array(maxAnts),
    antEnergy: new Float32Array(maxAnts),
    antGen: new Float32Array(maxAnts),
    antFreshness: new Float32Array(maxAnts),
    antRecentDeliveries: new Float32Array(maxAnts),
    antGenes: new Float32Array(maxAnts * GENES),
    // Things arrays (at most 256 per contract)
    thingCount: 0,
    thingKind: new Uint8Array(MAX_THINGS),
    thingX: new Float32Array(MAX_THINGS),
    thingY: new Float32Array(MAX_THINGS),
    thingSize: new Float32Array(MAX_THINGS),
    thingColony: new Int8Array(MAX_THINGS),
    // Scent fields [colony][channel] (0=food, 1=home), float 0..255
    fields: colList.map(() => [new Float32Array(fieldLen), new Float32Array(fieldLen)]),
    // Staging scent buffer for current tick so new scent is never faded in the tick it is laid
    newFields: colList.map(() => [new Float32Array(fieldLen), new Float32Array(fieldLen)]),
    wallGrid: new Uint8Array(fieldLen),
    crowdGrid: new Uint8Array(fieldLen),
    // Reusable scratch for parent selection (no per-tick allocation)
    candSlots: new Int32Array(maxAnts),
    candScores: new Float32Array(maxAnts),
    foodTimer: 0,
  };

  function rf() {
    world.rng = nextRand(world.rng);
    return (world.rng >>> 0) / 4294967296;
  }

  function stampWallGrid(wx, wy, radius, val) {
    const rCells = Math.ceil(radius / CELL_SIZE) + 1;
    const cx = Math.floor(wx / CELL_SIZE);
    const cy = Math.floor(wy / CELL_SIZE);
    const r2 = radius * radius;
    const y0 = Math.max(0, cy - rCells);
    const y1 = Math.min(fieldH - 1, cy + rCells);
    const x0 = Math.max(0, cx - rCells);
    const x1 = Math.min(fieldW - 1, cx + rCells);
    for (let gy = y0; gy <= y1; gy++) {
      const py = (gy + 0.5) * CELL_SIZE - wy;
      const row = gy * fieldW;
      for (let gx = x0; gx <= x1; gx++) {
        const px = (gx + 0.5) * CELL_SIZE - wx;
        if (px * px + py * py <= r2) {
          world.wallGrid[row + gx] = val;
        }
      }
    }
  }

  function rebuildWallGrid() {
    world.wallGrid.fill(0);
    for (let i = 0; i < world.thingCount; i++) {
      if (world.thingKind[i] === 2) {
        stampWallGrid(world.thingX[i], world.thingY[i], world.thingSize[i], 1);
      }
    }
  }

  // Heaps that began as a dead ant's load. They read as colony -2.
  function droppedCount() {
    let n = 0;
    for (let t = 0; t < world.thingCount; t++) {
      if (world.thingColony[t] === FOOD_DROPPED) n++;
    }
    return n;
  }

  // The load of an ant that died: onto the heap there, or a new heap of 1.
  function dropLoad(x, y) {
    for (let t = 0; t < world.thingCount; t++) {
      if (world.thingKind[t] !== 1) continue;
      const dx = x - world.thingX[t];
      const dy = y - world.thingY[t];
      const r = foodRadius(world.thingSize[t]);
      if (dx * dx + dy * dy > r * r) continue;
      // Only where f32 adds exactly 1, so the food count stays exact.
      const more = Math.fround(world.thingSize[t] + 1);
      if (more <= MAX_HEAP && more - world.thingSize[t] === 1) {
        world.thingSize[t] = more;
        return;
      }
    }
    if (droppedCount() < DROP_CAP) addThing(1, x, y, 1, FOOD_DROPPED);
  }

  function addThing(kind, x, y, size, colony) {
    // A dropped load gives up its place to anything else.
    if (world.thingCount >= MAX_THINGS && colony !== FOOD_DROPPED) {
      for (let t = 0; t < world.thingCount; t++) {
        if (world.thingColony[t] !== FOOD_DROPPED) continue;
        const last = --world.thingCount;
        world.thingKind[t] = world.thingKind[last];
        world.thingX[t] = world.thingX[last];
        world.thingY[t] = world.thingY[last];
        world.thingSize[t] = world.thingSize[last];
        world.thingColony[t] = world.thingColony[last];
        break;
      }
    }
    if (world.thingCount >= MAX_THINGS) return false;
    const i = world.thingCount++;
    world.thingKind[i] = kind;
    world.thingX[i] = x;
    world.thingY[i] = y;
    world.thingSize[i] = size;
    world.thingColony[i] = colony;
    if (kind === 2) stampWallGrid(x, y, size, 1);
    return true;
  }

  function spawnAdult(cIdx, gen, srcGenes, srcOffset) {
    if (world.aliveCount >= world.maxAnts) return -1;
    if (world.nextAntId >= 0x1000000) return -1; // IDs stay below 2^24
    let slot = -1;
    for (let n = 0; n < world.maxAnts; n++) {
      const idx = (world.allocCursor + n) % world.maxAnts;
      if (world.antAlive[idx] === 0) {
        slot = idx;
        world.allocCursor = (idx + 1) % world.maxAnts;
        break;
      }
    }
    if (slot < 0) return -1;

    const col = world.colonies[cIdx];
    const angle = rf() * TWO_PI;
    const dist = rf() * (col.nestRadius * 0.65);

    world.antAlive[slot] = 1;
    world.antId[slot] = world.nextAntId++;
    world.antColony[slot] = cIdx;
    world.antX[slot] = clamp(col.nestX + Math.cos(angle) * dist, 6, world.width - 6);
    world.antY[slot] = clamp(col.nestY + Math.sin(angle) * dist, 6, world.height - 6);
    world.antHeading[slot] = (rf() - 0.5) * TWO_PI;
    world.antState[slot] = rf() < col.foragerShare ? 0 : 2;
    world.antAge[slot] = 0;
    // Dies at ~180s varied by +/-20%
    world.antMaxAge[slot] = 180 * TICKS_PER_SEC * (0.8 + rf() * 0.4);
    world.antEnergy[slot] = 0.85 + rf() * 0.15;
    world.antGen[slot] = gen;
    world.antFreshness[slot] = 1.0;
    world.antRecentDeliveries[slot] = 0;

    const gOff = slot * GENES;
    if (srcGenes) {
      for (let i = 0; i < GENES; i++) world.antGenes[gOff + i] = srcGenes[srcOffset + i];
    } else if (col.hasFounder) {
      for (let i = 0; i < GENES; i++) world.antGenes[gOff + i] = col.founderGenes[i];
    } else {
      world.rng = initFounderGenes(col.brain, world.antGenes, gOff, world.rng);
    }

    world.aliveCount++;
    return slot;
  }

  // Build initial population deterministically (also callable if key 8 or setFounder changes before tick 1)
  function populateInitialAdults() {
    world.antAlive.fill(0);
    world.aliveCount = 0;
    world.allocCursor = 0;
    world.nextAntId = 1;
    // Reset RNG to deterministic post-food state so key 8 and setFounder give the same world in either order!
    world.rng = world.postSetupRng;

    // Key 8 never lets the colonies pass max_ants. Only the default 100 can, in a tiny world.
    const wanted = world.colonies.reduce((sum, col) => sum + col.startAdults, 0);
    const perColCap = wanted > world.maxAnts ? Math.floor(world.maxAnts / world.colonies.length) : world.maxAnts;
    for (let c = 0; c < world.colonies.length; c++) {
      const col = world.colonies[c];
      const count = Math.min(col.startAdults, perColCap);
      for (let i = 0; i < count; i++) {
        const slot = spawnAdult(c, 1, null, 0);
        if (slot >= 0) {
          world.antAge[slot] = rf() * 0.35;
        }
      }
    }
  }

  // Place nests and initial food heaps per contract:
  // "Two heaps of 200, 150 to 250 units from each nest, no wall between"
  for (let c = 0; c < colList.length; c++) {
    addThing(3, colList[c].nestX, colList[c].nestY, colList[c].nestRadius, c);
  }
  for (let c = 0; c < colList.length; c++) {
    const col = colList[c];
    const baseAngle = c === 0 ? -0.65 + (rf() - 0.5) * 0.4 : Math.PI - 0.65 + (rf() - 0.5) * 0.4;
    for (let h = 0; h < 2; h++) {
      const ang = baseAngle + h * 1.45 + (rf() - 0.5) * 0.3;
      const dist = 155 + rf() * 90;
      const fx = clamp(col.nestX + Math.cos(ang) * dist, 48, width - 48);
      const fy = clamp(col.nestY + Math.sin(ang) * dist, 48, height - 48);
      addThing(1, fx, fy, 200, -1);
    }
  }
  // In 2-colony mode, add one central shared contested heap
  if (colList.length === 2) {
    addThing(1, width * 0.5, height * 0.5 + (rf() - 0.5) * 140, 200, -1);
  }

  world.postSetupRng = world.rng;
  populateInitialAdults();

  function sampleField(field, x, y) {
    const gx = x >> 2;
    const gy = y >> 2;
    if (gx < 0 || gx >= fieldW || gy < 0 || gy >= fieldH) return 0;
    return field[gy * fieldW + gx] * (1 / 255);
  }

  function layEgg(cIdx) {
    const col = world.colonies[cIdx];
    let bSlot = -1;
    for (let b = 0; b < MAX_BROOD; b++) {
      if (col.broodStage[b] === 0) {
        bSlot = b;
        break;
      }
    }
    if (bSlot < 0) return;

    // Collect living adults in this colony
    let nCand = 0;
    let anyDelivered = false;
    for (let i = 0; i < world.maxAnts; i++) {
      if (world.antAlive[i] && world.antColony[i] === cIdx) {
        world.candSlots[nCand] = i;
        const sc = world.antRecentDeliveries[i];
        world.candScores[nCand] = sc;
        if (sc > 0.05) anyDelivered = true;
        nCand++;
      }
    }
    if (nCand === 0) return;

    let pA = world.candSlots[0];
    let pB = world.candSlots[0];
    if (world.parentMode === 1 || !anyDelivered || nCand === 1) {
      // Random control (key 9 = 1) or nobody delivered yet
      pA = world.candSlots[Math.floor(rf() * nCand)];
      pB = world.candSlots[Math.floor(rf() * nCand)];
    } else {
      // Pick from the top tenth that delivered most in the last ~60s
      const topK = Math.max(1, Math.ceil(nCand * 0.1));
      // Find threshold by partial selection (fast for small topK, or threshold scan)
      let maxSc = 0;
      for (let i = 0; i < nCand; i++) {
        if (world.candScores[i] > maxSc) maxSc = world.candScores[i];
      }
      // Collect indices with score >= 0.65 * maxSc (or fallback to best)
      const thresh = maxSc * 0.65;
      let poolCount = 0;
      for (let i = 0; i < nCand; i++) {
        if (world.candScores[i] >= thresh) {
          world.candSlots[poolCount++] = world.candSlots[i];
        }
      }
      if (poolCount === 0) poolCount = Math.min(topK, nCand);
      pA = world.candSlots[Math.floor(rf() * poolCount)];
      pB = world.candSlots[Math.floor(rf() * poolCount)];
    }

    const dstOff = bSlot * GENES;
    const mOff = pA * GENES;
    const fOff = pB * GENES;
    const rate = world.mutationRate;
    const traitStep = 0.06 + rate * 0.28;
    const weightStep = 0.16 + rate * 0.72;

    for (let g = 0; g < 8; g++) {
      let v = rf() < 0.5 ? world.antGenes[mOff + g] : world.antGenes[fOff + g];
      if (rf() < rate) v += (rf() - 0.5) * traitStep;
      col.broodGenes[dstOff + g] = clamp(v, 0.01, 0.99);
    }
    for (let g = 8; g <= 66; g++) {
      let v = rf() < 0.5 ? world.antGenes[mOff + g] : world.antGenes[fOff + g];
      if (rf() < rate) v += (rf() - 0.5) * weightStep;
      col.broodGenes[dstOff + g] = clamp(v, -4, 4);
    }
    for (let g = 67; g < GENES; g++) col.broodGenes[dstOff + g] = 0;

    col.broodStage[bSlot] = 1; // egg
    col.broodProgress[bSlot] = 0;
    col.broodFood[bSlot] = 0;
    col.broodGen[bSlot] = Math.max(world.antGen[pA], world.antGen[pB]) + 1;
    col.broodCount++;
  }

  function stepOneTick() {
    world.initialized = true;
    world.tick++;
    const tempFactor = 0.35 + world.temperature * 0.95;
    const energyDrain = (1 / (60 * TICKS_PER_SEC)) * (0.5 + world.temperature * 0.7);
    const recentDecay = 1 - 1 / (60 * TICKS_PER_SEC); // ~60s rolling delivery window

    // Clear new-tick scent staging buffers and crowding grid
    for (let c = 0; c < world.newFields.length; c++) {
      world.newFields[c][0].fill(0);
      world.newFields[c][1].fill(0);
    }
    world.crowdGrid.fill(0);

    const thingCount = world.thingCount;
    const thingKind = world.thingKind;
    const thingX = world.thingX;
    const thingY = world.thingY;
    const thingSize = world.thingSize;

    const maxA = world.maxAnts;
    const antAlive = world.antAlive;
    const antColony = world.antColony;
    const antX = world.antX;
    const antY = world.antY;
    const antHeading = world.antHeading;
    const antState = world.antState;
    const antAge = world.antAge;
    const antMaxAge = world.antMaxAge;
    const antEnergy = world.antEnergy;
    const antFreshness = world.antFreshness;
    const antRecent = world.antRecentDeliveries;
    const antGenes = world.antGenes;
    const wallGrid = world.wallGrid;
    const crowdGrid = world.crowdGrid;

    // 1. Sense, decide, move, pick-up/delivery, stage new scent
    for (let i = 0; i < maxA; i++) {
      if (!antAlive[i]) continue;

      const cIdx = antColony[i];
      const col = world.colonies[cIdx];
      const gOff = i * GENES;

      antRecent[i] *= recentDecay;

      let x = antX[i];
      let y = antY[i];
      let h = antHeading[i];
      let state = antState[i];

      // Inside nest
      if (state === 2) {
        if (antEnergy[i] < 0.95 && col.foodStored >= 0.25) {
          col.foodStored -= 0.25;
          antEnergy[i] = 1.0;
        }
        h += (rf() - 0.5) * 0.45;
        x += Math.cos(h) * 0.4 * tempFactor;
        y += Math.sin(h) * 0.4 * tempFactor;
        const dxN = x - col.nestX;
        const dyN = y - col.nestY;
        const d2N = dxN * dxN + dyN * dyN;
        const nr = col.nestRadius * 0.72;
        if (d2N > nr * nr) {
          const d = Math.sqrt(d2N) || 1;
          x = col.nestX + (dxN / d) * nr;
          y = col.nestY + (dyN / d) * nr;
          h += Math.PI;
        }
        if (rf() < 0.015 * col.foragerShare + (antEnergy[i] >= 0.98 ? 0.015 * col.foragerShare : 0)) {
          state = 0;
          antFreshness[i] = 1.0;
          h = (rf() - 0.5) * TWO_PI;
        }
        antX[i] = x;
        antY[i] = y;
        antHeading[i] = h;
        antState[i] = state;
        continue;
      }

      const cosH = Math.cos(h);
      const sinH = Math.sin(h);

      // Engine applies genes 1 & 2 (sensing distance & angle)
      const senseDist = 10 + antGenes[gOff + 1] * 26;
      const senseAngle = 0.22 + antGenes[gOff + 2] * 0.85;
      // Searching reads food scent (0); carrying reads home scent (1)
      const field = world.fields[cIdx][state === 1 ? 1 : 0];
      const hL = h - senseAngle;
      const hR = h + senseAngle;
      obsScratch[0] = sampleField(field, x + Math.cos(hL) * senseDist, y + Math.sin(hL) * senseDist);
      obsScratch[1] = sampleField(field, x + cosH * senseDist, y + sinH * senseDist);
      obsScratch[2] = sampleField(field, x + Math.cos(hR) * senseDist, y + Math.sin(hR) * senseDist);

      // Direction to nest relative to heading (positive sine = to ant's right)
      const ndx = col.nestX - x;
      const ndy = col.nestY - y;
      const nd2 = ndx * ndx + ndy * ndy;
      const nd = Math.sqrt(nd2) || 1;
      const nux = ndx / nd;
      const nuy = ndy / nd;
      obsScratch[3] = cosH * nuy - sinH * nux;
      obsScratch[4] = cosH * nux + sinH * nuy;

      // Direction to visible food
      let foodSin = 0;
      let foodCos = 0;
      let pickedFood = -1;
      if (state === 0) {
        const vision = senseDist * 2.0;
        let bestD2 = vision * vision;
        let bestFx = 0;
        let bestFy = 0;
        for (let t = 0; t < thingCount; t++) {
          if (thingKind[t] !== 1 || thingSize[t] <= 0) continue;
          const fdx = thingX[t] - x;
          const fdy = thingY[t] - y;
          const fd2 = fdx * fdx + fdy * fdy;
          const pr = foodRadius(thingSize[t]) + 3;
          if (fd2 <= pr * pr) {
            pickedFood = t;
            break;
          }
          if (fd2 < bestD2) {
            bestD2 = fd2;
            bestFx = fdx;
            bestFy = fdy;
          }
        }
        if (pickedFood < 0 && bestD2 < vision * vision) {
          const fd = Math.sqrt(bestD2) || 1;
          const fux = bestFx / fd;
          const fuy = bestFy / fd;
          foodSin = cosH * fuy - sinH * fux;
          foodCos = cosH * fux + sinH * fuy;
        }
      }
      obsScratch[5] = foodSin;
      obsScratch[6] = foodCos;
      obsScratch[7] = state === 1 ? 1 : 0;
      obsScratch[8] = antEnergy[i];

      const gx = clamp(x >> 2, 0, fieldW - 1);
      const gy = clamp(y >> 2, 0, fieldH - 1);
      const cellIdx = gy * fieldW + gx;
      const crowd = crowdGrid[cellIdx];
      if (crowd < 255) crowdGrid[cellIdx] = crowd + 1;
      obsScratch[9] = Math.min(1, crowd * 0.12);

      // Brain decides (applies genes 6 & 7 only)
      if (col.brain === 1) {
        decideNetwork(antGenes, gOff, obsScratch, actScratch);
      } else {
        decideRules(antGenes, gOff, obsScratch, actScratch);
      }

      // Engine applies genes 0 (top speed), 3 (largest turn per tick), 4 (wander), 5 (scent strength)
      const maxTurn = 0.12 + antGenes[gOff + 3] * 0.34;
      const wander = (rf() - 0.5) * (0.12 + antGenes[gOff + 4] * 0.52);
      h += actScratch[0] * maxTurn + wander;

      const topSpeed = (1.35 + antGenes[gOff + 0] * 1.95) * tempFactor;
      const speed = Math.max(0.25, actScratch[1] * topSpeed);
      let nx = x + Math.cos(h) * speed;
      let ny = y + Math.sin(h) * speed;

      // World boundaries
      if (nx < 5) {
        nx = 5;
        h = Math.PI - h + (rf() - 0.5) * 0.3;
      } else if (nx > width - 5) {
        nx = width - 5;
        h = Math.PI - h + (rf() - 0.5) * 0.3;
      }
      if (ny < 5) {
        ny = 5;
        h = -h + (rf() - 0.5) * 0.3;
      } else if (ny > height - 5) {
        ny = height - 5;
        h = -h + (rf() - 0.5) * 0.3;
      }

      const ngx = clamp(nx >> 2, 0, fieldW - 1);
      const ngy = clamp(ny >> 2, 0, fieldH - 1);
      const newCell = ngy * fieldW + ngx;
      if (wallGrid[newCell] !== 0) {
        h += Math.PI * 0.65 + (rf() - 0.5) * 1.0;
        nx = x;
        ny = y;
      }

      if (h > Math.PI) h -= TWO_PI;
      else if (h < -Math.PI) h += TWO_PI;

      // 2. Pick-up & delivery
      const ndx2 = col.nestX - nx;
      const ndy2 = col.nestY - ny;
      const nd2New = ndx2 * ndx2 + ndy2 * ndy2;
      const nestHitR = col.nestRadius + 4;

      if (state === 0 && pickedFood >= 0) {
        thingSize[pickedFood] = Math.max(0, thingSize[pickedFood] - 1);
        state = 1;
        h = Math.atan2(col.nestY - ny, col.nestX - nx) + (rf() - 0.5) * 0.3;
        antFreshness[i] = 1.0;
      } else if (state === 1 && nd2New <= nestHitR * nestHitR) {
        col.foodStored += 1;
        col.totalFoodDelivered += 1;
        antRecent[i] += 1;
        if (antEnergy[i] < 0.85 && col.foodStored >= 0.25) {
          col.foodStored -= 0.25;
          antEnergy[i] = 1.0;
        }
        state = rf() > col.foragerShare ? 2 : 0;
        h += Math.PI + (rf() - 0.5) * 0.35;
        antFreshness[i] = 1.0;
      } else if (state === 0 && nd2New <= nestHitR * nestHitR) {
        // Passing through nest refreshes home scent freshness & refuels if tired
        antFreshness[i] = 1.0;
        if (antEnergy[i] < 0.55 && col.foodStored >= 0.25) {
          col.foodStored -= 0.25;
          antEnergy[i] = 1.0;
        }
      } else {
        antFreshness[i] = Math.max(0.08, antFreshness[i] * 0.9965);
      }

      // 3. Stage scent laid: output 2 * gene 5 * key 6 * freshness
      // Searching lays home scent (1); carrying lays food scent (0)
      if (state !== 2) {
        const scentAmt = actScratch[2] * antGenes[gOff + 5] * col.scentStrength * antFreshness[i] * 46;
        if (scentAmt > 0.25) {
          const ch = state === 1 ? 0 : 1;
          const dstField = world.newFields[cIdx][ch];
          dstField[newCell] = Math.min(255, dstField[newCell] + scentAmt);
        }
      }

      antX[i] = nx;
      antY[i] = ny;
      antHeading[i] = h;
      antState[i] = state;
    }

    // 4. Old field fades (`1 - 0.02 * key 1`) and spreads lightly, then add new scent
    const keep = Math.max(0, 1 - 0.02 * world.scentFading);
    for (let c = 0; c < world.fields.length; c++) {
      for (let ch = 0; ch < 2; ch++) {
        const cur = world.fields[c][ch];
        const add = world.newFields[c][ch];
        for (let idx = 0; idx < fieldLen; idx++) {
          let v = cur[idx] * keep + add[idx];
          if (v > 255) v = 255;
          else if (v < 0.25) v = 0;
          cur[idx] = v;
        }
      }
    }

    // 5. Eating, ageing, death, laying, hatching
    for (let i = 0; i < maxA; i++) {
      if (!antAlive[i]) continue;
      const cIdx = antColony[i];
      const col = world.colonies[cIdx];
      antAge[i] += 1 / antMaxAge[i];
      antEnergy[i] -= antState[i] === 2 ? energyDrain * 0.35 : energyDrain;
      if (antAge[i] >= 1.0 || antEnergy[i] <= 0) {
        if (antState[i] === 1) dropLoad(world.antX[i], world.antY[i]);
        antAlive[i] = 0;
        world.aliveCount--;
        col.totalDeaths++;
      }
    }

    // Compact depleted food patches
    if ((world.tick & 15) === 0) {
      let write = 0;
      for (let t = 0; t < world.thingCount; t++) {
        if (thingKind[t] === 1 && thingSize[t] <= 0.01) continue;
        if (write !== t) {
          thingKind[write] = thingKind[t];
          thingX[write] = thingX[t];
          thingY[write] = thingY[t];
          thingSize[write] = thingSize[t];
          world.thingColony[write] = world.thingColony[t];
        }
        write++;
      }
      world.thingCount = write;
    }

    // New food appearing (key 2)
    if (world.foodSpawnRate > 0.001) {
      world.foodTimer += world.foodSpawnRate;
      if (world.foodTimer >= 90) {
        world.foodTimer = 0;
        let foodPatches = 0;
        for (let t = 0; t < world.thingCount; t++) {
          if (thingKind[t] === 1 && world.thingColony[t] !== FOOD_DROPPED) foodPatches++;
        }
        if (foodPatches < 16 && world.thingCount - droppedCount() < MAX_THINGS) {
          const fx = 50 + rf() * (width - 100);
          const fy = 50 + rf() * (height - 100);
          let clear = wallGrid[(fy >> 2) * fieldW + (fx >> 2)] === 0;
          for (let c = 0; c < world.colonies.length && clear; c++) {
            const dx = world.colonies[c].nestX - fx;
            const dy = world.colonies[c].nestY - fy;
            if (dx * dx + dy * dy < 85 * 85) clear = false;
          }
          if (clear) addThing(1, fx, fy, 120 + rf() * 100, -1);
        }
      }
    }

    // Queen laying & brood progression (Egg 10s, Larva 15s + 1 food, Pupa 10s)
    const perColCap = Math.floor(world.maxAnts / world.colonies.length);
    const eggTicks = 10 * TICKS_PER_SEC;
    const larvaTicks = 15 * TICKS_PER_SEC;
    const pupaTicks = 10 * TICKS_PER_SEC;
    const broodStep = tempFactor;

    for (let c = 0; c < world.colonies.length; c++) {
      const col = world.colonies[c];
      let cAlive = 0;
      for (let i = 0; i < maxA; i++) {
        if (antAlive[i] && antColony[i] === c) cAlive++;
      }

      // Lay 1 egg per second while store >= 10, room, and adult alive
      if (cAlive > 0 && col.foodStored >= 10 && col.broodCount < MAX_BROOD && cAlive + col.broodCount < perColCap + 40) {
        col.eggAccum += (1 / TICKS_PER_SEC) * tempFactor * (0.4 + col.broodFeed * 0.9);
        if (col.eggAccum >= 1) {
          col.eggAccum -= 1;
          layEgg(c);
        }
      }

      // Advance brood
      for (let b = 0; b < MAX_BROOD; b++) {
        const st = col.broodStage[b];
        if (st === 0) continue;
        if (st === 1) {
          col.broodProgress[b] += broodStep;
          if (col.broodProgress[b] >= eggTicks) {
            col.broodStage[b] = 2;
            col.broodProgress[b] = 0;
            col.broodFood[b] = 0;
          }
        } else if (st === 2) {
          // Larva needs 1 food total, fed according to broodFeed (key 7)
          const need = 1 - col.broodFood[b];
          if (need > 0 && col.foodStored > 0) {
            const feed = Math.min(need, (1 / larvaTicks) * broodStep * (0.5 + col.broodFeed * 1.2), col.foodStored);
            col.foodStored -= feed;
            col.broodFood[b] += feed;
          }
          col.broodProgress[b] += broodStep;
          if (col.broodProgress[b] >= larvaTicks && col.broodFood[b] >= 0.99) {
            col.broodStage[b] = 3;
            col.broodProgress[b] = 0;
          }
        } else if (st === 3) {
          col.broodProgress[b] += broodStep;
          if (col.broodProgress[b] >= pupaTicks) {
            if (cAlive < perColCap) {
              const slot = spawnAdult(c, col.broodGen[b], col.broodGenes, b * GENES);
              if (slot >= 0) {
                col.totalBirths++;
                cAlive++;
              }
            }
            col.broodStage[b] = 0;
            col.broodCount--;
          }
        }
      }
    }
  }

  return {
    step(n) {
      if (world.freed) return 0;
      const steps = Math.max(0, n | 0);
      for (let i = 0; i < steps; i++) stepOneTick();
      return world.tick >>> 0;
    },

    readAnts(f32) {
      if (world.freed || !f32) return 0;
      const maxRecs = Math.floor(f32.length / ANT_STRIDE);
      let written = 0;
      for (let i = 0; i < world.maxAnts && written < maxRecs; i++) {
        if (!world.antAlive[i]) continue;
        const o = written * ANT_STRIDE;
        f32[o + 0] = world.antX[i];
        f32[o + 1] = world.antY[i];
        f32[o + 2] = world.antHeading[i];
        f32[o + 3] = world.antState[i];
        f32[o + 4] = world.antColony[i];
        f32[o + 5] = world.antAge[i];
        f32[o + 6] = world.antEnergy[i];
        f32[o + 7] = world.antId[i];
        written++;
      }
      return written;
    },

    readThings(f32) {
      if (world.freed || !f32) return 0;
      const maxRecs = Math.floor(f32.length / THING_STRIDE);
      const count = Math.min(world.thingCount, maxRecs);
      for (let i = 0; i < count; i++) {
        const o = i * THING_STRIDE;
        f32[o + 0] = world.thingKind[i];
        f32[o + 1] = world.thingX[i];
        f32[o + 2] = world.thingY[i];
        f32[o + 3] = world.thingSize[i];
        f32[o + 4] = world.thingColony[i];
      }
      return count;
    },

    readField(colony, channel, u8) {
      if (world.freed || !u8) return 0;
      const cIdx = colony | 0;
      const ch = channel | 0;
      if (cIdx < 0 || cIdx >= world.fields.length || (ch !== 0 && ch !== 1)) return 0;
      const src = world.fields[cIdx][ch];
      if (u8.length < src.length) return 0;
      for (let i = 0; i < src.length; i++) {
        u8[i] = src[i] | 0;
      }
      return src.length;
    },

    readStats(colony, f32) {
      if (world.freed || !f32 || f32.length < STATS_LEN) return 0;
      const cIdx = colony | 0;
      const col = world.colonies[cIdx];
      if (!col) return 0;

      let alive = 0;
      let carrying = 0;
      let sumGen = 0;
      let maxGen = 0;
      const geneSums = new Float64Array(8);

      for (let i = 0; i < world.maxAnts; i++) {
        if (!world.antAlive[i] || world.antColony[i] !== cIdx) continue;
        alive++;
        if (world.antState[i] === 1) carrying++;
        const g = world.antGen[i];
        sumGen += g;
        if (g > maxGen) maxGen = g;
        const gOff = i * GENES;
        for (let k = 0; k < 8; k++) geneSums[k] += world.antGenes[gOff + k];
      }

      let eggs = 0;
      let larvae = 0;
      let pupae = 0;
      for (let b = 0; b < MAX_BROOD; b++) {
        const st = col.broodStage[b];
        if (st === 1) eggs++;
        else if (st === 2) larvae++;
        else if (st === 3) pupae++;
      }

      f32[0] = world.tick;
      f32[1] = alive;
      f32[2] = eggs;
      f32[3] = larvae;
      f32[4] = pupae;
      f32[5] = col.foodStored;
      f32[6] = col.totalBirths;
      f32[7] = col.totalDeaths;
      f32[8] = alive > 0 ? sumGen / alive : 0;
      f32[9] = maxGen;
      f32[10] = col.totalFoodDelivered;
      for (let k = 0; k < 8; k++) f32[11 + k] = alive > 0 ? geneSums[k] / alive : 0;
      f32[19] = carrying;
      return 1;
    },

    readGenes(antId, f32) {
      if (world.freed || !f32 || f32.length < GENES) return 0;
      const target = antId >>> 0;
      for (let i = 0; i < world.maxAnts; i++) {
        if (world.antAlive[i] && world.antId[i] === target) {
          const gOff = i * GENES;
          for (let k = 0; k < GENES; k++) f32[k] = world.antGenes[gOff + k];
          return 1;
        }
      }
      return 0;
    },

    // The stand-in has no queen (docs/contract.md: 0 when key 9 is not 2).
    readQueen() {
      return 0;
    },

    input(kind, x, y, value) {
      if (world.freed || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(value)) return false;
      const cx = clamp(x, 6, world.width - 6);
      const cy = clamp(y, 6, world.height - 6);
      switch (kind | 0) {
        case 1: {
          const amt = clamp(value, 5, 500);
          for (let i = 0; i < world.thingCount; i++) {
            if (world.thingKind[i] === 1) {
              const dx = world.thingX[i] - cx;
              const dy = world.thingY[i] - cy;
              if (dx * dx + dy * dy < 324) {
                world.thingSize[i] = Math.min(600, world.thingSize[i] + amt);
                return true;
              }
            }
          }
          return addThing(1, cx, cy, amt, -1);
        }
        case 2: {
          const rad = clamp(value, 6, 64);
          for (let c = 0; c < world.colonies.length; c++) {
            const col = world.colonies[c];
            const dx = col.nestX - cx;
            const dy = col.nestY - cy;
            if (dx * dx + dy * dy < (col.nestRadius + rad + 4) ** 2) return false;
          }
          return addThing(2, cx, cy, rad, -1);
        }
        case 3: {
          const rad = clamp(value, 6, 120);
          let removedWall = false;
          let write = 0;
          for (let i = 0; i < world.thingCount; i++) {
            const k = world.thingKind[i];
            if (k === 1 || k === 2) {
              const dx = world.thingX[i] - cx;
              const dy = world.thingY[i] - cy;
              const hitR = rad + (k === 2 ? world.thingSize[i] : foodRadius(world.thingSize[i]));
              if (dx * dx + dy * dy <= hitR * hitR) {
                if (k === 2) removedWall = true;
                continue;
              }
            }
            if (write !== i) {
              world.thingKind[write] = world.thingKind[i];
              world.thingX[write] = world.thingX[i];
              world.thingY[write] = world.thingY[i];
              world.thingSize[write] = world.thingSize[i];
              world.thingColony[write] = world.thingColony[i];
            }
            write++;
          }
          world.thingCount = write;
          if (removedWall) rebuildWallGrid();
          return true;
        }
        case 4: {
          const rad2 = clamp(value, 6, 140) ** 2;
          for (let i = 0; i < world.maxAnts; i++) {
            if (!world.antAlive[i]) continue;
            const dx = world.antX[i] - cx;
            const dy = world.antY[i] - cy;
            if (dx * dx + dy * dy <= rad2) {
              if (world.antState[i] === 1) dropLoad(world.antX[i], world.antY[i]);
              world.antAlive[i] = 0;
              world.aliveCount--;
              world.colonies[world.antColony[i]].totalDeaths++;
            }
          }
          return true;
        }
        case 5: {
          const rad = clamp(value, 8, 160);
          const r2 = rad * rad;
          const rCells = Math.ceil(rad / CELL_SIZE) + 1;
          const gx0 = Math.max(0, Math.floor(cx / CELL_SIZE) - rCells);
          const gx1 = Math.min(world.fieldW - 1, Math.floor(cx / CELL_SIZE) + rCells);
          const gy0 = Math.max(0, Math.floor(cy / CELL_SIZE) - rCells);
          const gy1 = Math.min(world.fieldH - 1, Math.floor(cy / CELL_SIZE) + rCells);
          for (let gy = gy0; gy <= gy1; gy++) {
            const py = (gy + 0.5) * CELL_SIZE - cy;
            const row = gy * world.fieldW;
            for (let gx = gx0; gx <= gx1; gx++) {
              const px = (gx + 0.5) * CELL_SIZE - cx;
              if (px * px + py * py <= r2) {
                const idx = row + gx;
                for (let c = 0; c < world.fields.length; c++) {
                  world.fields[c][0][idx] = 0;
                  world.fields[c][1][idx] = 0;
                }
              }
            }
          }
          return true;
        }
        default:
          return false;
      }
    },

    set(colony, key, value) {
      if (world.freed || !Number.isFinite(value)) return false;
      switch (key | 0) {
        case 1:
          world.scentFading = clamp(value, 0, 1);
          return true;
        case 2:
          world.foodSpawnRate = clamp(value, 0, 1);
          return true;
        case 3:
          world.mutationRate = clamp(value, 0, 1);
          return true;
        case 4:
          world.temperature = clamp(value, 0, 1);
          return true;
        case 5: {
          const col = world.colonies[colony | 0];
          if (!col) return false;
          col.foragerShare = clamp(value, 0, 1);
          return true;
        }
        case 6: {
          const col = world.colonies[colony | 0];
          if (!col) return false;
          col.scentStrength = clamp(value, 0, 2);
          return true;
        }
        case 7: {
          const col = world.colonies[colony | 0];
          if (!col) return false;
          col.broodFeed = clamp(value, 0, 1);
          return true;
        }
        case 8: {
          if (world.initialized || world.tick > 0) return false;
          const col = world.colonies[colony | 0];
          if (!col) return false;
          const n = Math.floor(value);
          if (value < 1 || value > 10000 || n > world.maxAnts) return false;
          let otherAlive = 0;
          for (let i = 0; i < world.maxAnts; i++) {
            if (world.antAlive[i] && world.antColony[i] !== (colony | 0)) otherAlive++;
          }
          if (n + otherAlive > world.maxAnts) return false;
          col.startAdults = n;
          populateInitialAdults();
          return true;
        }
        case 9:
          // The stand-in has no queen: with 2, its workers breed as with 0.
          if (value !== 0 && value !== 1 && value !== 2) return false;
          world.parentMode = value;
          return true;
        default:
          return false;
      }
    },

    setFounder(colony, f32) {
      if (world.freed || world.initialized || world.tick > 0) return false;
      const col = world.colonies[colony | 0];
      if (!col || !f32 || f32.length !== GENES) return false;
      const clamped = new Float32Array(GENES);
      for (let i = 0; i < GENES; i++) {
        const v = f32[i];
        if (!Number.isFinite(v)) return false;
        if (i < 8) clamped[i] = clamp(v, 0, 1);
        else if (i <= 66) clamped[i] = clamp(v, -4, 4);
        else clamped[i] = 0;
      }
      col.hasFounder = true;
      col.founderGenes.set(clamped);
      populateInitialAdults();
      return true;
    },

    hash() {
      if (world.freed) return 0n;
      let h = 0xcbf29ce484222325n;
      const prime = 0x100000001b3n;
      const mask = 0xffffffffffffffffn;
      const mix = (n) => {
        h ^= BigInt(n >>> 0);
        h = (h * prime) & mask;
      };
      mix(world.tick);
      mix(world.rng);
      mix(world.aliveCount);
      mix(world.thingCount);
      for (let c = 0; c < world.colonies.length; c++) {
        const col = world.colonies[c];
        mix(Math.round(col.foodStored * 100));
        mix(col.totalFoodDelivered);
        mix(col.totalBirths);
        mix(col.totalDeaths);
        mix(col.broodCount);
      }
      for (let i = 0; i < world.maxAnts; i++) {
        if (!world.antAlive[i]) continue;
        mix(world.antId[i]);
        mix(Math.round(world.antX[i] * 16));
        mix(Math.round(world.antY[i] * 16));
        mix(world.antState[i]);
      }
      return h;
    },

    free() {
      if (world.freed) return false;
      world.freed = true;
      return true;
    },
  };
}

export async function loadEngine(_bytes) {
  return {
    create(opts) {
      return createWorldInstance(opts || {});
    },
  };
}
