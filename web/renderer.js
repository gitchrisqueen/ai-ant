// WebGL2 instanced renderer with automatic Canvas 2D fallback.
// Zero external assets: sprite ants (ants.js), ground and scent (ground.js), shapes for food, walls and nests.

import { WORLD_W, WORLD_H, FIELD_W, FIELD_H, ANT_STRIDE, THING_STRIDE, CREATURE_STRIDE, MAX_CREATURES } from "./engine.js";
import { createProgram, uniforms } from "./gl.js";
import { createAntPass } from "./ants.js";
import { antLength } from "./motion.js";
import { createGroundPass } from "./ground.js";
import { createFoodPass, heapRadius, MAX_GRAINS } from "./food.js";
import { createLabels } from "./labels.js";

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export const WALL_STRIDE = 3; // x, y, radius
export const ARC_STRIDE = 5; // x, y, radius, start, end
export const WALL_OUTLINE = 1.2; // world units (docs/graphics.md)
export const WALL_SHADOW = [1.8, 2.4]; // world units, down-right from top-left light
export const SPIDER_PACKED = 8; // x, y, heading, scale, phase, strike, dead, health (<0 means dying alpha)
const MAX_WALLS = 256, TAU = Math.PI * 2, EPS = 1e-6;
const MAX_SPIDER_INSTANCES = MAX_CREATURES * 2;

/** Drawn span of a spider in world units: always clearly larger than an ant at every zoom. */
export function spiderSpan(antLen) {
  return Math.max(32, antLen * 2.5);
}

/**
 * Reads spider creatures, ant moods (only once a spider has appeared), and spider kills
 * (only when a visible spider disappeared, avoiding an extra full-world scan every frame).
 */
export function readWorldSpiders(world, { prevCount = 0, prevKills = 0, everSeen = false, creaturesBuf, moodsBuf }) {
  if (!world || typeof world.readCreatures !== "function") {
    return { count: 0, spiderKills: 0, everSeen: false, hasMoods: false };
  }
  const count = world.readCreatures(creaturesBuf);
  const nextSeen = everSeen || count > 0;
  const spiderKills =
    count < prevCount && typeof world.readSpiderKills === "function" ? world.readSpiderKills() : prevKills;
  let hasMoods = false;
  if (nextSeen && typeof world.readMoods === "function") {
    const mn = world.readMoods(moodsBuf);
    for (let i = 0; i < mn; i++) {
      if (moodsBuf[i] > 0) {
        hasMoods = true;
        break;
      }
    }
  }
  return { count, spiderKills, everSeen: nextSeen, hasMoods };
}

/**
 * Tracks live and recently killed spiders from engine reads without per-frame allocations,
 * drives walking/striking/dying poses, formats on-screen status, and emits discrete
 * screen-reader announcements only on real state changes.
 */
export function createSpiderTracker() {
  const blankLive = () => ({ x: 0, y: 0, heading: 0, health: 0, state: 0, holders: 0, eaten: 0, walkPhase: 0.15, strikeTicks: 0, fought: false });
  const blankDying = () => ({ x: 0, y: 0, heading: 0, diedTick: 0 });
  let live = Array.from({ length: MAX_CREATURES }, blankLive);
  let next = Array.from({ length: MAX_CREATURES }, blankLive);
  const dying = Array.from({ length: MAX_CREATURES }, blankDying);
  const used = new Uint8Array(MAX_CREATURES);
  const gone = new Array(MAX_CREATURES);
  let liveLen = 0;
  let dyingLen = 0;
  let lastTick = -1;
  let lastEpoch = -1;
  let lastSpiderKills = 0;
  let lastOutcome = "";
  let pendingAnnouncement = "";

  function reset(tick, epoch, spiderKills) {
    liveLen = 0;
    dyingLen = 0;
    lastTick = tick;
    lastEpoch = epoch;
    lastSpiderKills = spiderKills;
    lastOutcome = "";
    pendingAnnouncement = "";
  }

  return {
    update({ creatures, count = 0, spiderKills = 0, tick = 0, epoch = 0, reducedMotion = false }) {
      const kills = Math.max(0, Math.round(spiderKills));
      if (epoch !== lastEpoch || tick < lastTick) reset(tick, epoch, kills);
      if (count === 0 && liveLen === 0 && dyingLen === 0) {
        lastTick = tick;
        lastSpiderKills = kills;
        return;
      }

      const dt = Math.max(0, tick - lastTick);
      const n = Math.min(count, MAX_CREATURES);
      used.fill(0, 0, liveLen);
      let nextLen = 0;
      let newReleases = 0;
      let fightStarted = false;

      for (let i = 0; i < n; i++) {
        const o = i * CREATURE_STRIDE;
        const x = creatures[o + 1];
        const y = creatures[o + 2];
        const heading = creatures[o + 3];
        const health = clamp(creatures[o + 4], 0, 1);
        const state = Math.round(creatures[o + 5]);
        const holders = Math.max(0, Math.round(creatures[o + 6]));
        const eaten = Math.max(0, Math.round(creatures[o + 7]));
        const fighting = state === 2 || holders > 0;

        let best = -1;
        let bestD2 = 42 * 42;
        for (let j = 0; j < liveLen; j++) {
          if (used[j]) continue;
          const dx = live[j].x - x;
          const dy = live[j].y - y;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = j;
          }
        }

        const dst = next[nextLen++];
        dst.x = x;
        dst.y = y;
        dst.heading = heading;
        dst.health = health;
        dst.state = state;
        dst.holders = holders;
        dst.eaten = eaten;
        if (best >= 0) {
          used[best] = 1;
          const prev = live[best];
          const moved = Math.hypot(x - prev.x, y - prev.y);
          dst.walkPhase = dt > 0 && !reducedMotion ? (prev.walkPhase + Math.min(moved / 14, 0.35)) % 1 : prev.walkPhase;
          dst.strikeTicks = eaten > prev.eaten ? 14 : dt > 0 ? Math.max(0, prev.strikeTicks - dt) : prev.strikeTicks;
          dst.fought = prev.fought || fighting;
          if (fighting && !prev.fought) fightStarted = true;
        } else {
          dst.walkPhase = 0.15;
          dst.strikeTicks = 0;
          dst.fought = fighting;
          newReleases++;
        }
      }

      let goneLen = 0;
      for (let j = 0; j < liveLen; j++) {
        if (!used[j]) gone[goneLen++] = live[j];
      }

      let killedNow = 0;
      let leftNow = 0;
      if (goneLen > 0) {
        // Insertion sort small array (at most 8) by health ascending, zero allocations
        for (let i = 1; i < goneLen; i++) {
          const item = gone[i];
          let j = i - 1;
          while (j >= 0 && gone[j].health > item.health) {
            gone[j + 1] = gone[j];
            j--;
          }
          gone[j + 1] = item;
        }
        const killedDelta = Math.max(0, kills - lastSpiderKills);
        for (let k = 0; k < goneLen; k++) {
          const s = gone[k];
          if (k < killedDelta) {
            killedNow++;
            if (dyingLen < MAX_CREATURES) {
              const slot = dying[dyingLen++];
              slot.x = s.x;
              slot.y = s.y;
              slot.heading = s.heading;
              slot.diedTick = tick;
            } else {
              // Overwrite oldest dying slot in place
              let oldest = 0;
              for (let m = 1; m < dyingLen; m++) {
                if (dying[m].diedTick < dying[oldest].diedTick) oldest = m;
              }
              const slot = dying[oldest];
              slot.x = s.x;
              slot.y = s.y;
              slot.heading = s.heading;
              slot.diedTick = tick;
            }
            lastOutcome = "killed";
          } else {
            leftNow++;
            lastOutcome = "left";
          }
        }
      }

      const fadeLimit = reducedMotion ? 90 : 180;
      let write = 0;
      for (let i = 0; i < dyingLen; i++) {
        if (tick - dying[i].diedTick <= fadeLimit) {
          if (write !== i) {
            const dst = dying[write];
            const src = dying[i];
            dst.x = src.x;
            dst.y = src.y;
            dst.heading = src.heading;
            dst.diedTick = src.diedTick;
          }
          write++;
        }
      }
      dyingLen = write;

      const swap = live;
      live = next;
      next = swap;
      liveLen = nextLen;

      // Announce only discrete real changes, never per-tick health/holder ticks
      if (killedNow > 0) pendingAnnouncement = "Spider killed by ants.";
      else if (leftNow > 0) pendingAnnouncement = "Spider left the field.";
      else if (newReleases > 0) pendingAnnouncement = liveLen === 1 ? "Spider released." : `Spider released. ${liveLen} spiders on the field.`;
      else if (fightStarted) pendingAnnouncement = "Ants are fighting the spider.";

      lastTick = tick;
      lastEpoch = epoch;
      lastSpiderKills = kills;
    },

    get liveCount() {
      return liveLen;
    },
    get dyingCount() {
      return dyingLen;
    },
    get outcome() {
      return lastOutcome;
    },
    takeAnnouncement() {
      const msg = pendingAnnouncement;
      pendingAnnouncement = "";
      return msg;
    },

    pack(span, tick, reducedMotion, out) {
      const scale = span / 32;
      let n = 0;
      for (let i = 0; i < dyingLen && n < MAX_SPIDER_INSTANCES; i++) {
        const d = dying[i];
        const age = Math.max(0, tick - d.diedTick);
        const curl = reducedMotion ? 1 : Math.min(1, age / 14);
        const alpha = reducedMotion ? 0.92 : clamp(1 - Math.max(0, age - 45) / 135, 0.08, 1);
        const w = n * SPIDER_PACKED;
        out[w] = d.x;
        out[w + 1] = d.y;
        out[w + 2] = d.heading;
        out[w + 3] = scale;
        out[w + 4] = 0;
        out[w + 5] = 0;
        out[w + 6] = curl;
        out[w + 7] = -alpha;
        n++;
      }
      for (let i = 0; i < liveLen && n < MAX_SPIDER_INSTANCES; i++) {
        const s = live[i];
        let strike = 0;
        if (s.strikeTicks > 0) strike = 1;
        else if (s.state === 2) {
          strike = reducedMotion ? 0.85 : 0.45 + 0.55 * Math.max(0, Math.sin(((tick % 60) / 60) * TAU));
        }
        const w = n * SPIDER_PACKED;
        out[w] = s.x;
        out[w + 1] = s.y;
        out[w + 2] = s.heading;
        out[w + 3] = scale;
        out[w + 4] = reducedMotion ? 0.15 : s.walkPhase;
        out[w + 5] = strike;
        out[w + 6] = 0;
        out[w + 7] = s.health;
        n++;
      }
      return n;
    },

    refusalMessage(count = liveLen) {
      if (count === 1) return "A spider is already on the field.";
      if (count > 1) return `No more spiders can be released: ${count} are already on the field.`;
      return "No spider was released there.";
    },

    statusText({ isStandin = false, refusedMessage = "" } = {}) {
      if (isStandin) return "Release spider is off: the JavaScript stand-in has no spider.";
      if (refusedMessage) return refusedMessage;
      if (liveLen === 1) {
        const s = live[0];
        const hp = Math.round(s.health * 100);
        const detail =
          s.state === 2 || s.holders > 0
            ? `held by ${s.holders} ${s.holders === 1 ? "ant" : "ants"}`
            : s.state === 1
              ? "hunting"
              : "wandering";
        const eatenPart = s.eaten > 0 ? `, ${s.eaten} ${s.eaten === 1 ? "ant" : "ants"} killed` : "";
        return `Spider: ${hp}% health, ${detail}${eatenPart}.`;
      }
      if (liveLen > 1) {
        let minHp = 100;
        let totalHolders = 0;
        for (let i = 0; i < liveLen; i++) {
          const hp = Math.round(live[i].health * 100);
          if (hp < minHp) minHp = hp;
          totalHolders += live[i].holders;
        }
        const fightPart = totalHolders > 0 ? `, ${totalHolders} ${totalHolders === 1 ? "ant" : "ants"} biting` : "";
        return `${liveLen} spiders on the field (lowest health ${minHp}%)${fightPart}.`;
      }
      if (lastOutcome === "killed") return "Spider killed by ants.";
      if (lastOutcome === "left") return "Spider left the field.";
      return "";
    },
  };
}

export function wallOutlineWidth(radius, pxPerUnit, dpr = 1) {
  if (!(radius > 0)) return 0;
  return Math.min(radius * 0.35, Math.max(WALL_OUTLINE, pxPerUnit > 0 ? (1.2 * dpr) / pxPerUnit : WALL_OUTLINE));
}

export function wallDetail(zoom) {
  return { crack: clamp((zoom - 1.4) / 1.4, 0, 1), grit: clamp((zoom - 3.5) / 3.5, 0, 1) };
}

export function packWalls(things, thingCount, out) {
  let n = 0;
  for (let o = 0; o < thingCount * THING_STRIDE; o += THING_STRIDE) {
    if (things[o] !== 2 || !(things[o + 3] > 0)) continue;
    out[n * 3] = things[o + 1]; out[n * 3 + 1] = things[o + 2]; out[n * 3 + 2] = things[o + 3];
    n++;
  }
  return n;
}

/** Exposed outer boundary arcs of the joined walls, packed as [x, y, radius, start, end]. */
export function wallArcs(walls, count) {
  const out = [];
  const cut = (gaps, s, e) => {
    for (let k = gaps.length - 1; k >= 0; k--) {
      const g0 = gaps[k][0], g1 = gaps[k][1];
      if (e <= g0 || s >= g1) continue;
      const left = s - g0 > 1e-4, right = g1 - e > 1e-4;
      if (left && right) gaps.splice(k, 1, [g0, s], [e, g1]);
      else if (left) gaps[k][1] = s;
      else if (right) gaps[k][0] = e;
      else gaps.splice(k, 1);
    }
  };
  for (let i = 0; i < count; i++) {
    const xi = walls[i * 3], yi = walls[i * 3 + 1], ri = walls[i * 3 + 2];
    const gaps = [[0, TAU]];
    for (let j = 0; j < count; j++) {
      if (i === j) continue;
      const dx = walls[j * 3] - xi, dy = walls[j * 3 + 1] - yi, rj = walls[j * 3 + 2];
      const d2 = dx * dx + dy * dy, sum = ri + rj - EPS;
      if (d2 >= sum * sum) continue;
      const d = Math.sqrt(d2);
      if (d + ri <= rj + EPS) {
        if (d > EPS || rj > ri + EPS || j < i) { gaps.length = 0; break; }
        continue;
      }
      if (d + rj <= ri + EPS) continue;
      const half = Math.acos(clamp((ri * ri + d2 - rj * rj) / (2 * ri * d), -1, 1));
      const base = (Math.atan2(dy, dx) + TAU) % TAU, a = base - half, b = base + half;
      if (a < 0) { cut(gaps, a + TAU, TAU); cut(gaps, 0, b); }
      else if (b > TAU) { cut(gaps, a, TAU); cut(gaps, 0, b - TAU); }
      else cut(gaps, a, b);
      if (!gaps.length) break;
    }
    if (!gaps.length) continue;
    if (gaps.length > 1 && gaps[0][0] < 1e-4 && gaps[gaps.length - 1][1] > TAU - 1e-4) {
      gaps[gaps.length - 1][1] = TAU + gaps[0][1]; gaps.shift();
    }
    for (const [s, e] of gaps) out.push(xi, yi, ri, s, e);
  }
  return Float32Array.from(out);
}

function createWallCache() {
  const walls = new Float32Array(MAX_WALLS * WALL_STRIDE), prev = new Float32Array(MAX_WALLS * WALL_STRIDE);
  let count = 0, cached = -1, version = -1, arcs = new Float32Array(0);
  return {
    walls,
    get count() { return count; },
    get arcs() { return arcs; },
    sync(things, thingCount, ver) {
      if (ver === version) return false;
      version = ver;
      count = packWalls(things, thingCount, walls);
      let same = count === cached;
      for (let i = 0; same && i < count * WALL_STRIDE; i++) same = walls[i] === prev[i];
      if (same) return false;
      cached = count;
      prev.set(walls.subarray(0, count * WALL_STRIDE));
      arcs = wallArcs(walls, count);
      return true;
    },
  };
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

// Theme palettes (calm nature documentary: warm mineral paper in light, deep forest loam in dark)
const PALETTES = {
  light: {
    bg: [0.953, 0.937, 0.902], // #f3efe6
    grid: [0.89, 0.865, 0.815],
    foodScent0: hex("#E8853F"),
    homeScent0: hex("#E8853F"),
    foodScent1: hex("#4E9BD1"),
    homeScent1: hex("#4E9BD1"),
    col0: hex("#7A2508"),
    col0Accent: hex("#B8501F"),
    col1: hex("#0A3A5E"),
    col1Accent: hex("#1F6A9E"),
    food: hex("#C9B24A"),
    foodEdge: hex("#6B5E12"),
    foodHi: hex("#E0CB6A"),
    wall: hex("#6E6A66"),
    wallOutline: hex("#3E3B38"),
    wallShadow: 0.16,
    spiderBody: hex("#3B2F2A"),
    spiderMark: hex("#D8CEBC"),
    spiderRingTrack: hex("#B4AB98"),
    nestFill: [0.86, 0.82, 0.74],
    nestCore: [0.32, 0.26, 0.21],
    morsel: hex("#C9B24A"),
    reticle: [0.15, 0.13, 0.11],
  },
  dark: {
    bg: [0.086, 0.098, 0.086], // #161916
    grid: [0.135, 0.15, 0.135],
    foodScent0: hex("#B4501A"),
    homeScent0: hex("#B4501A"),
    foodScent1: hex("#1F6A9E"),
    homeScent1: hex("#1F6A9E"),
    col0: hex("#FFB27A"),
    col0Accent: hex("#FFD0AE"),
    col1: hex("#8FD3FF"),
    col1Accent: hex("#C2E7FF"),
    food: hex("#D8C65A"),
    foodEdge: hex("#4A4210"),
    foodHi: hex("#EBDD86"),
    wall: hex("#85827C"),
    wallOutline: hex("#54524D"),
    wallShadow: 0.34,
    spiderBody: hex("#C9BFAE"),
    spiderMark: hex("#3B2F2A"),
    spiderRingTrack: hex("#4A524A"),
    nestFill: [0.17, 0.18, 0.16],
    nestCore: [0.06, 0.07, 0.06],
    morsel: hex("#D8C65A"),
    reticle: [0.95, 0.92, 0.84],
  },
};

// Colours from docs/graphics.md for the sprite ants and the scent. `rim` is the ground-coloured edge
// around an ant, `mark` how solid the home marks are at the whole field.
const SPRITE_COLORS = {
  light: {
    antA: hex("#7A2508"), antB: hex("#0A3A5E"), oval: hex("#CFE6F5"), ground: hex("#EFE7D8"),
    foodFill: hex("#C9B24A"), foodEdge: hex("#6B5E12"), reticle: [0.15, 0.13, 0.11], rim: 0.75, gain: 1, farRim: 0.4,
    fillA: hex("#E8853F"), fillB: hex("#4E9BD1"), mark: 0.45,
  },
  dark: {
    antA: hex("#FFB27A"), antB: hex("#8FD3FF"), oval: hex("#0A3A5E"), ground: hex("#151815"),
    foodFill: hex("#D8C65A"), foodEdge: hex("#4A4210"), reticle: [0.95, 0.92, 0.84], rim: 0.95, gain: 0.84, farRim: 1,
    fillA: hex("#B4501A"), fillB: hex("#1F6A9E"), mark: 0.55,
  },
};

const SOFTWARE = /swiftshader|llvmpipe|software|mesa offscreen|basic render/i;

// True where a real GPU would draw. Asked on a spare canvas, so the page's canvas stays free for 2D.
function hasGpu() {
  const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
  if (!gl) return false;
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  const name = gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || "";
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return !SOFTWARE.test(name);
}

function rgbCss(c, a = 1) {
  return `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;
}

// Walls: soft shadows, full-radius world-space fills, then inset outlines along exposed outer arcs.
const WALL_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec3 a_wall; // x, y, radius
layout(location = 2) in vec2 a_arc;  // start, end (pass 2)
uniform vec4 u_view;
uniform float u_pass, u_outlineMin, u_aa; // 0 shadow, 1 fill, 2 outline
out vec2 v_local, v_world;
flat out vec4 v_geo; // dir.xy, arc.xy
flat out vec3 v_dim; // radius, rc, halfT
void main() {
  vec2 center = a_wall.xy + (u_pass < 0.5 ? vec2(${WALL_SHADOW[0]}, ${WALL_SHADOW[1]}) : vec2(0.0));
  float r = a_wall.z;
  float outline = min(r * 0.35, u_outlineMin);
  float cullPad = r + (u_pass < 0.5 ? 2.5 : u_pass < 1.5 ? u_aa + 1.0 : outline + u_aa + 1.0);
  if (center.x + cullPad < u_view.x || center.x - cullPad > u_view.x + u_view.z ||
      center.y + cullPad < u_view.y || center.y - cullPad > u_view.y + u_view.w) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;
  }
  vec2 local;
  if (u_pass < 1.5) {
    local = a_corner * cullPad;
    v_geo = vec4(1.0, 0.0, -1.0, 0.0);
    v_dim = vec3(r, r, 0.0);
  } else {
    float mid = 0.5 * (a_arc.x + a_arc.y), halfSpan = min(0.5 * (a_arc.y - a_arc.x), 3.1415926);
    vec2 dir = vec2(cos(mid), sin(mid));
    vec2 arc = halfSpan >= 3.14159 ? vec2(-1.0, 0.0) : vec2(cos(halfSpan), sin(halfSpan));
    float halfT = outline * 0.5, pad = outline + u_aa + 1.0;
    float yMax = (halfSpan >= 1.5707963 ? 1.0 : arc.y) * r + pad;
    vec2 box = vec2(mix(r * arc.x - pad, r + pad, a_corner.x * 0.5 + 0.5), a_corner.y * yMax);
    local = vec2(box.x * dir.x - box.y * dir.y, box.x * dir.y + box.y * dir.x);
    v_geo = vec4(dir, arc);
    v_dim = vec3(r, r - halfT, halfT);
  }
  vec2 wp = center + local;
  v_local = local; v_world = wp;
  gl_Position = vec4((wp.x - u_view.x) / u_view.z * 2.0 - 1.0, 1.0 - (wp.y - u_view.y) / u_view.w * 2.0, 0.0, 1.0);
}`;

const WALL_FS = `#version 300 es
precision highp float;
in vec2 v_local, v_world;
flat in vec4 v_geo;
flat in vec3 v_dim;
uniform float u_pass, u_aa, u_px, u_shadowAlpha, u_crack, u_grit;
uniform vec3 u_wall, u_wallOutline;
out vec4 outColor;

vec2 hash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash2(i).x, hash2(i + vec2(1.0, 0.0)).x, f.x),
    mix(hash2(i + vec2(0.0, 1.0)).x, hash2(i + vec2(1.0, 1.0)).x, f.x),
    f.y
  );
}
void main() {
  if (u_pass < 0.5) {
    float a = 1.0 - smoothstep(v_dim.x - 2.2, v_dim.x + 1.6, length(v_local));
    if (a < 0.004) discard;
    outColor = vec4(0.0, 0.0, 0.0, u_shadowAlpha * a); return;
  }
  if (u_pass > 1.5) {
    vec2 q = vec2(dot(v_local, v_geo.xy), abs(dot(v_local, vec2(-v_geo.y, v_geo.x))));
    float dArc = q.y * v_geo.z > q.x * v_geo.w ? length(q - v_geo.zw * v_dim.y) : abs(length(q) - v_dim.y);
    float a = 1.0 - smoothstep(v_dim.z - u_aa, v_dim.z + u_aa, dArc);
    if (a < 0.004) discard;
    outColor = vec4(u_wallOutline, a); return;
  }
  float a = 1.0 - smoothstep(v_dim.x - u_aa, v_dim.x + u_aa, length(v_local));
  if (a < 0.004) discard;
  vec3 col = u_wall;
  if (u_crack > 0.01) {
    col *= 1.0 + (vnoise(v_world / 24.0) - 0.5) * 0.08 * u_crack;
    vec2 warp = vec2(vnoise(v_world / 12.0 + 3.1), vnoise(v_world / 12.0 + 17.7)) - 0.5;
    vec2 p = v_world / 20.0 + warp * 0.45, cell = floor(p), f = p - cell;
    float d1 = 8.0, d2 = 8.0, id1 = 0.0;
    vec2 r1 = vec2(0.0), r2 = vec2(0.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j)), h = hash2(cell + g), r = g + 0.15 + 0.7 * h - f;
      float dd = dot(r, r);
      if (dd < d1) { d2 = d1; r2 = r1; d1 = dd; r1 = r; id1 = h.x; }
      else if (dd < d2) { d2 = dd; r2 = r; }
    }
    col *= 1.0 + (id1 - 0.5) * 0.06 * u_crack;
    vec2 diff = r2 - r1;
    float len = length(diff);
    vec2 dir = len > 1e-5 ? diff / len : vec2(1.0, 0.0);
    float edge = dot(0.5 * (r1 + r2), dir) * 20.0;
    float mask = smoothstep(0.28, 0.62, vnoise(v_world / 26.0 + 9.4)) * u_crack;
    float width = max(0.32, 0.65 / u_px), feather = max(0.22, 0.85 / u_px);
    float crack = (1.0 - smoothstep(width, width + feather, edge)) * mask;
    float lit = smoothstep(0.0, 0.8, dot(dir, vec2(-0.6, -0.75)));
    float lip = (1.0 - smoothstep(width + feather, width + feather + max(0.5, 1.2 / u_px), edge)) * (1.0 - crack) * lit * mask;
    col = mix(col, u_wallOutline * 0.85, crack * 0.72) + vec3(0.06) * lip;
  }
  if (u_grit > 0.01) {
    float g1 = vnoise(v_world * 0.45) - 0.5, g2 = vnoise(v_world * 1.35 + 41.2);
    col *= 1.0 + (g1 * 0.08 + smoothstep(0.75, 0.93, g2) * 0.08 - smoothstep(0.77, 0.94, 1.0 - g2) * 0.07) * u_grit;
  }
  outColor = vec4(col, a);
}`;

const WALL_UNIFORMS = [
  "u_view", "u_pass", "u_outlineMin", "u_aa", "u_px",
  "u_wall", "u_wallOutline", "u_shadowAlpha", "u_crack", "u_grit",
];

const THING_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_thing0; // kind, x, y, size
layout(location = 2) in float a_colony;

uniform vec4 u_view;
out vec2 v_local;
out float v_radius;
out float v_colony;

void main() {
  float kind = a_thing0.x;
  float radius = a_thing0.w;
  float pad = radius + 2.0;
  vec2 worldPos = a_thing0.yz + a_corner * pad;
  vec2 clip = vec2(
    (worldPos.x - u_view.x) / u_view.z * 2.0 - 1.0,
    1.0 - (worldPos.y - u_view.y) / u_view.w * 2.0
  );
  v_local = a_corner * pad;
  v_radius = radius;
  v_colony = a_colony;
  // Food is drawn in food.js, walls in wallProg; only nests stay here
  gl_Position = kind < 2.5 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(clip, 0.0, 1.0);
}`;

const THING_FS = `#version 300 es
precision highp float;
in vec2 v_local;
in float v_radius;
in float v_colony;

uniform vec3 u_nestFill;
uniform vec3 u_nestCore;
uniform vec3 u_col0;
uniform vec3 u_col1;
uniform float u_pulse;
uniform float u_px; // world units per unit of the unzoomed view
out vec4 outColor;

void main() {
  float d = length(v_local);
  float aa = 1.2 * u_px;

  // Nest: concentric earthen mound with colony-coded ring
  vec3 rimCol = v_colony < 0.5 ? u_col0 : u_col1;
  float outerAlpha = 1.0 - smoothstep(v_radius - aa, v_radius + aa, d);
  if (outerAlpha < 0.01) discard;
  vec3 col = u_nestFill;
  // Rim ring
  float ring = smoothstep(v_radius * 0.68, v_radius * 0.80, d) * (1.0 - smoothstep(v_radius * 0.90, v_radius, d));
  // Colony B's ring is broken, so the nests differ without colour
  if (v_colony > 0.5) ring *= step(fract(atan(v_local.y, v_local.x) * 8.0 / 6.2831853), 0.68);
  col = mix(col, rimCol, ring * (0.72 + 0.12 * u_pulse));
  // Inner dark chamber entrance
  float core = 1.0 - smoothstep(v_radius * 0.24, v_radius * 0.42, d);
  col = mix(col, u_nestCore, core * 0.85);
  outColor = vec4(col, outerAlpha * 0.96);
}`;

const OVERLAY_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
uniform vec4 u_view;
uniform vec2 u_center;
uniform float u_radius;
out vec2 v_local;
void main() {
  float pad = u_radius + 3.0;
  vec2 wp = u_center + a_corner * pad;
  vec2 clip = vec2(
    (wp.x - u_view.x) / u_view.z * 2.0 - 1.0,
    1.0 - (wp.y - u_view.y) / u_view.w * 2.0
  );
  v_local = a_corner * pad;
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

const OVERLAY_FS = `#version 300 es
precision highp float;
in vec2 v_local;
uniform float u_radius;
uniform vec3 u_color;
uniform float u_dashed;
uniform float u_px;
out vec4 outColor;
void main() {
  float d = length(v_local);
  float ring = 1.0 - smoothstep(0.8 * u_px, 2.0 * u_px, abs(d - u_radius));
  if (ring < 0.02) discard;
  if (u_dashed > 0.5) {
    float ang = atan(v_local.y, v_local.x);
    float dash = step(0.0, sin(ang * 10.0));
    ring *= 0.35 + 0.65 * dash;
  }
  outColor = vec4(u_color, ring * 0.82);
}`;

// Procedural lit spider: eight jointed legs, two body parts with pale back bars, fangs,
// walking/striking/curled-dying poses, and an 8-segment health ring (docs/graphics.md).
const SPIDER_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_pos;  // x, y, heading, scale (world units per spider unit)
layout(location = 2) in vec4 a_anim; // phase, strike, dead, health (<0 means dying alpha)
uniform vec4 u_view;
uniform vec2 u_offset; // spider units, for the shadow pass
out vec2 v_local;
flat out vec2 v_dir;
flat out vec4 v_anim;
flat out float v_scale;
void main() {
  vec2 local = a_corner * 25.0;
  vec2 dir = vec2(cos(a_pos.z), sin(a_pos.z));
  vec2 wp = a_pos.xy + (vec2(local.x * dir.x - local.y * dir.y, local.x * dir.y + local.y * dir.x) + u_offset) * a_pos.w;
  v_local = local;
  v_dir = dir;
  v_anim = a_anim;
  v_scale = a_pos.w;
  gl_Position = vec4(
    (wp.x - u_view.x) / u_view.z * 2.0 - 1.0,
    1.0 - (wp.y - u_view.y) / u_view.w * 2.0,
    0.0, 1.0
  );
}`;

const SPIDER_FS = `#version 300 es
precision highp float;
in vec2 v_local;
flat in vec2 v_dir;
flat in vec4 v_anim;
flat in float v_scale;
uniform vec3 u_body;
uniform vec3 u_mark;
uniform vec3 u_ground;
uniform vec3 u_ringTrack;
uniform float u_px;
uniform float u_shine;
uniform float u_shadow;
uniform float u_gain;
out vec4 outColor;

float sdCapsule(vec2 p, vec2 a, vec2 b, float ra, float rb, out vec2 n2) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  vec2 diff = pa - ba * h;
  float len = length(diff);
  float r = mix(ra, rb, h);
  n2 = len > 1e-4 ? (diff / max(r, 1e-4)) : vec2(0.0);
  return len - r;
}

float sdEllipse(vec2 p, vec2 c, vec2 r, out vec2 n2) {
  vec2 q = (p - c) / r;
  float k0 = length(q);
  float k1 = length(q / r);
  n2 = q;
  return k1 < 1e-5 ? -min(r.x, r.y) : (k0 * (k0 - 1.0)) / k1;
}

void main() {
  float phase = v_anim.x;
  float strike = v_anim.y;
  float dead = v_anim.z;
  float health = v_anim.w;
  float alpha = health < 0.0 ? -health : 1.0;

  float pxPerSpider = max(u_px * v_scale, 0.05);
  float aa = clamp(0.9 / pxPerSpider, 0.12, 0.75);
  // Thicken legs slightly at far zoom so all eight stay distinct on small screens
  float legBoost = clamp(1.35 / pxPerSpider, 1.0, 1.42);

  float s = v_local.y >= 0.0 ? 1.0 : -1.0;
  vec2 p = vec2(v_local.x, abs(v_local.y));

  // Eight jointed legs (4 on this side via symmetry)
  const vec2 REST_FEET[4] = vec2[4](
    vec2(13.5, 8.8), vec2(5.2, 15.2), vec2(-5.0, 14.8), vec2(-14.2, 10.2)
  );
  const vec2 DEAD_FEET[4] = vec2[4](
    vec2(4.0, 3.6), vec2(1.8, 4.4), vec2(-0.4, 4.4), vec2(-2.6, 3.8)
  );
  const vec2 DEAD_KNEES[4] = vec2[4](
    vec2(4.8, 6.4), vec2(2.2, 7.6), vec2(-0.8, 7.5), vec2(-3.8, 6.4)
  );

  float dLeg = 99.0;
  vec2 legN = vec2(0.0);
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    vec2 hip = vec2(3.2 - fi * 1.25, 1.9);
    float cyc = fract(phase + mod(fi + (s > 0.0 ? 1.0 : 0.0), 2.0) * 0.5);
    float swing = (cyc < 0.5 ? -1.0 + 4.0 * cyc : 1.0 - 4.0 * (cyc - 0.5)) * 2.2 * (1.0 - dead) * (1.0 - strike * 0.6);
    vec2 foot = REST_FEET[i] + vec2(swing, 0.0);
    vec2 knee = mix(hip, foot, 0.46) + vec2(i == 0 ? 1.2 : i == 3 ? -1.2 : 0.0, 2.2);
    if (i == 0 && strike > 0.01) {
      foot = mix(foot, vec2(15.6, 3.4), strike);
      knee = mix(knee, vec2(9.6, 6.4), strike);
    }
    if (dead > 0.01) {
      foot = mix(foot, DEAD_FEET[i], dead);
      knee = mix(knee, DEAD_KNEES[i], dead);
    }
    vec2 nA, nB, nK;
    float dA = sdCapsule(p, hip, knee, 0.92 * legBoost, 0.70 * legBoost, nA);
    float dB = sdCapsule(p, knee, foot, 0.64 * legBoost, 0.28 * legBoost, nB);
    float dK = length(p - knee) - 0.84 * legBoost;
    nK = (p - knee) / max(0.84 * legBoost, 1e-4);
    if (dA < dLeg) { dLeg = dA; legN = nA; }
    if (dB < dLeg) { dLeg = dB; legN = nB; }
    if (dK < dLeg) { dLeg = dK; legN = nK; }
  }

  // Chelicerae / fangs
  vec2 fangTip = mix(mix(vec2(6.8, 0.8), vec2(8.8, 2.3), strike), vec2(5.4, 0.5), dead);
  vec2 fangN;
  float dFang = sdCapsule(p, vec2(4.4, 1.0), fangTip, 0.74 * legBoost, 0.30 * legBoost, fangN);

  // Two distinct body parts: rear abdomen and front cephalothorax
  vec2 abdR = mix(vec2(5.8, 4.7), vec2(5.0, 4.0), dead);
  vec2 abdN, cephN;
  float dAbd = sdEllipse(p, vec2(-5.4, 0.0), abdR, abdN);
  float dCeph = sdEllipse(p, vec2(2.3, 0.0), vec2(3.5, 2.9), cephN);
  float dBody = min(dAbd, dCeph);
  vec2 bodyN = dAbd < dCeph ? abdN : cephN;
  if (dFang < dBody) { dBody = dFang; bodyN = fangN; }

  float dAll = min(dBody, dLeg);
  bool onBody = dBody <= dLeg;
  vec2 bestN = onBody ? bodyN : legN;

  if (u_shadow > 0.5) {
    float sa = (1.0 - smoothstep(-aa, aa + 1.2, dAll)) * 0.22 * alpha;
    if (sa < 0.004) discard;
    outColor = vec4(0.0, 0.0, 0.0, sa);
    return;
  }

  // Body & legs shading (same top-left light as ants.js)
  float cov = 1.0 - smoothstep(-aa, aa, dAll);
  float rim = (1.0 - smoothstep(aa, aa + 1.35, dAll)) * (1.0 - cov) * 0.72;

  vec2 nl = clamp(bestN, vec2(-0.98), vec2(0.98));
  float nlen2 = dot(nl, nl);
  if (nlen2 > 0.96) nl *= inversesqrt(nlen2) * 0.98;
  nl.y *= s;
  vec2 nw = vec2(nl.x * v_dir.x - nl.y * v_dir.y, nl.x * v_dir.y + nl.y * v_dir.x);
  vec3 N = vec3(nw, sqrt(max(0.0, 1.0 - dot(nw, nw))));
  float diffuse = max(dot(N, vec3(-0.5, -0.62, 0.6)), 0.0);
  float light = (onBody ? 0.72 + 0.48 * diffuse : 0.64 + 0.42 * diffuse) * u_gain;

  vec3 col = u_body;
  // Two pale longitudinal bars on the abdomen back
  if (onBody && dAbd < dCeph) {
    vec2 barN;
    float dBar = sdCapsule(p, vec2(-2.9, 1.55), vec2(-7.5, 2.15), 0.56, 0.40, barN);
    float barMask = 1.0 - smoothstep(-aa, aa, dBar);
    col = mix(col, u_mark, barMask * 0.9);
  }
  // Eyes on close zoom
  if (onBody && dCeph <= dAbd && pxPerSpider > 2.2) {
    float dEye = min(length(p - vec2(4.3, 0.85)) - 0.34, length(p - vec2(3.9, 1.45)) - 0.26);
    float eyeMask = 1.0 - smoothstep(-aa, aa, dEye);
    col = mix(col, u_mark, eyeMask * 0.75);
  }
  col *= light;
  if (u_shine > 0.5 && onBody) {
    col += 0.32 * u_gain * u_gain * pow(max(dot(N, vec3(-0.28, -0.35, 0.89)), 0.0), 22.0);
  }

  vec4 bodyOut = vec4(col * cov + u_ground * rim, cov + rim) * alpha;

  // 8-segment health ring around living spiders (set outside the leg reach so legs stay clear)
  vec4 ringOut = vec4(0.0);
  if (health >= 0.0) {
    float rRing = 21.5;
    float halfW = clamp(1.05 / pxPerSpider, 0.58, 1.15);
    float dRing = abs(length(v_local) - rRing) - halfW;
    float ringCov = 1.0 - smoothstep(-aa, aa, dRing);
    if (ringCov > 0.004) {
      float ang = fract((atan(v_local.y, v_local.x) + 1.5707963) / 6.2831853);
      float seg = floor(ang * 8.0);
      float inSeg = fract(ang * 8.0);
      float segMask = smoothstep(0.06, 0.12, inSeg) * (1.0 - smoothstep(0.88, 0.94, inSeg));
      float lit = step(seg, ceil(health * 8.0) - 0.5);
      vec3 rCol = mix(u_ringTrack, u_body, lit);
      float rA = ringCov * segMask * mix(0.32, 0.78, lit);
      ringOut = vec4(rCol * rA, rA);
    }
  }

  // Composite body over ring (premultiplied)
  vec4 outPremul = bodyOut + ringOut * (1.0 - bodyOut.a);
  if (outPremul.a < 0.004) discard;
  outColor = outPremul;
}`;

const SPIDER_UNIFORMS = [
  "u_view", "u_offset", "u_body", "u_mark", "u_ground", "u_ringTrack",
  "u_px", "u_shine", "u_shadow", "u_gain",
];

function createWebGL2Renderer(canvas, maxAnts) {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false, // shapes smooth their own edges
    powerPreference: "high-performance",
    preserveDrawingBuffer: false,
  });
  if (!gl) return null;

  // Detect GPU vs software renderer for transparent reporting
  let rendererInfo = gl.getParameter(gl.RENDERER) || "WebGL2";
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  if (dbg) {
    rendererInfo = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || rendererInfo;
  }
  const isSoftware = SOFTWARE.test(rendererInfo);

  // Programs
  const wallProg = createProgram(gl, WALL_VS, WALL_FS);
  const thingProg = createProgram(gl, THING_VS, THING_FS);
  const spiderProg = createProgram(gl, SPIDER_VS, SPIDER_FS);
  const overlayProg = createProgram(gl, OVERLAY_VS, OVERLAY_FS);

  // Shared unit quad corners
  const quadCorners = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);
  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, quadCorners, gl.STATIC_DRAW);

  const instVao = (buf, stride, attrs) => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    for (const [loc, size, offset] of attrs) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, offset * 4);
      gl.vertexAttribDivisor(loc, 1);
    }
    return vao;
  };

  const wallCache = createWallCache();
  const wallInstBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, wallInstBuf);
  gl.bufferData(gl.ARRAY_BUFFER, wallCache.walls.byteLength, gl.DYNAMIC_DRAW);
  const wallVao = instVao(wallInstBuf, WALL_STRIDE, [[1, 3, 0]]);
  const arcInstBuf = gl.createBuffer();
  const arcVao = instVao(arcInstBuf, ARC_STRIDE, [[1, 3, 0], [2, 2, 3]]);

  // Nests VAO (packed nests only, uploaded only when nests change)
  const nestBuf = new Float32Array(MAX_WALLS * THING_STRIDE);
  const nestPrev = new Float32Array(MAX_WALLS * THING_STRIDE);
  let nestCount = 0, nestUploaded = -1;
  const thingInstBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, thingInstBuf);
  gl.bufferData(gl.ARRAY_BUFFER, nestBuf.byteLength, gl.DYNAMIC_DRAW);
  const thingVao = instVao(thingInstBuf, THING_STRIDE, [[1, 4, 0], [2, 1, 4]]);

  // Overlay ring VAO
  const overlayVao = gl.createVertexArray();
  gl.bindVertexArray(overlayVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // Spider instanced VAO
  const spiderData = new Float32Array(MAX_SPIDER_INSTANCES * SPIDER_PACKED);
  const spiderInstBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, spiderInstBuf);
  gl.bufferData(gl.ARRAY_BUFFER, spiderData.byteLength, gl.DYNAMIC_DRAW);
  const spiderVao = instVao(spiderInstBuf, SPIDER_PACKED, [[1, 4, 0], [2, 4, 4]]);
  const fallbackSpiderTracker = createSpiderTracker();

  gl.bindVertexArray(null);

  const antPass = createAntPass(gl, maxAnts);
  const ground = createGroundPass(gl);
  const food = createFoodPass(gl, antPass.seedSheet);
  let dpr = 1;

  // Cache uniform locations
  const uWall = uniforms(gl, wallProg, WALL_UNIFORMS);
  const uSpider = uniforms(gl, spiderProg, SPIDER_UNIFORMS);
  const uThing = {
    view: gl.getUniformLocation(thingProg, "u_view"),
    px: gl.getUniformLocation(thingProg, "u_px"),
    nestFill: gl.getUniformLocation(thingProg, "u_nestFill"),
    nestCore: gl.getUniformLocation(thingProg, "u_nestCore"),
    col0: gl.getUniformLocation(thingProg, "u_col0"),
    col1: gl.getUniformLocation(thingProg, "u_col1"),
    pulse: gl.getUniformLocation(thingProg, "u_pulse"),
  };

  const uOverlay = {
    view: gl.getUniformLocation(overlayProg, "u_view"),
    px: gl.getUniformLocation(overlayProg, "u_px"),
    center: gl.getUniformLocation(overlayProg, "u_center"),
    radius: gl.getUniformLocation(overlayProg, "u_radius"),
    color: gl.getUniformLocation(overlayProg, "u_color"),
    dashed: gl.getUniformLocation(overlayProg, "u_dashed"),
  };

  let uploadedVersion = -1;

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.viewport(0, 0, canvas.width, canvas.height);

  return {
    backend: "webgl2",
    rendererInfo,
    isSoftware,
    ready: antPass.ready,

    resize(cssW, cssH, density) {
      dpr = density;
      const pw = Math.max(1, Math.round(cssW * dpr));
      const ph = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    },

    render(frame) {
      const {
        theme,
        things,
        thingCount,
        ants,
        antCount,
        selectedAnt,
        brush,
        reducedMotion,
        timeSec,
      } = frame;

      const pal = theme === "dark" ? PALETTES.dark : PALETTES.light;
      // Upload only what changed since the last draw. A new context starts with nothing uploaded.
      const changed = frame.version !== uploadedVersion;
      uploadedVersion = frame.version;

      const view = frame.view; // from camera.js
      const px = view.w / WORLD_W;

      // 1. Ground and scent, over the whole field
      const colors = SPRITE_COLORS[theme === "dark" ? "dark" : "light"];
      const pxPerUnit = canvas.width / view.w;
      const zoom = WORLD_W / view.w;
      gl.disable(gl.BLEND);
      ground.draw(frame, colors, pxPerUnit, zoom, dpr);

      gl.enable(gl.BLEND);

      // 2. Upload walls and nests only when they differ
      if (wallCache.sync(things, thingCount, frame.version) && wallCache.count > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, wallInstBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, wallCache.walls, 0, wallCache.count * WALL_STRIDE);
        gl.bindBuffer(gl.ARRAY_BUFFER, arcInstBuf);
        gl.bufferData(gl.ARRAY_BUFFER, wallCache.arcs, gl.DYNAMIC_DRAW);
      }
      if (changed) {
        let n = 0;
        for (let o = 0; o < thingCount * THING_STRIDE; o += THING_STRIDE) {
          if (things[o] !== 3) continue;
          nestBuf.set(things.subarray(o, o + THING_STRIDE), n * THING_STRIDE);
          n++;
        }
        nestCount = n;
        let diff = nestCount !== nestUploaded;
        for (let i = 0; !diff && i < nestCount * THING_STRIDE; i++) diff = nestBuf[i] !== nestPrev[i];
        if (diff) {
          nestUploaded = nestCount;
          nestPrev.set(nestBuf.subarray(0, nestCount * THING_STRIDE));
          if (nestCount > 0) {
            gl.bindBuffer(gl.ARRAY_BUFFER, thingInstBuf);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, nestBuf, 0, nestCount * THING_STRIDE);
          }
        }
      }

      if (wallCache.count > 0) {
        const safePx = Math.max(pxPerUnit, 1e-4);
        const { crack, grit } = wallDetail(zoom);
        const arcCount = wallCache.arcs.length / ARC_STRIDE;
        gl.useProgram(wallProg);
        gl.uniform4f(uWall.u_view, view.x, view.y, view.w, view.h);
        gl.uniform1f(uWall.u_outlineMin, Math.max(WALL_OUTLINE, (1.2 * dpr) / safePx));
        gl.uniform1f(uWall.u_aa, 0.6 / safePx);
        gl.uniform1f(uWall.u_px, safePx);
        gl.uniform3fv(uWall.u_wall, pal.wall);
        gl.uniform3fv(uWall.u_wallOutline, pal.wallOutline);
        gl.uniform1f(uWall.u_shadowAlpha, pal.wallShadow);
        gl.uniform1f(uWall.u_crack, crack);
        gl.uniform1f(uWall.u_grit, grit);

        // Soft shadows, full-radius fills, then inset outlines along exposed outer arcs
        gl.bindVertexArray(wallVao);
        gl.uniform1f(uWall.u_pass, 0);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, wallCache.count);
        gl.uniform1f(uWall.u_pass, 1);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, wallCache.count);
        if (arcCount > 0) {
          gl.bindVertexArray(arcVao);
          gl.uniform1f(uWall.u_pass, 2);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, arcCount);
        }
      }

      // 3. Nests pass
      if (nestCount > 0) {
        gl.useProgram(thingProg);
        gl.bindVertexArray(thingVao);
        gl.uniform4f(uThing.view, view.x, view.y, view.w, view.h);
        gl.uniform1f(uThing.px, px);
        gl.uniform3fv(uThing.nestFill, pal.nestFill);
        gl.uniform3fv(uThing.nestCore, pal.nestCore);
        gl.uniform3fv(uThing.col0, pal.col0);
        gl.uniform3fv(uThing.col1, pal.col1);
        gl.uniform1f(uThing.pulse, reducedMotion ? 0 : Math.sin(timeSec * 2.2) * 0.5 + 0.5);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nestCount);
      }

      food.draw(frame, colors, pxPerUnit);

      // 4. Spiders (drawn before ants so biting ants sit visibly on top of the spider)
      const tracker = frame.spiderTracker || fallbackSpiderTracker;
      if (!frame.spiderTracker && frame.creatures) {
        tracker.update({
          creatures: frame.creatures,
          count: frame.creatureCount || 0,
          spiderKills: frame.spiderKills || 0,
          tick: frame.tick ?? frame.version,
          epoch: frame.epoch ?? 0,
          reducedMotion,
        });
      }
      const spSpan = spiderSpan(antLength(zoom, antCount, pxPerUnit));
      const spiderCount = tracker.pack(spSpan, frame.tick ?? frame.version, reducedMotion, spiderData);
      if (spiderCount > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, spiderInstBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, spiderData, 0, spiderCount * SPIDER_PACKED);
        gl.useProgram(spiderProg);
        gl.bindVertexArray(spiderVao);
        gl.uniform4f(uSpider.u_view, view.x, view.y, view.w, view.h);
        gl.uniform3fv(uSpider.u_body, pal.spiderBody);
        gl.uniform3fv(uSpider.u_mark, pal.spiderMark);
        gl.uniform3fv(uSpider.u_ground, colors.ground);
        gl.uniform3fv(uSpider.u_ringTrack, pal.spiderRingTrack);
        gl.uniform1f(uSpider.u_px, pxPerUnit);
        gl.uniform1f(uSpider.u_shine, spSpan * pxPerUnit > 72 ? 1 : 0);
        gl.uniform1f(uSpider.u_gain, colors.gain);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1f(uSpider.u_shadow, 1);
        gl.uniform2f(uSpider.u_offset, 1.1, 1.5);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, spiderCount);
        gl.uniform1f(uSpider.u_shadow, 0);
        gl.uniform2f(uSpider.u_offset, 0, 0);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, spiderCount);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }

      // 5. Ants
      antPass.draw(frame, colors, pxPerUnit, zoom);

      // 4. Overlay rings (selected ant reticle & interactive tool brush cursor)
      if (selectedAnt || brush) {
        gl.useProgram(overlayProg);
        gl.bindVertexArray(overlayVao);
        gl.uniform4f(uOverlay.view, view.x, view.y, view.w, view.h);
        gl.uniform1f(uOverlay.px, px);

        if (selectedAnt) {
          gl.uniform2f(uOverlay.center, selectedAnt.x, selectedAnt.y);
          gl.uniform1f(uOverlay.radius, 12.5);
          gl.uniform3fv(uOverlay.color, pal.reticle);
          gl.uniform1f(uOverlay.dashed, 0);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
        }
        if (brush && brush.visible) {
          gl.uniform2f(uOverlay.center, brush.x, brush.y);
          gl.uniform1f(uOverlay.radius, brush.radius);
          gl.uniform3fv(uOverlay.color, pal.reticle);
          gl.uniform1f(uOverlay.dashed, 1);
          gl.drawArrays(gl.TRIANGLES, 0, 6);
        }
      }
    },
  };
}

function createCanvas2DRenderer(canvas) {
  const ctx = canvas.getContext("2d", { alpha: false });
  const off = document.createElement("canvas");
  off.width = FIELD_W;
  off.height = FIELD_H;
  const offCtx = off.getContext("2d");
  const imgData = offCtx.createImageData(FIELD_W, FIELD_H);
  const px = imgData.data;
  let composed = ""; // what the offscreen image currently shows
  let dpr = 1;
  const wallCache = createWallCache();
  let shadowPath = null, fillPath = null, outlinePaths = [], outlineKey = "";
  const heaps = new Map();
  const stoneTiles = new Map();
  const spiderData = new Float32Array(MAX_SPIDER_INSTANCES * SPIDER_PACKED);
  const fallbackSpiderTracker = createSpiderTracker();

  // World-space stone tile for Canvas 2D: tier 0 plain slab, tier 1 cracks, tier 2 cracks + grit.
  function stonePattern(theme, pal, tier) {
    if (tier === 0) return rgbCss(pal.wall, 1);
    const key = `${theme} ${tier}`;
    let pat = stoneTiles.get(key);
    if (pat) return pat;
    const size = 256, tile = document.createElement("canvas");
    tile.width = tile.height = size;
    const g = tile.getContext("2d");
    g.fillStyle = rgbCss(pal.wall, 1);
    g.fillRect(0, 0, size, size);
    let seed = 21155;
    const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const wrap = (fn) => { for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) fn(ox, oy); };
    for (let i = 0; i < 36; i++) {
      const cx = rand() * size, cy = rand() * size, rx = (0.1 + rand() * 0.16) * size, ry = (0.08 + rand() * 0.14) * size, ang = rand() * Math.PI;
      g.fillStyle = rand() < 0.5 ? "rgba(255,255,255,0.018)" : "rgba(0,0,0,0.022)";
      wrap((ox, oy) => { g.beginPath(); g.ellipse(cx + ox, cy + oy, rx, ry, ang, 0, TAU); g.fill(); });
    }
    const step = size / 5;
    const pts = Array.from({ length: 25 }, (_, k) => [((k % 5) + 0.15 + rand() * 0.7) * step, (Math.floor(k / 5) + 0.15 + rand() * 0.7) * step]);
    const edges = [];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) for (const [di, dj] of [[1, 0], [0, 1]]) {
      if (rand() < 0.32) continue;
      const a = pts[j * 5 + i], b0 = pts[((j + dj) % 5) * 5 + ((i + di) % 5)];
      const bx = b0[0] + (i + di >= 5 ? size : 0), by = b0[1] + (j + dj >= 5 ? size : 0);
      edges.push([a[0], a[1], a[0] + (bx - a[0]) * 0.35 + (rand() - 0.5) * 10, a[1] + (by - a[1]) * 0.35 + (rand() - 0.5) * 10,
        a[0] + (bx - a[0]) * 0.68 + (rand() - 0.5) * 10, a[1] + (by - a[1]) * 0.68 + (rand() - 0.5) * 10, bx, by]);
    }
    g.lineCap = g.lineJoin = "round";
    for (const [dx, dy, color, width] of [[1.1, 1.1, "rgba(255,255,255,0.08)", 1.2], [0, 0, rgbCss(pal.wallOutline, 0.72), 1.3]]) {
      g.strokeStyle = color; g.lineWidth = width; g.beginPath();
      for (const [x0, y0, m1x, m1y, m2x, m2y, x1, y1] of edges) wrap((ox, oy) => {
        g.moveTo(x0 + ox + dx, y0 + oy + dy); g.lineTo(m1x + ox + dx, m1y + oy + dy);
        g.lineTo(m2x + ox + dx, m2y + oy + dy); g.lineTo(x1 + ox + dx, y1 + oy + dy);
      });
      g.stroke();
    }
    if (tier >= 2) {
      for (let i = 0; i < 320; i++) {
        g.fillStyle = rand() < 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)";
        g.fillRect(rand() * size, rand() * size, 1 + rand() * 1.4, 1 + rand() * 1.4);
      }
    }
    pat = ctx.createPattern(tile, "repeat") || rgbCss(pal.wall, 1);
    if (pat?.setTransform && typeof DOMMatrix !== "undefined") pat.setTransform(new DOMMatrix().scale(0.5));
    stoneTiles.set(key, pat);
    return pat;
  }

  function heapSprite(grains, scale, theme, pal) {
    const key = `${grains} ${scale.toFixed(2)} ${theme}`;
    let sprite = heaps.get(key);
    if (sprite) return sprite;
    if (heaps.size > 64) heaps.clear();
    const half = heapRadius(grains) + 3;
    sprite = document.createElement("canvas");
    sprite.width = sprite.height = Math.max(1, Math.round(half * 2 * scale));
    const g = sprite.getContext("2d");
    g.scale(sprite.width / (half * 2), sprite.width / (half * 2));
    g.fillStyle = rgbCss(pal.food);
    g.strokeStyle = rgbCss(pal.foodEdge);
    g.lineWidth = 0.6;
    for (let i = grains - 1; i >= 0; i--) {
      const r = 2 * Math.sqrt(i + 0.5);
      g.beginPath();
      g.ellipse(half + r * Math.cos(i * 2.39996), half + r * Math.sin(i * 2.39996), 2.2, 1.5, i, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    heaps.set(key, sprite);
    return sprite;
  }

  return {
    backend: "canvas2d",
    rendererInfo: "Canvas 2D software fallback",
    isSoftware: true,

    resize(cssW, cssH, density) {
      dpr = density;
      const pw = Math.max(1, Math.round(cssW * dpr));
      const ph = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
    },

    render(frame) {
      const {
        theme,
        scentMode,
        field0Food,
        field0Home,
        field1Food,
        field1Home,
        hasColony1,
        things,
        thingCount,
        ants,
        antCount,
        selectedAnt,
        brush,
      } = frame;

      const pal = theme === "dark" ? PALETTES.dark : PALETTES.light;
      const w = canvas.width;
      const h = canvas.height;
      const view = frame.view; // from camera.js
      const sx = w / view.w;
      const sy = h / view.h;

      // 1. Scent + background via offscreen 256x160 image
      const showFood = scentMode === "both" || scentMode === "food";
      const showHome = scentMode === "both" || scentMode === "home";
      const bgR = pal.bg[0] * 255;
      const bgG = pal.bg[1] * 255;
      const bgB = pal.bg[2] * 255;
      const key = `${frame.version} ${theme} ${scentMode}`;
      // Recompose the scent image only when it would look different
      const nCells = key === composed ? 0 : FIELD_W * FIELD_H;

      for (let i = 0; i < nCells; i++) {
        let r = bgR;
        let g = bgG;
        let b = bgB;
        if (showHome) {
          const h0 = (field0Home[i] / 255) * 0.25;
          if (h0 > 0.004) {
            r += (pal.homeScent0[0] * 255 - r) * h0;
            g += (pal.homeScent0[1] * 255 - g) * h0;
            b += (pal.homeScent0[2] * 255 - b) * h0;
          }
          if (hasColony1) {
            const h1 = (field1Home[i] / 255) * 0.25;
            if (h1 > 0.004) {
              r += (pal.homeScent1[0] * 255 - r) * h1;
              g += (pal.homeScent1[1] * 255 - g) * h1;
              b += (pal.homeScent1[2] * 255 - b) * h1;
            }
          }
        }
        if (showFood) {
          const f0 = (field0Food[i] / 255) * 0.62;
          if (f0 > 0.004) {
            r += (pal.foodScent0[0] * 255 - r) * f0;
            g += (pal.foodScent0[1] * 255 - g) * f0;
            b += (pal.foodScent0[2] * 255 - b) * f0;
          }
          if (hasColony1) {
            const f1 = (field1Food[i] / 255) * 0.62;
            if (f1 > 0.004) {
              r += (pal.foodScent1[0] * 255 - r) * f1;
              g += (pal.foodScent1[1] * 255 - g) * f1;
              b += (pal.foodScent1[2] * 255 - b) * f1;
            }
          }
        }
        const o = i << 2;
        px[o] = r;
        px[o + 1] = g;
        px[o + 2] = b;
        px[o + 3] = 255;
      }
      if (nCells > 0) offCtx.putImageData(imgData, 0, 0);
      composed = key;
      ctx.imageSmoothingEnabled = true;
      const cell = WORLD_W / FIELD_W;
      ctx.drawImage(off, view.x / cell, view.y / cell, view.w / cell, view.h / cell, 0, 0, w, h);

      ctx.save();
      ctx.scale(sx, sy);
      ctx.translate(-view.x, -view.y);

      // 2. Walls (cached paths: joined shadow, full-radius stone fill, exposed outer arc outlines)
      if (wallCache.sync(things, thingCount, frame.version)) {
        shadowPath = new Path2D();
        fillPath = new Path2D();
        for (let i = 0; i < wallCache.count; i++) {
          const x = wallCache.walls[i * 3], y = wallCache.walls[i * 3 + 1], r = wallCache.walls[i * 3 + 2];
          shadowPath.moveTo(x + WALL_SHADOW[0] + r, y + WALL_SHADOW[1]);
          shadowPath.arc(x + WALL_SHADOW[0], y + WALL_SHADOW[1], r, 0, TAU);
          fillPath.moveTo(x + r, y);
          fillPath.arc(x, y, r, 0, TAU);
        }
        outlineKey = "";
      }
      if (wallCache.count > 0) {
        const nextScale = `${sx.toFixed(3)} ${dpr}`;
        if (nextScale !== outlineKey) {
          outlineKey = nextScale;
          const byWidth = new Map();
          const arcs = wallCache.arcs;
          for (let o = 0; o < arcs.length; o += ARC_STRIDE) {
            const x = arcs[o], y = arcs[o + 1], r = arcs[o + 2], start = arcs[o + 3], end = arcs[o + 4];
            const width = wallOutlineWidth(r, sx, dpr), rc = r - width * 0.5, keyW = Math.round(width * 100);
            let entry = byWidth.get(keyW);
            if (!entry) byWidth.set(keyW, (entry = [width, new Path2D()]));
            entry[1].moveTo(x + rc * Math.cos(start), y + rc * Math.sin(start));
            entry[1].arc(x, y, rc, start, end);
          }
          outlinePaths = Array.from(byWidth.values());
        }
        const { crack, grit } = wallDetail(WORLD_W / view.w);
        ctx.fillStyle = `rgba(0,0,0,${pal.wallShadow})`;
        ctx.fill(shadowPath);
        ctx.fillStyle = stonePattern(theme, pal, grit > 0 ? 2 : crack > 0 ? 1 : 0);
        ctx.fill(fillPath);
        ctx.strokeStyle = rgbCss(pal.wallOutline, 1);
        ctx.lineCap = "round";
        for (const [width, path] of outlinePaths) { ctx.lineWidth = width; ctx.stroke(path); }
      }

      // 3. Nests and food
      for (let i = 0; i < thingCount; i++) {
        const o = i * THING_STRIDE;
        const kind = things[o];
        const x = things[o + 1];
        const y = things[o + 2];
        const size = things[o + 3];
        const colony = things[o + 4];
        if (kind === 1) {
          const heap = heapSprite(Math.min(MAX_GRAINS, Math.floor(size)), sx, theme, pal);
          const half = heapRadius(size) + 3;
          ctx.drawImage(heap, x - half, y - half, half * 2, half * 2);
        } else if (kind === 3) {
          ctx.fillStyle = rgbCss(pal.nestFill, 0.96);
          ctx.beginPath();
          ctx.arc(x, y, size, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = rgbCss(colony < 0.5 ? pal.col0 : pal.col1, 0.85);
          ctx.lineWidth = 3;
          ctx.setLineDash(colony < 0.5 ? [] : [(size * Math.PI) / 6, (size * Math.PI) / 12]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = rgbCss(pal.nestCore, 0.85);
          ctx.beginPath();
          ctx.arc(x, y, size * 0.34, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 3b. Spiders (simple Canvas 2D fallback: 8 jointed legs, 2 body parts, walking/striking/dying)
      const tracker = frame.spiderTracker || fallbackSpiderTracker;
      if (!frame.spiderTracker && frame.creatures) {
        tracker.update({
          creatures: frame.creatures,
          count: frame.creatureCount || 0,
          spiderKills: frame.spiderKills || 0,
          tick: frame.tick ?? frame.version,
          epoch: frame.epoch ?? 0,
          reducedMotion: Boolean(frame.reducedMotion),
        });
      }
      const spSpan = spiderSpan(antLength(WORLD_W / view.w, antCount, sx));
      const spiderCount = tracker.pack(spSpan, frame.tick ?? frame.version, Boolean(frame.reducedMotion), spiderData);
      if (spiderCount > 0) {
        const restFeet = [[13.5, 8.8], [5.2, 15.2], [-5.0, 14.8], [-14.2, 10.2]];
        const deadFeet = [[4.0, 3.6], [1.8, 4.4], [-0.4, 4.4], [-2.6, 3.8]];
        const deadKnees = [[4.8, 6.4], [2.2, 7.6], [-0.8, 7.5], [-3.8, 6.4]];
        for (let i = 0; i < spiderCount; i++) {
          const o = i * SPIDER_PACKED;
          const x = spiderData[o], y = spiderData[o + 1], heading = spiderData[o + 2], sc = spiderData[o + 3];
          const phase = spiderData[o + 4], strike = spiderData[o + 5], dead = spiderData[o + 6], health = spiderData[o + 7];
          const alpha = health < 0 ? -health : 1;
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(x, y);
          ctx.rotate(heading);
          ctx.scale(sc, sc);
          if (health >= 0) {
            const lit = Math.ceil(health * 8);
            ctx.lineWidth = Math.max(1.2, 1.8 / Math.max(sx * sc, 0.25));
            for (let seg = 0; seg < 8; seg++) {
              const a0 = -Math.PI / 2 + (seg / 8) * TAU + 0.1;
              const a1 = -Math.PI / 2 + ((seg + 1) / 8) * TAU - 0.1;
              ctx.strokeStyle = rgbCss(seg < lit ? pal.spiderBody : pal.spiderRingTrack, seg < lit ? 0.78 : 0.34);
              ctx.beginPath();
              ctx.arc(0, 0, 21.5, a0, a1);
              ctx.stroke();
            }
          }
          ctx.strokeStyle = rgbCss(pal.spiderBody, 1);
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.lineWidth = 1.5;
          for (const side of [-1, 1]) {
            for (let li = 0; li < 4; li++) {
              const hipX = 3.2 - li * 1.25, hipY = 1.9 * side;
              const cyc = (phase + ((li + (side > 0 ? 1 : 0)) % 2) * 0.5) % 1;
              const swing = (cyc < 0.5 ? -1 + 4 * cyc : 1 - 4 * (cyc - 0.5)) * 2.2 * (1 - dead) * (1 - strike * 0.6);
              let fx = restFeet[li][0] + swing, fy = restFeet[li][1];
              let kx = hipX + (fx - hipX) * 0.46 + (li === 0 ? 1.2 : li === 3 ? -1.2 : 0);
              let ky = 1.9 + (fy - 1.9) * 0.46 + 2.2;
              if (li === 0 && strike > 0.01) {
                fx += (15.6 - fx) * strike; fy += (3.4 - fy) * strike;
                kx += (9.6 - kx) * strike; ky += (6.4 - ky) * strike;
              }
              if (dead > 0.01) {
                fx += (deadFeet[li][0] - fx) * dead; fy += (deadFeet[li][1] - fy) * dead;
                kx += (deadKnees[li][0] - kx) * dead; ky += (deadKnees[li][1] - ky) * dead;
              }
              ctx.beginPath();
              ctx.moveTo(hipX, hipY);
              ctx.lineTo(kx, ky * side);
              ctx.lineTo(fx, fy * side);
              ctx.stroke();
            }
            const fTipX = (6.8 + 2.0 * strike) * (1 - dead) + 5.4 * dead;
            const fTipY = ((0.8 + 1.5 * strike) * (1 - dead) + 0.5 * dead) * side;
            ctx.beginPath();
            ctx.moveTo(4.4, side);
            ctx.lineTo(fTipX, fTipY);
            ctx.stroke();
          }
          ctx.fillStyle = rgbCss(pal.spiderBody, 1);
          ctx.beginPath();
          ctx.ellipse(-5.4, 0, 5.8 - 0.8 * dead, 4.7 - 0.7 * dead, 0, 0, TAU);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(2.3, 0, 3.5, 2.9, 0, 0, TAU);
          ctx.fill();
          ctx.strokeStyle = rgbCss(pal.spiderMark, 0.9);
          ctx.lineWidth = 1.0;
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(-2.9, 1.55 * side);
            ctx.lineTo(-7.5, 2.15 * side);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 4. Ants
      const c0 = rgbCss(pal.col0, 0.95);
      const c1 = rgbCss(pal.col1, 0.95);
      const c0Dim = rgbCss(pal.col0, 0.42);
      const c1Dim = rgbCss(pal.col1, 0.42);
      const morselCss = rgbCss(pal.morsel, 1);
      const scale = antCount > 2500 ? 0.85 : 1.15;
      const moods = frame.moods || null;

      for (let i = 0; i < antCount; i++) {
        const o = i * ANT_STRIDE;
        const x = ants[o];
        const y = ants[o + 1];
        const heading = ants[o + 2];
        const state = ants[o + 3];
        const colony = ants[o + 4];
        const mood = moods ? moods[i] & 3 : 0;
        const lx = mood === 1 ? 1.18 : mood === 2 ? 0.94 : mood === 3 ? 0.88 : 1;
        const ly = mood === 1 ? 0.88 : mood === 2 ? 1.24 : mood === 3 ? 0.84 : 1;
        const cos = Math.cos(heading) * scale;
        const sin = Math.sin(heading) * scale;

        ctx.fillStyle = state > 1.5 ? (colony < 0.5 ? c0Dim : c1Dim) : colony < 0.5 ? c0 : c1;
        // Directional teardrop / body silhouette (adjusted by mood pose)
        ctx.beginPath();
        ctx.moveTo(x + cos * 3.2 * lx, y + sin * 3.2 * lx);
        ctx.lineTo(x - cos * 2.8 * lx - sin * 1.6 * ly, y - sin * 2.8 * lx + cos * 1.6 * ly);
        ctx.lineTo(x - cos * 3.8 * lx, y - sin * 3.8 * lx);
        ctx.lineTo(x - cos * 2.8 * lx + sin * 1.6 * ly, y - sin * 2.8 * lx - cos * 1.6 * ly);
        ctx.closePath();
        ctx.fill();

        if (state > 0.5 && state < 1.5) {
          ctx.fillStyle = morselCss;
          ctx.beginPath();
          ctx.arc(x + cos * 3.7, y + sin * 3.7, 1.35 * scale, 0, Math.PI * 2);
          ctx.fill();
        }
        if (mood > 0 && state < 1.5) {
          ctx.strokeStyle = colony < 0.5 ? c0 : c1;
          ctx.lineWidth = 1.1 * scale;
          if (mood === 1) {
            // Coming: forward chevron ahead of head
            const fx = x + cos * 6.4, fy = y + sin * 6.4;
            ctx.beginPath();
            ctx.moveTo(fx - cos * 2.0 - sin * 1.8, fy - sin * 2.0 + cos * 1.8);
            ctx.lineTo(fx, fy);
            ctx.lineTo(fx - cos * 2.0 + sin * 1.8, fy - sin * 2.0 - cos * 1.8);
            ctx.stroke();
          } else if (mood === 2) {
            // Biting: 6-ray ink burst at jaws
            const jx = x + cos * 4.4, jy = y + sin * 4.4;
            ctx.beginPath();
            for (let r = 0; r < 6; r++) {
              const a = heading + (r * Math.PI) / 3;
              ctx.moveTo(jx, jy);
              ctx.lineTo(jx + Math.cos(a) * 2.4 * scale, jy + Math.sin(a) * 2.4 * scale);
            }
            ctx.stroke();
          } else if (mood === 3) {
            // Fleeing: double trailing chevron behind abdomen
            for (const off of [-5.2, -7.2]) {
              const bx = x + cos * off, by = y + sin * off;
              ctx.beginPath();
              ctx.moveTo(bx - cos * 1.4 - sin * 1.6, by - sin * 1.4 + cos * 1.6);
              ctx.lineTo(bx, by);
              ctx.lineTo(bx - cos * 1.4 + sin * 1.6, by - sin * 1.4 - cos * 1.6);
              ctx.stroke();
            }
          }
        }
      }

      // 4. Overlays
      if (selectedAnt) {
        ctx.strokeStyle = rgbCss(pal.reticle, 0.9);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(selectedAnt.x, selectedAnt.y, 12.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (brush && brush.visible) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = rgbCss(pal.reticle, 0.72);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(brush.x, brush.y, brush.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
    },
  };
}

const RESTORE_WAIT_MS = 3000;

// Returns the renderer and the canvas it draws on. That canvas can differ from the one passed in,
// so callers attach their listeners to `renderer.canvas`.
// onContext("lost" | "restored" | "fallback") reports what happens to the WebGL context.
// Without a GPU it draws with Canvas 2D. `backend: "webgl"`, or ?draw=webgl in the address, overrides.
export function createRenderer(canvas, maxAnts = 5000, onContext = () => {}, options = {}) {
  const forced = options.backend === "webgl" || globalThis.location?.search.includes("draw=webgl");
  let inner = null;
  try {
    if (forced || hasGpu()) inner = createWebGL2Renderer(canvas, maxAnts);
  } catch (err) {
    console.error("WebGL2 drawing failed, using Canvas 2D:", err);
    // The canvas now belongs to WebGL and can never give a 2D context. Use a fresh one.
    const fresh = canvas.cloneNode(false);
    canvas.replaceWith(fresh);
    canvas = fresh;
  }
  const names = Object.values(SPRITE_COLORS).map((c) => [rgbCss(c.antA), rgbCss(c.antB), rgbCss(c.ground, 0.9)]);
  const labels = options.labels === false ? null : createLabels(canvas, { light: names[0], dark: names[1] });
  if (!inner) {
    const plain = createCanvas2DRenderer(canvas);
    return {
      ...plain,
      canvas,
      render(frame) {
        plain.render(frame);
        labels?.update(frame);
      },
    };
  }

  const { backend, rendererInfo, isSoftware } = inner;
  let lost = false;
  let size = null;
  let timer = 0;
  let sheet = null; // a 2D canvas laid over the dead one, which keeps the pointer and key listeners
  let flat = null;

  function useFlat() {
    if (sheet) return;
    sheet = document.createElement("canvas");
    sheet.className = "fallback-sheet";
    sheet.setAttribute("aria-hidden", "true");
    canvas.after(sheet);
    flat = createCanvas2DRenderer(sheet);
    if (size) flat.resize(...size);
    onContext("fallback");
  }

  canvas.addEventListener("webglcontextlost", (ev) => {
    ev.preventDefault(); // without this the browser never restores the context
    lost = true;
    onContext("lost");
    timer = setTimeout(useFlat, RESTORE_WAIT_MS);
  });
  canvas.addEventListener("webglcontextrestored", () => {
    clearTimeout(timer);
    try {
      // Every program, buffer and texture died with the old context.
      inner = createWebGL2Renderer(canvas, maxAnts);
      lost = false;
      sheet?.remove();
      sheet = flat = null;
      onContext("restored");
    } catch {
      useFlat();
    }
  });

  return {
    backend,
    rendererInfo,
    isSoftware,
    canvas,
    get ready() {
      return inner.ready;
    },
    resize(cssW, cssH, dpr) {
      size = [cssW, cssH, dpr];
      inner.resize(cssW, cssH, dpr);
      flat?.resize(cssW, cssH, dpr);
    },
    render(frame) {
      if (flat) flat.render(frame);
      else if (!lost) inner.render(frame);
      labels?.update(frame);
    },
  };
}
