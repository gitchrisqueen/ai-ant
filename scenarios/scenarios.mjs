// Emergence and contract scenarios for AI_ANT.
// Pass rules are stated up front before observing engine results; never loosen
// a pass rule to make a failing scenario pass.

import {
  ANT_STATE,
  ANT_STRIDE,
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  INPUT,
  SETTING,
  STAT,
  STATS_LEN,
} from "./host.mjs";
import {
  eraseAllFood,
  findNest,
  fmt,
  getAlive,
  getDelivered,
  l2Norm,
  mean,
  median,
  pickFoodSite,
  pickTwoFoodSites,
  readStatsOrThrow,
  sampleCorridors,
} from "./lib.mjs";

export const FULL_SEEDS = Object.freeze([
  101, 102, 103, 104, 105, 106, 107, 108, 109, 110,
]);

export const QUICK_SEEDS = Object.freeze([101, 102, 103]);

const GENE_NAMES = [
  "speed",
  "senseDist",
  "senseAngle",
  "turnRate",
  "wander",
  "scentLaid",
  "scentPull",
  "trailLeave",
];

// Full runs use the contract default 1024x640 world; --quick uses 512x320 (4x
// fewer field cells) so the entire suite + benchmark finishes well under 30 s.
function worldDims(quick) {
  return quick
    ? { width: 512, height: 320, foodDist: 130, margin: 48, wallHalf: 60 }
    : {
        width: DEFAULT_WIDTH,
        height: DEFAULT_HEIGHT,
        foodDist: 200,
        margin: 80,
        wallHalf: 90,
      };
}

function createOrThrow(engine, opts) {
  const w = engine.create(opts);
  if (!w) {
    throw new Error(`engine.create failed for options ${JSON.stringify(opts)}`);
  }
  return w;
}

// ---------------------------------------------------------------------------
// 0. determinism: step(N) == N * step(1) and repeat-run hash identity
// ---------------------------------------------------------------------------
export const determinismScenario = {
  name: "determinism",
  passRule:
    "100% of seeds: batch step(N) matches N single step(1) hashes bit-for-bit, repeat run matches, hash != 0n",
  run(engine, { seeds = FULL_SEEDS, quick = false } = {}) {
    const { width, height, foodDist, margin } = worldDims(quick);
    const preTicks = quick ? 40 : 120;
    const postTicks = quick ? 60 : 180;
    const perSeed = [];

    for (const seed of seeds) {
      const opts = { seed, width, height, maxAnts: 500, colonies: 1 };

      // World A: batched steps
      const a = createOrThrow(engine, opts);
      const nest = findNest(a, 0);
      const site = pickFoodSite(nest, a.width, a.height, foodDist, margin);
      a.step(preTicks);
      a.input(INPUT.ADD_FOOD, site.x, site.y, 150);
      a.set(0, SETTING.SCENT_STRENGTH, 1.2);
      const ticksA = a.step(postTicks);
      const hashA = a.hash();
      a.free();

      // World B: N single steps
      const b = createOrThrow(engine, opts);
      for (let i = 0; i < preTicks; i++) b.step(1);
      b.input(INPUT.ADD_FOOD, site.x, site.y, 150);
      b.set(0, SETTING.SCENT_STRENGTH, 1.2);
      let ticksB = 0;
      for (let i = 0; i < postTicks; i++) ticksB = b.step(1);
      const hashB = b.hash();
      b.free();

      // World C: repeat batched run
      const c = createOrThrow(engine, opts);
      c.step(preTicks);
      c.input(INPUT.ADD_FOOD, site.x, site.y, 150);
      c.set(0, SETTING.SCENT_STRENGTH, 1.2);
      c.step(postTicks);
      const hashC = c.hash();
      c.free();

      const batchOk = hashA === hashB && ticksA === ticksB && ticksA === preTicks + postTicks;
      const repeatOk = hashA === hashC;
      const nonZero = hashA !== 0n;
      perSeed.push({
        seed,
        hashBatch: hashA.toString(16),
        hashSingle: hashB.toString(16),
        hashRepeat: hashC.toString(16),
        batchOk,
        repeatOk,
        nonZero,
        pass: batchOk && repeatOk && nonZero,
      });
    }

    const passed = perSeed.filter((r) => r.pass).length;
    const pass = passed === seeds.length;
    const summary =
      `${passed}/${seeds.length} seeds match step(${preTicks}+${postTicks}) vs single steps & repeat ` +
      `(first hash=0x${perSeed[0].hashBatch})`;

    return { name: this.name, pass, passRule: this.passRule, summary, perSeed };
  },
};

// ---------------------------------------------------------------------------
// 1. trail: one food source, ants concentrate on nest-food path vs scent=0
// ---------------------------------------------------------------------------
export const trailScenario = {
  name: "trail",
  passRule:
    "median corridorShare(scent) >= 1.5x control AND delta >= +0.05; scent > control in >= 80% of seeds; median foodDelivered(scent) > 0",
  run(engine, { seeds = FULL_SEEDS, quick = false } = {}) {
    const { width, height, foodDist, margin } = worldDims(quick);
    const totalTicks = quick ? 1800 : 2700;
    const sampleStart = Math.floor(totalTicks / 2);
    const sampleEvery = 60;
    const corridorHalfWidth = quick ? 35 : 45;
    const maxAnts = 1000;
    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    const statsBuf = new Float32Array(STATS_LEN);
    const perSeed = [];
    let eraseRefused = 0;

    const runOne = (seed, scentStrength) => {
      const w = createOrThrow(engine, {
        seed,
        width,
        height,
        maxAnts,
        colonies: 1,
      });
      w.set(0, SETTING.START_ADULTS, 200);
      w.set(0, SETTING.FOOD_SPAWN, 0);
      w.set(0, SETTING.SCENT_STRENGTH, scentStrength);
      const nest = findNest(w, 0);
      const er = eraseAllFood(w);
      eraseRefused += er.failed;
      const food = pickFoodSite(nest, w.width, w.height, foodDist, margin);
      // Large amount so the single source stays active all run (radius still clamped at 40).
      w.input(INPUT.ADD_FOOD, food.x, food.y, 20000);

      const corridor = [
        { ax: nest.x, ay: nest.y, bx: food.x, by: food.y, halfWidth: corridorHalfWidth },
      ];

      w.step(sampleStart);
      let totalOutside = 0;
      let totalInCorridor = 0;
      for (let t = sampleStart; t < totalTicks; t += sampleEvery) {
        const s = sampleCorridors(w, antsBuf, corridor, 0);
        totalOutside += s.outside;
        totalInCorridor += s.hits[0];
        w.step(sampleEvery);
      }
      const sLast = sampleCorridors(w, antsBuf, corridor, 0);
      totalOutside += sLast.outside;
      totalInCorridor += sLast.hits[0];

      readStatsOrThrow(w, 0, statsBuf);
      const delivered = statsBuf[STAT.TOTAL_FOOD_DELIVERED];
      const alive = statsBuf[STAT.ANTS_ALIVE];
      w.free();

      return {
        corridorShare: totalOutside > 0 ? totalInCorridor / totalOutside : 0,
        delivered,
        alive,
      };
    };

    for (const seed of seeds) {
      const treated = runOne(seed, 1.0);
      const control = runOne(seed, 0.0);
      perSeed.push({
        seed,
        scentShare: treated.corridorShare,
        noScentShare: control.corridorShare,
        delta: treated.corridorShare - control.corridorShare,
        scentDelivered: treated.delivered,
        noScentDelivered: control.delivered,
        beat: treated.corridorShare > control.corridorShare,
      });
    }

    const medScent = median(perSeed.map((r) => r.scentShare));
    const medCtrl = median(perSeed.map((r) => r.noScentShare));
    const medDelta = median(perSeed.map((r) => r.delta));
    const medDeliv = median(perSeed.map((r) => r.scentDelivered));
    const medCtrlDeliv = median(perSeed.map((r) => r.noScentDelivered));
    const ratio = medCtrl > 0 ? medScent / medCtrl : medScent > 0 ? Infinity : 0;
    const wins = perSeed.filter((r) => r.beat).length;
    const minWins = Math.ceil(seeds.length * 0.8);

    const pass =
      medScent >= 1.5 * medCtrl &&
      medScent - medCtrl >= 0.05 &&
      wins >= minWins &&
      medDeliv > 0;

    const note = eraseRefused > 0 ? " [ERASE refused]" : "";
    const summary =
      `corridor med ${fmt(medScent * 100, 1)}% vs ctrl ${fmt(medCtrl * 100, 1)}% ` +
      `(${fmt(ratio, 2)}x, delta ${fmt(medDelta * 100, 1)}pp), wins ${wins}/${seeds.length}, ` +
      `deliv med ${fmt(medDeliv, 0)} vs ${fmt(medCtrlDeliv, 0)}${note}`;

    return {
      name: this.name,
      pass,
      passRule: this.passRule,
      summary,
      metrics: { medScent, medCtrl, medDelta, ratio, wins, medDeliv, medCtrlDeliv, eraseRefused },
      perSeed,
    };
  },
};

// ---------------------------------------------------------------------------
// 2. reroute: wall across busy trail, deliveries recover
// ---------------------------------------------------------------------------
export const rerouteScenario = {
  name: "reroute",
  passRule:
    "median preRate >= 15/30s; wall blocks direct interior (med wallIntrusion < 2%); after wall median recoveryRatio >= 0.35 AND postRate >= 10/30s in >= 70% of seeds",
  run(engine, { seeds = FULL_SEEDS, quick = false } = {}) {
    const { width, height, foodDist, margin, wallHalf } = worldDims(quick);
    const winTicks = 900; // 30 simulated seconds
    const preEnd = quick ? 1800 : 2700;
    const preMeasureStart = preEnd - winTicks;
    const postDuration = quick ? 2700 : 3600;
    const recoverWindowTicks = quick ? 900 : 1800;
    const sampleEvery = 60;
    const maxAnts = 1000;
    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    const statsBuf = new Float32Array(STATS_LEN);
    const perSeed = [];
    let eraseRefused = 0;

    for (const seed of seeds) {
      const w = createOrThrow(engine, {
        seed,
        width,
        height,
        maxAnts,
        colonies: 1,
      });
      w.set(0, SETTING.START_ADULTS, 200);
      w.set(0, SETTING.FOOD_SPAWN, 0);
      const nest = findNest(w, 0);
      const er = eraseAllFood(w);
      eraseRefused += er.failed;
      const food = pickFoodSite(nest, w.width, w.height, foodDist, margin);
      // Large heap so food never runs dry before the recovery window.
      w.input(INPUT.ADD_FOOD, food.x, food.y, 25000);

      w.step(preMeasureStart);
      const dPreStart = getDelivered(w, 0, statsBuf);
      w.step(winTicks);
      const dAtWall = getDelivered(w, 0, statsBuf);
      const preRate = dAtWall - dPreStart; // per 30s

      // Build perpendicular wall across the midpoint of nest->food
      const dx = food.x - nest.x;
      const dy = food.y - nest.y;
      const len = Math.hypot(dx, dy);
      const px = -dy / len;
      const py = dx / len;
      const mx = (nest.x + food.x) / 2;
      const my = (nest.y + food.y) / 2;
      const stepDist = 16;
      const wallRadius = 14;
      const walls = [];
      for (let off = -wallHalf; off <= wallHalf; off += stepDist) {
        const wx = mx + px * off;
        const wy = my + py * off;
        if (wx >= 32 && wx <= w.width - 32 && wy >= 32 && wy <= w.height - 32) {
          w.input(INPUT.ADD_WALL, wx, wy, wallRadius);
          walls.push({ x: wx, y: wy, r: wallRadius });
        }
      }

      // Immediate post-wall 30s drop window
      w.step(winTicks);
      const dDropEnd = getDelivered(w, 0, statsBuf);
      const dropRate = dDropEnd - dAtWall;

      // Advance to start of final recovery window
      const midSkip = postDuration - winTicks - recoverWindowTicks;
      if (midSkip > 0) w.step(midSkip);
      const dRecStart = getDelivered(w, 0, statsBuf);

      // Measure both deliveries and whether ants stay out of the solid wall interior
      let sampledOutside = 0;
      let insideWall = 0;
      const innerR2 = (wallRadius - 2) * (wallRadius - 2);
      for (let t = 0; t < recoverWindowTicks; t += sampleEvery) {
        const stepN = Math.min(sampleEvery, recoverWindowTicks - t);
        w.step(stepN);
        const n = w.readAnts(antsBuf);
        for (let i = 0; i < n; i++) {
          const o = i * ANT_STRIDE;
          if (Math.round(antsBuf[o + 4]) !== 0) continue;
          if (Math.round(antsBuf[o + 3]) === ANT_STATE.NEST) continue;
          sampledOutside++;
          const ax = antsBuf[o];
          const ay = antsBuf[o + 1];
          for (let j = 0; j < walls.length; j++) {
            const ddx = ax - walls[j].x;
            const ddy = ay - walls[j].y;
            if (ddx * ddx + ddy * ddy < innerR2) {
              insideWall++;
              break;
            }
          }
        }
      }
      const dEnd = getDelivered(w, 0, statsBuf);
      const postRate = ((dEnd - dRecStart) / recoverWindowTicks) * winTicks; // normalized per 30s
      const recoveryRatio = preRate > 0 ? postRate / preRate : 0;
      const wallIntrusion = sampledOutside > 0 ? insideWall / sampledOutside : 0;
      w.free();

      perSeed.push({
        seed,
        preRate,
        dropRate,
        postRate,
        recoveryRatio,
        wallIntrusion,
        recovered: postRate >= 10,
      });
    }

    const medPre = median(perSeed.map((r) => r.preRate));
    const medDrop = median(perSeed.map((r) => r.dropRate));
    const medPost = median(perSeed.map((r) => r.postRate));
    const medRatio = median(perSeed.map((r) => r.recoveryRatio));
    const medWallIntrusion = median(perSeed.map((r) => r.wallIntrusion));
    const recSeeds = perSeed.filter((r) => r.recovered).length;
    const minRecSeeds = Math.ceil(seeds.length * 0.7);

    const pass =
      medPre >= 15 &&
      medWallIntrusion < 0.02 &&
      medRatio >= 0.35 &&
      recSeeds >= minRecSeeds;

    const notes = [];
    if (eraseRefused > 0) notes.push("ERASE refused");
    if (medWallIntrusion >= 0.02) notes.push("ants walk through walls");
    const noteStr = notes.length ? ` [${notes.join(", ")}]` : "";

    const summary =
      `pre med ${fmt(medPre, 1)}/30s -> drop ${fmt(medDrop, 1)} -> post ${fmt(medPost, 1)}/30s ` +
      `(rec ${fmt(medRatio * 100, 1)}%, wallIn ${fmt(medWallIntrusion * 100, 1)}%, >=10 in ${recSeeds}/${seeds.length})${noteStr}`;

    return {
      name: this.name,
      pass,
      passRule: this.passRule,
      summary,
      metrics: { medPre, medDrop, medPost, medRatio, medWallIntrusion, recSeeds, eraseRefused },
      perSeed,
    };
  },
};

// ---------------------------------------------------------------------------
// 3. switch: food moves from A to B, traffic moves with it
// ---------------------------------------------------------------------------
export const switchScenario = {
  name: "switch",
  passRule:
    "before switch A>B in >= 80% seeds (med A-B >= 0.05); after switch B>A in >= 80% seeds (med B-A >= 0.05); med post deliveries >= 15",
  run(engine, { seeds = FULL_SEEDS, quick = false } = {}) {
    const { width, height, foodDist, margin } = worldDims(quick);
    const phase1End = quick ? 1800 : 2700;
    const phase1SampleStart = phase1End - 900;
    const phase2Duration = quick ? 2700 : 3600;
    const phase2SampleDur = quick ? 900 : 1200;
    const sampleEvery = 60;
    const corridorHalfWidth = quick ? 35 : 45;
    const maxAnts = 1000;
    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    const statsBuf = new Float32Array(STATS_LEN);
    const perSeed = [];
    let eraseRefused = 0;

    for (const seed of seeds) {
      const w = createOrThrow(engine, {
        seed,
        width,
        height,
        maxAnts,
        colonies: 1,
      });
      w.set(0, SETTING.START_ADULTS, 200);
      w.set(0, SETTING.FOOD_SPAWN, 0);
      const nest = findNest(w, 0);
      const er = eraseAllFood(w);
      eraseRefused += er.failed;
      const [siteA, siteB] = pickTwoFoodSites(nest, w.width, w.height, foodDist, margin);
      w.input(INPUT.ADD_FOOD, siteA.x, siteA.y, 20000);

      const corridors = [
        { ax: nest.x, ay: nest.y, bx: siteA.x, by: siteA.y, halfWidth: corridorHalfWidth, pad: 15 },
        { ax: nest.x, ay: nest.y, bx: siteB.x, by: siteB.y, halfWidth: corridorHalfWidth, pad: 15 },
      ];

      // Phase 1: food at A
      w.step(phase1SampleStart);
      let out1 = 0;
      let hitA1 = 0;
      let hitB1 = 0;
      for (let t = phase1SampleStart; t < phase1End; t += sampleEvery) {
        const s = sampleCorridors(w, antsBuf, corridors, 0);
        out1 += s.outside;
        hitA1 += s.hits[0];
        hitB1 += s.hits[1];
        w.step(sampleEvery);
      }
      const shareA1 = out1 > 0 ? hitA1 / out1 : 0;
      const shareB1 = out1 > 0 ? hitB1 / out1 : 0;
      const delivAtSwitch = getDelivered(w, 0, statsBuf);

      // Switch food from A to B (without wiping scent)
      if (!w.input(INPUT.ERASE, siteA.x, siteA.y, 60)) eraseRefused++;
      w.input(INPUT.ADD_FOOD, siteB.x, siteB.y, 20000);

      // Phase 2: traffic shifts to B
      w.step(phase2Duration - phase2SampleDur);
      let out2 = 0;
      let hitA2 = 0;
      let hitB2 = 0;
      for (let t = 0; t < phase2SampleDur; t += sampleEvery) {
        const s = sampleCorridors(w, antsBuf, corridors, 0);
        out2 += s.outside;
        hitA2 += s.hits[0];
        hitB2 += s.hits[1];
        w.step(sampleEvery);
      }
      const shareA2 = out2 > 0 ? hitA2 / out2 : 0;
      const shareB2 = out2 > 0 ? hitB2 / out2 : 0;
      const delivAfter = getDelivered(w, 0, statsBuf) - delivAtSwitch;
      w.free();

      perSeed.push({
        seed,
        shareA1,
        shareB1,
        diffBefore: shareA1 - shareB1,
        shareA2,
        shareB2,
        diffAfter: shareB2 - shareA2,
        delivAfter,
      });
    }

    const medDiffBefore = median(perSeed.map((r) => r.diffBefore));
    const medDiffAfter = median(perSeed.map((r) => r.diffAfter));
    const medA1 = median(perSeed.map((r) => r.shareA1));
    const medB1 = median(perSeed.map((r) => r.shareB1));
    const medA2 = median(perSeed.map((r) => r.shareA2));
    const medB2 = median(perSeed.map((r) => r.shareB2));
    const medDelivAfter = median(perSeed.map((r) => r.delivAfter));
    const preferA = perSeed.filter((r) => r.shareA1 > r.shareB1).length;
    const preferB = perSeed.filter((r) => r.shareB2 > r.shareA2).length;
    const minWins = Math.ceil(seeds.length * 0.8);

    const pass =
      preferA >= minWins &&
      medDiffBefore >= 0.05 &&
      preferB >= minWins &&
      medDiffAfter >= 0.05 &&
      medDelivAfter >= 15;

    const note = eraseRefused > 0 ? " [ERASE refused]" : "";
    const summary =
      `before A=${fmt(medA1 * 100, 1)}% B=${fmt(medB1 * 100, 1)}% (${preferA}/${seeds.length}) -> ` +
      `after A=${fmt(medA2 * 100, 1)}% B=${fmt(medB2 * 100, 1)}% (${preferB}/${seeds.length}), ` +
      `post deliv med ${fmt(medDelivAfter, 0)}${note}`;

    return {
      name: this.name,
      pass,
      passRule: this.passRule,
      summary,
      metrics: {
        medA1,
        medB1,
        medDiffBefore,
        preferA,
        medA2,
        medB2,
        medDiffAfter,
        preferB,
        medDelivAfter,
        eraseRefused,
      },
      perSeed,
    };
  },
};

// ---------------------------------------------------------------------------
// 4. growth: with food colony grows, without food it shrinks
// ---------------------------------------------------------------------------
export const growthScenario = {
  name: "growth",
  passRule:
    "fed >= 1.5x start in >= 80% seeds (med >= 150); starved <= 0.5x start in >= 80% seeds (med <= 50); fed > starved in 100% seeds",
  run(engine, { seeds = FULL_SEEDS, quick = false } = {}) {
    const { width, height, foodDist, margin } = worldDims(quick);
    const startAdults = 100;
    const ticks = quick ? 5400 : 7200; // 180s quick, 240s full
    const maxAnts = 2000;
    const statsBuf = new Float32Array(STATS_LEN);
    const perSeed = [];
    let eraseRefused = 0;

    for (const seed of seeds) {
      // Fed world
      const fed = createOrThrow(engine, {
        seed,
        width,
        height,
        maxAnts,
        colonies: 1,
      });
      fed.set(0, SETTING.START_ADULTS, startAdults);
      fed.set(0, SETTING.FOOD_SPAWN, 0.5);
      const nestFed = findNest(fed, 0);
      const [s1, s2] = pickTwoFoodSites(nestFed, fed.width, fed.height, Math.min(150, foodDist), margin);
      fed.input(INPUT.ADD_FOOD, s1.x, s1.y, 20000);
      fed.input(INPUT.ADD_FOOD, s2.x, s2.y, 20000);
      const fedStart = getAlive(fed, 0, statsBuf);
      fed.step(ticks);
      readStatsOrThrow(fed, 0, statsBuf);
      const fedEnd = statsBuf[STAT.ANTS_ALIVE];
      const fedBirths = statsBuf[STAT.TOTAL_BIRTHS];
      const fedDeaths = statsBuf[STAT.TOTAL_DEATHS];
      const fedDeliv = statsBuf[STAT.TOTAL_FOOD_DELIVERED];
      fed.free();

      // Starved world: zero food in the world, food spawn off
      const starved = createOrThrow(engine, {
        seed,
        width,
        height,
        maxAnts,
        colonies: 1,
      });
      starved.set(0, SETTING.START_ADULTS, startAdults);
      starved.set(0, SETTING.FOOD_SPAWN, 0);
      const er = eraseAllFood(starved);
      eraseRefused += er.failed;
      const starvedStart = getAlive(starved, 0, statsBuf);
      starved.step(ticks);
      readStatsOrThrow(starved, 0, statsBuf);
      const starvedEnd = statsBuf[STAT.ANTS_ALIVE];
      const starvedStore = statsBuf[STAT.FOOD_STORED];
      const starvedDeaths = statsBuf[STAT.TOTAL_DEATHS];
      starved.free();

      perSeed.push({
        seed,
        fedStart,
        fedEnd,
        fedBirths,
        fedDeaths,
        fedDeliv,
        starvedStart,
        starvedEnd,
        starvedStore,
        starvedDeaths,
      });
    }

    const medFed = median(perSeed.map((r) => r.fedEnd));
    const medStarved = median(perSeed.map((r) => r.starvedEnd));
    const fedGrew = perSeed.filter((r) => r.fedEnd >= 1.5 * r.fedStart).length;
    const starvedShrank = perSeed.filter((r) => r.starvedEnd <= 0.5 * r.starvedStart).length;
    const fedBeatStarved = perSeed.filter((r) => r.fedEnd > r.starvedEnd).length;
    const minPass = Math.ceil(seeds.length * 0.8);

    const pass =
      medFed >= 1.5 * startAdults &&
      fedGrew >= minPass &&
      medStarved <= 0.5 * startAdults &&
      starvedShrank >= minPass &&
      fedBeatStarved === seeds.length;

    const note = eraseRefused > 0 ? " [ERASE refused]" : "";
    const summary =
      `fed med ${fmt(medFed, 0)} (grew>=1.5x: ${fedGrew}/${seeds.length}) vs ` +
      `starved med ${fmt(medStarved, 0)} (shrank<=0.5x: ${starvedShrank}/${seeds.length}) from ${startAdults}${note}`;

    return {
      name: this.name,
      pass,
      passRule: this.passRule,
      summary,
      metrics: { medFed, medStarved, fedGrew, starvedShrank, fedBeatStarved, eraseRefused },
      perSeed,
    };
  },
};

// ---------------------------------------------------------------------------
// 5. shock: remove ~half the ants, test whether population recovers
// ---------------------------------------------------------------------------
function removeHalfAnts(world, antsBuf, statsBuf, nest) {
  const popPre = getAlive(world, 0, statsBuf);
  const targetAlive = Math.round(popPre * 0.5);
  const radii = [40, 25, 16, 10, 6, 3, 1.5];
  let removeRefused = 0;

  for (let round = 0; round < 30; round++) {
    const alive = getAlive(world, 0, statsBuf);
    if (alive <= targetAlive) break;
    const need = alive - targetAlive;
    const count = world.readAnts(antsBuf);
    if (count === 0) break;

    const list = [];
    for (let i = 0; i < count; i++) {
      const o = i * ANT_STRIDE;
      if (Math.round(antsBuf[o + 4]) !== 0) continue;
      const x = antsBuf[o];
      const y = antsBuf[o + 1];
      const state = Math.round(antsBuf[o + 3]);
      const dist = Math.hypot(x - nest.x, y - nest.y);
      list.push({ x, y, outside: state !== ANT_STATE.NEST ? 1 : 0, dist });
    }
    if (list.length === 0) break;

    list.sort((a, b) => b.outside - a.outside || b.dist - a.dist);

    const budget = need + Math.max(2, Math.floor(popPre * 0.03));
    const chosen = [];
    let estRemoved = 0;

    for (const cand of list) {
      if (chosen.length >= 6 || estRemoved >= need) break;
      if (chosen.some((c) => Math.hypot(cand.x - c.x, cand.y - c.y) <= c.r + 16)) continue;

      let bestR = radii[radii.length - 1];
      let bestHits = 0;
      for (const r of radii) {
        let hits = 0;
        for (const other of list) {
          if (Math.hypot(other.x - cand.x, other.y - cand.y) <= r) hits++;
        }
        if (hits <= budget - estRemoved) {
          bestR = r;
          bestHits = hits;
          break;
        }
        bestHits = hits;
      }
      if (estRemoved > 0 && estRemoved + bestHits > budget) continue;
      chosen.push({ x: cand.x, y: cand.y, r: bestR });
      estRemoved += bestHits;
    }

    let anyAccepted = false;
    if (chosen.length === 0) {
      if (world.input(INPUT.REMOVE_ANTS, list[0].x, list[0].y, 2)) anyAccepted = true;
      else removeRefused++;
    } else {
      for (const c of chosen) {
        if (world.input(INPUT.REMOVE_ANTS, c.x, c.y, c.r)) anyAccepted = true;
        else removeRefused++;
      }
    }
    if (!anyAccepted) break;
    world.step(1);
  }

  const popAfter = getAlive(world, 0, statsBuf);
  return {
    popPre,
    popAfter,
    removedFrac: popPre > 0 ? (popPre - popAfter) / popPre : 0,
    removeRefused,
  };
}

export const shockScenario = {
  name: "shock",
  passRule:
    "median removedFrac in [0.35, 0.75]; median popEnd/popPre >= 0.85; net regrowth (popEnd > popAfter) in >= 80% seeds; 0 extinctions",
  run(engine, { seeds = FULL_SEEDS, quick = false } = {}) {
    const { width, height, foodDist, margin } = worldDims(quick);
    const preTicks = quick ? 1800 : 3600;
    const recoverTicks = quick ? 3600 : 5400;
    const maxAnts = 2000;
    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    const statsBuf = new Float32Array(STATS_LEN);
    const perSeed = [];
    let removeRefused = 0;

    for (const seed of seeds) {
      const w = createOrThrow(engine, {
        seed,
        width,
        height,
        maxAnts,
        colonies: 1,
      });
      w.set(0, SETTING.START_ADULTS, 150);
      w.set(0, SETTING.FOOD_SPAWN, 0.5);
      const nest = findNest(w, 0);
      const [s1, s2] = pickTwoFoodSites(nest, w.width, w.height, Math.min(160, foodDist), margin);
      w.input(INPUT.ADD_FOOD, s1.x, s1.y, 20000);
      w.input(INPUT.ADD_FOOD, s2.x, s2.y, 20000);

      w.step(preTicks);
      const shock = removeHalfAnts(w, antsBuf, statsBuf, nest);
      removeRefused += shock.removeRefused;
      w.step(recoverTicks);
      const popEnd = getAlive(w, 0, statsBuf);
      w.free();

      perSeed.push({
        seed,
        popPre: shock.popPre,
        popAfter: shock.popAfter,
        removedFrac: shock.removedFrac,
        popEnd,
        recoveryRatio: shock.popPre > 0 ? popEnd / shock.popPre : 0,
        regrew: popEnd > shock.popAfter,
        extinct: popEnd === 0,
      });
    }

    const medPre = median(perSeed.map((r) => r.popPre));
    const medAfter = median(perSeed.map((r) => r.popAfter));
    const medRemoved = median(perSeed.map((r) => r.removedFrac));
    const medEnd = median(perSeed.map((r) => r.popEnd));
    const medRec = median(perSeed.map((r) => r.recoveryRatio));
    const regrewCount = perSeed.filter((r) => r.regrew).length;
    const extinctCount = perSeed.filter((r) => r.extinct).length;
    const minRegrew = Math.ceil(seeds.length * 0.8);

    const pass =
      medRemoved >= 0.35 &&
      medRemoved <= 0.75 &&
      medRec >= 0.85 &&
      regrewCount >= minRegrew &&
      extinctCount === 0;

    const note = removeRefused > 0 ? " [REMOVE_ANTS refused]" : "";
    const summary =
      `pre med ${fmt(medPre, 0)} -> shock ${fmt(medAfter, 0)} (-${fmt(medRemoved * 100, 1)}%) -> ` +
      `end ${fmt(medEnd, 0)} (rec ${fmt(medRec * 100, 1)}%, regrew ${regrewCount}/${seeds.length}, extinct ${extinctCount})${note}`;

    return {
      name: this.name,
      pass,
      passRule: this.passRule,
      summary,
      metrics: { medPre, medAfter, medRemoved, medEnd, medRec, regrewCount, extinctCount, removeRefused },
      perSeed,
    };
  },
};

// ---------------------------------------------------------------------------
// 6. inherit: mean genes move under selection vs random-parent control (key 9 = 1)
// ---------------------------------------------------------------------------
export const inheritScenario = {
  name: "inherit",
  passRule:
    "med meanGen >= 3.0 in both arms & >= 80% survive; ||mean(dSel) - mean(dCtrl)||_2 >= 0.05; ||mean(dSel)||_2 > 1.5 * ||mean(dCtrl)||_2; >= 80% seeds match top-gene sign",
  run(engine, { seeds = FULL_SEEDS, quick = false } = {}) {
    const { width, height, foodDist, margin } = worldDims(quick);
    const ticks = quick ? 5400 : 12000; // 3 min quick, 6.7 min full
    const maxAnts = 1000;
    const statsBuf = new Float32Array(STATS_LEN);
    const perSeed = [];

    const runArm = (seed, randomParents) => {
      const w = createOrThrow(engine, {
        seed,
        width,
        height,
        maxAnts,
        colonies: 1,
      });
      w.set(0, SETTING.START_ADULTS, 100);
      w.set(0, SETTING.FOOD_SPAWN, 0.4);
      w.set(0, SETTING.MUTATION_RATE, 0.15);
      w.set(0, SETTING.RANDOM_PARENTS, randomParents);
      const nest = findNest(w, 0);
      const [s1, s2] = pickTwoFoodSites(nest, w.width, w.height, foodDist, margin);
      w.input(INPUT.ADD_FOOD, s1.x, s1.y, 20000);
      w.input(INPUT.ADD_FOOD, s2.x, s2.y, 20000);

      readStatsOrThrow(w, 0, statsBuf);
      const g0 = Array.from(statsBuf.subarray(STAT.GENE_0, STAT.GENE_7 + 1));

      w.step(ticks);
      readStatsOrThrow(w, 0, statsBuf);
      const gEnd = Array.from(statsBuf.subarray(STAT.GENE_0, STAT.GENE_7 + 1));
      const alive = statsBuf[STAT.ANTS_ALIVE];
      const meanGen = statsBuf[STAT.MEAN_GENERATION];
      const highGen = statsBuf[STAT.HIGHEST_GENERATION];
      const delivered = statsBuf[STAT.TOTAL_FOOD_DELIVERED];
      w.free();

      const delta = gEnd.map((v, i) => v - g0[i]);
      return { g0, gEnd, delta, alive, meanGen, highGen, delivered };
    };

    for (const seed of seeds) {
      const sel = runArm(seed, 0);
      const ctrl = runArm(seed, 1);
      perSeed.push({
        seed,
        sel,
        ctrl,
        diff: sel.delta.map((v, i) => v - ctrl.delta[i]),
      });
    }

    const meanDeltaSel = [];
    const meanDeltaCtrl = [];
    const meanDiff = [];
    for (let g = 0; g < 8; g++) {
      const dSel = mean(perSeed.map((r) => r.sel.delta[g]));
      const dCtrl = mean(perSeed.map((r) => r.ctrl.delta[g]));
      meanDeltaSel.push(dSel);
      meanDeltaCtrl.push(dCtrl);
      meanDiff.push(dSel - dCtrl);
    }

    const dirShiftSel = l2Norm(meanDeltaSel);
    const dirShiftCtrl = l2Norm(meanDeltaCtrl);
    const selVsCtrlDiff = l2Norm(meanDiff);

    let topGene = 0;
    for (let g = 1; g < 8; g++) {
      if (Math.abs(meanDiff[g]) > Math.abs(meanDiff[topGene])) topGene = g;
    }
    const topSign = Math.sign(meanDiff[topGene]);
    const sameSignSeeds =
      topSign === 0
        ? 0
        : perSeed.filter((r) => Math.sign(r.diff[topGene]) === topSign).length;

    const medGenSel = median(perSeed.map((r) => r.sel.meanGen));
    const medGenCtrl = median(perSeed.map((r) => r.ctrl.meanGen));
    const medHighGenSel = median(perSeed.map((r) => r.sel.highGen));
    const survSel = perSeed.filter((r) => r.sel.alive > 0).length;
    const survCtrl = perSeed.filter((r) => r.ctrl.alive > 0).length;
    const medDelivSel = median(perSeed.map((r) => r.sel.delivered));
    const medDelivCtrl = median(perSeed.map((r) => r.ctrl.delivered));
    const minSeeds = Math.ceil(seeds.length * 0.8);

    const pass =
      medGenSel >= 3.0 &&
      medGenCtrl >= 3.0 &&
      survSel >= minSeeds &&
      survCtrl >= minSeeds &&
      selVsCtrlDiff >= 0.05 &&
      dirShiftSel > 1.5 * dirShiftCtrl &&
      sameSignSeeds >= minSeeds;

    const summary =
      `gen med ${fmt(medGenSel, 1)}/${fmt(medGenCtrl, 1)} (max ${fmt(medHighGenSel, 0)}), ` +
      `dirShift sel=${fmt(dirShiftSel, 3)} ctrl=${fmt(dirShiftCtrl, 3)} diff=${fmt(selVsCtrlDiff, 3)}, ` +
      `top gene ${GENE_NAMES[topGene]} ${meanDiff[topGene] >= 0 ? "+" : ""}${fmt(meanDiff[topGene], 3)} (${sameSignSeeds}/${seeds.length}), ` +
      `deliv med ${fmt(medDelivSel, 0)} vs ${fmt(medDelivCtrl, 0)}`;

    return {
      name: this.name,
      pass,
      passRule: this.passRule,
      summary,
      metrics: {
        medGenSel,
        medGenCtrl,
        medHighGenSel,
        survSel,
        survCtrl,
        dirShiftSel,
        dirShiftCtrl,
        selVsCtrlDiff,
        topGene: GENE_NAMES[topGene],
        topGeneDiff: meanDiff[topGene],
        sameSignSeeds,
        meanDeltaSel,
        meanDeltaCtrl,
        meanDiff,
        medDelivSel,
        medDelivCtrl,
      },
      perSeed,
    };
  },
};

export const ALL_SCENARIOS = [
  determinismScenario,
  trailScenario,
  rerouteScenario,
  switchScenario,
  growthScenario,
  shockScenario,
  inheritScenario,
];
