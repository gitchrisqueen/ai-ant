// Tests for the spider page UI, tracker, sizing, ant mood packing, stand-in behaviour,
// live-region announcements, refusal ordering, lazy kill reads, and 1x recorded fight replay.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createSpiderTracker, readWorldSpiders, spiderSpan, SPIDER_PACKED } from "./renderer.js";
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

// Finding 1: never scan kills before a spider exists or while spiders remain visible.
test("readWorldSpiders never calls readSpiderKills without a visible spider disappearing", () => {
  const creaturesBuf = new Float32Array(64);
  const moodsBuf = new Uint8Array(64);
  let countNow = 0;
  let killsNow = 0;
  let killReads = 0;
  let moodReads = 0;
  const fakeWorld = {
    readCreatures(out) {
      if (countNow > 0) out.set([1, 100, 100, 0, 1, 0, 0, 0], 0);
      return countNow;
    },
    readMoods() {
      moodReads++;
      return 0;
    },
    readSpiderKills() {
      killReads++;
      return killsNow;
    },
  };

  // No spider: neither kills nor moods are read
  let state = { prevCount: 0, prevKills: 0, everSeen: false };
  for (let t = 0; t < 10; t++) {
    const r = readWorldSpiders(fakeWorld, { ...state, creaturesBuf, moodsBuf });
    state = { prevCount: r.count, prevKills: r.spiderKills, everSeen: r.everSeen };
  }
  assert.equal(killReads, 0, "no readSpiderKills before any spider exists");
  assert.equal(moodReads, 0, "no readMoods before any spider exists");

  // Spider appears and stays visible: still no readSpiderKills
  countNow = 1;
  for (let t = 0; t < 5; t++) {
    const r = readWorldSpiders(fakeWorld, { ...state, creaturesBuf, moodsBuf });
    state = { prevCount: r.count, prevKills: r.spiderKills, everSeen: r.everSeen };
  }
  assert.equal(killReads, 0, "no readSpiderKills while spider stays visible");

  // Spider disappears: readSpiderKills called exactly once
  countNow = 0;
  killsNow = 1;
  const after = readWorldSpiders(fakeWorld, { ...state, creaturesBuf, moodsBuf });
  assert.equal(killReads, 1, "readSpiderKills called once when visible spider disappears");
  assert.equal(after.spiderKills, 1);

  // Subsequent ticks with 0 spiders: no further kill reads
  state = { prevCount: after.count, prevKills: after.spiderKills, everSeen: after.everSeen };
  readWorldSpiders(fakeWorld, { ...state, creaturesBuf, moodsBuf });
  assert.equal(killReads, 1);

  const appSrc = readFileSync(new URL("./app.js", import.meta.url), "utf8");
  assert.match(appSrc, /readWorldSpiders\(/);
  assert.doesNotMatch(appSrc, /\bw\.readSpiderKills\(/);
});

// Findings 3 & 4: omit unknowable final counts; announce only real state changes.
test("spiderTracker omits unknowable final counts and announces only real changes", () => {
  const tracker = createSpiderTracker();
  const packed = new Float32Array(16 * SPIDER_PACKED);

  // Stand-in status explains why the tool is off
  assert.match(tracker.statusText({ isStandin: true }), /stand-in/i);
  assert.equal(tracker.statusText({ isStandin: false }), "");

  // Idle updates with no spiders produce no announcements
  tracker.update({ creatures: new Float32Array(8), count: 0, spiderKills: 0, tick: 1, epoch: 1 });
  assert.equal(tracker.takeAnnouncement(), "");

  // Released spider announces once
  const c1 = Float32Array.from([1, 200, 200, 0.5, 1.0, 0, 0, 0]);
  tracker.update({ creatures: c1, count: 1, spiderKills: 0, tick: 10, epoch: 1, reducedMotion: false });
  assert.equal(tracker.statusText(), "Spider: 100% health, wandering.");
  assert.equal(tracker.takeAnnouncement(), "Spider released.");
  assert.equal(tracker.takeAnnouncement(), "");
  assert.equal(tracker.pack(32, 10, false, packed), 1);
  const phase0 = packed[4];

  // Moves and hunts -> walk phase advances, no spurious announcement
  const c2 = Float32Array.from([1, 205, 200, 0.5, 0.9, 1, 0, 1]);
  tracker.update({ creatures: c2, count: 1, spiderKills: 0, tick: 12, epoch: 1, reducedMotion: false });
  assert.equal(tracker.statusText(), "Spider: 90% health, hunting, 1 ant killed.");
  assert.equal(tracker.takeAnnouncement(), "");
  tracker.pack(32, 12, false, packed);
  assert.notEqual(packed[4], phase0, "walk phase advances with movement");
  assert.equal(packed[5], 1, "strike triggers when eaten rises");

  // Reduced motion freezes walk phase
  const packedRM = new Float32Array(16 * SPIDER_PACKED);
  tracker.pack(32, 12, true, packedRM);
  assert.equal(packedRM[4], Math.fround(0.15));

  // Fight starts -> announces once, then ongoing health/holder changes do NOT re-announce
  const f1 = Float32Array.from([1, 205, 200, 0.5, 0.85, 2, 10, 1]);
  tracker.update({ creatures: f1, count: 1, spiderKills: 0, tick: 20, epoch: 1, reducedMotion: false });
  assert.equal(tracker.statusText(), "Spider: 85% health, held by 10 ants, 1 ant killed.");
  assert.equal(tracker.takeAnnouncement(), "Ants are fighting the spider.");

  const f2 = Float32Array.from([1, 205, 200, 0.5, 0.52, 2, 14, 2]);
  tracker.update({ creatures: f2, count: 1, spiderKills: 0, tick: 30, epoch: 1, reducedMotion: false });
  assert.equal(tracker.statusText(), "Spider: 52% health, held by 14 ants, 2 ants killed.");
  assert.equal(tracker.takeAnnouncement(), "", "ongoing fight updates must not spam live region");

  const f3 = Float32Array.from([1, 205, 200, 0.5, 0.12, 2, 16, 2]);
  tracker.update({ creatures: f3, count: 1, spiderKills: 0, tick: 40, epoch: 1, reducedMotion: false });
  assert.equal(tracker.statusText(), "Spider: 12% health, held by 16 ants, 2 ants killed.");
  assert.equal(tracker.takeAnnouncement(), "", "ongoing fight updates must not spam live region");

  // Killed -> omits unknowable holder/lost counts (Finding 3) and announces death once
  tracker.update({ creatures: new Float32Array(8), count: 0, spiderKills: 1, tick: 45, epoch: 1, reducedMotion: false });
  assert.equal(tracker.liveCount, 0);
  assert.equal(tracker.dyingCount, 1);
  assert.equal(tracker.statusText(), "Spider killed by ants.");
  assert.doesNotMatch(tracker.statusText(), /\d/, "final kill line omits unknowable counts");
  assert.equal(tracker.takeAnnouncement(), "Spider killed by ants.");
  assert.equal(tracker.pack(32, 50, false, packed), 1);
  assert.ok(packed[6] > 0, "dying spider curls legs");
  assert.ok(packed[7] < 0, "dying spider encodes negative fade alpha");

  // Spider seen at 7 kills leaves on its 8th kill -> never reports stale "7" (Finding 3)
  const c7 = Float32Array.from([1, 300, 300, 1.0, 0.6, 1, 0, 7]);
  tracker.update({ creatures: c7, count: 1, spiderKills: 1, tick: 300, epoch: 1, reducedMotion: false });
  assert.equal(tracker.takeAnnouncement(), "Spider released.");
  tracker.update({ creatures: new Float32Array(8), count: 0, spiderKills: 1, tick: 301, epoch: 1, reducedMotion: false });
  assert.equal(tracker.dyingCount, 0, "leaving spider leaves no dying body");
  assert.equal(tracker.statusText(), "Spider left the field.");
  assert.doesNotMatch(tracker.statusText(), /7/, "leaving line never reports stale 7th-kill count");
  assert.equal(tracker.takeAnnouncement(), "Spider left the field.");

  // Refusal messages are one plain sentence
  assert.equal(tracker.refusalMessage(1), "A spider is already on the field.");
  assert.equal(tracker.refusalMessage(8), "No more spiders can be released: 8 are already on the field.");
});

// 1x speed recorded fight: kill count matches engine slot 23, lazy kill read only fires on disappearance,
// and replay reproduces the exact same hash and kill count.
test("real engine 1x recorded fight matches engine kill count, refuses 9th, and replays to same hash", { skip: skipWasm }, () => {
  const size = { width: 1024, height: 640, maxAnts: 5000 };
  const start = {
    seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 240,
    keys: { 1: 0.04, 2: 0.4, 3: 0.1, 4: 0.65, 5: 1.0, 6: 1, 7: 0.5, 9: 2 },
  };
  const world = buildWorld(wasmEngine, start, size);
  const log = createRunLog(start);
  const tracker = createSpiderTracker();
  const creaturesBuf = new Float32Array(64);
  const moodsBuf = new Uint8Array(5000);
  const things = new Float32Array(256 * 5);
  const nThings = world.readThings(things);
  let nestX = 256, nestY = 320;
  for (let i = 0; i < nThings; i++) {
    if (things[i * 5] === 3 && things[i * 5 + 4] === 0) {
      nestX = things[i * 5 + 1];
      nestY = things[i * 5 + 2];
    }
  }

  let killReadCalls = 0;
  const spied = {
    readCreatures: (out) => world.readCreatures(out),
    readMoods: (out) => world.readMoods(out),
    readSpiderKills: () => (killReadCalls++, world.readSpiderKills()),
  };
  let sp = { count: 0, spiderKills: 0, everSeen: false, hasMoods: false };

  // Step 1x before any spider exists: 0 kill reads
  for (let t = 0; t < 180; t++) {
    world.step(1);
    sp = readWorldSpiders(spied, { prevCount: sp.count, prevKills: sp.spiderKills, everSeen: sp.everSeen, creaturesBuf, moodsBuf });
    tracker.update({ creatures: creaturesBuf, count: sp.count, spiderKills: sp.spiderKills, tick: t + 1, epoch: 1 });
  }
  assert.equal(killReadCalls, 0, "zero readSpiderKills calls before any spider is released");

  assert.equal(log.apply(world, 180, { type: "input", kind: 6, x: nestX + 26, y: nestY + 4, value: 1 }), true);
  sp = readWorldSpiders(spied, { prevCount: sp.count, prevKills: sp.spiderKills, everSeen: sp.everSeen, creaturesBuf, moodsBuf });
  tracker.update({ creatures: creaturesBuf, count: sp.count, spiderKills: sp.spiderKills, tick: 180, epoch: 1 });
  assert.equal(tracker.takeAnnouncement(), "Spider released.");

  // Step 1x (1 tick per step) through the fight until death
  let sawFight = false;
  let fightAnnouncements = 0;
  const sawMoods = new Set();
  let tick = 180;
  for (; tick < 2800; tick++) {
    world.step(1);
    sp = readWorldSpiders(spied, { prevCount: sp.count, prevKills: sp.spiderKills, everSeen: sp.everSeen, creaturesBuf, moodsBuf });
    if (sp.hasMoods) {
      for (let i = 0; i < 600; i++) if (moodsBuf[i] > 0) sawMoods.add(moodsBuf[i]);
    }
    tracker.update({ creatures: creaturesBuf, count: sp.count, spiderKills: sp.spiderKills, tick: tick + 1, epoch: 1 });
    const msg = tracker.takeAnnouncement();
    if (msg === "Ants are fighting the spider.") fightAnnouncements++;
    if (sp.count > 0 && creaturesBuf[6] > 0) sawFight = true;
    if (sp.count === 0) break;
  }

  assert.ok(sawFight, "ants gathered and held the spider");
  assert.equal(fightAnnouncements, 1, "fight start announced once across the entire 1x fight");
  assert.ok(sawMoods.has(2), "engine reported biting mood (2)");
  assert.equal(killReadCalls, 1, "readSpiderKills called exactly once when the spider died");
  assert.equal(sp.spiderKills, world.readSpiderKills(), "tracked kill count matches engine slot 23");
  assert.equal(sp.spiderKills, 1, "engine confirmed 1 spider killed");
  assert.equal(tracker.statusText(), "Spider killed by ants.");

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

// Findings 4 & 5: separate live region in HTML; spider refusal handled before stale fieldFull.
test("page HTML separates visual spider status from live announcements and handles spider refusal before fieldFull", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  assert.match(html, /data-tool="spider"[^>]*><span>Release spider<\/span><kbd>8<\/kbd>/);
  assert.match(html, /id="quickbar"[\s\S]*data-tool="spider"/);

  const statusTag = html.match(/<p id="spider-status"[^>]*>/)?.[0] ?? "";
  assert.ok(statusTag, "spider-status exists");
  assert.doesNotMatch(statusTag, /aria-live|role="status"/, "live health/holder status must not be a live region");
  assert.match(html, /<p id="spider-announce"[^>]*class="visually-hidden"[^>]*role="status"[^>]*aria-live="polite"/);

  const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");
  const spiderToolBlock = app.slice(app.indexOf('if (state.tool === "spider")'), app.indexOf("const kind = TOOL_TO_KIND"));
  assert.match(spiderToolBlock, /fieldFull\.textContent\s*=\s*""/, "spider tool clears stale fieldFull feedback");

  const cursorFn = app.slice(app.indexOf("function useToolAtCursor()"), app.indexOf('canvas.addEventListener("keydown"'));
  const spiderRefusalAt = cursorFn.indexOf('accepted === false && state.tool === "spider"');
  const fieldFullAt = cursorFn.indexOf("accepted === false && fieldFull.textContent");
  assert.ok(spiderRefusalAt > 0 && fieldFullAt > 0, "both branches exist in useToolAtCursor");
  assert.ok(spiderRefusalAt < fieldFullAt, "spider refusal must be handled before stale fieldFull");
});
