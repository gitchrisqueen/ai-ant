// The spider on the page: what the engine reports about it, the one line that says how it went, and the
// drawing over the field. Nothing here is read or drawn for a world that never had a spider.
// Creature record (docs/contract.md, "The spider"): kind, x, y, heading, health, state, holders, eaten.

import { ANT_STRIDE, WORLD_W } from "./engine.js";
import { COLONY_COLORS } from "./founding.js";
import { antLength } from "./motion.js";
import { SPIDER_RANGE } from "./visits.js";

const STRIDE = 8;
// Records of kind 2 are beetles: fights.js shows them
const SPIDER = 1;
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
const cap = (text) => text[0].toUpperCase() + text.slice(1);
// Said once, in place of the line, for the first 3 s of the first spider
export const MARKS = "A spider is out. × marks an ant that bites, » one that runs.";
const MARKS_TICKS = 90;
// Said for the first 3 s of a spider that no release put there
export const CAME = "A spider came by itself.";
// With the two marks, short enough for two lines on a phone
const CAME_MARKS = `${CAME} × ant biting, » ant running.`;
// How far the lighter end of the body goes from the ink towards the panel
export const SOFT = 0.35;

/** The line for one world: what the engine reported, never why a spider left. Short, for two lines on a phone. */
export function spiderLine({ count, records, released, killed, eaten }) {
  if (count) {
    const state = records[5];
    const now = state === HELD ? `is held by ${ants(records[6])}`
      : state === HUNTS ? "is hunting" : "is looking for ants";
    if (count > 1) return `${count} spiders are out. ${cap(ants(eaten))} eaten.`;
    return released > 1 ? `1 spider ${now}. ${cap(ants(eaten))} eaten.`
      : `The spider ${now}. It has eaten ${ants(eaten)}.`;
  }
  // The last meal can fall in the tick a spider leaves, unless the ants killed it
  if (released === 1) {
    if (killed) return `The ants killed the spider. It had eaten ${ants(eaten)}.`;
    return eaten ? `The spider is gone. It ate at least ${ants(eaten)}.` : "The spider is gone.";
  }
  if (killed === released) return `The ants killed all ${released} spiders. ${cap(ants(eaten))} eaten.`;
  const meals = eaten ? ` At least ${ants(eaten)} eaten.` : "";
  return `The ants killed ${killed} of ${released} spiders.${meals}`;
}

/** Keeps what each world's spiders did. `line` shows it, `said` reads it out: at release and at the end. */
export function createSpiderWatch({ line, said, maxAnts }) {
  const worlds = new WeakMap(); // a world keeps its own, also while a match is watched over it
  const setups = new WeakMap(); // whether spiders come by themselves there, and how far one senses
  const scratch = new Float32Array(MOST * STRIDE);
  let shown = null;
  let marksGiven = false;

  // The spiders' records alone, moved to the front
  function spidersOnly(world, records) {
    const all = world.readCreatures(records);
    let n = 0;
    for (let i = 0; i < all; i++) {
      if (records[i * STRIDE] !== SPIDER) continue;
      records.copyWithin(n * STRIDE, i * STRIDE, (i + 1) * STRIDE);
      n++;
    }
    return n;
  }

  // Read the spiders, and keep what those that left had eaten. Returns how many are new.
  function read(s, world, tick) {
    const { records, before } = s;
    before.set(records);
    const had = s.count;
    s.count = spidersOnly(world, records);
    let used = 0; // one bit for each new record that an old one became
    let lost = 0;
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
        lost++;
        continue;
      }
      used |= 1 << best;
      s.from.set(before.subarray(j + 1, j + 4), best * 3);
    }
    let eaten = s.gone;
    let came = 0;
    for (let i = 0; i < s.count; i++) {
      const o = i * STRIDE;
      if (!(used & (1 << i))) {
        s.from.set(records.subarray(o + 1, o + 4), i * 3);
        came++;
      }
      eaten += records[o + 7];
    }
    s.eaten = eaten;
    // Counted by the lost ones: one may leave in the tick another comes
    if (lost) s.killed = world.readSpiderKills() - s.kills0;
    if (had && !s.count) s.goneTick = tick;
    return came;
  }

  function show(s, tick) {
    let text = "";
    if (s?.count && tick < s.cameUntil) text = tick < s.marksUntil ? CAME_MARKS : CAME;
    else if (s) text = s.count && tick < s.marksUntil ? MARKS : spiderLine(s);
    if (text !== shown) line.textContent = shown = text;
    if (s && !s.count && !s.ended) {
      s.ended = true;
      said.textContent = text;
    }
  }

  // A world's record, ready for one more spider
  function begin(world) {
    let s = worlds.get(world);
    if (!s) {
      s = {
        records: new Float32Array(MOST * STRIDE), before: new Float32Array(MOST * STRIDE),
        from: new Float32Array(MOST * 3), moods: new Uint8Array(maxAnts), walked: new Float32Array(MOST),
        count: 0, moodCount: 0, released: 0, range: setups.get(world)?.range ?? SPIDER_RANGE,
      };
      worlds.set(world, s);
    }
    if (!s.count) {
      const kills0 = world.readSpiderKills();
      Object.assign(s, { released: 0, killed: 0, gone: 0, eaten: 0, ended: false, cameUntil: 0, kills0 });
    }
    return s;
  }

  // The marks are explained once, with the first spider
  function explain(s, tick) {
    s.live = true;
    if (marksGiven) return;
    marksGiven = true;
    s.marksUntil = tick + MARKS_TICKS;
  }

  return {
    /** A new world: whether spiders come by themselves there, and how far one senses. */
    expect(world, setup) {
      setups.set(world, setup);
      const s = worlds.get(world);
      if (s) s.range = setup.range;
    },
    /** A spider was just accepted by `world`. */
    released(world, tick) {
      const s = begin(world);
      if (!s.count) said.textContent = "A spider is on the field.";
      s.released++;
      read(s, world, tick);
      explain(s, tick);
      show(s, tick);
    },
    /** True while a spider is out: the page then steps one tick at a time, so that no meal is missed. */
    out: (world) => Boolean(worlds.get(world)?.count),
    /**
     * After the page stepped `world`: one tick while a spider is out, at most a few else. A spider that no
     * release put there came by itself. It eats nothing in its first second, so none of its meals is missed.
     */
    tick(world, tick) {
      let s = worlds.get(world);
      const visits = setups.get(world)?.visits;
      if (!s?.count) {
        if (!visits || !spidersOnly(world, scratch)) return;
        s = begin(world);
      }
      const came = read(s, world, tick);
      if (!came || !visits) return;
      s.released += came;
      s.ended = false;
      s.cameUntil = tick + MARKS_TICKS;
      said.textContent = CAME;
      explain(s, tick);
    },
    /** When the page copies the world out: the line, and each ant's mood. */
    sync(world, tick) {
      const s = worlds.get(world);
      if (s) {
        s.live = s.count > 0 || tick - s.goneTick <= FRIGHT_TICKS;
        s.moodCount = s.live ? world.readMoods(s.moods) : 0;
      }
      if (s || shown) show(s, tick);
    },
    /** What to draw for `world`, or null. */
    view(world) {
      const s = worlds.get(world);
      return s?.live ? s : null;
    },
    /** Why `world` refused a spider. */
    refusal: (world) => {
      if (world.readCreatures(scratch) < MOST) return IN_WALL;
      return spidersOnly(world, scratch) >= MOST ? FULL : "8 spiders and beetles are out already. That is the most at once.";
    },
  };
}

// Eight legs, each a knee and a foot, for a spider facing +x with a leg span of 1 either side
const LEGS = [
  [0.45, 0.55, 1.0, 0.72], [0.15, 0.72, 0.45, 1.05], [-0.15, 0.72, -0.4, 1.05], [-0.45, 0.55, -0.98, 0.76],
];
// A leg in three lengths, thinner towards the foot: hip to knee, then the two halves of the shin
const LEG_WIDTHS = [0.17, 0.11, 0.06];

// `a` with the share `t` of `b` in it, both as #rrggbb
export function mix(a, b, t) {
  const part = (text, i) => parseInt(text.slice(i, i + 2), 16);
  const channel = (i) => Math.round(part(a, i) * (1 - t) + part(b, i) * t).toString(16).padStart(2, "0");
  return "#" + [1, 3, 5].map(channel).join("");
}

// Light from one side. The ends are the ink and the ink a third of the way to the panel: both stand out.
function shading(ctx, ink, halo, dark, x, r) {
  const soft = mix(ink, halo, SOFT);
  const fill = ctx.createRadialGradient(x + r * 0.35, -r * 0.35, r * 0.1, x, 0, r);
  fill.addColorStop(0, dark ? ink : soft);
  fill.addColorStop(1, dark ? soft : ink);
  return fill;
}

function drawSpider(ctx, x, y, heading, size, swing, ink, halo, body) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.scale(size, size);
  ctx.lineCap = ctx.lineJoin = "round";
  // All halos first, so that one length of a leg does not cut into the next
  for (const [colour, more] of [[halo, 0.11], [ink, 0]]) {
    ctx.strokeStyle = colour;
    for (let part = 0; part < 3; part++) {
      ctx.beginPath();
      for (let i = 0; i < LEGS.length; i++) {
        const [kx, ky, fx, fy] = LEGS[i];
        for (const side of [-1, 1]) {
          const reach = (i % 2 ? -side : side) * swing;
          const knee = [kx + reach / 2, side * ky];
          const foot = [fx + reach, side * fy];
          const mid = [(knee[0] + foot[0]) / 2, (knee[1] + foot[1]) / 2];
          const ends = [[0.1, side * 0.15], knee, mid, foot];
          ctx.moveTo(...ends[part]);
          ctx.lineTo(...ends[part + 1]);
        }
      }
      ctx.lineWidth = LEG_WIDTHS[part] + more;
      ctx.stroke();
    }
  }
  // Abdomen, then head part
  for (const [at, rx, ry, fill] of [[-0.36, 0.46, 0.36, body[0]], [0.26, 0.28, 0.24, body[1]]]) {
    ctx.beginPath();
    ctx.ellipse(at, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = halo;
    ctx.lineWidth = 0.12;
    ctx.stroke();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  // A faint pattern on the abdomen: three chevrons
  ctx.beginPath();
  for (const [at, w] of [[-0.24, 0.13], [-0.42, 0.17], [-0.6, 0.11]]) {
    ctx.moveTo(at - 0.08, -w);
    ctx.lineTo(at, 0);
    ctx.lineTo(at - 0.08, w);
  }
  [ctx.globalAlpha, ctx.strokeStyle, ctx.lineWidth] = [0.45, halo, 0.055];
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(0.46, side * 0.09);
    ctx.arc(0.42, side * 0.09, 0.055, 0, Math.PI * 2);
  }
  ctx.fillStyle = halo;
  ctx.fill();
  ctx.restore();
}

// How far the spider senses: a faint dashed ring. The dashes tell it from the health ring, without colour.
function drawRange(ctx, x, y, range, ink, halo, pixel) {
  ctx.beginPath();
  ctx.arc(x, y, range, 0, Math.PI * 2);
  ctx.setLineDash([6 * pixel, 6 * pixel]);
  [ctx.globalAlpha, ctx.strokeStyle, ctx.lineWidth] = [0.7, halo, 3 * pixel];
  ctx.stroke();
  [ctx.globalAlpha, ctx.strokeStyle, ctx.lineWidth] = [0.7, ink, 1.25 * pixel];
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
}

// Health: a faint full track, and over it a thin arc for what is left
export function drawHealth(ctx, x, y, size, health, ink, halo, pixel) {
  const r = size * 1.3;
  const width = Math.max(size * 0.05, pixel);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  [ctx.strokeStyle, ctx.lineWidth] = [halo, width * 2.6];
  ctx.stroke();
  [ctx.strokeStyle, ctx.lineWidth, ctx.globalAlpha] = [ink, width, 0.25];
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * health);
  ctx.stroke();
}

// A spider would hide the ants that hold it, so they are drawn again on top of it, in their colony's colour
// `hidden(x, y)` says where an ant is hidden: by default everywhere.
export function biters(ctx, s, frame, size, colours, halo, hidden = () => true) {
  const n = Math.min(s.moodCount, frame.antCount);
  const list = frame.ants;
  ctx.lineWidth = size * 0.1;
  ctx.strokeStyle = halo;
  for (let i = 0; i < n; i++) {
    if (s.moods[i] !== BITING) continue;
    const o = i * ANT_STRIDE;
    if (!hidden(list[o], list[o + 1])) continue;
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
    ctx.fillStyle = colours[Math.round(list[o + 4])] ?? colours[1];
    ctx.fill();
  }
}

// A cross over an ant that bites, and two arrowheads behind one that runs: shapes, not colours
export function marks(ctx, s, frame, size) {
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
  let body = [];
  let theme = "";

  return {
    update(frame) {
      const s = frame.spiders;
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
        colours = COLONY_COLORS[theme === "dark" ? "dark" : "light"]; // all 8 nests, as in fights.js
        body = [];
      }
      const ctx = sheet.getContext("2d");
      // In the spider's own units, so made once for each theme
      body[0] ||= shading(ctx, ink, halo, theme === "dark", -0.36, 0.46);
      body[1] ||= shading(ctx, ink, halo, theme === "dark", 0.26, 0.28);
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
        drawRange(ctx, x, y, s.range, ink, halo, sheet.width / (canvas.clientWidth || sheet.width) / k);
        drawSpider(ctx, x, y, s.records[o + 3], size, swing, ink, halo, body);
        drawHealth(ctx, x, y, size, s.records[o + 4], ink, halo, sheet.width / (canvas.clientWidth || sheet.width) / k);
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
