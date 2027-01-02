// The beetle and the war on the page: the line that says how a beetle went, the lost ants, and the drawing over the
// field. Nothing here is read or drawn at peace in a world that never had a beetle.
// Creature record (docs/contract.md, "The beetle"): kind, x, y, heading, health, state, holders, brood eaten.

import { ANT_STRIDE, THING_STRIDE, WORLD_W } from "./engine.js";
import { COLONY_COLORS } from "./founding.js";
import { antLength } from "./motion.js";
import { biters, drawHealth, marks, mix, SOFT } from "./spider.js";

export const WAR_KEY = 40;
export const BEETLE_INPUT = 10;
const BEETLE = 2;
const STRIDE = 8;
const MOST = 8;
// With this many holding it, a beetle cannot eat (core/beetle.blood)
const STOPPED = 8;
const INJURED = 8;

export const BEETLE_FULL = `${MOST} spiders and beetles are out already. That is the most at once.`;
export const BEETLE_WALL = "A beetle cannot be put inside a wall.";

const ants = (n) => (n === 1 ? "1 ant" : `${n} ants`);

/** The line for one world's beetles: what the engine reported. */
export function beetleLine({ count, holders, eaten, most, driven, released }) {
  if (count > 1) return `${count} beetles are out. ${eaten} brood lost.`;
  if (count) {
    if (!holders) return `A beetle is out. ${eaten} brood lost.`;
    const stopped = holders >= STOPPED ? " It cannot eat." : "";
    return `${ants(holders)} hold a beetle.${stopped} ${eaten} brood lost.`;
  }
  if (driven === released && most) {
    return `${ants(most)} drove ${released > 1 ? `${released} beetles` : "a beetle"} off, ${eaten} brood lost.`;
  }
  return `${released > 1 ? "The beetles are" : "The beetle is"} gone. At least ${eaten} brood lost.`;
}

/** Keeps what each world's beetles and war did. `line` shows the beetle's line, `said` reads it out. */
export function createFightWatch({ line, said, maxAnts }) {
  const worlds = new WeakMap();
  let shown = "";

  function state(world) {
    let s = worlds.get(world);
    if (!s) {
      s = {
        war: false, records: new Float32Array(MOST * STRIDE), moods: new Uint8Array(maxAnts), moodCount: 0,
        count: 0, holders: 0, eaten: 0, gone: 0, most: 0, driven: 0, released: 0, live: false,
      };
      worlds.set(world, s);
    }
    return s;
  }

  // Keeps the beetles' records only, and notes how those that left were doing when last seen
  function read(s, world) {
    const before = s.records.slice(0, s.count * STRIDE);
    const all = world.readCreatures(s.records);
    let n = 0;
    for (let i = 0; i < all; i++) {
      if (s.records[i * STRIDE] !== BEETLE) continue;
      s.records.copyWithin(n * STRIDE, i * STRIDE, (i + 1) * STRIDE);
      n++;
    }
    // A beetle moves less than 1 unit a tick: an old record with no new one near it has left
    for (let o = 0; o < before.length; o += STRIDE) {
      let kept = false;
      for (let i = 0; i < n && !kept; i++) {
        const dx = s.records[i * STRIDE + 1] - before[o + 1];
        const dy = s.records[i * STRIDE + 2] - before[o + 2];
        kept = dx * dx + dy * dy < 36;
      }
      if (kept) continue;
      s.gone += before[o + 7];
      if (before[o + 6] >= STOPPED || before[o + 4] < 0.35) s.driven++;
    }
    s.count = n;
    s.holders = 0;
    s.eaten = s.gone;
    for (let i = 0; i < n; i++) {
      s.holders += s.records[i * STRIDE + 6];
      s.eaten += s.records[i * STRIDE + 7];
    }
    s.most = Math.max(s.most, s.holders);
  }

  function show(s) {
    const text = s?.released ? beetleLine(s) : "";
    if (text !== shown) line.textContent = shown = text;
    if (s?.released && !s.count && !s.ended) {
      s.ended = true;
      said.textContent = text;
    }
  }

  return {
    /** A new world, and whether its colonies are at war. */
    expect(world, { war }) {
      state(world).war = war;
    },
    war: (world) => Boolean(worlds.get(world)?.war),
    /** A beetle was just accepted by `world`. */
    released(world) {
      const s = state(world);
      if (!s.count) {
        Object.assign(s, { released: 0, gone: 0, eaten: 0, most: 0, driven: 0, ended: false });
        said.textContent = "A beetle is on the field.";
      }
      s.released++;
      read(s, world);
      show(s);
    },
    /** True while a beetle is out: the page then steps one tick at a time. */
    out: (world) => Boolean(worlds.get(world)?.count),
    tick(world) {
      const s = worlds.get(world);
      if (s?.count) read(s, world);
    },
    /** When the page copies the world out: the line, and each ant's mood. */
    sync(world) {
      const s = worlds.get(world);
      if (s) {
        // After a beetle some ants are still injured, so moods are read on.
        s.live = s.war || s.released > 0;
        s.moodCount = s.live ? world.readMoods(s.moods) : 0;
      }
      if (s || shown) show(s);
    },
    /** What to draw for `world`, or null. */
    view(world) {
      const s = worlds.get(world);
      return s?.live ? s : null;
    },
    refusal: (world) => (world.readCreatures(new Float32Array(MOST * STRIDE)) >= MOST ? BEETLE_FULL : BEETLE_WALL),
  };
}

/** Whether a beetle of `s` (what `view` gave) stands within `radius` of a place. */
export function beetleNear(s, x, y, radius) {
  for (let i = 0; i < (s?.count ?? 0); i++) {
    if (Math.hypot(s.records[i * STRIDE + 1] - x, s.records[i * STRIDE + 2] - y) <= radius) return true;
  }
  return false;
}

/** For one colony's nest picture: whether a beetle stands on its nest, and which ants are injured, by id. */
export function nestTroubles(s, { things, thingCount, ants, antCount }, colony) {
  const hurt = new Set();
  let beetle = false;
  if (!s) return { beetle, hurt };
  for (let o = 0; o < thingCount * THING_STRIDE; o += THING_STRIDE) {
    if (things[o] !== 3 || Math.round(things[o + 4]) !== colony) continue;
    beetle ||= beetleNear(s, things[o + 1], things[o + 2], things[o + 3]);
  }
  for (let i = 0; i < Math.min(s.moodCount, antCount); i++) {
    const o = i * ANT_STRIDE;
    if (s.moods[i] >= INJURED && ants[o + 4] === colony) hurt.add(ants[o + 7]);
  }
  return { beetle, hurt };
}

// Six legs and two clubbed feelers, a domed back split down the middle: a shape unlike the spider's
export function drawBeetle(ctx, x, y, heading, size, ink, halo, back) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.scale(size, size);
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  for (const side of [-1, 1]) {
    for (const [from, knee, foot] of [[0.3, 0.45, 0.75], [0, 0, 0], [-0.3, -0.45, -0.75]]) {
      ctx.moveTo(from, side * 0.3);
      ctx.lineTo(knee, side * 0.72);
      ctx.lineTo(foot, side * 0.9);
    }
    ctx.moveTo(0.68, side * 0.12);
    ctx.lineTo(0.95, side * 0.34);
    ctx.lineTo(1.04, side * 0.44);
  }
  for (const [colour, width] of [[halo, 0.24], [ink, 0.11]]) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  // The back, then the head
  for (const [at, rx, ry, fill] of [[-0.18, 0.62, 0.5, back], [0.54, 0.22, 0.26, ink]]) {
    ctx.beginPath();
    ctx.ellipse(at, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = halo;
    ctx.lineWidth = 0.12;
    ctx.stroke();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(-0.78, 0);
  ctx.lineTo(0.34, 0);
  ctx.moveTo(0.28, -0.4);
  ctx.quadraticCurveTo(0.4, 0, 0.28, 0.4);
  ctx.strokeStyle = halo;
  ctx.lineWidth = 0.08;
  ctx.stroke();
  ctx.restore();
}

// A ring round an injured ant: a shape, not a colour
function injured(ctx, s, frame, size) {
  const n = Math.min(s.moodCount, frame.antCount);
  const list = frame.ants;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    if (s.moods[i] < INJURED) continue;
    const o = i * ANT_STRIDE;
    const m = s.moods[i] & 7;
    if (Math.round(list[o + 3]) === 2 && m !== 1 && m !== 2) continue;
    ctx.moveTo(list[o] + size * 0.72, list[o + 1]);
    ctx.arc(list[o], list[o + 1], size * 0.72, 0, Math.PI * 2);
  }
}

/** A clear sheet over the field, made with the first beetle or war. `frame.fights` is what `view` gave. */
export function createFightLayer(canvas) {
  let sheet = null;
  let drawn = false;

  return {
    update(frame) {
      const s = frame.fights;
      if (!s) {
        if (drawn) {
          const last = sheet.getContext("2d");
          // The last draw left the view's zoom in force: without this, part of the sheet stays
          last.setTransform(1, 0, 0, 1, 0, 0);
          last.clearRect(0, 0, sheet.width, sheet.height);
        }
        drawn = false;
        return;
      }
      if (!sheet) {
        sheet = document.createElement("canvas");
        sheet.className = "spider-sheet";
        sheet.setAttribute("aria-hidden", "true");
        canvas.after(sheet);
      }
      if (sheet.width !== canvas.width || sheet.height !== canvas.height) {
        sheet.width = canvas.width;
        sheet.height = canvas.height;
      }
      const css = getComputedStyle(document.documentElement);
      const [ink, halo] = ["--ink", "--panel"].map((name) => css.getPropertyValue(name).trim());
      const colours = COLONY_COLORS[frame.theme === "dark" ? "dark" : "light"];
      const ctx = sheet.getContext("2d");
      const { view } = frame;
      const k = sheet.width / view.w;
      const pixel = sheet.width / (canvas.clientWidth || sheet.width) / k;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, sheet.width, sheet.height);
      ctx.setTransform(k, 0, 0, k, -view.x * k, -view.y * k);
      drawn = true;

      const length = antLength(WORLD_W / view.w, frame.antCount, k);
      const size = Math.max(length * 1.6, 18 * pixel);
      for (let i = 0; i < s.count; i++) {
        const o = i * STRIDE;
        const [x, y, heading, health] = s.records.subarray(o + 1, o + 5);
        drawBeetle(ctx, x, y, heading, size, ink, halo, mix(ink, halo, SOFT));
        drawHealth(ctx, x, y, size, health, ink, halo, pixel);
      }
      biters(ctx, s, frame, length, colours, halo, (x, y) => beetleNear(s, x, y, size * 1.3));
      marks(ctx, s, frame, length);
      injured(ctx, s, frame, length);
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.strokeStyle = halo;
      ctx.lineWidth = length * 0.24;
      ctx.stroke();
      ctx.strokeStyle = ink;
      ctx.lineWidth = length * 0.1;
      ctx.stroke();
    },
  };
}
