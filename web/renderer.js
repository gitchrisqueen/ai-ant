// WebGL2 instanced renderer with automatic Canvas 2D fallback.
// Zero external assets: sprite ants (ants.js), ground and scent (ground.js), shapes for food, walls and nests.

import { WORLD_W, WORLD_H, FIELD_W, FIELD_H, ANT_STRIDE, THING_STRIDE } from "./engine.js";
import { createProgram, uniforms } from "./gl.js";
import { createAntPass } from "./ants.js";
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

function createWebGL2Renderer(canvas, maxAnts, { gpuTimer = false } = {}) {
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

  gl.bindVertexArray(null);

  const antPass = createAntPass(gl, maxAnts);
  const ground = createGroundPass(gl);
  const food = createFoodPass(gl, antPass.seedSheet);
  let dpr = 1;

  // Cache uniform locations
  const uWall = uniforms(gl, wallProg, WALL_UNIFORMS);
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
  // GPU timer queries run only when the live page asks for them, so bench/ is never disturbed.
  const gpuTimerExt = gpuTimer ? gl.getExtension("EXT_disjoint_timer_query_webgl2") : null;
  const pendingQueries = [];
  let latestTiming = null;

  function pollGpuTimer() {
    if (!gpuTimerExt || pendingQueries.length === 0) return;
    while (pendingQueries.length > 0) {
      const head = pendingQueries[0];
      if (!gl.getQueryParameter(head.query, gl.QUERY_RESULT_AVAILABLE)) break;
      pendingQueries.shift();
      const disjoint = gl.getParameter(gpuTimerExt.GPU_DISJOINT_EXT);
      const ns = gl.getQueryParameter(head.query, gl.QUERY_RESULT);
      gl.deleteQuery(head.query);
      if (!disjoint && Number.isFinite(ns)) latestTiming = { cpuMs: head.cpuMs, gpuMs: ns / 1e6 };
    }
  }

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.viewport(0, 0, canvas.width, canvas.height);

  return {
    backend: "webgl2",
    rendererInfo,
    isSoftware,
    hasGpuTimer: Boolean(gpuTimerExt),
    ready: antPass.ready,

    takeTiming() {
      pollGpuTimer();
      const out = latestTiming;
      latestTiming = null;
      return out;
    },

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
      pollGpuTimer();
      let activeQuery = null;
      const cpuStart = gpuTimerExt && pendingQueries.length < 4 ? performance.now() : 0;
      if (gpuTimerExt && pendingQueries.length < 4) {
        activeQuery = gl.createQuery();
        gl.beginQuery(gpuTimerExt.TIME_ELAPSED_EXT, activeQuery);
      }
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
        if (frame.quality?.shadows !== false) {
          gl.uniform1f(uWall.u_pass, 0);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, wallCache.count);
        }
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
      if (activeQuery) {
        gl.endQuery(gpuTimerExt.TIME_ELAPSED_EXT);
        pendingQueries.push({ query: activeQuery, cpuMs: performance.now() - cpuStart });
      }
    },
  };
}

const SOFT_SCENT_W = FIELD_W * 2;
const SOFT_SCENT_H = FIELD_H * 2;
const SOFT_SCENT_INTERVAL_S = 0.2; // 5 scent redraws a second during steady playback
const SOFT_DIRS = 24;
const SOFT_STEPS = 4;
const SOFT_CELL_PX = 24;

function drawSoftwareAntShape(g, col, oval, seedFill, seedEdge, carrying, isColB, step = 0) {
  const swing = [0, 1, 0, -1][step & 3] * 0.9;
  g.strokeStyle = col;
  g.lineWidth = 0.9;
  g.lineCap = "round";
  g.beginPath();
  for (const s of [-1, 1]) {
    const a = s > 0 ? swing : -swing;
    g.moveTo(1.4, 0.5 * s); g.lineTo(3.5 + a, 3.0 * s);
    g.moveTo(0.4, 0.6 * s); g.lineTo(0.4 - a, 3.8 * s);
    g.moveTo(-0.5, 0.5 * s); g.lineTo(-3.4 + a, 3.5 * s);
  }
  g.stroke();
  g.fillStyle = col;
  g.beginPath(); g.ellipse(-3.3, 0, 2.5, 1.7, 0, 0, TAU); g.fill();
  g.beginPath(); g.ellipse(0.6, 0, 1.5, 0.85, 0, 0, TAU); g.fill();
  g.beginPath(); g.ellipse(2.9, 0, 1.2, 1.05, 0, 0, TAU); g.fill();
  if (isColB) {
    g.fillStyle = oval;
    g.beginPath(); g.ellipse(-3.4, 0, 1.35, 0.95, 0, 0, TAU); g.fill();
  }
  if (carrying) {
    g.fillStyle = seedFill;
    g.strokeStyle = seedEdge;
    g.lineWidth = 0.6;
    g.beginPath(); g.ellipse(5.1, 0, 1.55, 1.15, 0, 0, TAU); g.fill(); g.stroke();
  }
}

function createCanvas2DRenderer(canvas) {
  const ctx = canvas.getContext("2d", { alpha: false });
  const off = document.createElement("canvas");
  off.width = SOFT_SCENT_W;
  off.height = SOFT_SCENT_H;
  const offCtx = off.getContext("2d");
  const imgData = offCtx.createImageData(SOFT_SCENT_W, SOFT_SCENT_H);
  const px = imgData.data;
  let composed = ""; // what the offscreen image currently shows
  let lastImmediateKey = ""; // world epoch, view, theme, scentMode, colony count -> redraw at once
  let lastScentSec = -Infinity;
  let dpr = 1;
  const wallCache = createWallCache();
  let shadowPath = null, fillPath = null, outlinePaths = [], outlineKey = "";
  const heaps = new Map();
  const stoneTiles = new Map();
  const antAtlases = new Map();

  // Pre-drawn ants: 24 directions x 4 steps x 2 colonies x (normal, carrying), copied to whole pixels.
  function antAtlas(theme) {
    let atlas = antAtlases.get(theme);
    if (atlas) return atlas;
    const sc = SPRITE_COLORS[theme === "dark" ? "dark" : "light"];
    atlas = document.createElement("canvas");
    atlas.width = SOFT_DIRS * SOFT_CELL_PX;
    atlas.height = 4 * SOFT_STEPS * SOFT_CELL_PX;
    const g = atlas.getContext("2d");
    const colA = rgbCss(sc.antA), colB = rgbCss(sc.antB), oval = rgbCss(sc.oval);
    const seedFill = rgbCss(sc.foodFill), seedEdge = rgbCss(sc.foodEdge);
    for (let kind = 0; kind < 4; kind++) {
      const isColB = kind >= 2, carrying = (kind & 1) === 1;
      for (let step = 0; step < SOFT_STEPS; step++) {
        const row = kind * SOFT_STEPS + step;
        for (let d = 0; d < SOFT_DIRS; d++) {
          g.save();
          g.translate((d + 0.5) * SOFT_CELL_PX, (row + 0.5) * SOFT_CELL_PX);
          g.scale(SOFT_CELL_PX / 16, SOFT_CELL_PX / 16);
          g.rotate((d / SOFT_DIRS) * TAU);
          drawSoftwareAntShape(g, isColB ? colB : colA, oval, seedFill, seedEdge, carrying, isColB, step);
          g.restore();
        }
      }
    }
    antAtlases.set(theme, atlas);
    return atlas;
  }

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
    hasGpuTimer: false,
    takeTiming() { return null; },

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
        reducedMotion,
        timeSec = 0,
        epoch = 0,
      } = frame;

      const pal = theme === "dark" ? PALETTES.dark : PALETTES.light;
      const sc = SPRITE_COLORS[theme === "dark" ? "dark" : "light"];
      const w = canvas.width;
      const h = canvas.height;
      const view = frame.view; // from camera.js
      const sx = w / view.w;
      const sy = h / view.h;
      const zoom = WORLD_W / view.w;

      // 1. Scent + background via offscreen 512x320 image: at most 5 Hz during steady playback,
      // and at once when the world epoch, view, theme, scent mode or colony count changes.
      const showFood = scentMode === "both" || scentMode === "food";
      const showHome = scentMode === "both" || scentMode === "home";
      const immediateKey = `${epoch} ${theme} ${scentMode} ${hasColony1} ${view.x.toFixed(1)} ${view.y.toFixed(1)} ${view.w.toFixed(1)} ${view.h.toFixed(1)}`;
      const key = `${frame.version} ${immediateKey}`;
      const due = immediateKey !== lastImmediateKey || (key !== composed && (timeSec - lastScentSec >= SOFT_SCENT_INTERVAL_S || timeSec < lastScentSec));

      if (due) {
        lastImmediateKey = immediateKey;
        lastScentSec = timeSec;
        composed = key;
        const bgR = sc.ground[0] * 255, bgG = sc.ground[1] * 255, bgB = sc.ground[2] * 255;
        const fAR = sc.fillA[0] * 255, fAG = sc.fillA[1] * 255, fAB = sc.fillA[2] * 255;
        const fBR = sc.fillB[0] * 255, fBG = sc.fillB[1] * 255, fBB = sc.fillB[2] * 255;
        const lAR = sc.antA[0] * 255, lAG = sc.antA[1] * 255, lAB = sc.antA[2] * 255;
        const lBR = sc.antB[0] * 255, lBG = sc.antB[1] * 255, lBB = sc.antB[2] * 255;
        const band = (v) => (v >= 204 ? 4 : v >= 140 ? 3 : v >= 77 ? 2 : v >= 26 ? 1 : 0);

        for (let cy = 0; cy < FIELD_H; cy++) {
          const row = cy * FIELD_W;
          const nextRow = Math.min(FIELD_H - 1, cy + 1) * FIELD_W;
          for (let cx = 0; cx < FIELD_W; cx++) {
            const idx = row + cx;
            const right = row + Math.min(FIELD_W - 1, cx + 1);
            const down = nextRow + cx;
            let r = bgR, g = bgG, b = bgB;
            let cA = false, cB = false;
            if (showFood) {
              const rawA = field0Food[idx];
              if (rawA > 5) {
                const t = Math.min(1, (rawA / 255 - 0.02) / 0.73);
                const a = 0.7 * t * t * (3 - 2 * t);
                r += (fAR - r) * a; g += (fAG - g) * a; b += (fAB - b) * a;
                const b0 = band(rawA);
                if (b0 !== band(field0Food[right]) || b0 !== band(field0Food[down])) cA = true;
              }
              if (hasColony1) {
                const rawB = field1Food[idx];
                if (rawB > 5) {
                  const t = Math.min(1, (rawB / 255 - 0.02) / 0.73);
                  const a = 0.7 * t * t * (3 - 2 * t);
                  r += (fBR - r) * a; g += (fBG - g) * a; b += (fBB - b) * a;
                  const b0 = band(rawB);
                  if (b0 !== band(field1Food[right]) || b0 !== band(field1Food[down])) cB = true;
                }
              }
            }
            const o0 = ((cy * 2) * SOFT_SCENT_W + cx * 2) << 2;
            const o1 = o0 + 4;
            const o2 = o0 + (SOFT_SCENT_W << 2);
            const o3 = o2 + 4;
            px[o0] = px[o1] = px[o2] = px[o3] = r;
            px[o0 + 1] = px[o1 + 1] = px[o2 + 1] = px[o3 + 1] = g;
            px[o0 + 2] = px[o1 + 2] = px[o2 + 2] = px[o3 + 2] = b;
            px[o0 + 3] = px[o1 + 3] = px[o2 + 3] = px[o3 + 3] = 255;
            if (cA) {
              px[o0] += (lAR - px[o0]) * 0.55; px[o0 + 1] += (lAG - px[o0 + 1]) * 0.55; px[o0 + 2] += (lAB - px[o0 + 2]) * 0.55;
              px[o1] += (lAR - px[o1]) * 0.55; px[o1 + 1] += (lAG - px[o1 + 1]) * 0.55; px[o1 + 2] += (lAB - px[o1 + 2]) * 0.55;
            }
            if (cB && ((cx + cy) & 2) === 0) {
              px[o2] += (lBR - px[o2]) * 0.65; px[o2 + 1] += (lBG - px[o2 + 1]) * 0.65; px[o2 + 2] += (lBB - px[o2 + 2]) * 0.65;
              px[o3] += (lBR - px[o3]) * 0.65; px[o3 + 1] += (lBG - px[o3 + 1]) * 0.65; px[o3 + 2] += (lBB - px[o3 + 2]) * 0.65;
            }
          }
        }
        if (showHome) {
          const blendPx = (x, y, mr, mg, mb, alpha) => {
            if (x < 0 || x >= SOFT_SCENT_W || y < 0 || y >= SOFT_SCENT_H) return;
            const o = (y * SOFT_SCENT_W + x) << 2;
            px[o] += (mr - px[o]) * alpha; px[o + 1] += (mg - px[o + 1]) * alpha; px[o + 2] += (mb - px[o + 2]) * alpha;
          };
          const aR = (fAR + lAR) * 0.5, aG = (fAG + lAG) * 0.5, aB = (fAB + lAB) * 0.5;
          const bR = (fBR + lBR) * 0.5, bG = (fBG + lBG) * 0.5, bB = (fBB + lBB) * 0.5;
          for (let py = 2; py < SOFT_SCENT_H - 2; py += 6) {
            const offX = ((py / 6) & 1) * 3;
            for (let pxX = 2 + offX; pxX < SOFT_SCENT_W - 2; pxX += 6) {
              const h0 = field0Home[(py >> 1) * FIELD_W + (pxX >> 1)];
              if (h0 > 12) {
                const a = Math.min(0.6, (h0 / 255) * 0.75);
                blendPx(pxX, py, aR, aG, aB, a);
                if (h0 > 90) { blendPx(pxX + 1, py, aR, aG, aB, a * 0.6); blendPx(pxX, py + 1, aR, aG, aB, a * 0.6); }
              }
            }
          }
          if (hasColony1) {
            for (let py = 4; py < SOFT_SCENT_H - 4; py += 8) {
              const offX = ((py / 8) & 1) * 4;
              for (let pxX = 4 + offX; pxX < SOFT_SCENT_W - 4; pxX += 8) {
                const h1 = field1Home[(py >> 1) * FIELD_W + (pxX >> 1)];
                if (h1 > 12) {
                  const a = Math.min(0.65, (h1 / 255) * 0.8);
                  blendPx(pxX, py, bR, bG, bB, a); blendPx(pxX - 1, py, bR, bG, bB, a);
                  blendPx(pxX + 1, py, bR, bG, bB, a); blendPx(pxX, py - 1, bR, bG, bB, a); blendPx(pxX, py + 1, bR, bG, bB, a);
                }
              }
            }
          }
        }
        offCtx.putImageData(imgData, 0, 0);
      }
      ctx.imageSmoothingEnabled = true;
      const cell = WORLD_W / SOFT_SCENT_W;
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
        const { crack, grit } = wallDetail(zoom);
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
      ctx.restore();

      // 4. Ants: skip offscreen ants, copy pre-drawn sprites to whole pixels (or rotate directly > 64 px).
      // Holds one pose under reducedMotion.
      const byZoom = 12 - (4 * Math.log2(Math.max(1, zoom))) / 3;
      const crowd = 1 - 0.25 * Math.min(1, Math.max(0, (antCount - 2000) / 4000));
      const antWorldLen = Math.max(byZoom * crowd, 10 / sx);
      const antPx = antWorldLen * sx;
      const restAlpha = Math.min(1, Math.max(0, zoom - 3));
      const selectedId = selectedAnt ? selectedAnt.id >>> 0 : -1;
      const margin = antWorldLen * 1.5;
      const vx0 = view.x - margin, vy0 = view.y - margin;
      const vx1 = view.x + view.w + margin, vy1 = view.y + view.h + margin;
      const walkTick = Math.floor(timeSec * 8);

      if (antPx > 64) {
        const colA = rgbCss(sc.antA), colB = rgbCss(sc.antB), oval = rgbCss(sc.oval);
        const seedFill = rgbCss(sc.foodFill), seedEdge = rgbCss(sc.foodEdge);
        const unit = antPx / 12;
        for (let i = 0; i < antCount; i++) {
          const o = i * ANT_STRIDE;
          const x = ants[o], y = ants[o + 1];
          if (x < vx0 || x > vx1 || y < vy0 || y > vy1) continue;
          const state = ants[o + 3];
          const id = ants[o + 7] >>> 0;
          if (state > 1.5 && restAlpha <= 0 && id !== selectedId) continue;
          const isColB = ants[o + 4] > 0.5;
          const step = reducedMotion || state > 1.5 ? 0 : (walkTick + id) & 3;
          ctx.save();
          if (state > 1.5 && id !== selectedId) ctx.globalAlpha = restAlpha;
          ctx.translate((x - view.x) * sx, (y - view.y) * sy);
          ctx.rotate(ants[o + 2]);
          ctx.scale(unit, unit);
          drawSoftwareAntShape(ctx, isColB ? colB : colA, oval, seedFill, seedEdge, state > 0.5 && state < 1.5, isColB, step);
          ctx.restore();
        }
      } else {
        const atlas = antAtlas(theme);
        const drawSize = Math.max(12, Math.round((antPx * 16) / 12));
        const half = drawSize >> 1;
        const dirScale = SOFT_DIRS / TAU;
        for (let i = 0; i < antCount; i++) {
          const o = i * ANT_STRIDE;
          const x = ants[o], y = ants[o + 1];
          if (x < vx0 || x > vx1 || y < vy0 || y > vy1) continue;
          const state = ants[o + 3];
          const id = ants[o + 7] >>> 0;
          if (state > 1.5 && restAlpha <= 0 && id !== selectedId) continue;
          const kind = (ants[o + 4] > 0.5 ? 2 : 0) + (state > 0.5 && state < 1.5 ? 1 : 0);
          const step = reducedMotion || state > 1.5 ? 0 : (walkTick + id) & 3;
          const row = kind * SOFT_STEPS + step;
          const dir = ((Math.round(ants[o + 2] * dirScale) % SOFT_DIRS) + SOFT_DIRS) % SOFT_DIRS;
          const dx = Math.round((x - view.x) * sx) - half;
          const dy = Math.round((y - view.y) * sy) - half;
          if (state > 1.5 && id !== selectedId) {
            ctx.globalAlpha = restAlpha;
            ctx.drawImage(atlas, dir * SOFT_CELL_PX, row * SOFT_CELL_PX, SOFT_CELL_PX, SOFT_CELL_PX, dx, dy, drawSize, drawSize);
            ctx.globalAlpha = 1;
          } else {
            ctx.drawImage(atlas, dir * SOFT_CELL_PX, row * SOFT_CELL_PX, SOFT_CELL_PX, SOFT_CELL_PX, dx, dy, drawSize, drawSize);
          }
        }
      }

      // 5. Overlays drawn last, on top of ants
      if (selectedAnt || (brush && brush.visible)) {
        ctx.save();
        ctx.scale(sx, sy);
        ctx.translate(-view.x, -view.y);
        if (selectedAnt) {
          ctx.strokeStyle = rgbCss(pal.reticle, 0.9);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(selectedAnt.x, selectedAnt.y, 12.5, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (brush && brush.visible) {
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = rgbCss(pal.reticle, 0.72);
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(brush.x, brush.y, brush.radius, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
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
  const gpuTimer = Boolean(options.gpuTimer);
  let inner = null;
  try {
    if (forced || hasGpu()) inner = createWebGL2Renderer(canvas, maxAnts, { gpuTimer });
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
      inner = createWebGL2Renderer(canvas, maxAnts, { gpuTimer });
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
    get hasGpuTimer() {
      return Boolean(inner.hasGpuTimer);
    },
    canvas,
    get ready() {
      return inner.ready;
    },
    takeTiming() {
      return flat || lost ? null : inner.takeTiming();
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
