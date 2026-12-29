// Tests for the spider page UI, tracker, sizing, ant mood packing, stand-in behaviour and replay.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createSpiderTracker, spiderSpan, SPIDER_PACKED } from "./renderer.js";
import { createMotion, antLength, PACKED } from "./motion.js";
import { buildWorld, createCheck, readRecording } from "./recording.js";
import { createRunLog } from "./runlog.js";
import { loadEngine as loadStandin } from "./standin.js";

const wasmPath = fileURLToPath(new URL("../build/ant.wasm", import.meta.url));
const skipWasm = existsSync(wasmPath) ? false : "needs ./dev wasm";
const wasmEngine = skipWasm ? null : await (await import("../scenarios/host.mjs")).loadEngine(readFileSync(wasmPath));

test("spiderSpan is clearly larger than an ant at every zoom and screen density", () => {
  for (const [zoom, count, pxPerUnit] of [
    [1, 200, 1.4],   // 1440px desktop, 1x
    [3, 200, 4.2],   // 1440px desktop, 3x
    [8, 200, 11.2],  // 1440px desktop, 8x
    [1, 200, 0.38],  // 390px phone dpr=1, 1x
    [1, 200, 0.76],  // 390px phone dpr=2, 1x
    [1, 5000, 1.4],  // big colony
  ]) {
    const ant = antLength(zoom, count, pxPerUnit);
    const spider = spiderSpan(ant);
    assert.ok(spider >= ant * 2.5 - 1e-6, `spider ${spider} vs ant ${ant} at zoom ${zoom}`);
    assert.ok(spider >= 32, `spider ${spider} should stay at least 32 world units`);
  }
});

test("motion.pack encodes ant moods 0..3 in bits 7..8 and keeps default calm unchanged", () => {
  const motion = createMotion();
  const ants = Float32Array.from([
    10, 10, 0, 0, 0, 0, 1, 1,
    20, 20, 0, 0, 0, 0, 1, 2,
    30, 30, 0, 0, 0, 0, 1, 3,
    40, 40, 0, 0, 0, 0, 1, 4,
  ]);
  const moods = Uint8Array.from([0, 1, 2, 3]);
  const view = { x: 0, y: 0, w: 200, h: 200 };
  motion.update(ants, 4, 1, 0, 12);

  const withoutMoods = new Float32Array(4 * PACKED);
  motion.pack(ants, 4, view, 0, -1, true, withoutMoods);
  const withMoods = new Float32Array(4 * PACKED);
  motion.pack(ants, 4, view, 0, -1, true, withMoods, moods);

  assert.equal(withMoods[7], withoutMoods[7], "calm ant flags stay identical");
  for (let i = 0; i < 4; i++) {
    const flags = Math.round(withMoods[i * PACKED + 7]);
    assert.equal((flags >> 7) & 3, i, `mood ${i} unpacked`);
  }
});

test("spiderTracker tracks walking, striking, dying, leaving, refusal and reduced motion", () => {
  const tracker = createSpiderTracker();
  const packed = new Float32Array(16 * SPIDER_PACKED);

  // Stand-in status explains why the tool is off
  assert.match(tracker.statusText({ isStandin: true }), /stand-in/i);
  assert.equal(tracker.statusText({ isStandin: false }), "");

  // Wandering spider
  const c1 = Float32Array.from([1, 200, 200, 0.5, 1.0, 0, 0, 0]);
  tracker.update({ creatures: c1, count: 1, spiderKills: 0, tick: 10, epoch: 1, reducedMotion: false });
  assert.equal(tracker.statusText(), "Spider: 100% health, wandering.");
  assert.equal(tracker.pack(32, 10, false, packed), 1);
  const phase0 = packed[4];

  // Moves and hunts -> walk phase advances
  const c2 = Float32Array.from([1, 205, 200, 0.5, 0.9, 1, 0, 1]);
  tracker.update({ creatures: c2, count: 1, spiderKills: 0, tick: 12, epoch: 1, reducedMotion: false });
  assert.equal(tracker.statusText(), "Spider: 90% health, hunting, 1 ant killed.");
  tracker.pack(32, 12, false, packed);
  assert.notEqual(packed[4], phase0, "walk phase advances with movement");
  assert.equal(packed[5], 1, "strike triggers when eaten rises");

  // Reduced motion freezes walk phase
  const packedRM = new Float32Array(16 * SPIDER_PACKED);
  tracker.pack(32, 12, true, packedRM);
  assert.equal(packedRM[4], Math.fround(0.15));

  // Held by 14 ants, then killed (spiderKills increments to 1)
  const c3 = Float32Array.from([1, 205, 200, 0.5, 0.12, 2, 14, 2]);
  tracker.update({ creatures: c3, count: 1, spiderKills: 0, tick: 40, epoch: 1, reducedMotion: false });
  assert.equal(tracker.statusText(), "Spider: 12% health, held by 14 ants, 2 ants killed.");

  tracker.update({ creatures: new Float32Array(8), count: 0, spiderKills: 1, tick: 45, epoch: 1, reducedMotion: false });
  assert.equal(tracker.liveCount, 0);
  assert.equal(tracker.dyingCount, 1);
  assert.equal(tracker.statusText(), "Spider killed by 14 ants (2 ants lost).");
  assert.equal(tracker.pack(32, 50, false, packed), 1);
  assert.ok(packed[6] > 0, "dying spider curls legs");
  assert.ok(packed[7] < 0, "dying spider encodes negative fade alpha");

  // Another spider leaves without spiderKills rising
  const c4 = Float32Array.from([1, 300, 300, 1.0, 0.6, 0, 0, 3]);
  tracker.update({ creatures: c4, count: 1, spiderKills: 1, tick: 300, epoch: 1, reducedMotion: false });
  tracker.update({ creatures: new Float32Array(8), count: 0, spiderKills: 1, tick: 301, epoch: 1, reducedMotion: false });
  assert.equal(tracker.dyingCount, 0, "leaving spider leaves no dying body");
  assert.equal(tracker.statusText(), "Spider left the field (3 ants killed).");

  // Refusal messages are one plain sentence
  assert.equal(tracker.refusalMessage(1), "A spider is already on the field.");
  assert.equal(tracker.refusalMessage(8), "No more spiders can be released: 8 are already on the field.");
});

test("real engine fight, death, refusal, and replay end on the same hash", { skip: skipWasm }, () => {
  const size = { width: 1024, height: 640, maxAnts: 5000 };
  const start = {
    seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 100,
    keys: { 1: 0.04, 2: 0.4, 3: 0.1, 4: 0.65, 5: 1.0, 6: 1, 7: 0.5, 9: 2 },
  };
  const world = buildWorld(wasmEngine, start, size);
  const log = createRunLog(start);
  const tracker = createSpiderTracker();
  const creatures = new Float32Array(64);
  const moods = new Uint8Array(5000);
  const things = new Float32Array(256 * 5);
  const nThings = world.readThings(things);
  let nestX = 256, nestY = 320;
  for (let i = 0; i < nThings; i++) {
    if (things[i * 5] === 3 && things[i * 5 + 4] === 0) {
      nestX = things[i * 5 + 1];
      nestY = things[i * 5 + 2];
    }
  }

  // Let ants spread out from the nest, then release a spider nearby
  for (let t = 0; t < 180; t++) world.step(1);
  assert.equal(log.apply(world, 180, { type: "input", kind: 6, x: nestX + 32, y: nestY, value: 1 }), true);

  let sawFight = false;
  let sawMoods = new Set();
  let tick = 180;
  for (; tick < 2800; tick++) {
    world.step(1);
    const cn = world.readCreatures(creatures);
    const mn = world.readMoods(moods);
    for (let i = 0; i < mn; i++) if (moods[i] > 0) sawMoods.add(moods[i]);
    const kills = world.readSpiderKills();
    tracker.update({ creatures, count: cn, spiderKills: kills, tick: tick + 1, epoch: 1 });
    if (cn > 0 && creatures[6] > 0) sawFight = true;
    if (cn === 0) break;
  }

  assert.ok(sawFight, "ants gathered and held the spider");
  assert.ok(sawMoods.has(2), "engine reported biting mood (2)");
  assert.match(tracker.statusText(), /^Spider (killed by \d+ ants?|left the field)/);

  // Release 8 spiders and confirm the 9th is refused without being logged
  const beforeCount = log.commands.length;
  for (let k = 0; k < 8; k++) {
    assert.equal(log.apply(world, tick + 1, { type: "input", kind: 6, x: 500 + k * 10, y: 100, value: 1 }), true);
  }
  assert.equal(log.apply(world, tick + 1, { type: "input", kind: 6, x: 600, y: 100, value: 1 }), false);
  assert.equal(log.commands.length, beforeCount + 8, "refused 9th release is not recorded");

  // Save and replay to the exact same hash
  world.step(30);
  const endTick = tick + 31;
  const saved = { format: 1, start, commands: log.commands, endTick, hash: String(world.hash()), strategists: [] };
  world.free();

  const parsed = readRecording(JSON.stringify(saved), size);
  assert.equal(parsed.error, undefined);
  const check = createCheck(wasmEngine, parsed.saved, size);
  let res;
  do res = check.step(64);
  while (!res.done);
  assert.equal(res.ok, true, "recording with spiders replays to the exact same hash");
});

test("JavaScript stand-in refuses input 6 and lacks readCreatures", async () => {
  const standin = await loadStandin();
  const world = standin.create({ seed: 1155, width: 1024, height: 640, maxAnts: 500, colonies: 1, brain0: 0, brain1: 0 });
  assert.equal(typeof world.readCreatures, "undefined");
  assert.equal(world.input(6, 300, 300, 1), false);
  world.free();
});

test("page HTML exposes Release spider tool, phone quickbar entry, key 8, and screen-reader status", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  assert.match(html, /data-tool="spider"[^>]*><span>Release spider<\/span><kbd>8<\/kbd>/);
  assert.match(html, /id="quickbar"[\s\S]*data-tool="spider"/);
  assert.match(html, /id="spider-status"[^>]*role="status"[^>]*aria-live="polite"/);
});
