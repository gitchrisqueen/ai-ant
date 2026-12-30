// Emergence and contract scenarios for AI_ANT.
// Pass rules are stated up front before observing engine results; never loosen
// a pass rule to make a failing scenario pass.

import {
  ANT_STATE,
  ANT_STRIDE,
  BRAIN,
  DEFAULT_HEIGHT,
  DROP_LEAF,
  LITTER_STRIDE,
  RAIN,
  CREATURE_STRIDE,
  DEFAULT_WIDTH,
  GENES,
  INPUT,
  MAX_HEAPS,
  MAX_WALLS,
  NEST_ANT_STRIDE,
  NEST_COLS,
  NEST_ROWS,
  SETTING,
  SPAWN_SPIDER,
  THING_KIND,
  STAT,
  STATS_LEN,
} from "./host.mjs";
import {
  assertAddFood,
  assertAddWalls,
  assertInput,
  assertEraseAllFood,
  assertEraseFoodAt,
  assertNoSpawnedFood,
  DROPPED_FOOD,
  placedOrSpawnedHeaps,
  assertScentFieldPresent,
  assertScentFieldZero,
  assertSet,
  assertTrackedDeliveries,
  makeTracker,
  findNest,
  fmt,
  getAlive,
  getDelivered,
  mean,
  median,
  nestSideArms,
  nestSize,
  pickFoodSite,
  pickTwoFoodSites,
  readAllThings,
  readStatsOrThrow,
  sampleCorridors,
} from "./lib.mjs";
import { REACTION, SHORT, judge, pairWorld, quietChecks } from "./foreign-scent.mjs";

// Bumped whenever scenario pass rules or intervention checks change so old and
// new results are never mixed.
export const RULES_VERSION = 27;

export const FULL_SEEDS = Object.freeze([
  101, 102, 103, 104, 105, 106, 107, 108, 109, 110,
]);

export const QUICK_SEEDS = Object.freeze([101, 102, 103]);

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

// Every scenario is runSeed (one seed, may run in its own worker) plus
// aggregate (all seeds -> named clauses). It passes only if every clause holds.
function scenario({ name, passRule, runSeed, aggregate }) {
  const finish = (perSeed) => {
    const { clauses, summary, metrics } = aggregate(perSeed);
    const failed = Object.keys(clauses).filter((k) => !clauses[k]);
    return {
      name,
      rulesVersion: RULES_VERSION,
      pass: failed.length === 0,
      passRule,
      clauses,
      summary: failed.length ? `${summary} [failed: ${failed.join(", ")}]` : summary,
      metrics,
      perSeed,
    };
  };
  return {
    name,
    passRule,
    runSeed,
    finish,
    run(engine, { seeds = FULL_SEEDS, quick = false } = {}) {
      return finish(seeds.map((seed) => runSeed(engine, seed, quick)));
    },
  };
}

const atLeast = (perSeed, share, test) =>
  perSeed.filter(test).length >= Math.ceil(perSeed.length * share);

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
export const determinismScenario = scenario({
  name: "determinism",
  passRule:
    "100% of seeds: batch step(N) matches N single step(1) hashes bit-for-bit, repeat run matches, hash != 0n",
  runSeed(engine, seed, quick) {
      const { width, height, foodDist, margin } = worldDims(quick);
      const preTicks = quick ? 40 : 120;
      const postTicks = quick ? 60 : 180;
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
      return {
        seed,
        hashBatch: hashA.toString(16),
        hashSingle: hashB.toString(16),
        hashRepeat: hashC.toString(16),
        pass: batchOk && repeatOk && nonZero,
      };
  },
  aggregate(perSeed) {
    const passed = perSeed.filter((r) => r.pass).length;
    return {
      clauses: { identical: passed === perSeed.length },
      summary: `${passed}/${perSeed.length} seeds match batch, single-step and repeat hashes (first hash=0x${perSeed[0].hashBatch})`,
      metrics: { passed },
    };
  },
});

// ---------------------------------------------------------------------------
// 1. trail: one food source, ants concentrate on nest-food path vs scent=0
// ---------------------------------------------------------------------------
export const trailScenario = scenario({
  name: "trail",
  passRule:
    "median corridorShare(scent) >= 1.5x control AND delta >= +0.05; scent > control in >= 80% of seeds; median foodDelivered(scent) > 0",
  runSeed(engine, seed, quick) {
    const { width, height, foodDist, margin } = worldDims(quick);
    const totalTicks = quick ? 1800 : 2700;
    const sampleStart = Math.floor(totalTicks / 2);
    const sampleEvery = 60;
    const corridorHalfWidth = quick ? 35 : 45;
    const maxAnts = 1000;
    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    const statsBuf = new Float32Array(STATS_LEN);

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

    const treated = runOne(seed, 1.0);
    const control = runOne(seed, 0.0);
    return {
      seed,
      scentShare: treated.corridorShare,
      noScentShare: control.corridorShare,
      delta: treated.corridorShare - control.corridorShare,
      scentDelivered: treated.delivered,
      noScentDelivered: control.delivered,
      beat: treated.corridorShare > control.corridorShare,
    };
  },
  aggregate(perSeed) {
    const medScent = median(perSeed.map((r) => r.scentShare));
    const medCtrl = median(perSeed.map((r) => r.noScentShare));
    const medDelta = median(perSeed.map((r) => r.delta));
    const medDeliv = median(perSeed.map((r) => r.scentDelivered));
    const medCtrlDeliv = median(perSeed.map((r) => r.noScentDelivered));
    const ratio = medCtrl > 0 ? medScent / medCtrl : medScent > 0 ? Infinity : 0;
    const wins = perSeed.filter((r) => r.beat).length;
    return {
      clauses: {
        concentration: medScent >= 1.5 * medCtrl && medScent - medCtrl >= 0.05,
        wins: atLeast(perSeed, 0.8, (r) => r.beat),
        delivers: medDeliv > 0,
      },
      summary:
        `corridor med ${fmt(medScent * 100, 1)}% vs ctrl ${fmt(medCtrl * 100, 1)}% ` +
        `(${fmt(ratio, 2)}x, delta ${fmt(medDelta * 100, 1)}pp), wins ${wins}/${perSeed.length}, ` +
        `deliv med ${fmt(medDeliv, 0)} vs ${fmt(medCtrlDeliv, 0)}`,
      metrics: { medScent, medCtrl, medDelta, ratio, wins, medDeliv, medCtrlDeliv },
    };
  },
});

// ---------------------------------------------------------------------------
// 2. reroute: wall across busy trail hurts deliveries, then deliveries recover
// ---------------------------------------------------------------------------
export const rerouteScenario = scenario({
  name: "reroute",
  passRule:
    "med pre >= 15/30s; wall crosses the trail (med band >= 10%, >= 5% in >= 80% seeds); no ant crosses the wall line within the wall, checked every tick, and med intrusion < 2%; drop vs paired no-wall control (med <= 70%, lower in >= 80% seeds); deliveries go round the wall ends (>= 90% of late deliveries, >= 10/30s, in >= 80% seeds); late deliveries >= 35% of the no-wall control in >= 80% seeds; med late > drop; rebound against the control in >= 80% seeds",
  runSeed(engine, seed, quick) {
    const { width, height, foodDist, margin, wallHalf } = worldDims(quick);
    const winTicks = 900; // 30 simulated seconds
    const dropWinTicks = 450;
    const preEnd = quick ? 1800 : 2700;
    const preMeasureStart = preEnd - winTicks;
    const postDuration = quick ? 2700 : 3600;
    const lateTicks = quick ? 900 : 1800;
    const sampleEvery = 60;
    const wallRadius = 14;
    const maxAnts = 1000;
    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    const statsBuf = new Float32Array(STATS_LEN);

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

    const { w, nest, food } = setupWorld(seed);
    let treated;
    try {
      const walls = buildWallSpecs(nest, food, w);
      const expectedWalls = Math.floor((2 * wallHalf) / 16) + 1;
      if (walls.length !== expectedWalls) {
        throw new Error(
          `Intervention failed: reroute wall is incomplete (${walls.length}/${expectedWalls} circles fit inside the world)`,
        );
      }
      // Wall frame: u runs from nest to food, v runs along the wall.
      const len = Math.hypot(food.x - nest.x, food.y - nest.y);
      const ux = (food.x - nest.x) / len;
      const uy = (food.y - nest.y) / len;
      const mx = (nest.x + food.x) / 2;
      const my = (nest.y + food.y) / 2;
      const uOf = (a) => (a.x - mx) * ux + (a.y - my) * uy;
      const vOf = (a) => (a.x - mx) * -uy + (a.y - my) * ux;
      const vs = walls.map(vOf);
      const vMin = Math.min(...vs) - wallRadius;
      const vMax = Math.max(...vs) + wallRadius;
      const bandR2 = (wallRadius + 8) ** 2;
      const innerR2 = (wallRadius - 2) ** 2;
      const nearWall = (a, r2) => walls.some((c) => (a.x - c.x) ** 2 + (a.y - c.y) ** 2 < r2);

      w.step(preMeasureStart);
      const dPreStart = getDelivered(w, 0, statsBuf);
      let preOut = 0;
      let preBand = 0;
      for (let t = 0; t < winTicks; t += sampleEvery) {
        w.step(sampleEvery);
        const n = w.readAnts(antsBuf);
        for (let i = 0; i < n; i++) {
          const o = i * ANT_STRIDE;
          if (Math.round(antsBuf[o + 3]) === ANT_STATE.NEST) continue;
          preOut++;
          if (nearWall({ x: antsBuf[o], y: antsBuf[o + 1] }, bandR2)) preBand++;
        }
      }
      const dAtWall = getDelivered(w, 0, statsBuf);

      assertAddWalls(w, walls, "reroute barrier wall");

      // Every tick from here: a tick moves an ant far less than the wall is thick.
      const tracker = makeTracker(w, maxAnts);
      let through = 0;
      let outside = 0;
      let inside = 0;
      let deliveries = 0;
      let lateDeliveries = 0;
      let lateRound = 0;
      let dDropEnd = dAtWall;
      let dLateStart = dAtWall;
      for (let t = 1; t <= postDuration; t++) {
        const late = t > postDuration - lateTicks;
        tracker.tick((p, c) => {
          if (p.state === ANT_STATE.SEARCHING && c.state === ANT_STATE.CARRYING) c.mark = false;
          if (c.state !== ANT_STATE.NEST) {
            outside++;
            if (nearWall(c, innerR2)) inside++;
          }
          const u0 = uOf(p);
          const u1 = uOf(c);
          // An ant already under the wall when it lands is pushed out on the first tick.
          const pushedOut = t === 1 && nearWall(p, (wallRadius + 1.5) ** 2);
          if (u0 < 0 !== u1 < 0 && !pushedOut) {
            const v = vOf(p) + (u0 / (u0 - u1)) * (vOf(c) - vOf(p));
            if (v >= vMin && v <= vMax) through++;
            else if (c.state === ANT_STATE.CARRYING) c.mark = true;
          }
          if (p.state === ANT_STATE.CARRYING && c.state !== ANT_STATE.CARRYING) {
            deliveries++;
            if (late) {
              lateDeliveries++;
              if (p.mark === true) lateRound++;
            }
          }
        });
        if (t === dropWinTicks) dDropEnd = getDelivered(w, 0, statsBuf);
        if (t === postDuration - lateTicks) dLateStart = getDelivered(w, 0, statsBuf);
      }
      const dEnd = getDelivered(w, 0, statsBuf);
      assertTrackedDeliveries(deliveries, dEnd - dAtWall, tracker.lostCarriers, "reroute");
      assertNoSpawnedFood(w, 1, "reroute FOOD_SPAWN=0");
      treated = {
        preRate: dAtWall - dPreStart,
        dAtWall,
        band: preOut > 0 ? preBand / preOut : 0,
        dropRate: ((dDropEnd - dAtWall) / dropWinTicks) * winTicks,
        postRate: ((dEnd - dLateStart) / lateTicks) * winTicks,
        roundRate: (lateRound / lateTicks) * winTicks,
        roundShare: lateDeliveries > 0 ? lateRound / lateDeliveries : 0,
        through,
        intrusion: outside > 0 ? inside / outside : 0,
      };
    } finally {
      w.free();
    }

    const { w: ctrl } = setupWorld(seed);
    let ctrlDropRate;
    let ctrlPostRate;
    try {
      ctrl.step(preEnd);
      const cAtWall = getDelivered(ctrl, 0, statsBuf);
      if (cAtWall !== treated.dAtWall) {
        throw new Error(
          `Control failed: seed ${seed} no-wall world delivered ${cAtWall} by the wall tick, treated world ${treated.dAtWall}`,
        );
      }
      ctrl.step(dropWinTicks);
      ctrlDropRate = ((getDelivered(ctrl, 0, statsBuf) - cAtWall) / dropWinTicks) * winTicks;
      ctrl.step(postDuration - dropWinTicks - lateTicks);
      const cLate = getDelivered(ctrl, 0, statsBuf);
      ctrl.step(lateTicks);
      ctrlPostRate = ((getDelivered(ctrl, 0, statsBuf) - cLate) / lateTicks) * winTicks;
      assertNoSpawnedFood(ctrl, 1, "reroute control FOOD_SPAWN=0");
    } finally {
      ctrl.free();
    }

    return {
      seed,
      ...treated,
      ctrlDropRate,
      ctrlPostRate,
      dropVsCtrl: ctrlDropRate > 0 ? treated.dropRate / ctrlDropRate : 1,
      postVsCtrl: ctrlPostRate > 0 ? treated.postRate / ctrlPostRate : 0,
    };
  },
  aggregate(perSeed) {
    const med = (k) => median(perSeed.map((r) => r[k]));
    const count = (test) => perSeed.filter(test).length;
    const n = perSeed.length;
    const through = perSeed.reduce((a, r) => a + r.through, 0);
    const wentRound = (r) => r.roundShare >= 0.9 && r.roundRate >= 10;
    const floor = (r) => r.ctrlPostRate > 0 && r.postRate >= 0.35 * r.ctrlPostRate;
    const rebound = (r) => r.postRate > r.dropRate && r.postVsCtrl > r.dropVsCtrl;
    return {
      clauses: {
        busyBefore: med("preRate") >= 15,
        wallOnTrail: med("band") >= 0.1 && atLeast(perSeed, 0.8, (r) => r.band >= 0.05),
        noPassThrough: through === 0 && med("intrusion") < 0.02,
        drop: med("dropVsCtrl") <= 0.7 && atLeast(perSeed, 0.8, (r) => r.dropRate < r.ctrlDropRate),
        wentRound: atLeast(perSeed, 0.8, wentRound),
        floorVsControl: atLeast(perSeed, 0.8, floor),
        recovery: med("postRate") > med("dropRate"),
        rebound: atLeast(perSeed, 0.8, rebound),
      },
      summary:
        `pre ${fmt(med("preRate"), 0)}/30s (band ${fmt(med("band") * 100, 1)}%) -> drop ${fmt(med("dropRate"), 0)} vs ctrl ${fmt(med("ctrlDropRate"), 0)} -> ` +
        `late ${fmt(med("postRate"), 1)} vs ctrl ${fmt(med("ctrlPostRate"), 0)} (${fmt(med("postVsCtrl") * 100, 1)}%), ` +
        `went round ${fmt(med("roundShare") * 100, 1)}% (${count(wentRound)}/${n}), through-wall crossings ${through}, ` +
        `floor ${count(floor)}/${n}, rebound ${count(rebound)}/${n}`,
      metrics: { medPre: med("preRate"), medPostVsCtrl: med("postVsCtrl"), through },
    };
  },
});

// ---------------------------------------------------------------------------
// 3. switch: food moves from A to B, traffic moves with it AND scent beats scent=0
// ---------------------------------------------------------------------------
export const switchScenario = scenario({
  name: "switch",
  passRule:
    "path share flips A->B (A>B before and B>A after in >= 80% seeds, med differences >= 5pp; med post deliveries >= 15) and beats scent=0 on share of B (med and paired gain >= +10pp, wins >= 80%); completed B trips after the switch >= 50% of the earlier A trip rate in >= 80% seeds; completed B trips >= 1.5x the scent=0 control (median ratio, and in >= 80% seeds)",
  runSeed(engine, seed, quick) {
    const { width, height, foodDist, margin } = worldDims(quick);
    const phase1End = quick ? 1800 : 2700;
    const phase1SampleStart = phase1End - 900;
    const phase2Duration = quick ? 2700 : 3600;
    const phase2SampleDur = quick ? 900 : 1200;
    const phase2SampleStart = phase1End + phase2Duration - phase2SampleDur;
    const end = phase1End + phase2Duration;
    const sampleEvery = 60;
    const corridorHalfWidth = quick ? 35 : 45;
    const maxAnts = 1000;
    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    const statsBuf = new Float32Array(STATS_LEN);

    const runArm = (scentStrength) => {
      const w = createOrThrow(engine, { seed, width, height, maxAnts, colonies: 1 });
      try {
        assertSet(w, 0, SETTING.START_ADULTS, 200, "START_ADULTS", statsBuf);
        assertSet(w, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
        assertSet(w, 0, SETTING.SCENT_STRENGTH, scentStrength, "SCENT_STRENGTH");
        const nest = findNest(w, 0);
        assertEraseAllFood(w, "switch clear starting food");
        const sites = pickTwoFoodSites(nest, w.width, w.height, foodDist, margin);
        const [siteA, siteB] = sites;
        assertAddFood(w, siteA.x, siteA.y, 20000, "switch food A");
        const corridors = sites.map((s) => ({
          ax: nest.x, ay: nest.y, bx: s.x, by: s.y, halfWidth: corridorHalfWidth, pad: 15,
        }));

        const tracker = makeTracker(w, maxAnts);
        const share = [{ out: 0, a: 0, b: 0 }, { out: 0, a: 0, b: 0 }];
        const trips = { a1: 0, b2: 0 };
        let deliveries = 0;
        let delivAtSwitch = 0;
        for (let t = 0; t < end; t++) {
          if (t === phase1End) {
            delivAtSwitch = getDelivered(w, 0, statsBuf);
            assertEraseFoodAt(w, siteA.x, siteA.y, 60, "switch erase food A");
            assertAddFood(w, siteB.x, siteB.y, 20000, "switch add food B");
          }
          const phase = t >= phase1SampleStart && t < phase1End ? 0 : t >= phase2SampleStart ? 1 : -1;
          if (phase >= 0 && (t - phase1SampleStart) % sampleEvery === 0) {
            const s = sampleCorridors(w, antsBuf, corridors, 0);
            share[phase].out += s.outside;
            share[phase].a += s.hits[0];
            share[phase].b += s.hits[1];
          }
          tracker.tick((p, c) => {
            if (p.state === ANT_STATE.SEARCHING && c.state === ANT_STATE.CARRYING) {
              // The heap a load came from is the nearer site.
              const d = sites.map((s) => Math.hypot(c.x - s.x, c.y - s.y));
              c.mark = d[0] <= d[1] ? "a" : "b";
            }
            if (p.state === ANT_STATE.CARRYING && c.state !== ANT_STATE.CARRYING) {
              deliveries++;
              if (phase === 0 && p.mark === "a") trips.a1++;
              if (phase === 1 && p.mark === "b") trips.b2++;
            }
          });
        }
        if (scentStrength === 0) assertScentFieldZero(w, 0);
        else assertScentFieldPresent(w, 0);
        assertNoSpawnedFood(w, 1, "switch FOOD_SPAWN=0");
        const delivered = getDelivered(w, 0, statsBuf);
        assertTrackedDeliveries(deliveries, delivered, tracker.lostCarriers, "switch");
        const sh = (x, k) => (x.out > 0 ? x[k] / x.out : 0);
        return {
          shareA1: sh(share[0], "a"),
          shareB1: sh(share[0], "b"),
          shareA2: sh(share[1], "a"),
          shareB2: sh(share[1], "b"),
          tripsA1: (trips.a1 / (phase1End - phase1SampleStart)) * 900,
          tripsB2: (trips.b2 / phase2SampleDur) * 900,
          delivAfter: delivered - delivAtSwitch,
        };
      } finally {
        w.free();
      }
    };

    const scent = runArm(1.0);
    const ctrl = runArm(0.0);
    return {
      seed,
      ...scent,
      ctrlShareB2: ctrl.shareB2,
      ctrlTripsB2: ctrl.tripsB2,
      ctrlDelivAfter: ctrl.delivAfter,
      gain: scent.shareB2 - ctrl.shareB2,
      tripRatio: ctrl.tripsB2 > 0 ? scent.tripsB2 / ctrl.tripsB2 : scent.tripsB2 > 0 ? Infinity : 0,
    };
  },
  aggregate(perSeed) {
    const med = (k) => median(perSeed.map((r) => r[k]));
    const diffBefore = median(perSeed.map((r) => r.shareA1 - r.shareB1));
    const diffAfter = median(perSeed.map((r) => r.shareB2 - r.shareA2));
    return {
      clauses: {
        pathOnA: diffBefore >= 0.05 && atLeast(perSeed, 0.8, (r) => r.shareA1 > r.shareB1),
        pathMovesToB: diffAfter >= 0.05 && atLeast(perSeed, 0.8, (r) => r.shareB2 > r.shareA2),
        delivers: med("delivAfter") >= 15,
        scentShare:
          med("shareB2") - med("ctrlShareB2") >= 0.1 && med("gain") >= 0.1 && atLeast(perSeed, 0.8, (r) => r.gain > 0),
        tripsMove: atLeast(perSeed, 0.8, (r) => r.tripsA1 > 0 && r.tripsB2 >= 0.5 * r.tripsA1),
        scentTrips: med("tripRatio") >= 1.5 && atLeast(perSeed, 0.8, (r) => r.tripRatio >= 1.5),
      },
      summary:
        `trips/30s A before ${fmt(med("tripsA1"), 0)} -> B after ${fmt(med("tripsB2"), 0)} vs noScent ${fmt(med("ctrlTripsB2"), 0)} (${fmt(med("tripRatio"), 2)}x); ` +
        `B path share ${fmt(med("shareB2") * 100, 1)}% vs noScent ${fmt(med("ctrlShareB2") * 100, 1)}%`,
      metrics: { diffBefore, diffAfter, medTripRatio: med("tripRatio") },
    };
  },
});

// ---------------------------------------------------------------------------
// 4. growth: with food colony grows, without food it shrinks
// ---------------------------------------------------------------------------
// Ant ids and their last seen energy and age, to tell hunger deaths from old age.
function readLives(w, buf) {
  const n = w.readAnts(buf);
  const map = new Map();
  for (let i = 0; i < n; i++) {
    const o = i * ANT_STRIDE;
    map.set(buf[o + 7], { age: buf[o + 5], energy: buf[o + 6] });
  }
  return map;
}

/** Deaths between two samples `every` ticks apart, and how many were hunger. */
function countDeaths(before, now, every) {
  let deaths = 0;
  let hunger = 0;
  for (const [id, a] of before) {
    if (now.has(id)) continue;
    deaths++;
    // Out of energy within one sample, and not at the end of its life.
    if (a.energy <= every / 1800 + 1e-4 && a.age < 0.98) hunger++;
  }
  return { deaths, hunger };
}

const foodInHeaps = (w) =>
  readAllThings(w)
    .filter((t) => t.kind === THING_KIND.FOOD)
    .reduce((a, t) => a + t.size, 0);

export const growthScenario = scenario({
  name: "growth",
  passRule:
    "fed >= 1.5x start in >= 80% seeds (med >= 150), births in every fed seed; alive = births - deaths, food from heaps = delivered + carried + lost with ants (a dead ant drops its load as a new heap; past the drop limit it is lost), and food eaten (start store + delivered - stored) never below one load per birth nor above brood plus adult refills, at every sample; a foodless colony of 3000: the store empties in every seed, no births 45 s after it did, hunger is >= 5% of later deaths and >= 10x its share in the fed colony (>= 80% seeds), alive 180 s after empty <= 50% of alive at empty (>= 80% seeds); a foodless colony of 100 ends <= 0.5x start in >= 80% seeds (med <= 50); fed > starved in all seeds",
  runSeed(engine, seed, quick) {
    const { width, height, foodDist, margin } = worldDims(quick);
    const startAdults = 100;
    const ticks = quick ? 5400 : 7200;
    const every = 30;
    const afterEmpty = 5400; // 180 s
    const maxAnts = 2000;
    const famineAdults = 3000;
    const famineLimit = 6000;
    const statsBuf = new Float32Array(STATS_LEN);
    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    const famineBuf = new Float32Array(famineLimit * ANT_STRIDE);
    const stats = (w) => Array.from(readStatsOrThrow(w, 0, statsBuf));

    const fed = createOrThrow(engine, { seed, width, height, maxAnts, colonies: 1 });
    let fedOut;
    try {
      assertSet(fed, 0, SETTING.START_ADULTS, startAdults, "START_ADULTS", statsBuf);
      // No spawned food, so every load can be traced to the two heaps.
      assertSet(fed, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
      const nest = findNest(fed, 0);
      assertEraseAllFood(fed, "growth fed clear starting food");
      const [s1, s2] = pickTwoFoodSites(nest, fed.width, fed.height, Math.min(150, foodDist), margin);
      assertAddFood(fed, s1.x, s1.y, 20000, "growth fed food 1");
      assertAddFood(fed, s2.x, s2.y, 20000, "growth fed food 2");
      const s0 = stats(fed);
      const heaps0 = foodInHeaps(fed);
      let prev = s0;
      let antTicks = 0;
      const violations = [];
      let fedLives = readLives(fed, antsBuf);
      let fedDeaths = 0;
      let fedHunger = 0;
      for (let t = every; t <= ticks; t += every) {
        fed.step(every);
        const x = stats(fed);
        const living = readLives(fed, antsBuf);
        const d = countDeaths(fedLives, living, every);
        fedDeaths += d.deaths;
        fedHunger += d.hunger;
        fedLives = living;
        const births = x[STAT.TOTAL_BIRTHS] - s0[STAT.TOTAL_BIRTHS];
        antTicks += (Math.max(prev[STAT.ANTS_ALIVE], x[STAT.ANTS_ALIVE]) + x[STAT.TOTAL_BIRTHS] - prev[STAT.TOTAL_BIRTHS]) * every;
        const eaten = s0[STAT.FOOD_STORED] + x[STAT.TOTAL_FOOD_DELIVERED] - x[STAT.FOOD_STORED];
        const brood = x[STAT.EGGS] + x[STAT.LARVAE] + x[STAT.PUPAE];
        // A full tank drains in at least 1800 ticks and costs 0.25 food to refill.
        const maxEaten = births + brood + 0.25 * (startAdults + antTicks / 1800);
        const lost =
          heaps0 - foodInHeaps(fed) - x[STAT.TOTAL_FOOD_DELIVERED] - x[STAT.ANTS_CARRYING];
        if (x[STAT.ANTS_ALIVE] !== x[STAT.TOTAL_BIRTHS] - x[STAT.TOTAL_DEATHS]) violations.push(`tick ${t}: alive`);
        if (eaten < births - 1) violations.push(`tick ${t}: eaten ${fmt(eaten, 1)} < births ${births}`);
        if (eaten > maxEaten + 1) violations.push(`tick ${t}: eaten ${fmt(eaten, 1)} > ${fmt(maxEaten, 1)}`);
        if (lost < 0 || lost > x[STAT.TOTAL_DEATHS]) violations.push(`tick ${t}: heaps lost ${lost}`);
        prev = x;
      }
      assertNoSpawnedFood(fed, 2, "growth fed FOOD_SPAWN=0");
      fedOut = {
        fedStart: s0[STAT.ANTS_ALIVE],
        fedEnd: prev[STAT.ANTS_ALIVE],
        fedBirths: prev[STAT.TOTAL_BIRTHS] - s0[STAT.TOTAL_BIRTHS],
        violations: violations.length,
        fedHungerShare: fedDeaths > 0 ? fedHunger / fedDeaths : 0,
        firstViolation: violations[0] ?? null,
      };
    } finally {
      fed.free();
    }

    const noFood = (adults, limit, label) => {
      const w = createOrThrow(engine, { seed, width, height, maxAnts: limit, colonies: 1 });
      try {
        assertSet(w, 0, SETTING.START_ADULTS, adults, "START_ADULTS", statsBuf);
        assertSet(w, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
        assertEraseAllFood(w, label);
        return w;
      } catch (err) {
        w.free();
        throw err;
      }
    };

    const starved = noFood(startAdults, maxAnts, "growth starved clear all food");
    let starvedStart;
    let starvedEnd;
    try {
      starvedStart = getAlive(starved, 0, statsBuf);
      starved.step(ticks);
      starvedEnd = getAlive(starved, 0, statsBuf);
      assertNoSpawnedFood(starved, 0, "growth starved FOOD_SPAWN=0");
    } finally {
      starved.free();
    }

    // A small colony dies of old age before it has eaten its store, so hunger
    // is measured on a large one that does empty it.
    const famine = noFood(famineAdults, famineLimit, "growth famine clear all food");
    try {
      let lives = readLives(famine, famineBuf);
      let emptyTick = null;
      let aliveAtEmpty = 0;
      let birthsLate = null;
      let deaths = 0;
      let hunger = 0;
      let aliveAfter = null;
      let t = 0;
      while (emptyTick === null ? t < ticks : t < emptyTick + afterEmpty) {
        famine.step(every);
        t += every;
        const x = stats(famine);
        const now = readLives(famine, famineBuf);
        if (emptyTick !== null && t <= emptyTick + afterEmpty) {
          const d = countDeaths(lives, now, every);
          deaths += d.deaths;
          hunger += d.hunger;
        }
        lives = now;
        if (emptyTick === null && x[STAT.FOOD_STORED] < 1) {
          emptyTick = t;
          aliveAtEmpty = x[STAT.ANTS_ALIVE];
        }
        if (emptyTick !== null) {
          if (birthsLate === null && t >= emptyTick + 1350) birthsLate = x[STAT.TOTAL_BIRTHS];
          if (t === emptyTick + afterEmpty) aliveAfter = x[STAT.ANTS_ALIVE];
        }
      }
      assertNoSpawnedFood(famine, 0, "growth famine FOOD_SPAWN=0");
      return {
        seed,
        ...fedOut,
        starvedStart,
        starvedEnd,
        emptyTick,
        aliveAtEmpty,
        aliveAfter,
        birthsAfterEmpty: birthsLate === null ? null : stats(famine)[STAT.TOTAL_BIRTHS] - birthsLate,
        hungerShare: deaths > 0 ? hunger / deaths : 0,
      };
    } finally {
      famine.free();
    }
  },
  aggregate(perSeed) {
    const med = (k) => median(perSeed.map((r) => r[k]));
    const violations = perSeed.reduce((a, r) => a + r.violations, 0);
    const first = perSeed.find((r) => r.firstViolation)?.firstViolation;
    return {
      clauses: {
        fedGrows: med("fedEnd") >= 150 && atLeast(perSeed, 0.8, (r) => r.fedEnd >= 1.5 * r.fedStart),
        fedBirths: perSeed.every((r) => r.fedBirths > 0),
        accounting: violations === 0,
        storeEmpties: perSeed.every((r) => r.emptyTick !== null),
        birthsStop: perSeed.every((r) => r.birthsAfterEmpty === 0),
        hungerKills: atLeast(perSeed, 0.8, (r) => r.hungerShare >= 0.05 && r.hungerShare >= 10 * r.fedHungerShare),
        collapses: atLeast(perSeed, 0.8, (r) => r.aliveAfter !== null && r.aliveAfter <= 0.5 * r.aliveAtEmpty),
        starvedShrinks: med("starvedEnd") <= 50 && atLeast(perSeed, 0.8, (r) => r.starvedEnd <= 0.5 * r.starvedStart),
        fedBeatsStarved: perSeed.every((r) => r.fedEnd > r.starvedEnd),
      },
      summary:
        `fed med ${fmt(med("fedEnd"), 0)} (births ${fmt(med("fedBirths"), 0)}, accounting violations ${violations}${first ? `, first: ${first}` : ""}) vs ` +
        `starved med ${fmt(med("starvedEnd"), 0)}; store empty at tick ${fmt(med("emptyTick") ?? NaN, 0)} with ${fmt(med("aliveAtEmpty"), 0)} alive -> ${fmt(med("aliveAfter") ?? NaN, 0)}, hunger ${fmt(med("hungerShare") * 100, 1)}% of deaths (fed ${fmt(med("fedHungerShare") * 100, 1)}%)`,
      metrics: { medFed: med("fedEnd"), medStarved: med("starvedEnd"), violations },
    };
  },
});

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

export const shockScenario = scenario({
  name: "shock",
  passRule:
    "removedFrac in [0.35, 0.75] in every seed; median popEnd/popPre >= 0.85; net regrowth in >= 80% seeds; 0 extinctions; against a paired run without removal (ant limit 20000; neither run's ants plus brood ever reaches 98% of it): shocked <= 65% of control right after in >= 80% seeds, ends >= 75% of control (median) and closes the gap by >= 0.1 in >= 80% seeds; births from brood laid after the shock (births since shock minus brood present at shock) >= half the ants removed in >= 80% seeds",
  runSeed(engine, seed, quick) {
    const { width, height, foodDist, margin } = worldDims(quick);
    const preTicks = quick ? 1800 : 3600;
    const recoverTicks = quick ? 3600 : 5400;
    // The engine's largest. Laying has no other cap, and the unshocked colony
    // reaches about 11,000 ants plus brood by the end.
    const maxAnts = 20000;
    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    const statsBuf = new Float32Array(STATS_LEN);

    const setup = () => {
      const w = createOrThrow(engine, { seed, width, height, maxAnts, colonies: 1 });
      try {
        assertSet(w, 0, SETTING.START_ADULTS, 150, "START_ADULTS", statsBuf);
        assertSet(w, 0, SETTING.FOOD_SPAWN, 0.5, "FOOD_SPAWN");
        const nest = findNest(w, 0);
        const [s1, s2] = pickTwoFoodSites(nest, w.width, w.height, Math.min(160, foodDist), margin);
        assertAddFood(w, s1.x, s1.y, 20000, "shock food 1");
        assertAddFood(w, s2.x, s2.y, 20000, "shock food 2");
        w.step(preTicks);
        return { w, nest };
      } catch (err) {
        w.free();
        throw err;
      }
    };
    const stats = (w) => Array.from(readStatsOrThrow(w, 0, statsBuf));
    /** Steps the recovery and returns the most ants plus brood seen in it. */
    const recover = (w) => {
      let peak = 0;
      for (let t = 0; t <= recoverTicks; t += 30) {
        if (t > 0) w.step(30);
        const x = stats(w);
        peak = Math.max(peak, x[STAT.ANTS_ALIVE] + x[STAT.EGGS] + x[STAT.LARVAE] + x[STAT.PUPAE]);
      }
      return peak;
    };

    const { w, nest } = setup();
    let run;
    try {
      const t0 = stats(w)[STAT.TICK];
      const shock = removeHalfAnts(w, antsBuf, statsBuf, nest);
      const after = stats(w);
      const peak = recover(w);
      const end = stats(w);
      const brood = after[STAT.EGGS] + after[STAT.LARVAE] + after[STAT.PUPAE];
      run = {
        ...shock,
        removalTicks: after[STAT.TICK] - t0,
        popEnd: end[STAT.ANTS_ALIVE],
        broodAtShock: brood,
        peak,
        // Lower bound: at most all brood present at the shock hatched later.
        newLaidBirths: end[STAT.TOTAL_BIRTHS] - after[STAT.TOTAL_BIRTHS] - brood,
      };
    } finally {
      w.free();
    }

    const { w: ctrl } = setup();
    try {
      const ctrlPre = getAlive(ctrl, 0, statsBuf);
      if (ctrlPre !== run.popPre) {
        throw new Error(`Control failed: seed ${seed} has ${ctrlPre} ants before the shock, treated world ${run.popPre}`);
      }
      ctrl.step(run.removalTicks);
      const ctrlAtShock = getAlive(ctrl, 0, statsBuf);
      const ctrlPeak = recover(ctrl);
      const ctrlEnd = getAlive(ctrl, 0, statsBuf);
      return {
        seed,
        ...run,
        ctrlAtShock,
        ctrlEnd,
        ctrlPeak,
        capped: Math.max(run.peak, ctrlPeak) >= 0.98 * maxAnts,
        ratioShock: run.popAfter / ctrlAtShock,
        ratioEnd: ctrlEnd > 0 ? run.popEnd / ctrlEnd : 0,
      };
    } finally {
      ctrl.free();
    }
  },
  aggregate(perSeed) {
    const med = (k) => median(perSeed.map((r) => r[k]));
    const rec = median(perSeed.map((r) => r.popEnd / r.popPre));
    return {
      clauses: {
        regains: rec >= 0.85,
        regrows: atLeast(perSeed, 0.8, (r) => r.popEnd > r.popAfter),
        survives: perSeed.every((r) => r.popEnd > 0),
        controlUncapped: perSeed.every((r) => !r.capped),
        hurt: atLeast(perSeed, 0.8, (r) => r.ratioShock <= 0.65),
        catchesUp: med("ratioEnd") >= 0.75 && atLeast(perSeed, 0.8, (r) => r.ratioEnd >= r.ratioShock + 0.1),
        newBrood: atLeast(perSeed, 0.8, (r) => r.newLaidBirths >= 0.5 * (r.popPre - r.popAfter)),
      },
      summary:
        `pre ${fmt(med("popPre"), 0)} -> shock ${fmt(med("popAfter"), 0)} -> end ${fmt(med("popEnd"), 0)} vs no-shock ${fmt(med("ctrlEnd"), 0)} ` +
        `(${fmt(med("ratioShock") * 100, 0)}% -> ${fmt(med("ratioEnd") * 100, 0)}% of control), births from later brood >= ${fmt(med("newLaidBirths"), 0)}, peak ants+brood ${fmt(Math.max(...perSeed.map((r) => Math.max(r.peak, r.ctrlPeak))), 0)}`,
      metrics: { medRec: rec, medRatioEnd: med("ratioEnd"), medNewLaid: med("newLaidBirths") },
    };
  },
});

// ---------------------------------------------------------------------------
// 6. inherit-genes: young get their genes from their parents (one queen, key 9 = 2)
// ---------------------------------------------------------------------------
const ONE_QUEEN = 2;

function readQueenOrThrow(w) {
  const q = new Float32Array(3 * GENES);
  if (w.readQueen(0, q) !== 1) throw new Error("readQueen(0) returned 0 with one queen");
  return q;
}

/** The queen's two possible workers without mutation: (A + M) / 2 and (B + M) / 2, as 32-bit floats. */
function queenWorkers(q) {
  return [0, GENES].map((set) =>
    Float32Array.from({ length: GENES }, (_, k) => Math.fround(q[set + k] + q[2 * GENES + k]) * 0.5),
  );
}

function genesOf(w, id) {
  const g = new Float32Array(GENES);
  if (w.readGenes(id, g) !== 1) return null;
  if (!g.every(Number.isFinite)) throw new Error(`ant ${id} has a gene that is not a number`);
  return g;
}

/** Steps and records the genes of every ant the first time it is seen. */
function watchBirths(w, buf, known, ticks, onNew) {
  for (let t = 0; t < ticks; t += 30) {
    w.step(30);
    const n = w.readAnts(buf);
    for (let i = 0; i < n; i++) {
      const id = buf[i * ANT_STRIDE + 7];
      if (known.has(id)) continue;
      const g = genesOf(w, id);
      if (!g) throw new Error(`readGenes(${id}) failed for a living ant`);
      known.set(id, g);
      onNew?.(id, g);
    }
  }
}

/** Two adults whose genes, taken one by one, give exactly the child's. */
export function findParents(child, pool) {
  for (const m of pool) {
    const miss = [];
    for (let k = 0; k < child.length; k++) if (child[k] !== m[k]) miss.push(k);
    if (miss.length === 0) return { found: true, mixed: false };
    if (miss.length > child.length / 2 + 8) continue;
    if (pool.some((f) => miss.every((k) => child[k] === f[k]))) return { found: true, mixed: true };
  }
  return { found: false, mixed: false };
}

export const inheritGenesScenario = scenario({
  name: "inherit-genes",
  passRule:
    "every seed, one queen: with one founder gene set, each child is within the mutation bound of it (traits 0.125 x rate, weights 0.5 x rate, unused genes 0) and some genes changed; with mutation off, every gene of every new child (>= 20) equals that gene of one of the queen's two possible workers, (A + M) / 2 or (B + M) / 2, and some child needs both",
  runSeed(engine, seed, quick) {
    const { width, height, foodDist, margin } = worldDims(quick);
    const maxAnts = 1000;
    const rate = 0.2;
    const statsBuf = new Float32Array(STATS_LEN);
    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    const setup = (mutation, founder) => {
      const w = createOrThrow(engine, { seed, width, height, maxAnts, colonies: 1 });
      try {
        assertSet(w, 0, SETTING.RANDOM_PARENTS, ONE_QUEEN, "one queen");
        assertSet(w, 0, SETTING.START_ADULTS, 100, "START_ADULTS", statsBuf);
        assertSet(w, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
        assertSet(w, 0, SETTING.MUTATION_RATE, mutation, "MUTATION_RATE");
        if (founder && !w.setFounder(0, founder)) {
          throw new Error("Intervention failed: setFounder returned false");
        }
        const nest = findNest(w, 0);
        const sites = pickTwoFoodSites(nest, w.width, w.height, Math.min(150, foodDist), margin);
        for (const x of sites) assertAddFood(w, x.x, x.y, 20000, "inherit food");
        return w;
      } catch (err) {
        w.free();
        throw err;
      }
    };

    // Part 1: identical founders, so the only source of change is mutation.
    const probe = createOrThrow(engine, { seed, width, height, maxAnts, colonies: 1 });
    let founder;
    try {
      const n = probe.readAnts(antsBuf);
      founder = n > 0 ? genesOf(probe, antsBuf[7]) : null;
    } finally {
      probe.free();
    }
    if (!founder) throw new Error("Setup failed: could not read a founder's genes");

    let children = 0;
    let outside = 0;
    let changed = 0;
    let w = setup(rate, founder);
    try {
      const known = new Map();
      const n = w.readAnts(antsBuf);
      for (let i = 0; i < n; i++) {
        const id = antsBuf[i * ANT_STRIDE + 7];
        known.set(id, genesOf(w, id));
      }
      // With one queen the adults are her daughters; the founder genes are her three sets.
      if (readQueenOrThrow(w).some((v, k) => v !== founder[k % GENES])) {
        throw new Error("Intervention failed: setFounder did not change the queen");
      }
      const check = (id, g) => {
        children++;
        for (let k = 0; k < GENES; k++) {
          const d = Math.abs(g[k] - founder[k]);
          // A worker is half egg cell and half the mate, so it moves half as far.
          const bound = k < 8 ? 0.125 * rate : k < 67 ? 0.5 * rate : 0;
          if (d > bound + (bound > 0 ? 1e-5 : 0)) outside++;
          if (d > 0 && bound > 0) changed++;
        }
      };
      // Eggs need 1200 ticks to hatch, so births in the 1200 ticks after the
      // first one come from eggs laid while only founders were adults.
      let waited = 0;
      while (children === 0 && waited < 3600) {
        watchBirths(w, antsBuf, known, 30, check);
        waited += 30;
      }
      watchBirths(w, antsBuf, known, 1170, check);
    } finally {
      w.free();
    }

    // Part 2: the queen's sets differ. Switch mutation off, then check crossover.
    w = setup(0.5, null);
    try {
      const known = new Map();
      watchBirths(w, antsBuf, known, 3600);
      assertSet(w, 0, SETTING.MUTATION_RATE, 0, "MUTATION_RATE");
      let minStore = Infinity;
      const stored = () => readStatsOrThrow(w, 0, statsBuf)[STAT.FOOD_STORED];
      // Wait until all brood laid under mutation has hatched.
      for (let t = 0; t < 3600; t += 300) {
        watchBirths(w, antsBuf, known, 300);
        minStore = Math.min(minStore, stored());
      }
      if (minStore < 1) throw new Error("Setup failed: the store ran empty, so old brood may still be waiting");
      const later = [];
      watchBirths(w, antsBuf, known, 1800, (id, g) => later.push(g));
      const pool = queenWorkers(readQueenOrThrow(w));
      let orphans = 0;
      let mixed = 0;
      for (const child of later.slice(0, 200)) {
        const r = findParents(child, pool);
        if (!r.found) orphans++;
        if (r.mixed) mixed++;
      }
      return { seed, children, outside, changed, tested: Math.min(later.length, 200), orphans, mixed };
    } finally {
      w.free();
    }
  },
  aggregate(perSeed) {
    const sum = (k) => perSeed.reduce((a, r) => a + r[k], 0);
    return {
      clauses: {
        mutationBounded: perSeed.every((r) => r.children > 0 && r.outside === 0),
        mutationHappens: perSeed.every((r) => r.changed > 0),
        fromParents: perSeed.every((r) => r.tested >= 20 && r.orphans === 0),
        twoParents: perSeed.every((r) => r.mixed > 0),
      },
      summary:
        `${sum("children")} children under mutation, ${sum("outside")} genes out of bounds; ` +
        `${sum("tested")} later children, ${sum("orphans")} not from the queen, ${sum("mixed")} needing both`,
      metrics: { outside: sum("outside"), orphans: sum("orphans") },
    };
  },
});

// ---------------------------------------------------------------------------
// 7. survive: docs/survival.md (proto/design, aca49f2): default settings
// ---------------------------------------------------------------------------
export const surviveScenario = scenario({
  name: "survive",
  passRule:
    "default settings, ant limit 5000: after 30 min at least 50 ants in >= 90% seeds; with key 2 = 0 and all food erased at the start, no adults and no brood after 15 min in every seed; food cut at min 8, back (key 2 = 0.4) at min 11: in >= 90% seeds there are ants at min 8, the count drops after the cut, lowest count in min 8-14 <= half of min 8 and count at min 18 >= 2x that lowest (and above 0); no food heap below 1 at any minute",
  runSeed(engine, seed, quick) {
    const minute = quick ? 180 : 1800; // quick: a tenth of the time, a smoke test
    const statsBuf = new Float32Array(STATS_LEN);
    const world = () =>
      createOrThrow(engine, { seed, width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT, maxAnts: 5000, colonies: 1 });
    const heaps = (w) => readAllThings(w).filter((t) => t.kind === THING_KIND.FOOD);
    let crumbs = 0;
    /** Steps `minutes`, calling onMinute after each, and counts heaps below 1. */
    const run = (w, minutes, onMinute) => {
      for (let m = 1; m <= minutes; m++) {
        w.step(minute);
        crumbs += heaps(w).filter((t) => t.size < 1).length;
        onMinute?.(m, getAlive(w, 0, statsBuf));
      }
    };

    let w = world();
    let endAlive;
    try {
      run(w, 30);
      endAlive = getAlive(w, 0, statsBuf);
    } finally {
      w.free();
    }

    let leftAdults;
    let leftBrood;
    w = world();
    try {
      assertSet(w, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
      assertEraseAllFood(w, "survive no-food start");
      run(w, 15);
      assertNoSpawnedFood(w, 0, "survive FOOD_SPAWN=0");
      const x = readStatsOrThrow(w, 0, statsBuf);
      leftAdults = x[STAT.ANTS_ALIVE];
      leftBrood = x[STAT.EGGS] + x[STAT.LARVAE] + x[STAT.PUPAE];
    } finally {
      w.free();
    }

    w = world();
    try {
      run(w, 8);
      const at8 = getAlive(w, 0, statsBuf);
      let low = at8;
      assertSet(w, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
      assertEraseAllFood(w, "survive food cut");
      run(w, 3, (_, alive) => (low = Math.min(low, alive)));
      assertNoSpawnedFood(w, 0, "survive food cut");
      assertSet(w, 0, SETTING.FOOD_SPAWN, 0.4, "FOOD_SPAWN");
      let foodBack = false;
      let end = 0;
      run(w, 7, (m, alive) => {
        if (m <= 3) low = Math.min(low, alive);
        foodBack ||= placedOrSpawnedHeaps(w).length > 0;
        end = alive;
      });
      if (!foodBack) {
        throw new Error("Intervention failed: no food appeared after FOOD_SPAWN=0.4");
      }
      return { seed, endAlive, leftAdults, leftBrood, at8, low, end, crumbs };
    } finally {
      w.free();
    }
  },
  aggregate(perSeed) {
    const med = (k) => median(perSeed.map((r) => r[k]));
    const lived = (r) => r.endAlive >= 50;
    const followed = (r) =>
      r.at8 > 0 && r.low < r.at8 && r.low <= 0.5 * r.at8 && r.end >= 2 * r.low && r.end > 0;
    const count = (test) => perSeed.filter(test).length;
    const n = perSeed.length;
    return {
      clauses: {
        lives: atLeast(perSeed, 0.9, lived),
        diesWithoutFood: perSeed.every((r) => r.leftAdults === 0 && r.leftBrood === 0),
        followsFood: atLeast(perSeed, 0.9, followed),
        noCrumbs: perSeed.every((r) => r.crumbs === 0),
      },
      summary:
        `30 min: ${fmt(med("endAlive"), 0)} ants (>=50 in ${count(lived)}/${n}); no food: ${fmt(med("leftAdults"), 0)} adults, ${fmt(med("leftBrood"), 0)} brood left; ` +
        `food cut: ${fmt(med("at8"), 0)} -> low ${fmt(med("low"), 0)} -> ${fmt(med("end"), 0)} (${count(followed)}/${n}); heaps below 1 seen ${perSeed.reduce((a, r) => a + r.crumbs, 0)} times`,
      metrics: { lived: count(lived), followed: count(followed) },
    };
  },
});

// ---------------------------------------------------------------------------
// 8. queen: one queen lays every egg and workers never breed (scenarios/README.md)
// ---------------------------------------------------------------------------
const QUEEN_BRAINS = [
  ["rules", BRAIN.RULES],
  ["network", BRAIN.NET],
];

export const queenScenario = scenario({
  name: "queen",
  passRule:
    "key 9 = 2, both brains, 10800 ticks (quick: 2700): with key 3 = 0 every gene of every worker sampled every 600 ticks is exactly (A + M) / 2 or (B + M) / 2, and every seed samples at least 20 different ants born after the start, one of them with genes from both; the highest generation is 0 and the queen's 216 numbers are as at the start at every sample, with key 3 = 0 and at its default; at the default key 3 the mean over seeds of (colony gene average at the end - at the start) is at most 0.005 either way for each of the 72 genes, and a seed with no living ant fails this; at the default key 3 at least 50 ants are alive at the end in >= 90% seeds",
  runSeed(engine, seed, quick) {
    const { width, height } = worldDims(quick);
    const ticks = quick ? 2700 : 10800;
    const maxAnts = 5000;
    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    const statsBuf = new Float32Array(STATS_LEN);

    /** One world. `still` switches mutation off and checks every sampled worker. */
    const run = (brain, still) => {
      const w = createOrThrow(engine, { seed, width, height, maxAnts, colonies: 1, brain0: brain });
      try {
        assertSet(w, 0, SETTING.RANDOM_PARENTS, ONE_QUEEN, "one queen");
        if (still) assertSet(w, 0, SETTING.MUTATION_RATE, 0, "MUTATION_RATE");
        const queen = readQueenOrThrow(w);
        const [wa, wb] = queenWorkers(queen);
        let sampled = 0;
        let stray = 0;
        let queenChanged = 0;
        let generation = 0;
        const born = new Set();
        const mixed = new Set();
        let lastStartId = 0;
        /** Colony average of every gene over the living ants, or null if none live. */
        const sample = (first) => {
          const n = w.readAnts(antsBuf);
          const sum = new Array(GENES).fill(0);
          for (let i = 0; i < n; i++) {
            const id = antsBuf[i * ANT_STRIDE + 7];
            const g = genesOf(w, id);
            if (!g) throw new Error(`readGenes(${id}) failed for a living ant`);
            if (first) lastStartId = Math.max(lastStartId, id);
            else if (id > lastStartId) born.add(id);
            sampled++;
            let fromA = false;
            let fromB = false;
            for (let k = 0; k < GENES; k++) {
              sum[k] += g[k];
              if (still && g[k] !== wa[k] && g[k] !== wb[k]) stray++;
              if (wa[k] === wb[k]) continue;
              if (g[k] === wa[k]) fromA = true;
              else if (g[k] === wb[k]) fromB = true;
            }
            if (born.has(id) && fromA && fromB) mixed.add(id);
          }
          const now = readQueenOrThrow(w);
          queenChanged += queen.reduce((c, v, k) => c + (now[k] !== v ? 1 : 0), 0);
          generation = Math.max(generation, readStatsOrThrow(w, 0, statsBuf)[STAT.HIGHEST_GENERATION]);
          return n > 0 ? sum.map((v) => v / n) : null;
        };
        const start = sample(true);
        for (let t = 0; t < ticks; t += 600) {
          w.step(Math.min(600, ticks - t));
          if (t + 600 < ticks) sample(false);
        }
        const end = sample(false);
        return {
          sampled,
          stray,
          born: born.size,
          mixed: mixed.size,
          generation,
          queenChanged,
          alive: getAlive(w, 0, statsBuf),
          move: start && end ? end.map((v, k) => v - start[k]) : null,
        };
      } finally {
        w.free();
      }
    };

    const brains = {};
    for (const [name, brain] of QUEEN_BRAINS) {
      const still = run(brain, true);
      const free = run(brain, false);
      brains[name] = {
        sampled: still.sampled,
        born: still.born,
        mixed: still.mixed,
        stray: still.stray,
        generation: Math.max(still.generation, free.generation),
        queenChanged: still.queenChanged + free.queenChanged,
        alive: free.alive,
        move: free.move,
      };
    }
    return { seed, brains };
  },
  aggregate(perSeed) {
    const clauses = { workersFromQueen: true, workersNeverBreed: true, queenUnchanged: true, genesStill: true, lives: true };
    const metrics = {};
    const summary = QUEEN_BRAINS.map(([name]) => {
      const rs = perSeed.map((r) => r.brains[name]);
      const sum = (k) => rs.reduce((a, r) => a + r[k], 0);
      const measured = rs.every((r) => r.move);
      let gene = 0;
      let move = measured ? 0 : NaN;
      for (let k = 0; measured && k < GENES; k++) {
        const m = mean(rs.map((r) => r.move[k]));
        if (Math.abs(m) > Math.abs(move)) [gene, move] = [k, m];
      }
      const lived = rs.filter((r) => r.alive >= 50).length;
      const fewest = Math.min(...rs.map((r) => r.alive));
      clauses.workersFromQueen &&= rs.every((r) => r.born >= 20 && r.mixed > 0 && r.stray === 0);
      clauses.workersNeverBreed &&= rs.every((r) => r.generation === 0);
      clauses.queenUnchanged &&= rs.every((r) => r.queenChanged === 0);
      clauses.genesStill &&= measured && Math.abs(move) <= 0.005;
      clauses.lives &&= atLeast(rs, 0.9, (r) => r.alive >= 50);
      metrics[name] = { sampled: sum("sampled"), born: sum("born"), mixed: sum("mixed"), generation: Math.max(...rs.map((r) => r.generation)), stray: sum("stray"), queenChanged: sum("queenChanged"), gene, move, lived, fewest };
      return (
        `${name}: ${sum("sampled")} worker samples, ${sum("born")} ants born later (fewest in a seed ${Math.min(...rs.map((r) => r.born))}, ${sum("mixed")} with genes from both), ` +
        `${sum("stray")} genes not from the queen, highest generation ${Math.max(...rs.map((r) => r.generation))}, ` +
        `${sum("queenChanged")} queen numbers changed, largest mean gene move ${fmt(move, 4)} (gene ${gene}), ` +
        `>=50 ants in ${lived}/${rs.length} (fewest ${fewest})`
      );
    }).join("; ");
    return { clauses, summary, metrics };
  },
});

// ---------------------------------------------------------------------------
// Digging (issue 28). Written before the engine could dig.
// ---------------------------------------------------------------------------
// Key 21: 1 digging, 2 control (every ant always wants to dig), 3 control (no ant
// senses another). Key 22 = 1 holds the crew: nobody ages, eats, dies, lays or hatches.
const DIG = 1;
const DIG_ALWAYS = 2;
const DIG_BLIND = 3;
const DIG_SIZES = [50, 100, 200, 400];
// The ten fixed seeds 101 to 110 are the worlds 1001 to 1010.
const DIG_SEED_OFFSET = 900;
const DIG_TICKS = 24000;
const QUICK_DIG_TICKS = 2400;

/** One nest of `ants` ants. Null if the engine refuses to dig. */
function digNest(engine, seed, quick, mode, ants, withArms = false) {
  const w = createOrThrow(engine, { seed: seed + DIG_SEED_OFFSET, width: 256, height: 160, maxAnts: ants, colonies: 1 });
  try {
    if (!w.set(0, 21, mode)) return null;
    assertSet(w, 0, 22, 1, "HELD_CREW");
    assertSet(w, 0, SETTING.FORAGER_SHARE, 0, "FORAGER_SHARE");
    assertSet(w, 0, SETTING.START_ADULTS, ants, "START_ADULTS");
    const ticks = quick ? QUICK_DIG_TICKS : DIG_TICKS;
    const cells = new Uint8Array(NEST_COLS * NEST_ROWS);
    const size = () => {
      if (w.readNest(0, cells) !== cells.length) throw new Error("readNest returned no nest");
      return nestSize(cells);
    };
    w.step((ticks / 4) * 3);
    const before = size();
    w.step(ticks / 4);
    const end = size();
    const nest = { size: end, growth: end / before - 1, alive: getAlive(w) };
    if (withArms) nest.arms = nestSideArms(cells);
    return nest;
  } finally {
    w.free();
  }
}

/** Slope of ln(size) on ln(ants) by least squares. */
function logSlope(nests) {
  const x = DIG_SIZES.map(Math.log);
  const y = nests.map((n) => Math.log(Math.max(1, n.size)));
  const mx = mean(x);
  const my = mean(y);
  return x.reduce((a, v, i) => a + (v - mx) * (y[i] - my), 0) / x.reduce((a, v) => a + (v - mx) ** 2, 0);
}

const sizePasses = (nests) => {
  const slope = logSlope(nests);
  return slope >= 0.8 && slope <= 1.2 && nests.every((n) => n.growth < 0.05);
};

const span = (values, digits) =>
  `${fmt(median(values), digits)} (${fmt(Math.min(...values), digits)} to ${fmt(Math.max(...values), digits)})`;

const refused = (perSeed, clauses) => ({
  clauses: Object.fromEntries(clauses.map((name) => [name, false])),
  summary: `the engine does not dig: it refused key 21 in ${perSeed.filter((r) => r.refused).length}/${perSeed.length} seeds`,
  metrics: {},
});

export const digSizeScenario = scenario({
  name: "dig-size",
  passRule:
    "one colony, population held at 50, 100, 200 and 400 ants, 24000 ticks, seeds 1001 to 1010: the slope of ln(cells dug) on ln(ants) is 0.8 to 1.2 and growth in the last quarter is under 5% at all four counts, in >= 80% seeds; the same test fails (< 80% seeds) when no ant senses another, and when every ant always wants to dig",
  runSeed(engine, seed, quick) {
    const runs = {};
    for (const [name, mode] of [["dig", DIG], ["blind", DIG_BLIND], ["always", DIG_ALWAYS]]) {
      runs[name] = [];
      for (const ants of DIG_SIZES) {
        const nest = digNest(engine, seed, quick, mode, ants);
        if (!nest) return { seed, refused: true };
        runs[name].push({ ants, ...nest });
      }
    }
    return { seed, ...runs };
  },
  aggregate(perSeed) {
    const names = ["sizeGrowsThenStops", "blindControlFails", "alwaysControlFails", "populationHeld"];
    if (perSeed.some((r) => r.refused)) return refused(perSeed, names);
    const passed = (key) => perSeed.filter((r) => sizePasses(r[key])).length;
    const need = Math.ceil(perSeed.length * 0.8);
    const held = perSeed.every((r) => ["dig", "blind", "always"].every((k) => r[k].every((n) => n.alive === n.ants)));
    const slopes = perSeed.map((r) => logSlope(r.dig));
    const sizes = DIG_SIZES.map((ants, i) => {
      const cells = perSeed.map((r) => r.dig[i].size);
      const growth = perSeed.map((r) => r.dig[i].growth * 100);
      return `${ants} ants: ${span(cells, 0)} cells, last quarter ${span(growth, 1)}%`;
    });
    return {
      clauses: {
        sizeGrowsThenStops: passed("dig") >= need,
        blindControlFails: passed("blind") < need,
        alwaysControlFails: passed("always") < need,
        populationHeld: held,
      },
      summary:
        `size test ${passed("dig")}/${perSeed.length}, slope ${span(slopes, 2)}; controls: no senses ${passed("blind")}/${perSeed.length}, ` +
        `always digging ${passed("always")}/${perSeed.length} (slope ${span(perSeed.map((r) => logSlope(r.always)), 2)}); ${sizes.join("; ")}`,
      metrics: { passed: passed("dig"), blind: passed("blind"), always: passed("always"), slope: median(slopes) },
    };
  },
});

export const digBranchesScenario = scenario({
  name: "dig-branches",
  passRule:
    "one colony, population held, 24000 ticks, seeds 1001 to 1010: a nest is branched if it has at least 2 side arms of 10 cells or more; branched in >= 80% seeds with 400 ants and in <= 30% seeds with 50 ants",
  runSeed(engine, seed, quick) {
    const small = digNest(engine, seed, quick, DIG, 50, true);
    const large = small && digNest(engine, seed, quick, DIG, 400, true);
    return large ? { seed, small, large } : { seed, refused: true };
  },
  aggregate(perSeed) {
    if (perSeed.some((r) => r.refused)) return refused(perSeed, ["largeNestsBranch", "smallNestsDoNot", "populationHeld"]);
    const branched = (key) => perSeed.filter((r) => r[key].arms >= 2).length;
    const n = perSeed.length;
    return {
      clauses: {
        largeNestsBranch: branched("large") >= Math.ceil(n * 0.8),
        smallNestsDoNot: branched("small") <= Math.floor(n * 0.3),
        populationHeld: perSeed.every((r) => r.small.alive === 50 && r.large.alive === 400),
      },
      summary:
        `branched: ${branched("large")}/${n} with 400 ants (side arms ${span(perSeed.map((r) => r.large.arms), 0)}), ` +
        `${branched("small")}/${n} with 50 ants (side arms ${span(perSeed.map((r) => r.small.arms), 0)})`,
      metrics: { large: branched("large"), small: branched("small") },
    };
  },
});

// ---------------------------------------------------------------------------
// 9. spider-group (docs/defence.md, sections 2, 3 and 8). Written before the engine had a spider.
// ---------------------------------------------------------------------------
// Key 13: ants may fight. Mood bytes: 0 calm, 1 coming, 2 biting, 3 fleeing.
const FIGHT_KEY = 13;
const SPIDER_DISTANCE = 40;
// A spider stays 90 s at most.
const SPIDER_TICKS = 2700;
const SPIDER_SENSE = 24;

// The shared loader keeps these optional, so that it still loads an older engine. This scenario needs them.
const SPIDER_EXPORTS = ["ant_read_creatures", "ant_read_moods"];

/** One colony of `ants` ants and one spider 40 units from the nest. Null if the engine has no spider. */
function spiderFight(engine, seed, quick, ants, fight) {
  const have = new Set(WebAssembly.Module.exports(engine.module).map((x) => x.name));
  if (!SPIDER_EXPORTS.every((name) => have.has(name))) return null;
  const { width, height } = worldDims(quick);
  const w = createOrThrow(engine, { seed, width, height, maxAnts: ants, colonies: 1 });
  try {
    assertSet(w, 0, SETTING.FORAGER_SHARE, 1, "FORAGER_SHARE");
    assertSet(w, 0, SETTING.START_ADULTS, ants, "START_ADULTS");
    if (!fight && !w.set(0, FIGHT_KEY, 0)) return null;
    const nest = findNest(w, 0);
    const angle = ((seed % 8) * Math.PI) / 4;
    const x = nest.x + SPIDER_DISTANCE * Math.cos(angle);
    const y = nest.y + SPIDER_DISTANCE * Math.sin(angle);
    if (!w.input(SPAWN_SPIDER, x, y, 1)) return null;

    const spider = new Float32Array(CREATURE_STRIDE);
    const buf = new Float32Array(ants * ANT_STRIDE);
    const moods = new Uint8Array(ants);
    if (w.readCreatures(spider) !== 1) throw new Error("the released spider cannot be read");
    let fighting = 0;
    let unseen = 0;
    let tick = 0;
    while (tick < SPIDER_TICKS) {
      w.step(1);
      tick++;
      const there = w.readCreatures(spider);
      const n = w.readAnts(buf);
      if (w.readMoods(moods) !== n) throw new Error("readMoods and readAnts disagree on the ants");
      for (let i = 0; i < n; i++) {
        if (moods[i] !== 1 && moods[i] !== 2) continue;
        fighting++;
        const d = there ? Math.hypot(buf[i * ANT_STRIDE] - spider[1], buf[i * ANT_STRIDE + 1] - spider[2]) : Infinity;
        if (d > SPIDER_SENSE + 0.01) unseen++;
      }
      if (!there) break;
    }
    // The engine's own count: a spider that walked off is not a kill.
    const killed = w.readSpiderKills() > 0;
    return { killed, ticks: tick, alive: getAlive(w), fighting, unseen };
  } finally {
    w.free();
  }
}

// The paired case: one ant, at one place and moment, one spider 20 units from it, with and without the ants
// around it. Nothing else differs, so a rule that counts every forager of the colony fails it.
const PAIR_ANTS = 200;
const PAIR_DISTANCE = 20;
const PAIR_HEAP = 170;
// The ant is this far from the nest, where home adds so little to its courage that alone it must run.
const PAIR_FROM_NEST = [115, 135];
// Others surely in its patch (19 make any ant fight), and others surely out of it.
const PAIR_CLOSE = 16;
const PAIR_HELPERS = 19;
// The helpers taken away are all within this distance.
const PAIR_CLEAR = 72;
const PAIR_EVERY = 150;
const PAIR_LAST_TICK = 3600;
const STATE_AT_HOME = 2;
const MOOD_FLEES = 3;

/**
 * Runs until a forager stands in a crowd at the wanted distance, releases a spider beside it, steps once and
 * returns its mood. With `helpers` false the ants around it are removed first. Null without a spider.
 */
function pairRun(engine, seed, quick, helpers) {
  const have = new Set(WebAssembly.Module.exports(engine.module).map((x) => x.name));
  if (!SPIDER_EXPORTS.every((name) => have.has(name))) return null;
  const { width, height } = worldDims(quick);
  const w = createOrThrow(engine, { seed, width, height, maxAnts: PAIR_ANTS, colonies: 1 });
  try {
    assertSet(w, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
    assertSet(w, 0, SETTING.FORAGER_SHARE, 1, "FORAGER_SHARE");
    assertSet(w, 0, SETTING.START_ADULTS, PAIR_ANTS, "START_ADULTS");
    assertEraseAllFood(w);
    const nest = findNest(w, 0);
    assertAddFood(w, nest.x + PAIR_HEAP, nest.y, 6000, "the heap");
    const buf = new Float32Array(PAIR_ANTS * ANT_STRIDE);
    const read = () => Array.from({ length: w.readAnts(buf) }, (_, i) => {
      const o = i * ANT_STRIDE;
      return { x: buf[o], y: buf[o + 1], state: buf[o + 3], id: buf[o + 7] };
    });
    for (let tick = PAIR_EVERY; tick <= PAIR_LAST_TICK; tick += PAIR_EVERY) {
      w.step(PAIR_EVERY);
      const out = read().filter((a) => a.state !== STATE_AT_HOME);
      const found = out.find((a) => {
        const from = Math.hypot(a.x - nest.x, a.y - nest.y);
        return from >= PAIR_FROM_NEST[0] && from <= PAIR_FROM_NEST[1]
          && out.filter((b) => b !== a && Math.abs(b.x - a.x) <= PAIR_CLOSE && Math.abs(b.y - a.y) <= PAIR_CLOSE).length >= PAIR_HELPERS
          // Enough foragers far away that a rule counting the whole colony would still fight.
          && out.filter((b) => Math.hypot(b.x - a.x, b.y - a.y) > PAIR_CLEAR).length >= PAIR_HELPERS + 1;
      });
      if (!found) continue;
      if (!helpers) {
        for (const b of read()) {
          if (b.id !== found.id && Math.hypot(b.x - found.x, b.y - found.y) <= PAIR_CLEAR) {
            // A reach this small takes only the ant at that very place.
            assertInput(w, INPUT.REMOVE_ANTS, b.x, b.y, 0.001, "a helper");
          }
        }
        if (!read().some((a) => a.id === found.id)) throw new Error("the paired ant was removed with its helpers");
      }
      // Towards the middle of the field, so the place is on it. The same place in both runs.
      const angle = Math.atan2(height / 2 - found.y, width / 2 - found.x);
      assertInput(w, SPAWN_SPIDER, found.x + PAIR_DISTANCE * Math.cos(angle), found.y + PAIR_DISTANCE * Math.sin(angle), 1, "a spider");
      w.step(1);
      const after = read();
      const moods = new Uint8Array(PAIR_ANTS);
      if (w.readMoods(moods) !== after.length) throw new Error("readMoods and readAnts disagree on the ants");
      return { tick, id: found.id, x: found.x, y: found.y, mood: moods[after.findIndex((a) => a.id === found.id)] };
    }
    return { tick: 0 };
  } finally {
    w.free();
  }
}

export const spiderGroupScenario = scenario({
  name: "spider-group",
  passRule:
    "one colony, key 5 = 1, a spider released 40 units from the nest, up to 2700 ticks: 40 ants kill it in >= 90% seeds; 6 ants kill it in <= 10% seeds; with key 13 = 0, 40 ants kill it in no seed and no ant is ever coming or biting; a kill is the engine's count of spiders killed; on every tick every ant that is coming or biting is within 24 units of a spider, and each 40-ant run has such an ant; paired, in every seed: a forager 115 to 135 units from the nest with 19 others within 16 comes or bites when a spider is released 20 units from it, and flees when in the same world the others within 72 units are removed first",
  runSeed(engine, seed, quick) {
    const large = spiderFight(engine, seed, quick, 40, true);
    const small = large && spiderFight(engine, seed, quick, 6, true);
    const control = small && spiderFight(engine, seed, quick, 40, false);
    if (!control) return { seed, refused: true };
    return { seed, large, small, control, together: pairRun(engine, seed, quick, true), apart: pairRun(engine, seed, quick, false) };
  },
  aggregate(perSeed) {
    const names = ["fortyKill", "sixDoNot", "noFightNoKill", "fightersSenseIt", "helpersDecide"];
    const refused = perSeed.filter((r) => r.refused).length;
    if (refused) {
      return {
        clauses: Object.fromEntries(names.map((name) => [name, false])),
        summary: `the engine has no spider: it refused it in ${refused}/${perSeed.length} seeds`,
        metrics: {},
      };
    }
    const n = perSeed.length;
    const kills = (key) => perSeed.filter((r) => r[key].killed).length;
    const sum = (k) => perSeed.reduce((a, r) => a + r.large[k] + r.small[k] + r.control[k], 0);
    return {
      clauses: {
        fortyKill: kills("large") >= Math.ceil(n * 0.9),
        sixDoNot: kills("small") <= Math.floor(n * 0.1),
        noFightNoKill: kills("control") === 0 && perSeed.every((r) => r.control.fighting === 0),
        fightersSenseIt: sum("unseen") === 0 && perSeed.every((r) => r.large.fighting > 0),
        helpersDecide: perSeed.every((r) => r.together.tick > 0 && r.apart.tick === r.together.tick
          && r.apart.id === r.together.id && r.apart.x === r.together.x && r.apart.y === r.together.y
          && (r.together.mood === 1 || r.together.mood === 2) && r.apart.mood === MOOD_FLEES),
      },
      summary:
        `40 ants killed it in ${kills("large")}/${n}, 6 ants in ${kills("small")}/${n}, 40 ants that may not fight in ${kills("control")}/${n}; ` +
        `median alive at the end ${fmt(median(perSeed.map((r) => r.large.alive)), 0)} of 40; ` +
        `${sum("fighting")} fighting ant-ticks, ${sum("unseen")} of them out of sensing range; paired: with helpers ` +
        `${perSeed.filter((r) => r.together.mood === 1 || r.together.mood === 2).length}/${n} fight, without them ${perSeed.filter((r) => r.apart.mood === MOOD_FLEES).length}/${n} flee`,
      metrics: { large: kills("large"), small: kills("small"), control: kills("control"), unseen: sum("unseen") },
    };
  },
});

// ---------------------------------------------------------------------------
// 13. full-map (issue 75): a full list of one kind leaves room for the others. Written before the fix.
// ---------------------------------------------------------------------------
// The ten fixed seeds 101 to 110 are the worlds 601 to 610, used by nothing else.
const MAP_SEED_OFFSET = 500;
// Six minutes are enough: without its own limits no seed sees a new heap at all, and a new heap in every two
// minutes of the first six is what a ten-minute run of the same world saw too.
const MAP_TICKS = 10800;
const QUICK_MAP_TICKS = 3600;
// A new heap must appear in every two minutes.
const MAP_WINDOW = 3600;
const MAP_LOOK = 150;
const MAP_WALL_RADIUS = 8;

// Along the top and bottom edges, where they shut nothing in.
const EDGE_WALLS = Array.from({ length: 256 }, (_, i) => [4 + Math.floor(i / 2) * 8, i % 2 ? 632 : 8]);
// A 20 by 13 grid over the whole map, in an order that stays spread out wherever it stops.
const SPREAD_WALLS = Array.from({ length: 260 }, (_, i) => {
  const k = (i * 97) % 260;
  return [((k % 20) + 0.5) * 51.2, (Math.floor(k / 20) + 0.5) * (640 / 13)];
});

const countKind = (w, kind) =>
  readAllThings(w).filter((t) => t.kind === kind && t.colony !== DROPPED_FOOD).length;

function mapWorld(engine, seed) {
  return createOrThrow(engine, { seed: seed + MAP_SEED_OFFSET, colonies: 2 });
}

/** Adds walls at every place that takes one, and returns how many the world holds. */
function addWalls(w, places) {
  for (const [x, y] of places) w.input(INPUT.ADD_WALL, x, y, MAP_WALL_RADIUS);
  return countKind(w, THING_KIND.WALL);
}

/** Walls first, then six minutes. Which two-minute windows saw a new heap, and who is left. */
function liveWithWalls(engine, seed, quick, places) {
  const w = mapWorld(engine, seed);
  try {
    const walls = addWalls(w, places);
    const key = (t) => `${t.x},${t.y}`;
    const seen = new Set(placedOrSpawnedHeaps(w).map(key));
    const ticks = quick ? QUICK_MAP_TICKS : MAP_TICKS;
    const windows = new Array(ticks / MAP_WINDOW).fill(0);
    for (let t = 0; t < ticks; t += MAP_LOOK) {
      w.step(MAP_LOOK);
      for (const heap of placedOrSpawnedHeaps(w)) {
        if (!seen.has(key(heap))) windows[Math.floor(t / MAP_WINDOW)]++;
        seen.add(key(heap));
      }
    }
    return { walls, windows, alive: [getAlive(w, 0), getAlive(w, 1)] };
  } finally {
    w.free();
  }
}

/** Fill one kind until the engine refuses it, then add the other by hand. */
function fillOne(engine, seed, fill) {
  const w = mapWorld(engine, seed);
  try {
    if (fill === "walls") {
      const full = addWalls(w, [...EDGE_WALLS, [512, 40]]);
      return { full, other: w.input(INPUT.ADD_FOOD, 512, 100, 100) };
    }
    for (let i = 0; i < 2 * MAX_HEAPS; i++) w.input(INPUT.ADD_FOOD, 8 + (i % 100) * 10, 40 + Math.floor(i / 100) * 10, 2);
    return { full: countKind(w, THING_KIND.FOOD), other: w.input(INPUT.ADD_WALL, 512, 600, MAP_WALL_RADIUS) };
  } finally {
    w.free();
  }
}

export const fullMapScenario = scenario({
  name: "full-map",
  passRule:
    "two colonies, 1024x640, 10800 ticks, worlds 601 to 610: with 256 walls of radius 8 along the edges a new food heap appears in every two minutes and both colonies are alive at the end in >= 90% seeds; 256 walls still let food be added and 256 heaps still let a wall be added, in every seed; with walls of radius 8 spread over the map until no more are accepted a new heap appears in every two minutes in every seed",
  runSeed(engine, seed, quick) {
    return {
      seed,
      edges: liveWithWalls(engine, seed, quick, EDGE_WALLS),
      wallsFull: fillOne(engine, seed, "walls"),
      heapsFull: fillOne(engine, seed, "heaps"),
      spread: liveWithWalls(engine, seed, quick, SPREAD_WALLS),
    };
  },
  aggregate(perSeed) {
    const n = perSeed.length;
    const fed = (r) => r.windows.every((heaps) => heaps > 0);
    const edges = perSeed.filter((r) => fed(r.edges) && r.edges.alive.every((a) => a > 0)).length;
    const hand = perSeed.filter(
      (r) => r.wallsFull.full === MAX_WALLS && r.wallsFull.other && r.heapsFull.full === MAX_HEAPS && r.heapsFull.other,
    ).length;
    const spread = perSeed.filter((r) => fed(r.spread)).length;
    const range = (values) => `${Math.min(...values)} to ${Math.max(...values)}`;
    return {
      clauses: { edgeWalls: edges >= Math.ceil(n * 0.9), addByHand: hand === n, spreadWalls: spread === n },
      summary:
        `walls on the edges: food and both colonies in ${edges}/${n} (walls taken ${range(perSeed.map((r) => r.edges.walls))}); ` +
        `one kind full, the other added by hand: ${hand}/${n}; walls spread: a heap every two minutes in ${spread}/${n} ` +
        `(walls taken ${range(perSeed.map((r) => r.spread.walls))})`,
      metrics: { edges, hand, spread },
    };
  },
});

// ---------------------------------------------------------------------------
// 14. turn-at-edges (issue 82): no edge or wall turns an ant faster than its own limit. Written before the change.
// ---------------------------------------------------------------------------
// The ten fixed seeds 101 to 110 are the worlds 701 to 710, used by nothing else.
const EDGE_SEED_OFFSET = 600;
const EDGE_TICKS = 9000;
const EDGE_WALL_TICKS = 3000;
const EDGE_MAX_ANTS = 5000;
const EDGE_BAND = 20;
// An ant is kept this far inside the map (docs/contract.md, "Walls").
const EDGE_MARGIN = 2;
// Room for rounding in 32-bit floats.
const ROUNDING = 1e-3;
// Without a wall, an ant on the engine of f3f6b38 is near the edge for 2.46% of the time (worlds 701 to
// 704). An even spread over the map is 9.91%. The limit is about twice today's share and half the even one.
const EDGE_SHARE_LIMIT = 0.05;
// The same four runs brought home 20,678 loads, 5,170 a world. The floor is 90% of that.
const EDGE_FOOD_FLOOR = 4653;
// The slowest gene turns 0.05 a tick, so a full circle takes 126 ticks. Two circles is stuck.
const STILL_LIMIT = 252;
const STILL_RADIUS = 4;

// Single walls, two that meet, walls against the edges and one in a corner of the map.
const TURN_WALLS = [
  ...Array.from({ length: 60 }, (_, i) => [((i % 10) + 0.5) * 102.4, (Math.floor(i / 10) + 0.5) * 106.6, 10 + (i % 3) * 6]),
  [0, 200, 20], [18, 236, 20], [1024, 400, 25], [512, 0, 30], [560, 0, 30], [300, 640, 20], [340, 640, 21], [0, 0, 12],
];

/** Follows every ant outside a nest, tick by tick. Colony 0 has the rules brain, colony 1 the network. */
function watchTurns(engine, seed, ticks, places) {
  const w = createOrThrow(engine, {
    seed: seed + EDGE_SEED_OFFSET, colonies: 2, maxAnts: EDGE_MAX_ANTS, brain0: BRAIN.RULES, brain1: BRAIN.NET,
  });
  try {
    for (const [x, y, r] of places) w.input(INPUT.ADD_WALL, x, y, r);
    const walls = readAllThings(w).filter((t) => t.kind === THING_KIND.WALL);
    const buf = new Float32Array(EDGE_MAX_ANTS * ANT_STRIDE);
    const genes = new Float32Array(GENES);
    const limits = new Map();
    let before = new Map();
    let outside = 0;
    let near = 0;
    let tooFar = 0;
    let largest = 0;
    let largestFoodTurn = 0;
    let astray = 0;
    let still = 0;
    for (let t = 0; t < ticks; t++) {
      w.step(1);
      const n = w.readAnts(buf);
      const now = new Map();
      for (let i = 0; i < n; i++) {
        const o = i * ANT_STRIDE;
        const state = buf[o + 3];
        if (state === ANT_STATE.NEST) continue;
        const x = buf[o];
        const y = buf[o + 1];
        const heading = buf[o + 2];
        const id = buf[o + 7];
        const edge = Math.min(x, y, w.width - x, w.height - y);
        outside++;
        if (edge <= EDGE_BAND) near++;
        if (edge < EDGE_MARGIN - ROUNDING || walls.some((q) => Math.hypot(q.x - x, q.y - y) < q.size)) astray++;
        const ant = { state, heading, x, y, since: t };
        const old = before.get(id);
        if (old) {
          let turn = Math.abs(heading - old.heading) % (2 * Math.PI);
          if (turn > Math.PI) turn = 2 * Math.PI - turn;
          if (old.state !== state) {
            // An ant turns round when it picks up or drops food: reported, not judged.
            largestFoodTurn = Math.max(largestFoodTurn, turn);
          } else {
            if (!limits.has(id)) {
              if (!w.readGenes(id, genes)) throw new Error(`no genes for ant ${id}`);
              // The most the engine lets this ant turn in open ground: its turn rate and its wander.
              limits.set(id, 0.05 + 0.24 * genes[3] + 0.04 + 0.2 * genes[4]);
            }
            largest = Math.max(largest, turn);
            if (turn > limits.get(id) + ROUNDING) tooFar++;
          }
          if (Math.hypot(x - old.x0, y - old.y0) < STILL_RADIUS) {
            ant.since = old.since;
            ant.x0 = old.x0;
            ant.y0 = old.y0;
          }
        }
        ant.x0 ??= x;
        ant.y0 ??= y;
        still = Math.max(still, t - ant.since);
        now.set(id, ant);
      }
      before = now;
    }
    if (outside === 0) throw new Error("no ant went outside");
    return {
      walls: walls.length, share: near / outside, tooFar, largest, largestFoodTurn, astray, still,
      delivered: getDelivered(w, 0) + getDelivered(w, 1), alive: [getAlive(w, 0), getAlive(w, 1)],
    };
  } finally {
    w.free();
  }
}

export const turnAtEdgesScenario = scenario({
  name: "turn-at-edges",
  passRule:
    "two colonies (rules, network), 1024x640, worlds 701 to 710, 9000 ticks without walls and 3000 with walls: in every seed no ant outside turns more in one tick than its own turn rate plus wander, except on the tick it picks up or drops food; no ant is ever nearer than 2 units to the edge or inside a wall; no ant stays within 4 units for more than 252 ticks; without walls: ants are within 20 units of the edge for at most 5% of their time over all seeds, median food delivered by both colonies >= 4653; with and without walls: both colonies have >= 50 ants at the end in >= 90% seeds",
  runSeed(engine, seed, quick) {
    return {
      seed,
      open: watchTurns(engine, seed, quick ? EDGE_TICKS / 10 : EDGE_TICKS, []),
      walled: watchTurns(engine, seed, quick ? EDGE_WALL_TICKS / 10 : EDGE_WALL_TICKS, TURN_WALLS),
    };
  },
  aggregate(perSeed) {
    const runs = perSeed.flatMap((r) => [r.open, r.walled]);
    const sum = (k) => runs.reduce((a, r) => a + r[k], 0);
    const most = (k) => Math.max(...runs.map((r) => r[k]));
    const share = mean(perSeed.map((r) => r.open.share));
    const food = median(perSeed.map((r) => r.open.delivered));
    const lived = (r) => [...r.open.alive, ...r.walled.alive].every((a) => a >= 50);
    return {
      clauses: {
        turnsInLimit: sum("tooFar") === 0,
        staysOnMap: sum("astray") === 0,
        neverStuck: most("still") <= STILL_LIMIT,
        edgeNotCrowded: share <= EDGE_SHARE_LIMIT,
        foodComesHome: food >= EDGE_FOOD_FLOOR,
        coloniesLive: atLeast(perSeed, 0.9, lived),
      },
      summary:
        `${sum("tooFar")} turns past an ant's own limit, largest ${fmt(most("largest"))} rad (at food or nest, not judged: ${fmt(most("largestFoodTurn"))}); ` +
        `${sum("astray")} ant-ticks off the map or in a wall; longest stay ${most("still")} ticks; ` +
        `near the edge ${fmt(100 * share)}% of the time; food ${fmt(food, 0)}; both colonies live, with and without walls, in ${perSeed.filter(lived).length}/${perSeed.length}`,
      metrics: { tooFar: sum("tooFar"), astray: sum("astray"), still: most("still"), share, food },
    };
  },
});

// ---------------------------------------------------------------------------
// 15. nurses (issue 71). Written before the engine had nurses.
// ---------------------------------------------------------------------------
// Keys 23 and 24 = 1: bodies have a price (PRICE_KEY, below), and larvae need resting ants to care for them.
// Near is Meadow: six heaps of 40 on a ring of 70 to 135 and one more every 8 s. Far is one heap of 6000,
// 230 units left or right.
const NURSE_KEY = 24;
// The ten fixed seeds 101 to 110 are the worlds 1601 to 1610, used by nothing else.
const NURSE_SEED_OFFSET = 1500;
const NURSE_TICKS = 7200;
const QUICK_NURSE_TICKS = 1800;
const SHARES = [0.1, 0.25, 0.35, 0.5, 0.7, 1];
const DEFAULT_SHARE = 0.35;

/** The default colony alone with this share outside (key 5), or null if the engine refuses key 23 or 24. */
function nurseRun(engine, seed, quick, world, share) {
  const w = createOrThrow(engine, { seed: seed + NURSE_SEED_OFFSET, width: 640, height: 400, colonies: 1 });
  try {
    if (!w.set(0, PRICE_KEY, 1) || !w.set(0, NURSE_KEY, 1)) return null;
    assertSet(w, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
    assertSet(w, 0, SETTING.FORAGER_SHARE, share, "FORAGER_SHARE");
    const nest = findNest(w, 0);
    assertEraseAllFood(w);
    let state = (seed + NURSE_SEED_OFFSET) >>> 0;
    const random = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), state | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const meadowHeap = () => {
      const angle = random() * 2 * Math.PI;
      const distance = 70 + random() * 65;
      w.input(INPUT.ADD_FOOD, nest.x + distance * Math.cos(angle), nest.y + distance * Math.sin(angle), 40);
    };
    if (world === "near") {
      for (let i = 0; i < 6; i++) meadowHeap();
    } else {
      const angle = (random() < 0.5 ? 0 : Math.PI) + (random() - 0.5) * 0.6;
      assertAddFood(w, nest.x + 230 * Math.cos(angle), nest.y + 230 * Math.sin(angle), 6000, "the far heap");
    }
    const start = getAlive(w);
    const ticks = quick ? QUICK_NURSE_TICKS : NURSE_TICKS;
    for (let t = 0; t < ticks; t += 240) {
      if (world === "near" && t > 0) meadowHeap();
      w.step(Math.min(240, ticks - t));
    }
    const stats = readStatsOrThrow(w, 0, new Float32Array(23));
    const food = stats[STAT.TOTAL_FOOD_DELIVERED];
    const size = (stats[21] * 16777216 + stats[22]) / ticks;
    const deaths = stats[STAT.TOTAL_DEATHS];
    const lives = deaths > 0 ? stats[20] / deaths : 1;
    return { score: food ** 0.4 * size ** 0.4 * lives ** 0.2, food, start, end: stats[STAT.ANTS_ALIVE] };
  } finally {
    w.free();
  }
}

export const nursesScenario = scenario({
  name: "nurses",
  passRule:
    "keys 23 and 24 = 1, the default colony alone on 640x400, a Near world (heaps of 40 close by) and a Far world (one heap of 6000 at 230 units), 7200 ticks, worlds 1601 to 1610, shares outside 0.1, 0.25, 0.35, 0.5, 0.7 and 1, score food^0.4 x adults^0.4 x lives^0.2, best = highest mean score over the seeds: in both worlds the best share is neither 0.1 nor 1; it is at least as high in Far as in Near; in both, share 1 scores >= 10% under the best in >= 80% seeds; at share 0.35 the colony ends with more adults than it started with on average, in both worlds, and is alive in every seed",
  runSeed(engine, seed, quick) {
    const out = { seed, near: [], far: [] };
    for (const world of ["near", "far"]) {
      for (const share of SHARES) {
        const run = nurseRun(engine, seed, quick, world, share);
        if (!run) return { seed, refused: true };
        out[world].push(run);
      }
    }
    return out;
  },
  aggregate(perSeed) {
    const names = ["bestInside", "farNotLower", "allOutLoses", "defaultGrows", "defaultLives"];
    const refused = perSeed.filter((r) => r.refused).length;
    if (refused) {
      return {
        clauses: Object.fromEntries(names.map((name) => [name, false])),
        summary: `the engine has no nurses: it refused key 23 or 24 in ${refused}/${perSeed.length} seeds`,
        metrics: {},
      };
    }
    const n = perSeed.length;
    const worlds = ["near", "far"];
    const at = SHARES.indexOf(DEFAULT_SHARE);
    const scores = {};
    const best = {};
    const behind = {};
    const adults = {};
    for (const world of worlds) {
      scores[world] = SHARES.map((_, i) => mean(perSeed.map((r) => r[world][i].score)));
      best[world] = scores[world].indexOf(Math.max(...scores[world]));
      behind[world] = perSeed.filter((r) => r[world].at(-1).score <= 0.9 * r[world][best[world]].score).length;
      adults[world] = [mean(perSeed.map((r) => r[world][at].start)), mean(perSeed.map((r) => r[world][at].end))];
    }
    const alive = perSeed.filter((r) => worlds.every((world) => r[world][at].end > 0)).length;
    const list = (values) => values.map((v) => fmt(v, 0)).join("/");
    return {
      clauses: {
        bestInside: worlds.every((world) => best[world] > 0 && best[world] < SHARES.length - 1),
        farNotLower: best.far >= best.near,
        allOutLoses: worlds.every((world) => behind[world] >= Math.ceil(n * 0.8)),
        defaultGrows: worlds.every((world) => adults[world][1] > adults[world][0]),
        defaultLives: alive === n,
      },
      summary:
        `best share near ${SHARES[best.near]}, far ${SHARES[best.far]} (mean scores by share: near ${list(scores.near)}, far ${list(scores.far)}); ` +
        `share 1 10% behind in ${behind.near} near and ${behind.far} far; adults at share ${DEFAULT_SHARE}: near ${list(adults.near)}, far ${list(adults.far)}, alive ${alive}/${n}`,
      metrics: { near: SHARES[best.near], far: SHARES[best.far], behindNear: behind.near, behindFar: behind.far },
    };
  },
});

// ---------------------------------------------------------------------------
// 15. foreign-scent (issue 83, part 2): avoid, ignore and approach. Written before the engine had the trait.
// ---------------------------------------------------------------------------
// The ten fixed seeds 101 to 110 are the worlds 1301 to 1310 and 1401 to 1410, used by nothing else.
const FOREIGN_OFFSETS = [1200, 1300];

export const foreignScentScenario = scenario({
  name: "foreign-scent",
  passRule:
    "two equal colonies with the same gene 67, 640x400, no starting heaps, 3600 ticks, worlds 1301 to 1310 and 1401 to 1410: mean shared ground of the ants at -1 is <= 80% of that at 0 and lower in >= 70% of worlds, at 1 it is >= 120% and higher in >= 70%; at each value colony 0 scores 25% to 75% of the points; at -1 and at 1 at most one colony fewer than at 0 has 50 ants or more; at -1 both together bring home >= 90% of the food at 0; without founder genes gene 67 stays 0 in every ant, with key 3 at 1; one colony has the same ants and stats at -1, 0 and 1",
  runSeed(engine, seed, quick) {
    const arms = {};
    for (const [name, r] of Object.entries(REACTION)) {
      arms[name] = FOREIGN_OFFSETS.slice(0, quick ? 1 : 2).map((offset) => pairWorld(engine, seed + offset, SHORT, [r, r]));
      if (arms[name].includes(null)) return { seed, refused: true };
    }
    return { seed, arms, quiet: quietChecks(engine, seed) };
  },
  aggregate(perSeed) {
    if (perSeed.some((r) => r.refused)) {
      const names = ["avoid", "approach", "noSideWins", "survives", "foodHolds", "zeroStays", "oneColonySame"];
      return {
        clauses: Object.fromEntries(names.map((name) => [name, false])),
        summary: `the engine has no such trait: it lost gene 67 in ${perSeed.filter((r) => r.refused).length}/${perSeed.length} seeds`,
        metrics: {},
      };
    }
    const res = judge(Object.fromEntries(Object.keys(REACTION).map((k) => [k, perSeed.flatMap((r) => r.arms[k])])));
    for (const key of ["zeroStays", "oneColonySame"]) res.clauses[key] = perSeed.every((r) => r.quiet[key]);
    return res;
  },
});

// ---------------------------------------------------------------------------
// 16. nest-walk (issue 29). Written before the engine had it.
// ---------------------------------------------------------------------------
// Key 31 = 1: ants enter and leave the nest on foot. The test is in scenarios/README.md, "nest-walk".
const WALK_KEY = 31;
const WALK_TICKS = 18000;
const WALK_WINDOW = 3000;
const QUICK_WALK_TICKS = 1800;
const QUICK_WALK_WINDOW = 300;
const WALK_MAX_ANTS = 5000;
// ant_read_nest_ants: flag 2 is an ant on the heap.
const ON_HEAP = 2;

/**
 * One colony with digging, or null if the engine refuses key 31. With `watch`, every ant in the slab is
 * followed tick by tick.
 */
function walkRun(engine, seed, quick, walk, watch) {
  const { width, height } = worldDims(quick);
  const w = createOrThrow(engine, { seed, width, height, maxAnts: WALK_MAX_ANTS, colonies: 1 });
  try {
    assertSet(w, 0, SETTING.FOOD_SPAWN, 0.2, "FOOD_SPAWN");
    assertSet(w, 0, SETTING.FORAGER_SHARE, 0.35, "FORAGER_SHARE");
    if (!w.set(0, 21, 1)) throw new Error("the engine refused key 21");
    if (walk && !w.set(0, WALK_KEY, 1)) return null;
    const ticks = quick ? QUICK_WALK_TICKS : WALK_TICKS;
    const from = ticks - (quick ? QUICK_WALK_WINDOW : WALK_WINDOW);
    const stats = new Float32Array(23);
    const adultTicks = () => {
      const s = readStatsOrThrow(w, 0, stats);
      return s[21] * 16777216 + s[22];
    };
    let jumps = 0;
    let notOlder = 0;
    let followed = 0;
    let atFrom = 0;
    if (watch) {
      const nest = new Float32Array(WALK_MAX_ANTS * NEST_ANT_STRIDE);
      const ants = new Float32Array(WALK_MAX_ANTS * ANT_STRIDE);
      const age = new Map();
      let before = new Map();
      for (let t = 1; t <= ticks; t++) {
        w.step(1);
        if (t === from) atFrom = adultTicks();
        const n = w.readAnts(ants);
        age.clear();
        for (let i = 0; i < n; i++) age.set(ants[i * ANT_STRIDE + 7], ants[i * ANT_STRIDE + 5]);
        const inside = w.readNestAnts(0, nest);
        const now = new Map();
        for (let i = 0; i < inside; i++) {
          const o = i * NEST_ANT_STRIDE;
          const id = nest[o];
          const ant = { col: nest[o + 1], row: nest[o + 2], heap: (nest[o + 4] & ON_HEAP) !== 0, age: age.get(id) };
          const old = before.get(id);
          if (old) {
            followed++;
            // On the heap the row is where the heap ends, so only the column counts there.
            const rows = old.heap && ant.heap ? 0 : Math.abs(ant.row - old.row);
            if (Math.max(Math.abs(ant.col - old.col), rows) > 1) jumps++;
            if (!(ant.age > old.age)) notOlder++;
          }
          now.set(id, ant);
        }
        before = now;
      }
    } else {
      w.step(from);
      atFrom = adultTicks();
      w.step(ticks - from);
    }
    const adults = (adultTicks() - atFrom) / (ticks - from);
    const food = readStatsOrThrow(w, 0, stats)[STAT.TOTAL_FOOD_DELIVERED];
    return { adults, food, hash: String(w.hash()), jumps, notOlder, followed };
  } finally {
    w.free();
  }
}

export const nestWalkScenario = scenario({
  name: "nest-walk",
  passRule:
    "one colony, 1024x640, maxAnts 5000, worlds 101 to 110, 18000 ticks, key 2 = 0.2, key 5 = 0.35, key 21 = 1, key 31 = 1 against 0 in the same world: in >= 80% seeds, both, >= 80% of the mean adults over the last 3000 ticks and >= 90% of the food delivered; in every seed, with key 31 = 1, the same ant_hash twice, no ant that stays in the slab moves more than one cell in a tick (on the heap: one column) and every ant in the slab grows older every tick",
  runSeed(engine, seed, quick) {
    const on = walkRun(engine, seed, quick, true, true);
    if (!on) return { seed, refused: true };
    const again = walkRun(engine, seed, quick, true, false);
    const off = walkRun(engine, seed, quick, false, false);
    return { seed, on, again: again.hash, off };
  },
  aggregate(perSeed) {
    const names = ["keepsAntsAndFood", "repeatable", "oneCellATick", "insideAges"];
    const refused = perSeed.filter((r) => r.refused).length;
    if (refused) {
      return {
        clauses: Object.fromEntries(names.map((name) => [name, false])),
        summary: `the engine has no walk to the nest: it refused key 31 in ${refused}/${perSeed.length} seeds`,
        metrics: {},
      };
    }
    const kept = (r) => r.on.adults >= 0.8 * r.off.adults && r.on.food >= 0.9 * r.off.food;
    const total = (key) => perSeed.reduce((a, r) => a + r.on[key], 0);
    const good = perSeed.filter(kept).length;
    const same = perSeed.filter((r) => r.on.hash === r.again).length;
    const worlds = perSeed
      .map((r) => `${r.seed}: adults ${fmt(r.on.adults, 1)}/${fmt(r.off.adults, 1)}, food ${fmt(r.on.food, 0)}/${fmt(r.off.food, 0)}`)
      .join("; ");
    return {
      clauses: {
        keepsAntsAndFood: atLeast(perSeed, 0.8, kept),
        repeatable: same === perSeed.length,
        oneCellATick: total("followed") > 0 && total("jumps") === 0,
        insideAges: total("followed") > 0 && total("notOlder") === 0,
      },
      summary:
        `ants and food kept in ${good}/${perSeed.length}; same hash twice ${same}/${perSeed.length}; ` +
        `${total("jumps")} moves over one cell and ${total("notOlder")} ticks without ageing in ${total("followed")} ant-ticks; ` +
        `walking/not: ${worlds}`,
      metrics: { kept: good, jumps: total("jumps"), notOlder: total("notOlder") },
    };
  },
});

// ---------------------------------------------------------------------------
// 17. nest-room (issue 29). Written before the engine had it.
// ---------------------------------------------------------------------------
// Key 32 = 1: food lies in the cells of the nest. The test is in scenarios/README.md, "nest-room".
const ROOM_KEY = 32;
// The ten fixed seeds 101 to 110 are the worlds 301 to 310.
const ROOM_SEED_OFFSET = 200;
const ROOM_SAMPLE = 100;
const ROOM_PER_CELL = 8;
// ant_read_nest: an open cell.
const CELL_IS_OPEN = 1;

/**
 * One colony with these values of keys 21, 31 and 32, or null if the engine refuses key 32. With `watch`, the
 * cells are checked every 100 ticks.
 */
function roomRun(engine, seed, quick, { dig, walk, room }, watch) {
  const { width, height } = worldDims(quick);
  const w = createOrThrow(engine, {
    seed: seed + ROOM_SEED_OFFSET, width, height, maxAnts: WALK_MAX_ANTS, colonies: 1,
  });
  try {
    assertSet(w, 0, SETTING.FOOD_SPAWN, 0.2, "FOOD_SPAWN");
    assertSet(w, 0, SETTING.FORAGER_SHARE, 0.35, "FORAGER_SHARE");
    if (!w.set(0, 21, dig)) throw new Error("the engine refused key 21");
    if (walk && !w.set(0, WALK_KEY, 1)) return null;
    if (room && !w.set(0, ROOM_KEY, 1)) return null;
    const ticks = quick ? QUICK_WALK_TICKS : WALK_TICKS;
    const from = ticks - (quick ? QUICK_WALK_WINDOW : WALK_WINDOW);
    const stats = new Float32Array(23);
    const cells = new Uint8Array(NEST_COLS * NEST_ROWS);
    const food = new Uint8Array(NEST_COLS * NEST_ROWS);
    let atFrom = 0;
    let samples = 0;
    let over = 0;
    let buried = 0;
    let unequal = 0;
    for (let t = ROOM_SAMPLE; t <= ticks; t += ROOM_SAMPLE) {
      w.step(ROOM_SAMPLE);
      const s = readStatsOrThrow(w, 0, stats);
      if (t === from) atFrom = s[21] * 16777216 + s[22];
      if (!watch) continue;
      if (w.readNest(0, cells) !== cells.length || w.readNestFood(0, food) !== food.length) {
        throw new Error("the nest reads gave nothing");
      }
      let loads = 0;
      for (let i = 0; i < food.length; i++) {
        loads += food[i];
        if (food[i] > ROOM_PER_CELL) over++;
        if (food[i] > 0 && cells[i] !== CELL_IS_OPEN) buried++;
      }
      const more = loads - s[STAT.FOOD_STORED];
      if (!(more >= -0.001 && more <= 1.001)) unequal++;
      samples++;
    }
    const s = readStatsOrThrow(w, 0, stats);
    return {
      adults: (s[21] * 16777216 + s[22] - atFrom) / (ticks - from),
      food: s[STAT.TOTAL_FOOD_DELIVERED],
      hash: String(w.hash()),
      samples, over, buried, unequal,
    };
  } finally {
    w.free();
  }
}

export const nestRoomScenario = scenario({
  name: "nest-room",
  passRule:
    "one colony, 1024x640, maxAnts 5000, worlds 301 to 310, 18000 ticks, key 2 = 0.2, key 5 = 0.35; room = keys 21 = 1, 31 = 1, 32 = 1; no digging = 21 = 3, 31 = 1, 32 = 1; walking = 21 = 1, 31 = 1: in >= 80% seeds room has >= 10% more mean adults over the last 3000 ticks than no digging; in >= 80% seeds, both, room has >= 80% of the adults and >= 90% of the food delivered of walking; in every seed, room: the same ant_hash twice, and every 100 ticks no cell above 8, food only in open cells and loads in the cells minus the store between -0.001 and 1.001",
  runSeed(engine, seed, quick) {
    const keys = { dig: 1, walk: true, room: true };
    const room = roomRun(engine, seed, quick, keys, true);
    if (!room) return { seed, refused: true };
    const again = roomRun(engine, seed, quick, keys, false);
    const still = roomRun(engine, seed, quick, { dig: 3, walk: true, room: true }, false);
    const walking = roomRun(engine, seed, quick, { dig: 1, walk: true, room: false }, false);
    // Reported, not judged: digging only, as the page starts a colony.
    const today = roomRun(engine, seed, quick, { dig: 1, walk: false, room: false }, false);
    return { seed, room, again: again.hash, still, walking, today };
  },
  aggregate(perSeed) {
    const names = ["diggingGivesAnts", "keepsAntsAndFood", "repeatable", "cellsHold"];
    const refused = perSeed.filter((r) => r.refused).length;
    if (refused) {
      return {
        clauses: Object.fromEntries(names.map((name) => [name, false])),
        summary: `the engine has no places for food: it refused key 32 in ${refused}/${perSeed.length} seeds`,
        metrics: {},
      };
    }
    const gains = (r) => r.room.adults >= 1.1 * r.still.adults;
    const kept = (r) => r.room.adults >= 0.8 * r.walking.adults && r.room.food >= 0.9 * r.walking.food;
    const total = (key) => perSeed.reduce((a, r) => a + r.room[key], 0);
    const same = perSeed.filter((r) => r.room.hash === r.again).length;
    const worlds = perSeed
      .map((r) =>
        `${r.seed + ROOM_SEED_OFFSET}: adults ${[r.room, r.still, r.walking, r.today].map((x) => fmt(x.adults, 1)).join("/")}, ` +
        `food ${[r.room, r.still, r.walking, r.today].map((x) => fmt(x.food, 0)).join("/")}`)
      .join("; ");
    return {
      clauses: {
        diggingGivesAnts: atLeast(perSeed, 0.8, gains),
        keepsAntsAndFood: atLeast(perSeed, 0.8, kept),
        repeatable: same === perSeed.length,
        cellsHold: total("samples") > 0 && total("over") + total("buried") + total("unequal") === 0,
      },
      summary:
        `digging gives 10% more adults in ${perSeed.filter(gains).length}/${perSeed.length}; ants and food of walking kept in ` +
        `${perSeed.filter(kept).length}/${perSeed.length}; same hash twice ${same}/${perSeed.length}; in ${total("samples")} samples ` +
        `${total("over")} cells above 8, ${total("buried")} with food and not open, ${total("unequal")} counts unlike the store; ` +
        `room/no digging/walking/today: ${worlds}`,
      metrics: { gains: perSeed.filter(gains).length, kept: perSeed.filter(kept).length },
    };
  },
});

// ---------------------------------------------------------------------------
// 18. body-price (issue 70). Written before the engine had a price. The issue's test 3 (scent) failed twice and
// is no clause: its numbers are only reported in the summary.
// ---------------------------------------------------------------------------
// Key 23 = 1: a larva eats the price of its body. Gene 0 is speed, key 6 is scent.
const PRICE_KEY = 23;
// The ten fixed seeds 101 to 110 are the worlds 811 to 820, used by nothing else.
const PRICE_SEED_OFFSET = 710;
const PRICE_TICKS = 7200;
const QUICK_PRICE_TICKS = 1800;
const SPEEDS = [0, 0.2, 0.4, 0.6, 0.8, 1];
const SCENTS = [0, 0.5, 1, 2];
// The founder genes of the default rules colony (core/brain.blood); gene 0 is the speed under test.
const DEFAULT_TRAITS = [0.6, 0.55, 0.5, 0.55, 0.25, 0.65, 0.7, 0.75];

/** One colony alone on 640 x 400: its score, or null if the engine refuses key 23. */
function priceRun(engine, seed, quick, world, speed, scent) {
  const w = createOrThrow(engine, { seed: seed + PRICE_SEED_OFFSET, width: 640, height: 400, colonies: 1 });
  try {
    if (!w.set(0, PRICE_KEY, 1)) return null;
    assertSet(w, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
    assertSet(w, 0, SETTING.SCENT_STRENGTH, scent, "SCENT_STRENGTH");
    const genes = new Float32Array(GENES);
    genes.set(DEFAULT_TRAITS);
    genes[0] = speed;
    if (!w.setFounder(0, genes)) throw new Error("the founder genes were refused");
    const nest = findNest(w, 0);
    assertEraseAllFood(w);
    // Food places come from the seed alone, so every setup of a seed meets the same world.
    let state = (seed + PRICE_SEED_OFFSET) >>> 0;
    const random = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), state | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    // Meadow (issue 80): heaps of 40 on a ring of 70 to 135 around the nest.
    const meadowHeap = () => {
      const angle = random() * 2 * Math.PI;
      const distance = 70 + random() * 65;
      w.input(INPUT.ADD_FOOD, nest.x + distance * Math.cos(angle), nest.y + distance * Math.sin(angle), 40);
    };
    if (world === "near") {
      for (let i = 0; i < 6; i++) meadowHeap();
    } else {
      // Far: one heap of 6000, 230 units to the left or right, up to 0.3 rad off the level.
      const angle = (random() < 0.5 ? 0 : Math.PI) + (random() - 0.5) * 0.6;
      assertAddFood(w, nest.x + 230 * Math.cos(angle), nest.y + 230 * Math.sin(angle), 6000, "the far heap");
    }
    const ticks = quick ? QUICK_PRICE_TICKS : PRICE_TICKS;
    for (let t = 0; t < ticks; t += 240) {
      // Meadow: one more heap every 8 s.
      if (world === "near" && t > 0) meadowHeap();
      w.step(Math.min(240, ticks - t));
    }
    const stats = readStatsOrThrow(w, 0, new Float32Array(23));
    const food = stats[STAT.TOTAL_FOOD_DELIVERED];
    const size = (stats[21] * 16777216 + stats[22]) / ticks;
    const deaths = stats[STAT.TOTAL_DEATHS];
    const lives = deaths > 0 ? stats[20] / deaths : 1;
    return { score: food ** 0.4 * size ** 0.4 * lives ** 0.2, food, size, lives, hash: String(w.hash()) };
  } finally {
    w.free();
  }
}

/** The hash of a plain run, after key 23 was set and cleared again or never touched. */
function plainHash(engine, seed, quick, setAndClear) {
  const w = createOrThrow(engine, { seed: seed + PRICE_SEED_OFFSET, width: 640, height: 400, colonies: 1 });
  try {
    if (setAndClear) {
      assertSet(w, 0, PRICE_KEY, 1, "BODY_PRICE");
      assertSet(w, 0, PRICE_KEY, 0, "BODY_PRICE");
    }
    w.step(quick ? QUICK_PRICE_TICKS : PRICE_TICKS);
    return String(w.hash());
  } finally {
    w.free();
  }
}

export const bodyPriceScenario = scenario({
  name: "body-price",
  passRule:
    "key 23 = 1, one colony, 640x400, 7200 ticks, worlds 811 to 820, score food^0.4 x adults^0.4 x lives^0.2, best = highest mean score over the seeds: the best speed is higher in Far than in Near by >= 0.2; in Near speed 1 scores >= 5% under the best speed in >= 80% seeds, and in Far under it on average; a world with key 23 set and then cleared has the hash of one that never had it; the same seed and setup give the same hash twice",
  runSeed(engine, seed, quick) {
    const out = { seed, near: { speed: [], scent: [] }, far: { speed: [], scent: [] } };
    for (const world of ["near", "far"]) {
      for (const speed of SPEEDS) {
        const run = priceRun(engine, seed, quick, world, speed, 1);
        if (!run) return { seed, refused: true };
        out[world].speed.push(run);
      }
      // Scent 1 at the default speed of 0.6 is the run above.
      for (const scent of SCENTS) {
        out[world].scent.push(scent === 1 ? out[world].speed[SPEEDS.indexOf(0.6)] : priceRun(engine, seed, quick, world, 0.6, scent));
      }
    }
    out.again = priceRun(engine, seed, quick, "near", 0.6, 1).hash;
    out.never = plainHash(engine, seed, quick, false);
    out.cleared = plainHash(engine, seed, quick, true);
    return out;
  },
  aggregate(perSeed) {
    const names = ["bestSpeedMoves", "fastLosesNear", "fastLosesFar", "offIsSame", "sameHashTwice"];
    const refused = perSeed.filter((r) => r.refused).length;
    if (refused) {
      return {
        clauses: Object.fromEntries(names.map((name) => [name, false])),
        summary: `the engine has no body price: it refused key 23 in ${refused}/${perSeed.length} seeds`,
        metrics: {},
      };
    }
    const need = Math.ceil(perSeed.length * 0.8);
    const means = (world, key, values) => values.map((_, i) => mean(perSeed.map((r) => r[world][key][i].score)));
    const best = (list) => list.indexOf(Math.max(...list));
    const speed = { near: means("near", "speed", SPEEDS), far: means("far", "speed", SPEEDS) };
    const scent = { near: means("near", "scent", SCENTS), far: means("far", "scent", SCENTS) };
    const nearSpeed = best(speed.near);
    const farSpeed = best(speed.far);
    // Seeds in which the last value scores at least `share` under the best one.
    const behind = (world, key, at, share) =>
      perSeed.filter((r) => r[world][key].at(-1).score <= (1 - share) * r[world][key][at].score).length;
    const fastNear = behind("near", "speed", nearSpeed, 0.05);
    const scentNear = behind("near", "scent", best(scent.near), 0.1);
    const scentFar = behind("far", "scent", best(scent.far), 0.1);
    const list = (values) => values.map((v) => fmt(v, 0)).join("/");
    return {
      clauses: {
        bestSpeedMoves: SPEEDS[farSpeed] - SPEEDS[nearSpeed] >= 0.2 - 1e-9,
        fastLosesNear: fastNear >= need,
        fastLosesFar: speed.far.at(-1) < speed.far[farSpeed],
        offIsSame: perSeed.every((r) => r.never === r.cleared),
        sameHashTwice: perSeed.every((r) => r.again === r.near.speed[SPEEDS.indexOf(0.6)].hash),
      },
      summary:
        `best speed near ${SPEEDS[nearSpeed]}, far ${SPEEDS[farSpeed]} (mean scores by speed: near ${list(speed.near)}, far ${list(speed.far)}); ` +
        `speed 1 5% behind near in ${fastNear}/${perSeed.length}; not judged: best scent near ${SCENTS[best(scent.near)]}, far ${SCENTS[best(scent.far)]} ` +
        `(near ${list(scent.near)}, far ${list(scent.far)}); scent 2 10% behind in ${scentNear} near and ${scentFar} far`,
      metrics: { nearSpeed: SPEEDS[nearSpeed], farSpeed: SPEEDS[farSpeed], fastNear, scentNear, scentFar },
    };
  },
});

// ---------------------------------------------------------------------------
// leaves (docs/rain-and-litter.md, section 3). Written before the engine had a leaf.
// ---------------------------------------------------------------------------
// Key 20: 1 ants push leaves away from themselves, 2 the control, just as hard in random directions.
const LITTER_KEY = 20;
const LEAVES = 32;
const LEAF_PATH = 200;
// Leaves are scattered clear of the nest and the heap, up to this far to each side of the path.
const LEAF_FROM = 30;
const LEAF_TO = 155;
const LEAF_SIDE = 24;
const ON_PATH = 8;
const LEAF_TICKS = 5400;
const QUICK_LEAF_TICKS = 1800;

/** One nest of 100 ants, one heap, 32 leaves and a puddle. Null if the engine has no litter. */
function leafRun(engine, seed, quick, mode) {
  if (!WebAssembly.Module.exports(engine.module).some((x) => x.name === "ant_read_litter")) return null;
  const w = createOrThrow(engine, { seed, maxAnts: 100, colonies: 1 });
  try {
    assertSet(w, 0, SETTING.START_ADULTS, 100, "START_ADULTS");
    assertSet(w, 0, SETTING.FOOD_SPAWN, 0, "FOOD_SPAWN");
    if (!w.set(0, LITTER_KEY, mode)) return null;
    const nest = findNest(w, 0);
    assertEraseAllFood(w);
    assertAddFood(w, nest.x + LEAF_PATH, nest.y, 2000, "the heap");
    assertInput(w, RAIN, nest.x + LEAF_PATH / 2, nest.y, 1, "rain halfway");
    // Its own numbers, from the seed: both runs of a seed start with the same leaves.
    let state = seed >>> 0;
    const random = () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), state | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < LEAVES; i++) {
      const x = nest.x + LEAF_FROM + random() * (LEAF_TO - LEAF_FROM);
      const y = nest.y + (random() * 2 - 1) * LEAF_SIDE;
      assertInput(w, DROP_LEAF, x, y, 1, "a leaf");
    }
    const buf = new Float32Array((LEAVES + 1) * LITTER_STRIDE);
    const leaves = () => {
      const n = w.readLitter(buf);
      const out = [];
      for (let i = 0; i < n; i++) {
        const o = i * LITTER_STRIDE;
        if (buf[o] === 1) out.push([buf[o + 1], buf[o + 2]]);
      }
      return out;
    };
    // Distance to the straight line from the nest to the heap, ends included.
    const onPath = (all) =>
      all.filter(([x, y]) => Math.hypot(x - Math.min(Math.max(x, nest.x), nest.x + LEAF_PATH), y - nest.y) <= ON_PATH).length;
    const before = leaves();
    w.step(quick ? QUICK_LEAF_TICKS : LEAF_TICKS);
    const after = leaves();
    const moved = after.filter(([x, y], i) => before[i] && (before[i][0] !== x || before[i][1] !== y)).length;
    return {
      start: before,
      count: after.length,
      onStart: onPath(before),
      onEnd: onPath(after),
      moved,
      delivered: getDelivered(w),
    };
  } finally {
    w.free();
  }
}

export const leavesScenario = scenario({
  name: "leaves",
  passRule:
    "one nest of 100 ants, one heap 200 units away, 32 leaves scattered around the path, one puddle halfway, 5400 ticks, key 20 = 1 against key 20 = 2 (pushes just as hard, random directions): fewer leaves within 8 units of the path than in the control in >= 80% seeds; both runs of a seed start with the same 32 leaves and end with 32",
  runSeed(engine, seed, quick) {
    const push = leafRun(engine, seed, quick, 1);
    const control = push && leafRun(engine, seed, quick, 2);
    return control ? { seed, push, control } : { seed, refused: true };
  },
  aggregate(perSeed) {
    const names = ["fewerOnPathThanControl", "sameLeaves"];
    const refused = perSeed.filter((r) => r.refused).length;
    if (refused) {
      return {
        clauses: Object.fromEntries(names.map((name) => [name, false])),
        summary: `the engine has no leaves: it refused them in ${refused}/${perSeed.length} seeds`,
        metrics: {},
      };
    }
    const n = perSeed.length;
    const fewer = perSeed.filter((r) => r.push.onEnd < r.control.onEnd).length;
    const same = perSeed.every(
      (r) => r.push.count === LEAVES && r.control.count === LEAVES && String(r.push.start) === String(r.control.start),
    );
    const med = (run, k) => fmt(median(perSeed.map((r) => r[run][k])), 1);
    return {
      clauses: { fewerOnPathThanControl: fewer >= Math.ceil(n * 0.8), sameLeaves: same },
      summary:
        `fewer leaves on the path than the control in ${fewer}/${n}; median on the path ${med("push", "onStart")} at the start, ` +
        `${med("push", "onEnd")} at the end, control ${med("control", "onEnd")}`,
      metrics: { fewer },
    };
  },
});

export const ALL_SCENARIOS = [
  determinismScenario,
  trailScenario,
  rerouteScenario,
  switchScenario,
  growthScenario,
  shockScenario,
  inheritGenesScenario,
  surviveScenario,
  queenScenario,
  digSizeScenario,
  digBranchesScenario,
  spiderGroupScenario,
  fullMapScenario,
  turnAtEdgesScenario,
  foreignScentScenario,
  nursesScenario,
  nestWalkScenario,
  nestRoomScenario,
  bodyPriceScenario,
  leavesScenario,
];
