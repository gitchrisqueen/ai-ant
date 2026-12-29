// Tests for scenarios/valleys.mjs. Needs a built engine:
//   node --test scenarios/valleys.test.mjs        (reads build/ant.wasm)
//   ANT_WASM=path/to/ant.wasm node --test scenarios/valleys.test.mjs

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ANT_STRIDE, GENES, loadEngine } from "./host.mjs";
import {
  VALLEYS_CONFIG,
  adultsForSpeed,
  aggregateValleys,
  buildFoodLayout,
  compactJson,
  compactLine,
  evaluateColony,
  makeInitialColonies,
  pickRandomParents,
  pickTopParents,
  runArm,
  runLine,
} from "./valleys.mjs";

const wasm = readFileSync(process.env.ANT_WASM ?? new URL("../build/ant.wasm", import.meta.url));
const engine = await loadEngine(wasm);

// Small synthetic config on a test seed (9001, outside the 20 experiment seeds 3001..3020)
// so unit tests run quickly without touching the experiment seeds.
const MINI_CONFIG = Object.freeze({
  ...VALLEYS_CONFIG,
  seasonTicks: 180,
  coloniesPerGen: 5,
  parentsPerGen: 3,
  generations: 2,
  swapSeedsPerWorld: 2,
  lines: 1,
  lineSeeds: Object.freeze([9001]),
});

test("equal food budget makes faster ants mean fewer ants", () => {
  assert.equal(adultsForSpeed(0.8), 60);
  assert.ok(adultsForSpeed(1.0) < adultsForSpeed(0.8));
  assert.ok(adultsForSpeed(0.8) < adultsForSpeed(0.0));
  assert.equal(adultsForSpeed(0.0), 175);
  assert.equal(adultsForSpeed(1.0), 44);
});

test("near and far food layouts match Trial B geometry", () => {
  const nest = { x: 256, y: 160 };
  const near = buildFoodLayout("near", 12345, nest);
  assert.equal(near.length, 14);
  for (const h of near) {
    assert.equal(h.amount, 60);
    const d = Math.hypot(h.x - nest.x, h.y - nest.y);
    assert.ok(d >= 60 - 1e-6 && d <= 145 + 1e-6, `near dist out of range: ${d}`);
    assert.ok(h.x >= 20 && h.x <= 492 && h.y >= 20 && h.y <= 300, `near heap near edge: ${h.x},${h.y}`);
  }

  const far = buildFoodLayout("far", 12345, nest);
  assert.equal(far.length, 1);
  assert.equal(far[0].amount, 3000);
  const df = Math.hypot(far[0].x - nest.x, far[0].y - nest.y);
  assert.ok(Math.abs(df - 200) < 1e-5, `far dist expected 200, got ${df}`);
  assert.ok(far[0].x >= 48 && far[0].x <= 464 && far[0].y >= 48 && far[0].y <= 272);
});

test("same seeds produce bit-for-bit identical Valleys results", () => {
  const a = runLine(engine, 9001, MINI_CONFIG);
  const b = runLine(engine, 9001, MINI_CONFIG);
  assert.deepEqual(a, b);
});

test("control differs from selection only in how parents are picked", () => {
  const line = runLine(engine, 9001, MINI_CONFIG);

  for (const kind of ["near", "far"]) {
    const sel = line[kind].selected;
    const ctrl = line[kind].control;

    // Generation 0 starts from identical colonies on the exact same world.
    assert.equal(sel.history[0].worldSeed, ctrl.history[0].worldSeed);
    assert.deepEqual(sel.history[0].meanTraits, ctrl.history[0].meanTraits);
    assert.deepEqual(sel.history[0].scores, ctrl.history[0].scores);
    assert.equal(sel.history[0].firstHash, ctrl.history[0].firstHash);

    // Every generation shares the exact same world seed.
    for (let g = 0; g < MINI_CONFIG.generations; g++) {
      assert.equal(sel.history[g].worldSeed, ctrl.history[g].worldSeed);
      assert.equal(sel.history[g].parents.length, MINI_CONFIG.parentsPerGen);
      assert.equal(ctrl.history[g].parents.length, MINI_CONFIG.parentsPerGen);
      assert.equal(new Set(ctrl.history[g].parents).size, MINI_CONFIG.parentsPerGen);
      // Selected always picks the true top parents by score.
      assert.deepEqual(
        sel.history[g].parents,
        pickTopParents(sel.history[g].scores, MINI_CONFIG.parentsPerGen),
      );
    }

    // Replaying runArm with the control's parent indices (and no random-parent RNG)
    // must reproduce the control arm bit-for-bit, proving breeding RNG, mutation,
    // worlds and scoring are identical between arms and depend only on parent indices.
    const initColonies = makeInitialColonies(9001, kind, MINI_CONFIG);
    let step = 0;
    const replayedCtrl = runArm(engine, {
      lineSeed: 9001,
      worldKind: kind,
      initColonies,
      pickParents: () => ctrl.history[step++].parents,
      config: MINI_CONFIG,
    });
    assert.deepEqual(replayedCtrl.finalMeanTraits, ctrl.finalMeanTraits);
    assert.deepEqual(replayedCtrl.history, ctrl.history);

    // Similarly, if both arms use the exact same parent picker, outputs match bit-for-bit.
    const sameA = runArm(engine, {
      lineSeed: 9001,
      worldKind: kind,
      initColonies,
      pickParents: (scores, count, rng) => pickRandomParents(scores, count, rng),
      config: MINI_CONFIG,
    });
    const sameB = runArm(engine, {
      lineSeed: 9001,
      worldKind: kind,
      initColonies,
      pickParents: (scores, count, rng) => pickRandomParents(scores, count, rng),
      config: MINI_CONFIG,
    });
    assert.deepEqual(sameA.finalMeanTraits, sameB.finalMeanTraits);
    assert.deepEqual(sameA.history, sameB.history);
  }
});

test("fixed 16-of-20 rule and adaptation claim enforce thresholds strictly", () => {
  const mkLine = (i, nearDelta, farDelta, nearSwapWin, farSwapWin) => ({
    lineSeed: 2001 + i,
    near: {
      selected: { finalMeanTraits: [0.5 + nearDelta, 0, 0, 0, 0, 0, 0, 0] },
      control: { finalMeanTraits: [0.5, 0, 0, 0, 0, 0, 0, 0] },
      deltaTraits: [nearDelta, 0, 0, 0, 0, 0, 0, 0],
    },
    far: {
      selected: { finalMeanTraits: [0.5 + farDelta, 0, 0, 0, 0, 0, 0, 0] },
      control: { finalMeanTraits: [0.5, 0, 0, 0, 0, 0, 0, 0] },
      deltaTraits: [farDelta, 0, 0, 0, 0, 0, 0, 0],
    },
    swap: {
      onNear: { nearLineMean: nearSwapWin ? 250 : 200, farLineMean: 220, homeWins: nearSwapWin },
      onFar: { nearLineMean: 220, farLineMean: farSwapWin ? 250 : 200, homeWins: farSwapWin },
    },
  });

  // 15/20 fails the 16/20 rule.
  const fail15 = Array.from({ length: 20 }, (_, i) =>
    mkLine(i, i < 15 ? -0.1 : 0.1, i < 16 ? -0.1 : 0.1, true, true),
  );
  const s15 = aggregateValleys(fail15);
  assert.equal(s15.evolved, false);
  assert.equal(s15.adaptedToPlace, false);
  assert.ok(!s15.claim.startsWith("evolved"));

  // 16/20 in both worlds passes evolution; 10/20 swap does not pass adaptation.
  const passEvoOnly = Array.from({ length: 20 }, (_, i) =>
    mkLine(i, i < 16 ? -0.1 : 0.1, i < 16 ? -0.1 : 0.1, i < 10, i < 10),
  );
  const sEvo = aggregateValleys(passEvoOnly);
  assert.equal(sEvo.evolved, true);
  assert.equal(sEvo.adaptedToPlace, false);
  assert.match(sEvo.claim, /^evolved/);

  // 16/20 in both worlds AND 16/20 in both swap tests passes adaptation.
  const passBoth = Array.from({ length: 20 }, (_, i) =>
    mkLine(i, i < 16 ? -0.1 : 0.1, i < 16 ? -0.1 : 0.1, i < 16, i < 16),
  );
  const sBoth = aggregateValleys(passBoth);
  assert.equal(sBoth.evolved, true);
  assert.equal(sBoth.adaptedToPlace, true);
  assert.match(sBoth.claim, /adapted to this place/);
});

// A colony is one gene set. If any ant carries other genes at the end of a season, the score no longer
// belongs to the colony that was chosen. The queen's three sets must be those genes too: she lays every egg.
test("every ant alive at the end of a season carries its colony's genes", () => {
  for (const kind of ["near", "far"]) {
    const genes = makeInitialColonies(9001, kind)[0];
    let checked = 0;
    let other = 0;
    const spy = {
      create(options) {
        const w = engine.create(options);
        return {
          ...w,
          width: w.width,
          height: w.height,
          free() {
            const ants = new Float32Array(options.maxAnts * ANT_STRIDE);
            const own = new Float32Array(GENES);
            const queen = new Float32Array(3 * GENES);
            assert.equal(w.readQueen(0, queen), 1);
            for (let set = 0; set < 3; set++) {
              assert.deepEqual(queen.slice(set * GENES, (set + 1) * GENES), genes);
            }
            const n = w.readAnts(ants);
            for (let i = 0; i < n; i++) {
              assert.equal(w.readGenes(ants[i * ANT_STRIDE + 7], own), 1);
              checked++;
              if (own.some((v, k) => v !== genes[k])) other++;
            }
            w.free();
          },
        };
      },
    };
    evaluateColony(spy, genes, kind, 9001);
    assert.ok(checked > 0);
    assert.equal(other, 0);
  }
});

test("the results file is valid JSON with one row of text per line", () => {
  const line = runLine(engine, 9001, MINI_CONFIG);
  const text = compactJson({ experiment: "valleys", perLine: [compactLine(line), compactLine(line)] });
  assert.equal(JSON.parse(text).perLine.length, 2);
  assert.equal(text.split("\n").filter((row) => row.includes('"lineSeed"')).length, 2);
});
