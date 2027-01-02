// WebGL2 instanced renderer with automatic Canvas 2D fallback.
// Zero external assets: sprite ants (ants.js), ground and scent (ground.js), shapes for food, walls and nests.

import { WORLD_W, WORLD_H, FIELD_W, FIELD_H, ANT_STRIDE, THING_STRIDE } from "./engine.js";
import { createProgram } from "./gl.js";
import { createAntPass } from "./ants.js";
import { createGroundPass } from "./ground.js";
import { createNestScentPass, createNestScent2d } from "./nest-scent.js";
import { createFoodPass, diamondReach, heapRadius, MAX_GRAINS } from "./food.js";
import { createLabels } from "./labels.js";
import { SECOND_FOOD } from "./harvest.js";
import { createFightLayer } from "./fights.js";
import { COLONY_COLORS } from "./founding.js";
import { createSpiderLayer } from "./spider.js";
import { createWallLayer, createWallPass } from "./walls.js";

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export const DRAWING_STORAGE_KEY = "ai-ant:drawing-quality";
export const DRAWING_QUALITY = Object.freeze({
  full: Object.freeze({ id: "full", name: "Full", maxDpr: 2, shadows: true, shine: true, closeSheet: true }),
  light: Object.freeze({ id: "light", name: "Light", maxDpr: 1, shadows: false, shine: false, closeSheet: false }),
});

/** `storage` is a function, because reading window.localStorage can itself throw. */
export function readDrawingQuality(storage) {
  try {
    return storage()?.getItem(DRAWING_STORAGE_KEY) === "light" ? "light" : "full";
  } catch {
    return "full";
  }
}

export function writeDrawingQuality(storage, value) {
  try {
    storage()?.setItem(DRAWING_STORAGE_KEY, value === "light" ? "light" : "full");
  } catch {}
}

export const WALL_STRIDE = 3; // x, y, radius
export const ARC_STRIDE = 5; // x, y, radius, start, end
export const WALL_OUTLINE = 1.2; // world units (docs/graphics.md)
const MAX_WALLS = 256, TAU = Math.PI * 2, EPS = 1e-6;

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

/**
 * Exposed outer boundary arcs of the joined walls, packed as [x, y, radius, start, end]. The stones of walls.js
 * do not use them; web/walls.test.mjs still does.
 */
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
  let count = 0, cached = -1, version = -1, revision = 0;
  return {
    walls,
    get count() { return count; },
    get revision() { return revision; }, // goes up when the walls differ
    sync(things, thingCount, ver) {
      if (ver === version) return;
      version = ver;
      count = packWalls(things, thingCount, walls);
      let same = count === cached;
      for (let i = 0; same && i < count * WALL_STRIDE; i++) same = walls[i] === prev[i];
      if (same) return;
      cached = count;
      prev.set(walls.subarray(0, count * WALL_STRIDE));
      revision++;
    },
  };
}

/** What both drawing paths need to draw the walls of one frame. */
function wallScene(cache, frame, pal, pxPerUnit, dpr) {
  cache.sync(frame.things, frame.thingCount, frame.version);
  return {
    walls: cache.walls, wallCount: cache.count, version: cache.revision,
    view: frame.view, theme: frame.theme, pal, pxPerUnit: Math.max(pxPerUnit, 1e-4),
    rim: wallOutlineWidth(24, pxPerUnit, dpr), // 24: the usual brush
    detail: wallDetail(WORLD_W / frame.view.w),
    shadows: frame.quality?.shadows !== false,
  };
}

/** The second food of Two harvests, in 2D: a diamond added to the path. */
function diamond(g, x, y, r) {
  g.moveTo(x - r, y);
  g.lineTo(x, y - r * 0.8);
  g.lineTo(x + r, y);
  g.lineTo(x, y + r * 0.8);
  g.closePath();
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

// Theme palettes (calm nature documentary: warm mineral paper in light, deep forest loam in dark)
export const PALETTES = {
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
    nestFill: [0.86, 0.82, 0.74],
    nestCore: [0.32, 0.26, 0.21],
    morsel: hex("#C9B24A"),
    reticle: [0.15, 0.13, 0.11],
    cols: COLONY_COLORS.light.map(hex),
    colsFlat: new Float32Array(COLONY_COLORS.light.flatMap((c) => [...hex(c)])),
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
    nestFill: [0.17, 0.18, 0.16],
    nestCore: [0.06, 0.07, 0.06],
    morsel: hex("#D8C65A"),
    reticle: [0.95, 0.92, 0.84],
    cols: COLONY_COLORS.dark.map(hex),
    colsFlat: new Float32Array(COLONY_COLORS.dark.flatMap((c) => [...hex(c)])),
  },
};

// Colours from docs/graphics.md for the sprite ants and the scent. `rim` is the ground-coloured edge
// around an ant, `mark` how solid the home marks are at the whole field.
export const SPRITE_COLORS = {
  light: {
    antA: hex("#7A2508"), antB: hex("#0A3A5E"), oval: hex("#CFE6F5"), ground: hex("#EFE7D8"),
    foodFill: hex("#C9B24A"), foodEdge: hex("#6B5E12"),
    food2Fill: hex(SECOND_FOOD.light.fill), food2Edge: hex(SECOND_FOOD.light.edge),
    reticle: [0.15, 0.13, 0.11], rim: 0.75, gain: 1, farRim: 0.4,
    fillA: hex("#E8853F"), fillB: hex("#4E9BD1"), mark: 0.45,
    cols: new Float32Array(COLONY_COLORS.light.flatMap((c) => [...hex(c)])),
  },
  dark: {
    antA: hex("#FFB27A"), antB: hex("#8FD3FF"), oval: hex("#0A3A5E"), ground: hex("#151815"),
    foodFill: hex("#D8C65A"), foodEdge: hex("#4A4210"),
    food2Fill: hex(SECOND_FOOD.dark.fill), food2Edge: hex(SECOND_FOOD.dark.edge),
    reticle: [0.95, 0.92, 0.84], rim: 0.95, gain: 0.84, farRim: 1,
    fillA: hex("#B4501A"), fillB: hex("#1F6A9E"), mark: 0.55,
    cols: new Float32Array(COLONY_COLORS.dark.flatMap((c) => [...hex(c)])),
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

const THING_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_thing0; // baseRadius, x, y, reach
layout(location = 2) in float a_colony;

uniform vec4 u_view;
out vec2 v_local;
out float v_baseR;
out float v_radius;
out float v_colony;

void main() {
  float baseR = a_thing0.x;
  float radius = a_thing0.w;
  float pad = radius + 4.0;
  vec2 worldPos = a_thing0.yz + a_corner * pad;
  vec2 clip = vec2(
    (worldPos.x - u_view.x) / u_view.z * 2.0 - 1.0,
    1.0 - (worldPos.y - u_view.y) / u_view.w * 2.0
  );
  v_local = a_corner * pad;
  v_baseR = baseR;
  v_radius = radius;
  v_colony = a_colony;
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

const THING_FS = `#version 300 es
precision highp float;
in vec2 v_local;
in float v_baseR;
in float v_radius;
in float v_colony;

uniform vec3 u_nestFill;
uniform vec3 u_nestCore;
uniform vec3 u_cols[8];
uniform float u_tintAlpha;
uniform float u_px; // world units per unit of the unzoomed view
out vec4 outColor;

vec4 over(vec4 src, vec4 dst) {
  float a = src.a + dst.a * (1.0 - src.a);
  vec3 c = (src.rgb * src.a + dst.rgb * dst.a * (1.0 - src.a)) / max(a, 1e-4);
  return vec4(c, a);
}

void main() {
  float d = length(v_local);
  float aa = max(0.8, 1.2 * u_px);
  float outerMask = 1.0 - smoothstep(v_radius - aa, v_radius + aa, d);
  if (outerMask < 0.004) discard;

  vec3 rimCol = u_cols[int(v_colony + 0.5)];
  float tNorm = clamp(d / max(v_radius, 1.0), 0.0, 1.0);
  // Light translucent tint so trails, food and ants stay readable at both r=24 and r=150
  float tintA = mix(u_tintAlpha * 0.65, u_tintAlpha * 1.35, tNorm * tNorm) * outerMask;
  vec4 outC = vec4(rimCol, tintA);

  // Subtle earthen collar around the fixed-size entrance opening
  float openR = v_baseR * 0.34;
  float collarR = v_baseR * 0.52;
  float collarA = (1.0 - smoothstep(openR * 0.9, collarR, d)) * 0.65;
  outC = over(vec4(u_nestFill, collarA), outC);

  // Clear outer edge of fixed visual thickness; odd slots dashed with consistent dash length
  float ringW = max(2.2, 1.8 * u_px);
  float ring = smoothstep(v_radius - ringW - aa, v_radius - ringW + aa, d) * outerMask;
  if (mod(v_colony, 2.0) > 0.5) {
    float dashes = max(8.0, floor(v_radius * 0.34 + 0.5));
    float ang = (atan(v_local.y, v_local.x) + 3.14159265) / 6.2831853;
    ring *= step(fract(ang * dashes), 0.64);
  }
  outC = over(vec4(rimCol, ring * 0.82), outC);

  // Dark entrance opening keeps its original size regardless of tunnel reach
  float coreA = (1.0 - smoothstep(openR * 0.72, openR * 1.12, d)) * 0.90;
  outC = over(vec4(u_nestCore, coreA), outC);

  if (outC.a < 0.004) discard;
  outColor = outC;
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
  const thingProg = createProgram(gl, THING_VS, THING_FS);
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
  const wallPass = createWallPass(gl);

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

  gl.bindVertexArray(null);

  const antPass = createAntPass(gl, maxAnts);
  const ground = createGroundPass(gl);
  const nestScent = createNestScentPass(gl);
  const food = createFoodPass(gl, antPass.seedSheet);
  let dpr = 1;

  // Cache uniform locations
  const uThing = {
    view: gl.getUniformLocation(thingProg, "u_view"),
    px: gl.getUniformLocation(thingProg, "u_px"),
    nestFill: gl.getUniformLocation(thingProg, "u_nestFill"),
    nestCore: gl.getUniformLocation(thingProg, "u_nestCore"),
    cols: gl.getUniformLocation(thingProg, "u_cols"),
    tintAlpha: gl.getUniformLocation(thingProg, "u_tintAlpha"),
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
      nestScent.draw(frame, pxPerUnit, zoom);

      // 2. Nests (underground reach circles) before walls, food and ants
      const reaches = frame.nestReaches;
      let n = 0;
      for (let o = 0; o < thingCount * THING_STRIDE; o += THING_STRIDE) {
        if (things[o] !== 3) continue;
        const slot = Math.round(things[o + 4]);
        const baseR = things[o + 3];
        const reach = reaches && slot >= 0 && slot < reaches.length && reaches[slot] > baseR ? reaches[slot] : baseR;
        const dst = n * THING_STRIDE;
        nestBuf[dst] = baseR;
        nestBuf[dst + 1] = things[o + 1];
        nestBuf[dst + 2] = things[o + 2];
        nestBuf[dst + 3] = reach;
        nestBuf[dst + 4] = things[o + 4];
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

      if (nestCount > 0) {
        gl.useProgram(thingProg);
        gl.bindVertexArray(thingVao);
        gl.uniform4f(uThing.view, view.x, view.y, view.w, view.h);
        gl.uniform1f(uThing.px, px);
        gl.uniform3fv(uThing.nestFill, pal.nestFill);
        gl.uniform3fv(uThing.nestCore, pal.nestCore);
        gl.uniform3fv(uThing.cols, pal.colsFlat);
        gl.uniform1f(uThing.tintAlpha, theme === "dark" ? 0.13 : 0.10);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, nestCount);
      }

      // 3. Walls and food heaps on top of the underground reach circle
      wallPass.draw(wallScene(wallCache, frame, pal, pxPerUnit, dpr));
      food.draw(frame, colors, pxPerUnit);

      // 4. Ants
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
  const heaps = new Map();
  const wallLayer = createWallLayer();

  function heapSprite(grains, scale, theme, pal, second) {
    const key = `${grains} ${scale.toFixed(2)} ${theme} ${second}`;
    let sprite = heaps.get(key);
    if (sprite) return sprite;
    if (heaps.size > 64) heaps.clear();
    const half = heapRadius(grains) * (second ? 1.25 : 1) + 3;
    sprite = document.createElement("canvas");
    sprite.width = sprite.height = Math.max(1, Math.round(half * 2 * scale));
    const g = sprite.getContext("2d");
    g.scale(sprite.width / (half * 2), sprite.width / (half * 2));
    g.fillStyle = second ? SECOND_FOOD[theme === "dark" ? "dark" : "light"].fill : rgbCss(pal.food);
    g.strokeStyle = second ? SECOND_FOOD[theme === "dark" ? "dark" : "light"].edge : rgbCss(pal.foodEdge);
    g.lineWidth = 0.6;
    for (let i = grains - 1; i >= 0; i--) {
      const a = i * 2.39996;
      const r = 2 * Math.sqrt(i + 0.5) * (second ? diamondReach(a) : 1);
      g.beginPath();
      const x = half + r * Math.cos(a), y = half + r * Math.sin(a);
      if (second) diamond(g, x, y, 2.4);
      else g.ellipse(x, y, 2.2, 1.5, i, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    if (second) {
      g.lineWidth = Math.max(2.5, 2 / scale);
      g.beginPath();
      const d = half - g.lineWidth;
      g.moveTo(half - d, half);
      for (const [x, y] of [[half, half - d], [half + d, half], [half, half + d]]) g.lineTo(x, y);
      g.closePath();
      g.stroke();
    }
    heaps.set(key, sprite);
    return sprite;
  }

  const drawNestScent = createNestScent2d(canvas.ownerDocument);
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
      drawNestScent(ctx, frame, w, h);

      ctx.save();
      ctx.scale(sx, sy);
      ctx.translate(-view.x, -view.y);

      // 2. Nests (underground reach circles) before walls, food and ants
      const reaches = frame.nestReaches;
      const tintA = theme === "dark" ? 0.13 : 0.10;
      const ringW = Math.max(2.2, 1.8 / sx);
      for (let i = 0; i < thingCount; i++) {
        const o = i * THING_STRIDE;
        if (things[o] !== 3) continue;
        const x = things[o + 1];
        const y = things[o + 2];
        const baseR = things[o + 3];
        const colony = Math.round(things[o + 4]);
        const reach = reaches && colony >= 0 && colony < reaches.length && reaches[colony] > baseR
          ? reaches[colony] : baseR;
        ctx.fillStyle = rgbCss(pal.cols[colony], tintA);
        ctx.beginPath();
        ctx.arc(x, y, reach, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = rgbCss(pal.cols[colony], 0.82);
        ctx.lineWidth = ringW;
        ctx.setLineDash(colony % 2 ? [11, 6] : []);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = rgbCss(pal.nestFill, 0.55);
        ctx.beginPath();
        ctx.arc(x, y, baseR * 0.48, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgbCss(pal.nestCore, 0.9);
        ctx.beginPath();
        ctx.arc(x, y, baseR * 0.34, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3a. Walls
      wallLayer.draw(ctx, wallScene(wallCache, frame, pal, sx, dpr));

      // 3b. Food heaps
      for (let i = 0; i < thingCount; i++) {
        const o = i * THING_STRIDE;
        const kind = things[o];
        const colony = things[o + 4];
        if (kind !== 1 || colony === -3) continue;
        const x = things[o + 1];
        const y = things[o + 2];
        const size = things[o + 3];
        const heap = heapSprite(Math.min(MAX_GRAINS, Math.floor(size)), sx, theme, pal, frame.thingKinds?.[i] === 2);
        const half = heapRadius(size) * (frame.thingKinds?.[i] === 2 ? 1.25 : 1) + 3;
        ctx.drawImage(heap, x - half, y - half, half * 2, half * 2);
      }

      // 4. Outside ants (ants inside a nest are never drawn on the field)
      const solid = pal.cols.map((c) => rgbCss(c, 0.95));
      const morselCss = rgbCss(pal.morsel, 1);
      const scale = antCount > 2500 ? 0.85 : 1.15;
      const moods = frame.fights?.moods ?? null;
      const moodCount = frame.fights?.moodCount ?? 0;

      for (let i = 0; i < antCount; i++) {
        const o = i * ANT_STRIDE;
        const state = Math.round(ants[o + 3]);
        if (state === 2) {
          const m = moods && i < moodCount ? moods[i] & 7 : 0;
          if (m !== 1 && m !== 2) continue;
        }
        const x = ants[o];
        const y = ants[o + 1];
        const heading = ants[o + 2];
        const colony = ants[o + 4];
        const cos = Math.cos(heading) * scale;
        const sin = Math.sin(heading) * scale;

        ctx.fillStyle = solid[colony];
        // Directional teardrop / body silhouette
        ctx.beginPath();
        ctx.moveTo(x + cos * 3.2, y + sin * 3.2);
        ctx.lineTo(x - cos * 2.8 - sin * 1.6, y - sin * 2.8 + cos * 1.6);
        ctx.lineTo(x - cos * 3.8, y - sin * 3.8);
        ctx.lineTo(x - cos * 2.8 + sin * 1.6, y - sin * 2.8 - cos * 1.6);
        ctx.closePath();
        ctx.fill();

        if (state > 0.5 && state < 1.5) {
          const second = frame.antKinds?.[i] === 2;
          ctx.fillStyle = second ? SECOND_FOOD[theme === "dark" ? "dark" : "light"].fill : morselCss;
          ctx.beginPath();
          if (second) diamond(ctx, x + cos * 3.7, y + sin * 3.7, 1.9 * scale);
          else ctx.arc(x + cos * 3.7, y + sin * 3.7, 1.35 * scale, 0, Math.PI * 2);
          ctx.fill();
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
  // One colour a slot, then the ground behind the label
  const names = Object.entries(SPRITE_COLORS).map(([theme, c]) => [...COLONY_COLORS[theme], rgbCss(c.ground, 0.9)]);
  const labels = options.labels === false ? null : createLabels(canvas, { light: names[0], dark: names[1] });
  const extras = options.layers ? options.layers(canvas) : [];
  const spiders = createSpiderLayer(canvas);
  const fights = createFightLayer(canvas);
  if (!inner) {
    const plain = createCanvas2DRenderer(canvas);
    return {
      ...plain,
      canvas,
      render(frame) {
        plain.render(frame);
        for (const layer of extras) layer.update(frame);
        spiders.update(frame);
        fights.update(frame);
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
      if (size) inner.resize(...size);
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
      for (const layer of extras) layer.update(frame);
      spiders.update(frame);
      fights.update(frame);
      labels?.update(frame);
    },
  };
}
