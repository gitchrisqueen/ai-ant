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
  assertAddFood,
  assertAddWalls,
  assertEraseAllFood,
  assertEraseFoodAt,
  assertNoSpawnedFood,
  assertScentFieldPresent,
  assertScentFieldZero,
  assertSet,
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

// Bumped whenever scenario pass rules or intervention checks change so old and
// new results are never mixed.
export const RULES_VERSION = 5;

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
      let site;
      let ticksA;
      let hashA;
      try {
        const nest = findNest(a, 0);
        site = pickFoodSite(nest, a.width, a.height, foodDist, margin);
        a.step(preTicks);
        assertAddFood(a, site.x, site.y, 150, "determinism food A");
        assertSet(a, 0, SETTING.SCENT_STRENGTH, 1.2, "SCENT_STRENGTH");
        ticksA = a.step(postTicks);
        hashA = a.hash();
      } finally {
        a.free();
      }

      // World B: N single steps
      const b = createOrThrow(engine, opts);
      let ticksB = 0;
      let hashB;
      try {
        for (let i = 0; i < preTicks; i++) b.step(1);
        assertAddFood(b, site.x, site.y, 150, "determinism food B");
        assertSet(b, 0, SETTING.SCENT_STRENGTH, 1.2, "SCENT_STRENGTH");
        for (let i = 0; i < postTicks; i++) ticksB = b.step(1);
        hashB = b.hash();
      } finally {
        b.free();
      }

      // World C: repeat batched run
      const c = createOrThrow(engine, opts);
      let hashC;
      try {
        c.step(preTicks);
        assertAddFood(c, site.x, site.y, 150, "determinism food C");
        assertSet(c, 0, SETTING.SCENT_STRENGTH, 1.2, "SCENT_STRENGTH");
        c.step(postTicks);
        hashC = c.hash();
      } finally {
        c.free();
      }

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

    return {
      name: this.name,
      rulesVersion: RULES_VERSION,
      pass,
      passRule: this.passRule,
      summary,
      perSeed,
    };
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

    const runOne = (seed, scentStrength) => {
      const w = createOrThrow(engine, {
        seed,
        width,
        height,
        maxAnts,
        colonies: 1,
      });
      try {
        assertSet(w, 0, SETTING.START_ADULTS, 200, "START_ADULTS", statsBuf);
        assertSet(w, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
        assertSet(w, 0, SETTING.SCENT_STRENGTH, scentStrength, "SCENT_STRENGTH");
        const nest = findNest(w, 0);
        assertEraseAllFood(w, "trail clear starting food");
        const food = pickFoodSite(nest, w.width, w.height, foodDist, margin);
        assertAddFood(w, food.x, food.y, 20000, "trail single food source");

        const corridor = [
          { ax: nest.x, ay: nest.y, bx: food.x, by: food.y, halfWidth: corridorHalfWidth },
        ];

        w.step(sampleStart);
        if (scentStrength === 0) {
          assertScentFieldZero(w, 0);
        }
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

        if (scentStrength === 0) {
          assertScentFieldZero(w, 0);
        } else {
          assertScentFieldPresent(w, 0);
        }
        assertNoSpawnedFood(w, 1, "trail FOOD_SPAWN=0");

        readStatsOrThrow(w, 0, statsBuf);
        const delivered = statsBuf[STAT.TOTAL_FOOD_DELIVERED];
        const alive = statsBuf[STAT.ANTS_ALIVE];

        return {
          corridorShare: totalOutside > 0 ? totalInCorridor / totalOutside : 0,
          delivered,
          alive,
        };
      } finally {
        w.free();
      }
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

    const summary =
      `corridor med ${fmt(medScent * 100, 1)}% vs ctrl ${fmt(medCtrl * 100, 1)}% ` +
      `(${fmt(ratio, 2)}x, delta ${fmt(medDelta * 100, 1)}pp), wins ${wins}/${seeds.length}, ` +
      `deliv med ${fmt(medDeliv, 0)} vs ${fmt(medCtrlDeliv, 0)}`;

    return {
      name: this.name,
      rulesVersion: RULES_VERSION,
      pass,
      passRule: this.passRule,
      summary,
      metrics: { medScent, medCtrl, medDelta, ratio, wins, medDeliv, medCtrlDeliv },
      perSeed,
    };
  },
};

// ---------------------------------------------------------------------------
// 2. reroute: wall across busy trail hurts deliveries, then deliveries recover
// ---------------------------------------------------------------------------
export const rerouteScenario = {
  name: "reroute",
  passRule:
    "med preRate >= 15/30s; wall crosses active trail (med preBand >= 10%, >= 5% in >= 80% seeds); med wallIntrusion < 2%; clear drop vs paired no-wall control (med drop/ctrl <= 70%, drop < ctrl in >= 80% seeds); recovery (med post > drop, med post/pre >= 35%, post >= 10/30s in >= 70% seeds, and rebound in >= 80% seeds: post > drop with post/ctrlPost > drop/ctrlDrop); the whole wall must be placed and the control must match the treated world up to the wall",
  run(engine, { seeds = FULL_SEEDS, quick = false } = {}) {
    const { width, height, foodDist, margin, wallHalf } = worldDims(quick);
    const winTicks = 900; // 30 simulated seconds
    const dropWinTicks = 450; // immediate 15 s shock window right after wall lands
    const preEnd = quick ? 1800 : 2700;
    const preMeasureStart = preEnd - winTicks;
    const postDuration = quick ? 2700 : 3600;
    const recoverWindowTicks = quick ? 900 : 1800;
    const sampleEvery = 60;
    const wallRadius = 14;
    const maxAnts = 1000;
    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    const statsBuf = new Float32Array(STATS_LEN);
    const perSeed = [];

    const setupWorld = (seed) => {
      const w = createOrThrow(engine, {
        seed,
        width,
        height,
        maxAnts,
        colonies: 1,
      });
      try {
        assertSet(w, 0, SETTING.START_ADULTS, 200, "START_ADULTS", statsBuf);
        assertSet(w, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
        const nest = findNest(w, 0);
        assertEraseAllFood(w, "reroute clear starting food");
        const food = pickFoodSite(nest, w.width, w.height, foodDist, margin);
        assertAddFood(w, food.x, food.y, 25000, "reroute food source");
        return { w, nest, food };
      } catch (err) {
        w.free();
        throw err;
      }
    };

    const buildWallSpecs = (nest, food, w) => {
      const dx = food.x - nest.x;
      const dy = food.y - nest.y;
      const len = Math.hypot(dx, dy);
      const px = -dy / len;
      const py = dx / len;
      const mx = (nest.x + food.x) / 2;
      const my = (nest.y + food.y) / 2;
      const stepDist = 16;
      const walls = [];
      for (let off = -wallHalf; off <= wallHalf; off += stepDist) {
        const wx = mx + px * off;
        const wy = my + py * off;
        if (wx >= 32 && wx <= w.width - 32 && wy >= 32 && wy <= w.height - 32) {
          walls.push({ x: wx, y: wy, r: wallRadius });
        }
      }
      return walls;
    };

    const countAntsNearWalls = (w, walls, r2) => {
      const n = w.readAnts(antsBuf);
      let outside = 0;
      let hits = 0;
      for (let i = 0; i < n; i++) {
        const o = i * ANT_STRIDE;
        if (Math.round(antsBuf[o + 4]) !== 0) continue;
        if (Math.round(antsBuf[o + 3]) === ANT_STATE.NEST) continue;
        outside++;
        const ax = antsBuf[o];
        const ay = antsBuf[o + 1];
        for (let j = 0; j < walls.length; j++) {
          const ddx = ax - walls[j].x;
          const ddy = ay - walls[j].y;
          if (ddx * ddx + ddy * ddy < r2) {
            hits++;
            break;
          }
        }
      }
      return { outside, hits };
    };

    for (const seed of seeds) {
      // Treatment arm: wall placed at preEnd
      const { w, nest, food } = setupWorld(seed);
      let preRate;
      let deliveredAtWall;
      let preWallBandShare;
      let dropRate;
      let postRate;
      let wallIntrusion;
      try {
        const walls = buildWallSpecs(nest, food, w);
        const expectedWalls = Math.floor((2 * wallHalf) / 16) + 1;
        if (walls.length !== expectedWalls) {
          throw new Error(
            `Intervention failed: reroute wall is incomplete (${walls.length}/${expectedWalls} circles fit inside the world)`,
          );
        }
        const bandR2 = (wallRadius + 8) * (wallRadius + 8);
        const innerR2 = (wallRadius - 2) * (wallRadius - 2);

        w.step(preMeasureStart);
        const dPreStart = getDelivered(w, 0, statsBuf);
        let preOut = 0;
        let preBandHits = 0;
        for (let t = 0; t < winTicks; t += sampleEvery) {
          const stepN = Math.min(sampleEvery, winTicks - t);
          w.step(stepN);
          const s = countAntsNearWalls(w, walls, bandR2);
          preOut += s.outside;
          preBandHits += s.hits;
        }
        const dAtWall = getDelivered(w, 0, statsBuf);
        preRate = dAtWall - dPreStart; // per 30s
        deliveredAtWall = dAtWall;
        preWallBandShare = preOut > 0 ? preBandHits / preOut : 0;

        assertAddWalls(w, walls, "reroute barrier wall");

        // Immediate post-wall drop window (normalized to per 30s)
        w.step(dropWinTicks);
        const dDropEnd = getDelivered(w, 0, statsBuf);
        dropRate = ((dDropEnd - dAtWall) / dropWinTicks) * winTicks;

        // Advance to start of final recovery window
        const midSkip = postDuration - dropWinTicks - recoverWindowTicks;
        if (midSkip > 0) w.step(midSkip);
        const dRecStart = getDelivered(w, 0, statsBuf);

        let sampledOutside = 0;
        let insideWall = 0;
        for (let t = 0; t < recoverWindowTicks; t += sampleEvery) {
          const stepN = Math.min(sampleEvery, recoverWindowTicks - t);
          w.step(stepN);
          const s = countAntsNearWalls(w, walls, innerR2);
          sampledOutside += s.outside;
          insideWall += s.hits;
        }
        const dEnd = getDelivered(w, 0, statsBuf);
        postRate = ((dEnd - dRecStart) / recoverWindowTicks) * winTicks; // normalized per 30s
        wallIntrusion = sampledOutside > 0 ? insideWall / sampledOutside : 0;
        assertNoSpawnedFood(w, 1, "reroute FOOD_SPAWN=0");
      } finally {
        w.free();
      }

      // Paired no-wall control on the exact same seed
      const { w: ctrl } = setupWorld(seed);
      let ctrlDropRate;
      let ctrlPostRate;
      try {
        ctrl.step(preEnd);
        const cAtWall = getDelivered(ctrl, 0, statsBuf);
        if (cAtWall !== deliveredAtWall) {
          throw new Error(
            `Control failed: seed ${seed} no-wall world delivered ${cAtWall} by the wall tick, treated world ${deliveredAtWall}`,
          );
        }
        ctrl.step(dropWinTicks);
        const cDropEnd = getDelivered(ctrl, 0, statsBuf);
        ctrlDropRate = ((cDropEnd - cAtWall) / dropWinTicks) * winTicks;

        const midSkip = postDuration - dropWinTicks - recoverWindowTicks;
        if (midSkip > 0) ctrl.step(midSkip);
        const cRecStart = getDelivered(ctrl, 0, statsBuf);
        ctrl.step(recoverWindowTicks);
        const cEnd = getDelivered(ctrl, 0, statsBuf);
        ctrlPostRate = ((cEnd - cRecStart) / recoverWindowTicks) * winTicks;
        assertNoSpawnedFood(ctrl, 1, "reroute control FOOD_SPAWN=0");
      } finally {
        ctrl.free();
      }

      const dropVsCtrl = ctrlDropRate > 0 ? dropRate / ctrlDropRate : 1;
      const recoveryRatio = preRate > 0 ? postRate / preRate : 0;
      const recoveryVsCtrl = ctrlPostRate > 0 ? postRate / ctrlPostRate : 0;

      perSeed.push({
        seed,
        preRate,
        preWallBandShare,
        dropRate,
        ctrlDropRate,
        dropVsCtrl,
        postRate,
        ctrlPostRate,
        recoveryRatio,
        recoveryVsCtrl,
        wallIntrusion,
        crossedTrail: preWallBandShare >= 0.05,
        hurt: dropRate < ctrlDropRate,
        recovered: postRate >= 10,
        rebounded: postRate > dropRate && recoveryVsCtrl > dropVsCtrl,
      });
    }

    const medPre = median(perSeed.map((r) => r.preRate));
    const medPreBand = median(perSeed.map((r) => r.preWallBandShare));
    const medDrop = median(perSeed.map((r) => r.dropRate));
    const medCtrlDrop = median(perSeed.map((r) => r.ctrlDropRate));
    const medDropVsCtrl = median(perSeed.map((r) => r.dropVsCtrl));
    const medPost = median(perSeed.map((r) => r.postRate));
    const medRatio = median(perSeed.map((r) => r.recoveryRatio));
    const medWallIntrusion = median(perSeed.map((r) => r.wallIntrusion));
    const crossedSeeds = perSeed.filter((r) => r.crossedTrail).length;
    const hurtSeeds = perSeed.filter((r) => r.hurt).length;
    const recSeeds = perSeed.filter((r) => r.recovered).length;
    const reboundSeeds = perSeed.filter((r) => r.rebounded).length;
    const min80 = Math.ceil(seeds.length * 0.8);
    const minRecSeeds = Math.ceil(seeds.length * 0.7);

    const pass =
      medPre >= 15 &&
      medPreBand >= 0.10 &&
      crossedSeeds >= min80 &&
      medWallIntrusion < 0.02 &&
      medDropVsCtrl <= 0.70 &&
      hurtSeeds >= min80 &&
      medPost > medDrop &&
      medRatio >= 0.35 &&
      recSeeds >= minRecSeeds &&
      reboundSeeds >= min80;

    const noteStr = medWallIntrusion >= 0.02 ? " [ants walk through walls]" : "";

    const summary =
      `pre ${fmt(medPre, 0)}/30s (band ${fmt(medPreBand * 100, 1)}%) -> ` +
      `drop ${fmt(medDrop, 0)} vs ctrl ${fmt(medCtrlDrop, 0)} (${fmt(medDropVsCtrl * 100, 1)}%, hurt ${hurtSeeds}/${seeds.length}) -> ` +
      `post ${fmt(medPost, 1)}/30s (rec ${fmt(medRatio * 100, 1)}%, wallIn ${fmt(medWallIntrusion * 100, 1)}%, >=10 in ${recSeeds}/${seeds.length}, rebound ${reboundSeeds}/${seeds.length})${noteStr}`;

    return {
      name: this.name,
      rulesVersion: RULES_VERSION,
      pass,
      passRule: this.passRule,
      summary,
      metrics: {
        medPre,
        medPreBand,
        crossedSeeds,
        medDrop,
        medCtrlDrop,
        medDropVsCtrl,
        hurtSeeds,
        medPost,
        medRatio,
        medWallIntrusion,
        recSeeds,
        reboundSeeds,
      },
      perSeed,
    };
  },
};

// ---------------------------------------------------------------------------
// 3. switch: food moves from A to B, traffic moves with it AND scent beats scent=0
// ---------------------------------------------------------------------------
export const switchScenario = {
  name: "switch",
  passRule:
    "scent arm flips A->B (before A>B in >= 80% seeds, med A-B >= 5pp; after B>A in >= 80% seeds, med B-A >= 5pp; med post deliv >= 15) AND beats paired scent=0 control on B after switch (med B_scent - med B_ctrl >= +10pp, median paired gain >= +10pp, scent > ctrl in >= 80% seeds); the two claims 'responds to moved food' and 'scent adds' are printed separately and both are required",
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

    const runArm = (seed, scentStrength) => {
      const w = createOrThrow(engine, {
        seed,
        width,
        height,
        maxAnts,
        colonies: 1,
      });
      try {
        assertSet(w, 0, SETTING.START_ADULTS, 200, "START_ADULTS", statsBuf);
        assertSet(w, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
        assertSet(w, 0, SETTING.SCENT_STRENGTH, scentStrength, "SCENT_STRENGTH");
        const nest = findNest(w, 0);
        assertEraseAllFood(w, "switch clear starting food");
        const [siteA, siteB] = pickTwoFoodSites(nest, w.width, w.height, foodDist, margin);
        assertAddFood(w, siteA.x, siteA.y, 20000, "switch food A");

        const corridors = [
          { ax: nest.x, ay: nest.y, bx: siteA.x, by: siteA.y, halfWidth: corridorHalfWidth, pad: 15 },
          { ax: nest.x, ay: nest.y, bx: siteB.x, by: siteB.y, halfWidth: corridorHalfWidth, pad: 15 },
        ];

        // Phase 1: food at A
        w.step(phase1SampleStart);
        if (scentStrength === 0) assertScentFieldZero(w, 0);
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

        // Switch food from A to B (without wiping scent) and verify both changes
        assertEraseFoodAt(w, siteA.x, siteA.y, 60, "switch erase food A");
        assertAddFood(w, siteB.x, siteB.y, 20000, "switch add food B");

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
        if (scentStrength === 0) assertScentFieldZero(w, 0);
        else assertScentFieldPresent(w, 0);
        assertNoSpawnedFood(w, 1, "switch FOOD_SPAWN=0");
        const shareA2 = out2 > 0 ? hitA2 / out2 : 0;
        const shareB2 = out2 > 0 ? hitB2 / out2 : 0;
        const delivAfter = getDelivered(w, 0, statsBuf) - delivAtSwitch;

        return { shareA1, shareB1, shareA2, shareB2, delivAfter };
      } finally {
        w.free();
      }
    };

    for (const seed of seeds) {
      const scent = runArm(seed, 1.0);
      const ctrl = runArm(seed, 0.0);
      perSeed.push({
        seed,
        shareA1: scent.shareA1,
        shareB1: scent.shareB1,
        diffBefore: scent.shareA1 - scent.shareB1,
        shareA2: scent.shareA2,
        shareB2: scent.shareB2,
        diffAfter: scent.shareB2 - scent.shareA2,
        delivAfter: scent.delivAfter,
        ctrlShareA2: ctrl.shareA2,
        ctrlShareB2: ctrl.shareB2,
        ctrlDelivAfter: ctrl.delivAfter,
        scentGainB: scent.shareB2 - ctrl.shareB2,
        scentBeatCtrl: scent.shareB2 > ctrl.shareB2,
      });
    }

    const medDiffBefore = median(perSeed.map((r) => r.diffBefore));
    const medDiffAfter = median(perSeed.map((r) => r.diffAfter));
    const medA1 = median(perSeed.map((r) => r.shareA1));
    const medB1 = median(perSeed.map((r) => r.shareB1));
    const medA2 = median(perSeed.map((r) => r.shareA2));
    const medB2 = median(perSeed.map((r) => r.shareB2));
    const medCtrlB2 = median(perSeed.map((r) => r.ctrlShareB2));
    const medScentGainB = median(perSeed.map((r) => r.scentGainB));
    const medDelivAfter = median(perSeed.map((r) => r.delivAfter));
    const medCtrlDelivAfter = median(perSeed.map((r) => r.ctrlDelivAfter));
    const preferA = perSeed.filter((r) => r.shareA1 > r.shareB1).length;
    const preferB = perSeed.filter((r) => r.shareB2 > r.shareA2).length;
    const scentWinsB = perSeed.filter((r) => r.scentBeatCtrl).length;
    const minWins = Math.ceil(seeds.length * 0.8);

    const movedFoodOk =
      preferA >= minWins &&
      medDiffBefore >= 0.05 &&
      preferB >= minWins &&
      medDiffAfter >= 0.05 &&
      medDelivAfter >= 15;
    const scentAddedOk =
      medB2 - medCtrlB2 >= 0.10 && medScentGainB >= 0.10 && scentWinsB >= minWins;
    const pass = movedFoodOk && scentAddedOk;

    const summary =
      `before A=${fmt(medA1 * 100, 1)}% B=${fmt(medB1 * 100, 1)}% (${preferA}/${seeds.length}) -> ` +
      `after A=${fmt(medA2 * 100, 1)}% B=${fmt(medB2 * 100, 1)}% vs noScent B=${fmt(medCtrlB2 * 100, 1)}% ` +
      `(scent +${fmt((medB2 - medCtrlB2) * 100, 1)}pp, wins ${scentWinsB}/${seeds.length}), ` +
      `deliv ${fmt(medDelivAfter, 0)} vs ${fmt(medCtrlDelivAfter, 0)}; ` +
      `responds to moved food: ${movedFoodOk ? "yes" : "no"}, scent adds: ${scentAddedOk ? "yes" : "no"}`;

    return {
      name: this.name,
      rulesVersion: RULES_VERSION,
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
        medCtrlB2,
        medScentGainB,
        scentWinsB,
        movedFoodOk,
        scentAddedOk,
        medDelivAfter,
        medCtrlDelivAfter,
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

    for (const seed of seeds) {
      // Fed world
      const fed = createOrThrow(engine, {
        seed,
        width,
        height,
        maxAnts,
        colonies: 1,
      });
      let fedStart;
      let fedEnd;
      let fedBirths;
      let fedDeaths;
      let fedDeliv;
      try {
        assertSet(fed, 0, SETTING.START_ADULTS, startAdults, "START_ADULTS", statsBuf);
        assertSet(fed, 0, SETTING.FOOD_SPAWN, 0.5, "FOOD_SPAWN");
        const nestFed = findNest(fed, 0);
        const [s1, s2] = pickTwoFoodSites(nestFed, fed.width, fed.height, Math.min(150, foodDist), margin);
        assertAddFood(fed, s1.x, s1.y, 20000, "growth fed food 1");
        assertAddFood(fed, s2.x, s2.y, 20000, "growth fed food 2");
        fedStart = getAlive(fed, 0, statsBuf);
        fed.step(ticks);
        readStatsOrThrow(fed, 0, statsBuf);
        fedEnd = statsBuf[STAT.ANTS_ALIVE];
        fedBirths = statsBuf[STAT.TOTAL_BIRTHS];
        fedDeaths = statsBuf[STAT.TOTAL_DEATHS];
        fedDeliv = statsBuf[STAT.TOTAL_FOOD_DELIVERED];
      } finally {
        fed.free();
      }

      // Starved world: zero food in the world, food spawn off
      const starved = createOrThrow(engine, {
        seed,
        width,
        height,
        maxAnts,
        colonies: 1,
      });
      let starvedStart;
      let starvedEnd;
      let starvedStore;
      let starvedDeaths;
      try {
        assertSet(starved, 0, SETTING.START_ADULTS, startAdults, "START_ADULTS", statsBuf);
        assertSet(starved, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
        assertEraseAllFood(starved, "growth starved clear all food");
        starvedStart = getAlive(starved, 0, statsBuf);
        starved.step(ticks);
        assertNoSpawnedFood(starved, 0, "growth starved FOOD_SPAWN=0");
        readStatsOrThrow(starved, 0, statsBuf);
        starvedEnd = statsBuf[STAT.ANTS_ALIVE];
        starvedStore = statsBuf[STAT.FOOD_STORED];
        starvedDeaths = statsBuf[STAT.TOTAL_DEATHS];
      } finally {
        starved.free();
      }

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

    const summary =
      `fed med ${fmt(medFed, 0)} (grew>=1.5x: ${fedGrew}/${seeds.length}) vs ` +
      `starved med ${fmt(medStarved, 0)} (shrank<=0.5x: ${starvedShrank}/${seeds.length}) from ${startAdults}`;

    return {
      name: this.name,
      rulesVersion: RULES_VERSION,
      pass,
      passRule: this.passRule,
      summary,
      metrics: { medFed, medStarved, fedGrew, starvedShrank, fedBeatStarved },
      perSeed,
    };
  },
};

// ---------------------------------------------------------------------------
// 5. shock: remove ~half the ants, test whether population recovers
// ---------------------------------------------------------------------------
function removeHalfAnts(world, antsBuf, statsBuf, nest) {
  const popPre = getAlive(world, 0, statsBuf);
  if (popPre <= 1) {
    throw new Error(`Intervention failed: shock cannot remove half of popPre=${popPre}`);
  }
  const targetAlive = Math.round(popPre * 0.5);
  const radii = [40, 25, 16, 10, 6, 3, 1.5];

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

    if (chosen.length === 0) {
      if (!world.input(INPUT.REMOVE_ANTS, list[0].x, list[0].y, 2)) {
        throw new Error("Intervention failed: input(REMOVE_ANTS) returned false");
      }
    } else {
      for (const c of chosen) {
        if (!world.input(INPUT.REMOVE_ANTS, c.x, c.y, c.r)) {
          throw new Error("Intervention failed: input(REMOVE_ANTS) returned false");
        }
      }
    }
    world.step(1);
  }

  const popAfter = getAlive(world, 0, statsBuf);
  if (popAfter >= popPre) {
    throw new Error(
      `Intervention failed: REMOVE_ANTS did not reduce population (pre=${popPre}, after=${popAfter})`,
    );
  }
  const removedFrac = (popPre - popAfter) / popPre;
  if (removedFrac < 0.35 || removedFrac > 0.75) {
    throw new Error(
      `Intervention failed: REMOVE_ANTS removed ${fmt(removedFrac * 100, 1)}% (pre=${popPre}, after=${popAfter}), need 35% to 75%`,
    );
  }
  return {
    popPre,
    popAfter,
    removedFrac,
  };
}

export const shockScenario = {
  name: "shock",
  passRule:
    "removedFrac in [0.35, 0.75] in every seed; median popEnd/popPre >= 0.85; net regrowth (popEnd > popAfter) in >= 80% seeds; 0 extinctions",
  run(engine, { seeds = FULL_SEEDS, quick = false } = {}) {
    const { width, height, foodDist, margin } = worldDims(quick);
    const preTicks = quick ? 1800 : 3600;
    const recoverTicks = quick ? 3600 : 5400;
    const maxAnts = 2000;
    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    const statsBuf = new Float32Array(STATS_LEN);
    const perSeed = [];

    for (const seed of seeds) {
      const w = createOrThrow(engine, {
        seed,
        width,
        height,
        maxAnts,
        colonies: 1,
      });
      try {
        assertSet(w, 0, SETTING.START_ADULTS, 150, "START_ADULTS", statsBuf);
        assertSet(w, 0, SETTING.FOOD_SPAWN, 0.5, "FOOD_SPAWN");
        const nest = findNest(w, 0);
        const [s1, s2] = pickTwoFoodSites(nest, w.width, w.height, Math.min(160, foodDist), margin);
        assertAddFood(w, s1.x, s1.y, 20000, "shock food 1");
        assertAddFood(w, s2.x, s2.y, 20000, "shock food 2");

        w.step(preTicks);
        const shock = removeHalfAnts(w, antsBuf, statsBuf, nest);
        w.step(recoverTicks);
        const popEnd = getAlive(w, 0, statsBuf);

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
      } finally {
        w.free();
      }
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

    const summary =
      `pre med ${fmt(medPre, 0)} -> shock ${fmt(medAfter, 0)} (-${fmt(medRemoved * 100, 1)}%) -> ` +
      `end ${fmt(medEnd, 0)} (rec ${fmt(medRec * 100, 1)}%, regrew ${regrewCount}/${seeds.length}, extinct ${extinctCount})`;

    return {
      name: this.name,
      rulesVersion: RULES_VERSION,
      pass,
      passRule: this.passRule,
      summary,
      metrics: { medPre, medAfter, medRemoved, medEnd, medRec, regrewCount, extinctCount },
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
      try {
        assertSet(w, 0, SETTING.START_ADULTS, 100, "START_ADULTS", statsBuf);
        assertSet(w, 0, SETTING.FOOD_SPAWN, 0.4, "FOOD_SPAWN");
        assertSet(w, 0, SETTING.MUTATION_RATE, 0.15, "MUTATION_RATE");
        assertSet(w, 0, SETTING.RANDOM_PARENTS, randomParents, "RANDOM_PARENTS");
        const nest = findNest(w, 0);
        const [s1, s2] = pickTwoFoodSites(nest, w.width, w.height, foodDist, margin);
        assertAddFood(w, s1.x, s1.y, 20000, "inherit food 1");
        assertAddFood(w, s2.x, s2.y, 20000, "inherit food 2");

        readStatsOrThrow(w, 0, statsBuf);
        const g0 = Array.from(statsBuf.subarray(STAT.GENE_0, STAT.GENE_7 + 1));

        w.step(ticks);
        readStatsOrThrow(w, 0, statsBuf);
        const gEnd = Array.from(statsBuf.subarray(STAT.GENE_0, STAT.GENE_7 + 1));
        const alive = statsBuf[STAT.ANTS_ALIVE];
        const meanGen = statsBuf[STAT.MEAN_GENERATION];
        const highGen = statsBuf[STAT.HIGHEST_GENERATION];
        const delivered = statsBuf[STAT.TOTAL_FOOD_DELIVERED];

        const delta = gEnd.map((v, i) => v - g0[i]);
        return { g0, gEnd, delta, alive, meanGen, highGen, delivered };
      } finally {
        w.free();
      }
    };

    for (const seed of seeds) {
      const sel = runArm(seed, 0);
      const ctrl = runArm(seed, 1);
      if (sel.gEnd.every((v, i) => v === ctrl.gEnd[i])) {
        throw new Error(
          `Intervention failed: seed ${seed} RANDOM_PARENTS=1 left the mean genes identical to RANDOM_PARENTS=0`,
        );
      }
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
      rulesVersion: RULES_VERSION,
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
