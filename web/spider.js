// The spider on the page: what the engine reports about it, the one line that says how it went, and the
// drawing over the field. Nothing here is read or drawn for a world that never had a spider.
// Creature record (docs/contract.md, "The spider"): kind, x, y, heading, health, state, holders, eaten.

import { ANT_STRIDE, WORLD_W } from "./engine.js";
import { antLength } from "./motion.js";

const STRIDE = 8;
const MOST = 8;
const HELD = 2;
const HUNTS = 1;
const BITING = 2;
const FLEEING = 3;
// An ant runs home for 5 s after it last sensed a spider, also when the spider is gone
const FRIGHT_TICKS = 150;

export const NO_STANDIN = "The Spider tool is off: the JavaScript stand-in runs here, and it has no spider.";
const FULL = `${MOST} spiders are out already. That is the most at once.`;
const IN_WALL = "A spider cannot be put inside a wall.";

const ants = (n) => (n === 0 ? "no ants" : n === 1 ? "1 ant" : `${n} ants`);

/** The line for one world. Only what the engine reported: it never says why a spider left. */
export function spiderLine({ count, records, released, killed, eaten }) {
  if (count > 1) return `${count} spiders are out. They have eaten ${ants(eaten)}.`;
  if (count === 1) {
    const state = records[5];
    const now = state === HELD ? `is held by ${ants(records[6])}`
      : state === HUNTS ? "is hunting" : "is looking for ants";
    return released > 1
      ? `1 spider is out and ${now}. Spiders have eaten ${ants(eaten)}.`
      : `The spider ${now}. It has eaten ${ants(eaten)}.`;
  }
  // The last meal can fall in the tick a spider leaves, unless the ants killed it
  if (released === 1) {
    if (killed) return `The ants killed the spider. It had eaten ${ants(eaten)}.`;
    return eaten ? `The spider is gone. It ate at least ${ants(eaten)}.` : "The spider is gone.";
  }
  if (killed === released) return `The ants killed all ${released} spiders. They had eaten ${ants(eaten)}.`;
  const meals = eaten ? ` The spiders ate at least ${ants(eaten)}.` : "";
  return `No spider is left. The ants killed ${killed} of ${released}.${meals}`;
}

/** Keeps what each world's spiders did. `line` shows it, `said` reads it out: at release and at the end. */
export function createSpiderWatch({ line, said, key, maxAnts }) {
  const worlds = new WeakMap(); // a world keeps its own, also while a match is watched over it
  const scratch = new Float32Array(MOST * STRIDE);
  let shown = null;

  // Read the spiders, and keep what those that left had eaten
  function read(s, world, tick) {
    const { records, before } = s;
    before.set(records);
    const had = s.count;
    s.count = world.readCreatures(records);
    let used = 0; // one bit for each new record that an old one became
    for (let j = 0; j < had * STRIDE; j += STRIDE) {
      let best = -1;
      let near = 36; // a spider moves 2.4 units a tick at most
      for (let i = 0; i < s.count; i++) {
        const o = i * STRIDE;
        const meals = records[o + 7] - before[j + 7];
        const d = (records[o + 1] - before[j + 1]) ** 2 + (records[o + 2] - before[j + 2]) ** 2;
        if (used & (1 << i) || meals < 0 || meals > 1 || d >= near) continue;
        best = i;
        near = d;
      }
      if (best < 0) {
        s.gone += before[j + 7];
        continue;
      }
      used |= 1 << best;
      s.from.set(before.subarray(j + 1, j + 4), best * 3);
    }
    let eaten = s.gone;
    for (let i = 0; i < s.count; i++) {
      const o = i * STRIDE;
      if (!(used & (1 << i))) s.from.set(records.subarray(o + 1, o + 4), i * 3);
      eaten += records[o + 7];
    }
    s.eaten = eaten;
    if (s.count < had) s.killed = world.readSpiderKills() - s.kills0;
    if (had && !s.count) s.goneTick = tick;
  }

  function show(s) {
    const text = s ? spiderLine(s) : "";
    if (text !== shown) {
      line.textContent = shown = text;
      key.classList.toggle("hidden", !(s && s.count));
    }
    if (s && !s.count && !s.ended) {
      s.ended = true;
      said.textContent = text;
    }
  }

  return {
    /** A spider was just accepted by `world`. */
    released(world, tick) {
      let s = worlds.get(world);
      if (!s) {
        s = {
          records: new Float32Array(MOST * STRIDE), before: new Float32Array(MOST * STRIDE),
          from: new Float32Array(MOST * 3), moods: new Uint8Array(maxAnts), walked: new Float32Array(MOST),
          count: 0, moodCount: 0, released: 0,
        };
        worlds.set(world, s);
      }
      if (!s.count) {
        Object.assign(s, { released: 0, killed: 0, gone: 0, eaten: 0, ended: false, kills0: world.readSpiderKills() });
        said.textContent = "A spider is on the field.";
      }
      s.released++;
      read(s, world, tick);
      s.live = true;
      show(s);
    },
    /** True while a spider is out: the page then steps one tick at a time, so that no meal is missed. */
    out: (world) => Boolean(worlds.get(world)?.count),
    /** After one tick of `world`. */
    tick(world, tick) {
      const s = worlds.get(world);
      if (s?.count) read(s, world, tick);
    },
    /** When the page copies the world out: the line, and each ant's mood. */
    sync(world, tick) {
      const s = worlds.get(world);
      if (s) {
        s.live = s.count > 0 || tick - s.goneTick <= FRIGHT_TICKS;
        s.moodCount = s.live ? world.readMoods(s.moods) : 0;
      }
      if (s || shown) show(s);
    },
    /** What to draw for `world`, or null. */
    view(world) {
      const s = worlds.get(world);
      return s?.live ? s : null;
    },
    /** Why `world` refused a spider. */
    refusal: (world) => (world.readCreatures(scratch) >= MOST ? FULL : IN_WALL),
  };
}

// Eight legs, each a knee and a foot, for a spider facing +x with a leg span of 1 either side
const LEGS = [
  [0.45, 0.55, 1.0, 0.72], [0.15, 0.72, 0.45, 1.05], [-0.15, 0.72, -0.4, 1.05], [-0.45, 0.55, -0.98, 0.76],
];

function drawSpider(ctx, x, y, heading, size, swing, ink, halo) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.scale(size, size);
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  for (let i = 0; i < LEGS.length; i++) {
    const [kx, ky, fx, fy] = LEGS[i];
    for (const side of [-1, 1]) {
      const reach = (i % 2 ? -side : side) * swing;
      ctx.moveTo(0.1, side * 0.15);
      ctx.lineTo(kx + reach / 2, side * ky);
      ctx.lineTo(fx + reach, side * fy);
    }
  }
  ctx.strokeStyle = halo;
  ctx.lineWidth = 0.26;
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.13;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(-0.36, 0, 0.46, 0.36, 0, 0, Math.PI * 2);
  ctx.moveTo(0.54, 0);
  ctx.ellipse(0.26, 0, 0.28, 0.24, 0, 0, Math.PI * 2);
  ctx.strokeStyle = halo;
  ctx.lineWidth = 0.14;
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.fill();
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(0.46, side * 0.09);
    ctx.arc(0.42, side * 0.09, 0.055, 0, Math.PI * 2);
  }
  ctx.moveTo(-0.3, 0);
  ctx.ellipse(-0.46, 0, 0.16, 0.09, 0, 0, Math.PI * 2);
  ctx.fillStyle = halo;
  ctx.fill();
  ctx.restore();
}

// A spider would hide the ants that hold it, so they are drawn again on top of it, in their colony's colour
function biters(ctx, s, frame, size, colours, halo) {
  const n = Math.min(s.moodCount, frame.antCount);
  const list = frame.ants;
  ctx.lineWidth = size * 0.1;
  ctx.strokeStyle = halo;
  for (let i = 0; i < n; i++) {
    if (s.moods[i] !== BITING) continue;
    const o = i * ANT_STRIDE;
    const h = list[o + 2];
    const cos = Math.cos(h) * size;
    const sin = Math.sin(h) * size;
    ctx.beginPath();
    // Gaster, thorax and head, from back to front
    for (const [at, r] of [[-0.3, 0.2], [0, 0.11], [0.25, 0.15]]) {
      const x = list[o] + cos * at;
      const y = list[o + 1] + sin * at;
      ctx.moveTo(x + r * size, y);
      ctx.arc(x, y, r * size, 0, Math.PI * 2);
    }
    ctx.stroke();
    ctx.fillStyle = colours[list[o + 4] < 0.5 ? 0 : 1];
    ctx.fill();
  }
}

// A cross over an ant that bites, and two arrowheads behind one that runs: shapes, not colours
function marks(ctx, s, frame, size) {
  const n = Math.min(s.moodCount, frame.antCount);
  const list = frame.ants;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const mood = s.moods[i];
    if (mood !== BITING && mood !== FLEEING) continue;
    const o = i * ANT_STRIDE;
    const x = list[o];
    const y = list[o + 1];
    if (mood === BITING) {
      const top = y - size * 0.75;
      const r = size * 0.24;
      ctx.moveTo(x - r, top - r);
      ctx.lineTo(x + r, top + r);
      ctx.moveTo(x + r, top - r);
      ctx.lineTo(x - r, top + r);
    } else {
      const cos = Math.cos(list[o + 2]);
      const sin = Math.sin(list[o + 2]);
      const wx = cos * size * 0.28;
      const wy = sin * size * 0.28;
      for (let back = 0.65; back < 1; back += 0.3) {
        const tx = x - cos * size * back;
        const ty = y - sin * size * back;
        ctx.moveTo(tx - wx - wy, ty - wy + wx);
        ctx.lineTo(tx, ty);
        ctx.lineTo(tx - wx + wy, ty - wy - wx);
      }
    }
  }
}

/** A clear sheet over the field, made with the first spider. `frame.spiders` is what `view` gave. */
export function createSpiderLayer(canvas) {
  let sheet = null;
  let drawn = false;
  let ink = "";
  let halo = "";
  let colours = [];
  let theme = "";

  return {
    update(frame) {
      const s = frame.spiders;
      if (!s) {
        if (drawn) sheet.getContext("2d").clearRect(0, 0, sheet.width, sheet.height);
        drawn = false;
        return;
      }
      if (!sheet) {
        sheet = document.createElement("canvas");
        sheet.className = "spider-sheet";
        sheet.setAttribute("aria-hidden", "true");
        canvas.after(sheet);
      }
      // The field's own pixels, or the 2D sheet's when WebGL did not come back: both fill the frame
      if (sheet.width !== canvas.width || sheet.height !== canvas.height) {
        sheet.width = canvas.width;
        sheet.height = canvas.height;
      }
      if (theme !== frame.theme) {
        theme = frame.theme;
        const css = getComputedStyle(document.documentElement);
        ink = css.getPropertyValue("--ink").trim();
        halo = css.getPropertyValue("--panel").trim();
        colours = ["--accent-a", "--accent-b"].map((name) => css.getPropertyValue(name).trim());
      }
      const ctx = sheet.getContext("2d");
      const { view } = frame;
      const k = sheet.width / view.w;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, sheet.width, sheet.height);
      ctx.setTransform(k, 0, 0, k, -view.x * k, -view.y * k);
      drawn = true;

      const length = antLength(WORLD_W / view.w, frame.antCount, k);
      // Leg span to each side: well over an ant's length, and never small on screen
      const size = Math.max(length * 1.6, (18 * sheet.width) / (canvas.clientWidth || sheet.width) / k);
      const blend = frame.reducedMotion ? 1 : Math.min(1, Math.max(0, frame.blend));
      for (let i = 0; i < s.count; i++) {
        const o = i * STRIDE;
        const f = i * 3;
        const x = s.from[f] + (s.records[o + 1] - s.from[f]) * blend;
        const y = s.from[f + 1] + (s.records[o + 2] - s.from[f + 1]) * blend;
        const step = Math.hypot(s.records[o + 1] - s.from[f], s.records[o + 2] - s.from[f + 1]);
        if (frame.tick !== s.drawnTick) s.walked[i] += step;
        const swing = frame.reducedMotion ? 0 : Math.sin(s.walked[i] * 0.45) * 0.14;
        drawSpider(ctx, x, y, s.records[o + 3], size, swing, ink, halo);

        // Health: a thin ring that empties
        ctx.beginPath();
        ctx.arc(x, y, size * 1.3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s.records[o + 4]);
        ctx.strokeStyle = halo;
        ctx.lineWidth = size * 0.2;
        ctx.stroke();
        ctx.strokeStyle = ink;
        ctx.lineWidth = size * 0.09;
        ctx.stroke();
      }
      s.drawnTick = frame.tick;

      biters(ctx, s, frame, length, colours, halo);
      marks(ctx, s, frame, length);
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.strokeStyle = halo;
      ctx.lineWidth = length * 0.3;
      ctx.stroke();
      ctx.strokeStyle = ink;
      ctx.lineWidth = length * 0.13;
      ctx.stroke();
    },
  };
}
