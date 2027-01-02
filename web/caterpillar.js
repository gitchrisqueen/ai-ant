// Caterpillars on the page: record parsing, field status line, settings controls, refusal text,
// and the overlay drawing for living and dead caterpillars.
// Part record (8 floats): id, partIndex (0 = head), x, y, radius, state (0 alive, 1 dead), food, life (0..1).

import { THING_STRIDE } from "./engine.js";

export const CATERPILLAR_INPUT = 11;
export const CATERPILLAR_KEY = 49;
export const CATERPILLAR_STRIDE = 8;
export const CATERPILLAR_COLONY = -3;
export const MAX_ALIVE_CATERPILLARS = 4;
export const MAX_CATERPILLAR_PARTS = 28;
const INITIAL_PARTS_CAP = 512;
const CAME_TICKS = 90; // 3 s notice when one comes by itself
const EATING_HOLD_TICKS = 45; // 1.5 s hold so "eating" does not flicker between bites

export const CAME = "A caterpillar came by itself.";

/** Living Colony starts with caterpillars on, one every 3 simulated minutes (180 s). */
export const LIVING_CATERPILLARS = Object.freeze({ on: true, every: 180 });

const PALETTES = Object.freeze({
  light: Object.freeze({
    body: "#6E9D4D",
    bodyLight: "#98C473",
    bodyDark: "#4B7230",
    stripe: "rgba(205, 232, 165, 0.72)",
    head: "#385622",
    headHi: "#5B843B",
    headDark: "#223613",
    outline: "#283E18",
    leg: "#395522",
    halo: "rgba(239, 231, 216, 0.65)",
    eye: "#14200C",
    glint: "#EEF7E0",
    shadow: "rgba(36, 33, 27, 0.16)",
    deadBody: "#92826F",
    deadInner: "#7D6F5E",
    deadHead: "#6B5D4D",
    deadRim: "#4F4336",
    deadCrease: "rgba(62, 51, 39, 0.52)",
    deadLeg: "#645647",
  }),
  dark: Object.freeze({
    body: "#75AC52",
    bodyLight: "#A2D47E",
    bodyDark: "#4C7732",
    stripe: "rgba(208, 238, 174, 0.68)",
    head: "#4A7530",
    headHi: "#70A24E",
    headDark: "#2E4D1B",
    outline: "#223815",
    leg: "#8FC26B",
    halo: "rgba(21, 24, 21, 0.65)",
    eye: "#0F190A",
    glint: "#EDF8DF",
    shadow: "rgba(0, 0, 0, 0.34)",
    deadBody: "#8C7F6E",
    deadInner: "#75695A",
    deadHead: "#6C6051",
    deadRim: "#3C342B",
    deadCrease: "rgba(42, 35, 28, 0.58)",
    deadLeg: "#928575",
  }),
});

export function caterpillarPalette(theme) {
  return theme === "dark" ? PALETTES.dark : PALETTES.light;
}

/** True only when the loaded WebAssembly engine exports ant_read_caterpillars and the world exposes it. */
export function hasCaterpillarsExport(loaded, world) {
  if (!loaded || loaded.isStandin || !world || typeof world.readCaterpillars !== "function") return false;
  const mod = loaded.engine?.module;
  if (typeof WebAssembly !== "undefined" && mod instanceof WebAssembly.Module) {
    return WebAssembly.Module.exports(mod).some((e) => e.name === "ant_read_caterpillars" && e.kind === "function");
  }
  return true;
}

/** Keys for a new colony. Off leaves out key 49 so runs without it match the engine default. */
export function caterpillarKeys({ on, every }) {
  return on && every > 0 ? { [CATERPILLAR_KEY]: every } : {};
}

/** What the controls show for a run with these keys. Missing key 49 means off. */
export function caterpillarsOf(keys) {
  const every = keys[CATERPILLAR_KEY] ?? 0;
  const on = every > 0;
  return { on, every: on ? every : LIVING_CATERPILLARS.every };
}

/** Keys to send when a setting control changes in a running colony. */
export function caterpillarSends(part, { on, every }) {
  if (part === "on") return [[CATERPILLAR_KEY, on ? every : 0]];
  if (!on) return [];
  return [[CATERPILLAR_KEY, every]];
}

const formatSeconds = (seconds) => (seconds < 60 ? `${seconds} s` : `${Number((seconds / 60).toFixed(1))} min`);

/** Binds the checkbox and interval slider in Settings. Fires `changed` on release, not mid-drag. */
export function createCaterpillarControls(controls, outputs, changed) {
  let shown = { ...LIVING_CATERPILLARS };
  const print = (value) => {
    const text = formatSeconds(value);
    outputs.every.textContent = text;
    controls.every.setAttribute("aria-valuetext", text);
  };
  const change = (part, value) => changed((shown = { ...shown, [part]: value }), part);

  controls.on.addEventListener("change", () => change("on", controls.on.checked));
  controls.every.addEventListener("input", () => print(Number(controls.every.value)));
  controls.every.addEventListener("change", () => change("every", Number(controls.every.value)));

  return {
    show(choice) {
      shown = { ...choice };
      controls.on.checked = choice.on;
      controls.every.value = String(choice.every);
      print(choice.every);
    },
  };
}

/** Group flat part records from ant_read_caterpillars into bodies. Empty dead parts are omitted. */
export function readBodies(records, partCount) {
  const bodies = [];
  let current = null;
  for (let i = 0; i < partCount; i++) {
    const o = i * CATERPILLAR_STRIDE;
    const id = Math.round(records[o]);
    const index = Math.round(records[o + 1]);
    const x = records[o + 2];
    const y = records[o + 3];
    const radius = records[o + 4];
    const state = Math.round(records[o + 5]);
    const food = records[o + 6];
    const life = records[o + 7];
    const alive = state === 0;
    if (!alive && !(food > 0)) continue;

    if (!current || current.id !== id) {
      current = { id, alive, state, food: 0, life, parts: [] };
      bodies.push(current);
    }
    current.parts.push({ index, x, y, radius, food, life });
    if (alive) {
      if (index === 0 || current.parts.length === 1) {
        current.food = food;
        current.life = life;
      }
    } else {
      current.food += food;
    }
  }
  return bodies;
}

function nearestBody(bodies, point) {
  if (bodies.length <= 1 || !point) return bodies[0] ?? null;
  let best = bodies[0];
  let bestD2 = Infinity;
  for (const body of bodies) {
    for (const p of body.parts) {
      const dx = p.x - point.x;
      const dy = p.y - point.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = body;
      }
    }
  }
  return best;
}

/** One short status line for the field: what the only or nearest caterpillar is doing. */
export function caterpillarLine(bodies, { point = null, eating = null } = {}) {
  if (!bodies || bodies.length === 0) return "";
  const body = nearestBody(bodies, point);
  const many = bodies.length > 1;
  const prefix = many ? `${bodies.length} caterpillars out. Nearest` : "The caterpillar";
  if (!body.alive) {
    const left = Math.max(1, Math.round(body.food));
    return many ? `${prefix}: dead, food left: ${left}.` : `${prefix} is dead, food left: ${left}.`;
  }
  const doing = eating?.has(body.id) ? "eating" : "looking for food";
  return `${prefix} is ${doing}.`;
}

/** Explain in one short sentence why input 11 at (x, y) was refused. */
export function caterpillarRefusal({ bodies = [], x, y, things = null, thingCount = 0 }) {
  const alive = bodies.filter((b) => b.alive).length;
  if (alive >= MAX_ALIVE_CATERPILLARS) {
    return `${MAX_ALIVE_CATERPILLARS} caterpillars are alive already. That is the most at once.`;
  }
  if (things) {
    for (let o = 0; o < thingCount * THING_STRIDE; o += THING_STRIDE) {
      const kind = things[o];
      const d = Math.hypot(x - things[o + 1], y - things[o + 2]);
      if (kind === 2 && d <= things[o + 3] + 12) return "A caterpillar cannot be put inside or touching a wall.";
      if (kind === 3 && d <= things[o + 3] + 44) return "A caterpillar cannot be put that close to a nest.";
    }
  }
  for (const body of bodies) {
    for (const p of body.parts) {
      if (Math.hypot(x - p.x, y - p.y) <= p.radius + 12) {
        return "A caterpillar cannot be put on top of another caterpillar.";
      }
    }
  }
  return "There is not enough clear room for a caterpillar here.";
}

/** Tracks each world's caterpillars, eating state, movement distance, dead-part peak food, and field line. */
export function createCaterpillarWatch({ line, said }) {
  const worlds = new WeakMap();
  const setups = new WeakMap();
  let shown = "";

  function ensure(world) {
    let s = worlds.get(world);
    if (!s) {
      s = {
        buf: new Float32Array(INITIAL_PARTS_CAP * CATERPILLAR_STRIDE),
        bodies: [],
        seenIds: new Set(),
        prevHead: new Map(), // id -> { x, y }
        prevPos: new Map(), // `${id}:${index}` -> { x, y }
        prevFood: new Map(), // id -> head food when alive
        eatingUntil: new Map(), // id -> tick
        walked: new Map(), // id -> distance moved
        peaks: new Map(), // `${id}:${index}` -> peak dead food seen
        cameUntil: 0,
        lastTick: -1,
        hasAny: false,
      };
      worlds.set(world, s);
    }
    return s;
  }

  function readParts(s, world) {
    if (typeof world.readCaterpillars !== "function") return 0;
    let count = world.readCaterpillars(s.buf);
    while (count * CATERPILLAR_STRIDE >= s.buf.length && s.buf.length < 65536) {
      s.buf = new Float32Array(s.buf.length * 2);
      count = world.readCaterpillars(s.buf);
    }
    return count;
  }

  function updateState(s, world, tick, isRelease) {
    const count = readParts(s, world);
    const nextBodies = readBodies(s.buf, count);
    // Snapshot previous positions for smooth 1x interpolation.
    const nextPrevPos = new Map();
    for (const old of s.bodies) {
      for (const p of old.parts) nextPrevPos.set(`${old.id}:${p.index}`, { x: p.x, y: p.y });
    }
    s.prevPos = nextPrevPos;

    const liveIds = new Set();
    let came = 0;
    for (const body of nextBodies) {
      liveIds.add(body.id);
      if (!s.seenIds.has(body.id)) {
        s.seenIds.add(body.id);
        if (!isRelease && body.alive) came++;
      }
      if (body.alive) {
        const head = body.parts[0];
        const prevH = s.prevHead.get(body.id);
        if (prevH && tick !== s.lastTick) {
          const step = Math.hypot(head.x - prevH.x, head.y - prevH.y);
          if (step < 16) s.walked.set(body.id, (s.walked.get(body.id) ?? 0) + step);
        }
        s.prevHead.set(body.id, { x: head.x, y: head.y });
        const wasFood = s.prevFood.get(body.id);
        if (wasFood !== undefined && body.food > wasFood + 1e-4) {
          s.eatingUntil.set(body.id, tick + EATING_HOLD_TICKS);
        }
        s.prevFood.set(body.id, body.food);
      } else {
        for (const p of body.parts) {
          const key = `${body.id}:${p.index}`;
          const prevPeak = s.peaks.get(key) ?? 0;
          if (p.food > prevPeak) s.peaks.set(key, p.food);
        }
      }
    }

    // Clean up departed ids so maps stay bounded.
    for (const id of [...s.prevHead.keys()]) {
      if (!liveIds.has(id)) {
        s.prevHead.delete(id);
        s.prevFood.delete(id);
        s.eatingUntil.delete(id);
        s.walked.delete(id);
      }
    }
    for (const key of [...s.peaks.keys()]) {
      if (!liveIds.has(Number(key.split(":")[0]))) s.peaks.delete(key);
    }

    s.bodies = nextBodies;
    s.hasAny = nextBodies.length > 0;
    s.lastTick = tick;
    return came;
  }

  function eatingSet(s, tick) {
    const out = new Set();
    for (const [id, until] of s.eatingUntil) if (tick <= until) out.add(id);
    return out;
  }

  function show(s, tick, point) {
    let text = "";
    if (s?.hasAny) {
      text = tick < s.cameUntil ? CAME : caterpillarLine(s.bodies, { point, eating: eatingSet(s, tick) });
    }
    if (text !== shown) line.textContent = shown = text;
  }

  return {
    expect(world, setup) {
      setups.set(world, setup);
    },
    released(world, tick) {
      const s = ensure(world);
      const had = s.bodies.some((b) => b.alive);
      updateState(s, world, tick, true);
      if (!had) said.textContent = "A caterpillar is on the field.";
      show(s, tick, null);
    },
    out: (world) => Boolean(worlds.get(world)?.hasAny),
    tick(world, tick) {
      if (typeof world.readCaterpillars !== "function") return;
      const visits = Boolean(setups.get(world)?.visits);
      let s = worlds.get(world);
      if (!s?.hasAny && !visits) return;
      s = ensure(world);
      const came = updateState(s, world, tick, false);
      if (came && visits) {
        s.cameUntil = tick + CAME_TICKS;
        said.textContent = CAME;
      }
    },
    sync(world, tick, point = null) {
      if (typeof world.readCaterpillars !== "function") {
        if (shown) line.textContent = shown = "";
        return;
      }
      const visits = Boolean(setups.get(world)?.visits);
      let s = worlds.get(world);
      if (!s && visits) s = ensure(world);
      if (s) {
        if (s.lastTick !== tick) updateState(s, world, tick, false);
        show(s, tick, point);
      } else if (shown) {
        line.textContent = shown = "";
      }
    },
    focus(world, tick, point) {
      const s = worlds.get(world);
      if (s?.hasAny && s.bodies.length > 1) show(s, tick, point);
    },
    view(world) {
      const s = worlds.get(world);
      if (!s?.hasAny) return null;
      return {
        bodies: s.bodies,
        walked: s.walked,
        prev: s.prevPos,
        peakFood: (id, index) => s.peaks.get(`${id}:${index}`) ?? 0,
      };
    },
    refusal(world, x, y, things, thingCount) {
      const s = ensure(world);
      const count = readParts(s, world);
      const bodies = readBodies(s.buf, count);
      return caterpillarRefusal({ bodies, x, y, things, thingCount });
    },
  };
}

// ---- Drawing ------------------------------------------------------------------------------------

/** Slow peristaltic walking wave along a body. Zero when reduced motion is on or before movement. */
export function segmentWave(walked, index, reducedMotion) {
  if (reducedMotion || !(walked > 0)) return 0;
  return Math.sin(walked * 0.55 - index * 0.85);
}

// Deterministic pseudo-random float in [0, 1) for bite-mark placement on a dead part.
function hash01(id, index, salt) {
  let h = Math.imul((id + 1) * 73856093 ^ (index + 1) * 19349663 ^ salt * 83492791, 2654435761);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function interpolateParts(body, prev, blend, reducedMotion) {
  const b = reducedMotion || !prev ? 1 : Math.min(1, Math.max(0, blend));
  return body.parts.map((p) => {
    if (b < 1) {
      const old = prev.get(`${body.id}:${p.index}`);
      if (old && Math.hypot(p.x - old.x, p.y - old.y) < 16) {
        return { ...p, x: old.x + (p.x - old.x) * b, y: old.y + (p.y - old.y) * b };
      }
    }
    return p;
  });
}

function partAngles(parts, id) {
  const n = parts.length;
  return parts.map((p, i) => {
    const prev = i > 0 && Math.abs(parts[i - 1].index - p.index) <= 2 ? parts[i - 1] : null;
    const next = i < n - 1 && Math.abs(parts[i + 1].index - p.index) <= 2 ? parts[i + 1] : null;
    if (prev && next) return Math.atan2(prev.y - next.y, prev.x - next.x);
    if (prev) return Math.atan2(prev.y - p.y, prev.x - p.x);
    if (next) return Math.atan2(p.y - next.y, p.x - next.x);
    return (hash01(id, p.index, 1) - 0.5) * Math.PI * 2;
  });
}

function drawLivingBody(ctx, body, parts, walked, pal, { pixel, k, reducedMotion, shadows }) {
  const n = parts.length;
  if (!n) return;
  const angles = partAngles(parts, body.id);
  const pos = parts.map((p, i) => {
    const sway = reducedMotion || i === 0 || !(walked > 0)
      ? 0 : Math.sin(walked * 0.28 - i * 0.65) * p.radius * 0.07;
    const nx = -Math.sin(angles[i]);
    const ny = Math.cos(angles[i]);
    return { x: p.x + nx * sway, y: p.y + ny * sway, r: Math.max(2.2, p.radius) };
  });

  // 1. Soft unified ground shadow.
  if (shadows) {
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    for (let i = n - 1; i >= 0; i--) {
      const { x, y, r } = pos[i];
      const sr = r * (i === n - 1 ? 0.88 : 1.02);
      ctx.moveTo(x + 1.1 + sr, y + 1.6);
      ctx.arc(x + 1.1, y + 1.6, sr, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  // 2. Small curved legs under the body segments (thoracic legs near front, stubby prolegs further back).
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  for (let i = 1; i < n; i++) {
    const { x, y, r } = pos[i];
    const a = angles[i];
    const cos = Math.cos(a), sin = Math.sin(a);
    const swing = reducedMotion || !(walked > 0) ? 0 : Math.cos(walked * 0.55 - i * 0.85) * r * 0.32;
    const thoracic = i <= 3;
    const midOut = thoracic ? r * 1.12 : r * 1.02;
    const tipOut = thoracic ? r * 1.38 : r * 1.2;
    const midFwd = thoracic ? r * 0.2 : -r * 0.04;
    const tipFwd = thoracic ? r * 0.42 : -r * 0.12;
    for (const side of [-1, 1]) {
      const s = swing * side;
      const hx = x - sin * side * r * 0.55;
      const hy = y + cos * side * r * 0.55;
      const mx = x + cos * (midFwd + s * 0.5) - sin * side * midOut;
      const my = y + sin * (midFwd + s * 0.5) + cos * side * midOut;
      const fx = x + cos * (tipFwd + s) - sin * side * tipOut;
      const fy = y + sin * (tipFwd + s) + cos * side * tipOut;
      ctx.moveTo(hx, hy);
      ctx.lineTo(mx, my);
      ctx.lineTo(fx, fy);
    }
  }
  const legW = Math.max(pos[0].r * 0.18, pixel * 1.0);
  ctx.strokeStyle = pal.halo;
  ctx.lineWidth = legW + pixel * 0.7;
  ctx.stroke();
  ctx.strokeStyle = pal.leg;
  ctx.lineWidth = legW;
  ctx.stroke();

  // 3. Soft green overlapping segments from tail to neck.
  for (let i = n - 1; i >= 1; i--) {
    const { x, y, r } = pos[i];
    const taper = i === n - 1 ? 0.82 : i === n - 2 && n > 4 ? 0.92 : 1;
    const w = segmentWave(walked, i, reducedMotion);
    const rx = r * taper * (1.13 - 0.08 * w);
    const ry = r * taper * (0.98 + 0.09 * w);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angles[i]);

    const grad = ctx.createRadialGradient(-rx * 0.18, -ry * 0.25, ry * 0.08, 0, 0, Math.max(rx, ry) * 1.08);
    grad.addColorStop(0, pal.bodyLight);
    grad.addColorStop(0.65, pal.body);
    grad.addColorStop(1, pal.bodyDark);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = pal.outline;
    ctx.lineWidth = Math.max(r * 0.1, pixel * 0.8);
    ctx.stroke();

    // Soft dorsal stripe along the back so adjacent rings read as one plump caterpillar.
    ctx.beginPath();
    ctx.ellipse(0, -ry * 0.08, rx * 0.52, ry * 0.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.stripe;
    ctx.fill();

    // Tiny spiracle dots on flanks when zoomed in.
    if (r * k >= 7) {
      ctx.fillStyle = pal.outline;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(0, side * ry * 0.62, r * 0.075, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 4. Darker head with two short curved feelers and eyes.
  const head = pos[0];
  const r = head.r;
  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(angles[0]);

  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(r * 0.72, side * r * 0.34);
    ctx.quadraticCurveTo(r * 1.24, side * r * 0.56, r * 1.56, side * r * 0.92);
  }
  const feelerW = Math.max(r * 0.15, pixel * 0.95);
  ctx.lineCap = "round";
  ctx.strokeStyle = pal.halo;
  ctx.lineWidth = feelerW + pixel * 1.1;
  ctx.stroke();
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = feelerW;
  ctx.stroke();

  const hGrad = ctx.createRadialGradient(-r * 0.18, -r * 0.28, r * 0.08, 0, 0, r * 1.08);
  hGrad.addColorStop(0, pal.headHi);
  hGrad.addColorStop(0.65, pal.head);
  hGrad.addColorStop(1, pal.headDark);
  ctx.beginPath();
  ctx.ellipse(r * 0.06, 0, r * 0.96, r * 1.02, 0, 0, Math.PI * 2);
  ctx.fillStyle = hGrad;
  ctx.fill();
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = Math.max(r * 0.15, pixel * 0.9);
  ctx.stroke();

  // Eyes and small glint.
  for (const side of [-1, 1]) {
    const ex = r * 0.42, ey = side * r * 0.44;
    ctx.beginPath();
    ctx.arc(ex, ey, Math.max(r * 0.16, pixel * 0.8), 0, Math.PI * 2);
    ctx.fillStyle = pal.eye;
    ctx.fill();
    if (r * k >= 5) {
      ctx.beginPath();
      ctx.arc(ex + r * 0.04, ey - r * 0.05, r * 0.06, 0, Math.PI * 2);
      ctx.fillStyle = pal.glint;
      ctx.fill();
    }
  }
  ctx.restore();
}

// Trace a flat oval with scalloped bite notches as food is eaten away.
function traceBittenOval(ctx, rx, ry, ratio, id, index) {
  ctx.beginPath();
  if (ratio >= 0.92) {
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    return;
  }
  const bites = ratio < 0.45 ? 3 : ratio < 0.72 ? 2 : 1;
  const depth = (1 - ratio) * 0.56;
  const centers = [];
  for (let b = 0; b < bites; b++) {
    centers.push(hash01(id, index, b + 3) * Math.PI * 2);
  }
  const steps = 28;
  for (let s = 0; s <= steps; s++) {
    const a = (s / steps) * Math.PI * 2;
    let notch = 0;
    for (const c of centers) {
      let diff = Math.abs(a - c);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff < 0.58) notch = Math.max(notch, Math.cos((diff / 0.58) * Math.PI * 0.5) * depth);
    }
    const scale = 1 - notch;
    const x = Math.cos(a) * rx * scale;
    const y = Math.sin(a) * ry * scale;
    if (s === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawDeadBody(ctx, body, peakFood, pal, { pixel, k }) {
  const parts = body.parts;
  const n = parts.length;
  if (!n) return;
  const angles = partAngles(parts, body.id);
  let maxBodyFood = 0;
  for (const p of parts) if (p.food > maxBodyFood) maxBodyFood = p.food;

  // Limp motionless legs first, under remaining non-head segments.
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = n - 1; i >= 0; i--) {
    const p = parts[i];
    if (p.index === 0) continue;
    const peak = Math.max(p.food, peakFood(body.id, p.index), maxBodyFood, 1);
    const ratio = Math.min(1, Math.max(0.18, p.food / peak));
    if (ratio < 0.35) continue;
    const r = Math.max(2, p.radius) * (0.45 + 0.55 * Math.sqrt(ratio));
    const cos = Math.cos(angles[i]), sin = Math.sin(angles[i]);
    for (const side of [-1, 1]) {
      const tilt = (hash01(body.id, p.index, side + 10) - 0.5) * 0.4;
      const hx = p.x - sin * side * r * 0.6;
      const hy = p.y + cos * side * r * 0.6;
      const fx = p.x + cos * tilt * r - sin * side * r * 1.22;
      const fy = p.y + sin * tilt * r + cos * side * r * 1.22;
      ctx.moveTo(hx, hy);
      ctx.lineTo(fx, fy);
    }
  }
  ctx.strokeStyle = pal.deadLeg;
  ctx.lineWidth = Math.max(1.1, pixel * 0.9);
  ctx.stroke();

  // Flat grey-brown segments from tail toward head, shrinking and notched as food is eaten.
  for (let i = n - 1; i >= 0; i--) {
    const p = parts[i];
    const peak = Math.max(p.food, peakFood(body.id, p.index), maxBodyFood, 1);
    const ratio = Math.min(1, Math.max(0.18, p.food / peak));
    const r = Math.max(2, p.radius) * (0.45 + 0.55 * Math.sqrt(ratio));
    const isHead = p.index === 0;

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angles[i]);

    if (isHead) {
      // Limp drooping feelers on the dead head.
      ctx.beginPath();
      for (const side of [-1, 1]) {
        ctx.moveTo(r * 0.6, side * r * 0.3);
        ctx.quadraticCurveTo(r * 0.95, side * r * 0.78, r * 0.7, side * r * 1.15);
      }
      ctx.strokeStyle = pal.deadLeg;
      ctx.lineWidth = Math.max(r * 0.14, pixel * 0.85);
      ctx.stroke();
    }

    const rx = r * (isHead ? 0.92 : 1.04);
    const ry = r * (isHead ? 0.94 : 0.9);
    traceBittenOval(ctx, rx, ry, ratio, body.id, p.index);
    ctx.fillStyle = isHead ? pal.deadHead : pal.deadBody;
    ctx.fill();
    ctx.strokeStyle = pal.deadRim;
    ctx.lineWidth = Math.max(r * 0.14, pixel * 0.9);
    ctx.stroke();

    // Matte sunken hollow so the dead body reads flat and deflated, never pillowy or glossy.
    if (!isHead && ratio > 0.4) {
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 0.46, ry * 0.34, 0, 0, Math.PI * 2);
      ctx.fillStyle = pal.deadInner;
      ctx.fill();
    }

    // Dry cross creases when zoomed in.
    if (r * k >= 6 && !isHead) {
      ctx.beginPath();
      ctx.moveTo(-rx * 0.25, -ry * 0.52);
      ctx.lineTo(-rx * 0.12, ry * 0.52);
      ctx.moveTo(rx * 0.2, -ry * 0.48);
      ctx.lineTo(rx * 0.28, ry * 0.48);
      ctx.strokeStyle = pal.deadCrease;
      ctx.lineWidth = Math.max(r * 0.08, pixel * 0.65);
      ctx.stroke();
    }

    // Small shut eye lines on the dead head when zoomed in.
    if (isHead && r * k >= 6) {
      const e = r * 0.14;
      ctx.beginPath();
      for (const side of [-1, 1]) {
        const ex = r * 0.36, ey = side * r * 0.4;
        ctx.moveTo(ex - e, ey - e);
        ctx.lineTo(ex + e, ey + e);
        ctx.moveTo(ex + e, ey - e);
        ctx.lineTo(ex - e, ey + e);
      }
      ctx.strokeStyle = pal.deadRim;
      ctx.lineWidth = Math.max(r * 0.09, pixel * 0.7);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Clear overlay sheet over the field, created on the first caterpillar. Works on WebGL2 and Canvas 2D. */
export function createCaterpillarLayer(canvas) {
  let sheet = null;
  let drawn = false;

  return {
    update(frame) {
      const s = frame.caterpillars;
      if (!s || !s.bodies.length) {
        if (drawn) {
          const last = sheet.getContext("2d");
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
      const ctx = sheet.getContext("2d");
      const { view } = frame;
      const k = sheet.width / view.w;
      const pixel = sheet.width / (canvas.clientWidth || sheet.width) / k;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, sheet.width, sheet.height);
      ctx.setTransform(k, 0, 0, k, -view.x * k, -view.y * k);
      drawn = true;

      const pal = caterpillarPalette(frame.theme);
      const reducedMotion = Boolean(frame.reducedMotion);
      const shadows = frame.quality?.shadows !== false;
      const opts = { pixel, k, reducedMotion, shadows };

      // Draw dead bodies underneath living ones so a crawling caterpillar glides cleanly over a dead one.
      for (const body of s.bodies) {
        if (!body.alive) drawDeadBody(ctx, body, s.peakFood, pal, opts);
      }
      for (const body of s.bodies) {
        if (!body.alive) continue;
        const parts = interpolateParts(body, s.prev, frame.blend, reducedMotion);
        drawLivingBody(ctx, body, parts, s.walked.get(body.id) ?? 0, pal, opts);
      }
    },
  };
}
