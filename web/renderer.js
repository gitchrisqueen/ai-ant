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
export const WALL_OUTLINE = 1.2; // world units (docs/graphics.md)
export const WALL_SHADOW = [1.8, 2.4]; // world units, down-right from top-left light

/** Thickness of a wall's inset outline in world units; the outer edge stays at `radius`. */
export function wallOutlineWidth(radius, pxPerUnit, dpr = 1) {
  if (!(radius > 0)) return 0;
  const minUnits = pxPerUnit > 0 ? (1.2 * dpr) / pxPerUnit : WALL_OUTLINE;
  return Math.min(radius * 0.35, Math.max(WALL_OUTLINE, minUnits));
}

/** Weights (0 to 1) for world-space cracks and fine stone grit at this zoom level. */
export function wallDetail(zoom) {
  return {
    crack: clamp((zoom - 1.4) / 1.4, 0, 1),
    grit: clamp((zoom - 3.5) / 3.5, 0, 1),
  };
}

/** Write every wall's (x, y, radius) into `out` and return how many walls were packed. */
export function packWalls(things, thingCount, out) {
  let n = 0;
  for (let i = 0; i < thingCount; i++) {
    const o = i * THING_STRIDE;
    const radius = things[o + 3];
    if (things[o] !== 2 || !(radius > 0)) continue;
    const w = n * WALL_STRIDE;
    out[w] = things[o + 1];
    out[w + 1] = things[o + 2];
    out[w + 2] = radius;
    n++;
  }
  return n;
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

// Walls are drawn in three passes: all shadows, then all outlines at real radius, then all fills.
// Shading uses world position only, so overlapping walls merge into one stone slab without seams.
const WALL_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec3 a_wall; // x, y, radius

uniform vec4 u_view;
uniform float u_pass;       // 0 shadow, 1 outline, 2 fill
uniform float u_outlineMin; // minimum inset outline width, world units
uniform float u_aa;         // anti-aliasing half-width, world units

out vec2 v_local;
out vec2 v_world;
flat out float v_radius;

void main() {
  vec2 center = a_wall.xy;
  float radius = a_wall.z;
  float r;
  float pad;
  if (u_pass < 0.5) {
    center += vec2(${WALL_SHADOW[0]}, ${WALL_SHADOW[1]});
    r = radius;
    pad = r + 2.5;
  } else if (u_pass < 1.5) {
    r = radius;
    pad = r + u_aa + 1.0;
  } else {
    float outline = min(radius * 0.35, u_outlineMin);
    r = max(0.0, radius - outline);
    pad = r + u_aa + 1.0;
  }
  if (center.x + pad < u_view.x || center.x - pad > u_view.x + u_view.z ||
      center.y + pad < u_view.y || center.y - pad > u_view.y + u_view.w) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 local = a_corner * pad;
  vec2 worldPos = center + local;
  v_local = local;
  v_world = worldPos;
  v_radius = r;
  gl_Position = vec4(
    (worldPos.x - u_view.x) / u_view.z * 2.0 - 1.0,
    1.0 - (worldPos.y - u_view.y) / u_view.w * 2.0,
    0.0, 1.0
  );
}`;

const WALL_FS = `#version 300 es
precision highp float;
in vec2 v_local;
in vec2 v_world;
flat in float v_radius;

uniform float u_pass;
uniform float u_aa;
uniform float u_px;          // device pixels per world unit
uniform vec3 u_wall;
uniform vec3 u_wallOutline;
uniform float u_shadowAlpha;
uniform float u_crack;
uniform float u_grit;
out vec4 outColor;

float hash1(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  float a = hash1(i);
  float b = hash1(i + vec2(1.0, 0.0));
  float c = hash1(i + vec2(0.0, 1.0));
  float d = hash1(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  float d = length(v_local);
  if (u_pass < 0.5) {
    float a = 1.0 - smoothstep(v_radius - 2.2, v_radius + 1.6, d);
    if (a < 0.004) discard;
    outColor = vec4(0.0, 0.0, 0.0, u_shadowAlpha * a);
    return;
  }
  float a = 1.0 - smoothstep(v_radius - u_aa, v_radius + u_aa, d);
  if (a < 0.004) discard;
  if (u_pass < 1.5) {
    outColor = vec4(u_wallOutline, a);
    return;
  }

  // Broad mineral tone variation, continuous across overlapping walls
  float broad = vnoise(v_world / 24.0) - 0.5;
  vec3 col = u_wall * (1.0 + broad * 0.08);

  if (u_crack > 0.01) {
    vec2 warp = vec2(vnoise(v_world / 12.0 + 3.1), vnoise(v_world / 12.0 + 17.7)) - 0.5;
    vec2 p = v_world / 20.0 + warp * 0.45;
    vec2 cell = floor(p);
    vec2 f = p - cell;

    float d1 = 8.0;
    float d2 = 8.0;
    vec2 r1 = vec2(0.0);
    vec2 r2 = vec2(0.0);
    float id1 = 0.0;

    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = 0.15 + 0.7 * hash2(cell + g);
        vec2 r = g + o - f;
        float dd = dot(r, r);
        if (dd < d1) {
          d2 = d1; r2 = r1;
          d1 = dd; r1 = r;
          id1 = hash1(cell + g + 19.3);
        } else if (dd < d2) {
          d2 = dd; r2 = r;
        }
      }
    }

    col *= 1.0 + (id1 - 0.5) * 0.06 * u_crack;
    vec2 diff = r2 - r1;
    float len = length(diff);
    vec2 dir = len > 1e-5 ? diff / len : vec2(1.0, 0.0);
    float edge = dot(0.5 * (r1 + r2), dir) * 20.0;

    float mask = smoothstep(0.28, 0.62, vnoise(v_world / 26.0 + 9.4));
    float width = max(0.32, 0.65 / u_px);
    float feather = max(0.22, 0.85 / u_px);
    float crack = (1.0 - smoothstep(width, width + feather, edge)) * mask * u_crack;
    float lit = smoothstep(0.0, 0.8, dot(dir, vec2(-0.6, -0.75)));
    float lip = (1.0 - smoothstep(width + feather, width + feather + max(0.5, 1.2 / u_px), edge)) * (1.0 - crack) * lit * mask * u_crack;

    col = mix(col, u_wallOutline * 0.85, crack * 0.72);
    col += vec3(0.06) * lip;
  }

  if (u_grit > 0.01) {
    float g1 = vnoise(v_world * 0.45) - 0.5;
    float g2 = vnoise(v_world * 1.35 + 41.2);
    float speck = smoothstep(0.75, 0.93, g2) * 0.08 - smoothstep(0.77, 0.94, 1.0 - g2) * 0.07;
    col *= 1.0 + (g1 * 0.08 + speck) * u_grit;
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
  const overlayProg = createProgram(gl, OVERLAY_VS, OVERLAY_FS);

  // Shared unit quad corners
  const quadCorners = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);
  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, quadCorners, gl.STATIC_DRAW);

  // Walls VAO (packed x, y, radius per wall)
  let wallBuf = new Float32Array(256 * WALL_STRIDE);
  let wallPrev = new Float32Array(256 * WALL_STRIDE);
  let wallCount = 0;
  let wallUploaded = -1;
  const wallVao = gl.createVertexArray();
  gl.bindVertexArray(wallVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const wallInstBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, wallInstBuf);
  gl.bufferData(gl.ARRAY_BUFFER, wallBuf.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, WALL_STRIDE, gl.FLOAT, false, WALL_STRIDE * 4, 0);
  gl.vertexAttribDivisor(1, 1);

  // Things VAO (up to 256 things, 5 floats each)
  const thingVao = gl.createVertexArray();
  gl.bindVertexArray(thingVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const thingInstBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, thingInstBuf);
  gl.bufferData(gl.ARRAY_BUFFER, 256 * THING_STRIDE * 4, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, THING_STRIDE * 4, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, THING_STRIDE * 4, 16);
  gl.vertexAttribDivisor(2, 1);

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

      // 2. Walls pass (all shadows, then all outlines at real radius, then all stone fills)
      if (changed) {
        if (thingCount * WALL_STRIDE > wallBuf.length) {
          wallBuf = new Float32Array(thingCount * WALL_STRIDE);
          wallPrev = new Float32Array(thingCount * WALL_STRIDE);
          wallUploaded = -1;
          gl.bindBuffer(gl.ARRAY_BUFFER, wallInstBuf);
          gl.bufferData(gl.ARRAY_BUFFER, wallBuf.byteLength, gl.DYNAMIC_DRAW);
        }
        const nextCount = packWalls(things, thingCount, wallBuf);
        let wallsChanged = nextCount !== wallUploaded;
        if (!wallsChanged) {
          for (let i = 0; i < nextCount * WALL_STRIDE; i++) {
            if (wallBuf[i] !== wallPrev[i]) {
              wallsChanged = true;
              break;
            }
          }
        }
        wallCount = nextCount;
        if (wallsChanged) {
          wallUploaded = nextCount;
          wallPrev.set(wallBuf.subarray(0, nextCount * WALL_STRIDE));
          if (nextCount > 0) {
            gl.bindBuffer(gl.ARRAY_BUFFER, wallInstBuf);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, wallBuf, 0, nextCount * WALL_STRIDE);
          }
        }
      }
      if (wallCount > 0) {
        const safePx = Math.max(pxPerUnit, 1e-4);
        const { crack, grit } = wallDetail(zoom);
        gl.useProgram(wallProg);
        gl.bindVertexArray(wallVao);
        gl.uniform4f(uWall.u_view, view.x, view.y, view.w, view.h);
        gl.uniform1f(uWall.u_outlineMin, Math.max(WALL_OUTLINE, (1.2 * dpr) / safePx));
        gl.uniform1f(uWall.u_aa, 0.6 / safePx);
        gl.uniform1f(uWall.u_px, safePx);
        gl.uniform3fv(uWall.u_wall, pal.wall);
        gl.uniform3fv(uWall.u_wallOutline, pal.wallOutline);
        gl.uniform1f(uWall.u_shadowAlpha, pal.wallShadow);
        gl.uniform1f(uWall.u_crack, crack);
        gl.uniform1f(uWall.u_grit, grit);
        for (let pass = 0; pass < 3; pass++) {
          gl.uniform1f(uWall.u_pass, pass);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, wallCount);
        }
      }

      // 3. Nests pass
      if (thingCount > 0) {
        gl.useProgram(thingProg);
        gl.bindVertexArray(thingVao);
        if (changed) {
          gl.bindBuffer(gl.ARRAY_BUFFER, thingInstBuf);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, things, 0, thingCount * THING_STRIDE);
        }
        gl.uniform4f(uThing.view, view.x, view.y, view.w, view.h);
        gl.uniform1f(uThing.px, px);
        gl.uniform3fv(uThing.nestFill, pal.nestFill);
        gl.uniform3fv(uThing.nestCore, pal.nestCore);
        gl.uniform3fv(uThing.col0, pal.col0);
        gl.uniform3fv(uThing.col1, pal.col1);
        gl.uniform1f(uThing.pulse, reducedMotion ? 0 : Math.sin(timeSec * 2.2) * 0.5 + 0.5);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, thingCount);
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
  let wallBuf = new Float32Array(256 * WALL_STRIDE);
  const heaps = new Map();
  const stoneTiles = new Map();

  // Repeatable world-space stone tile for the 2D fallback: plain mineral mottling at 1x, cracks and
  // grit when zoomed in. Wrapped across tile edges so overlapping walls never show a seam.
  function stonePattern(theme, pal, cracked) {
    const key = `${theme} ${cracked ? 1 : 0}`;
    let pat = stoneTiles.get(key);
    if (pat) return pat;
    const size = cracked ? 256 : 128;
    const tile = document.createElement("canvas");
    tile.width = tile.height = size;
    const g = tile.getContext("2d");
    g.fillStyle = rgbCss(pal.wall, 1);
    g.fillRect(0, 0, size, size);

    let seed = 21155;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    // Subtle broad mineral mottling
    for (let i = 0; i < 36; i++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const rx = (0.1 + rand() * 0.16) * size;
      const ry = (0.08 + rand() * 0.14) * size;
      const ang = rand() * Math.PI;
      g.fillStyle = rand() < 0.5 ? "rgba(255,255,255,0.018)" : "rgba(0,0,0,0.022)";
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          g.beginPath();
          g.ellipse(cx + ox, cy + oy, rx, ry, ang, 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    if (cracked) {
      // Seamless periodic fracture network
      const cells = 5;
      const step = size / cells;
      const pts = [];
      for (let j = 0; j < cells; j++) {
        for (let i = 0; i < cells; i++) {
          pts.push([(i + 0.15 + rand() * 0.7) * step, (j + 0.15 + rand() * 0.7) * step]);
        }
      }
      const edges = [];
      for (let j = 0; j < cells; j++) {
        for (let i = 0; i < cells; i++) {
          const a = pts[j * cells + i];
          for (const [di, dj] of [[1, 0], [0, 1]]) {
            if (rand() < 0.32) continue;
            const ni = (i + di) % cells;
            const nj = (j + dj) % cells;
            const b0 = pts[nj * cells + ni];
            const bx = b0[0] + (i + di >= cells ? size : 0);
            const by = b0[1] + (j + dj >= cells ? size : 0);
            const mx1 = a[0] + (bx - a[0]) * 0.35 + (rand() - 0.5) * 10;
            const my1 = a[1] + (by - a[1]) * 0.35 + (rand() - 0.5) * 10;
            const mx2 = a[0] + (bx - a[0]) * 0.68 + (rand() - 0.5) * 10;
            const my2 = a[1] + (by - a[1]) * 0.68 + (rand() - 0.5) * 10;
            edges.push([a[0], a[1], mx1, my1, mx2, my2, bx, by]);
          }
        }
      }
      const strokeEdges = (dx, dy, color, width) => {
        g.strokeStyle = color;
        g.lineWidth = width;
        g.lineCap = "round";
        g.lineJoin = "round";
        g.beginPath();
        for (const [x0, y0, mx1, my1, mx2, my2, x1, y1] of edges) {
          for (const ox of [-size, 0, size]) {
            for (const oy of [-size, 0, size]) {
              g.moveTo(x0 + ox + dx, y0 + oy + dy);
              g.lineTo(mx1 + ox + dx, my1 + oy + dy);
              g.lineTo(mx2 + ox + dx, my2 + oy + dy);
              g.lineTo(x1 + ox + dx, y1 + oy + dy);
            }
          }
        }
        g.stroke();
      };
      strokeEdges(1.1, 1.1, "rgba(255,255,255,0.08)", 1.2);
      strokeEdges(0, 0, rgbCss(pal.wallOutline, 0.72), 1.3);

      // Fine mineral grit
      for (let i = 0; i < 320; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const s = 1 + rand() * 1.4;
        g.fillStyle = rand() < 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)";
        g.fillRect(x, y, s, s);
      }
    }

    pat = ctx.createPattern(tile, "repeat") || rgbCss(pal.wall, 1);
    if (cracked && pat && typeof pat.setTransform === "function" && typeof DOMMatrix !== "undefined") {
      pat.setTransform(new DOMMatrix().scale(0.5));
    }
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

      // 2. Walls (all shadows, then all outlines at real radius, then all fills)
      if (thingCount * WALL_STRIDE > wallBuf.length) wallBuf = new Float32Array(thingCount * WALL_STRIDE);
      const wallCount = packWalls(things, thingCount, wallBuf);
      if (wallCount > 0) {
        const zoom = WORLD_W / view.w;
        ctx.fillStyle = `rgba(0,0,0,${pal.wallShadow})`;
        ctx.beginPath();
        for (let i = 0; i < wallCount; i++) {
          const x = wallBuf[i * WALL_STRIDE] + WALL_SHADOW[0];
          const y = wallBuf[i * WALL_STRIDE + 1] + WALL_SHADOW[1];
          const r = wallBuf[i * WALL_STRIDE + 2];
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
        }
        ctx.fill();

        ctx.fillStyle = rgbCss(pal.wallOutline, 1);
        ctx.beginPath();
        for (let i = 0; i < wallCount; i++) {
          const x = wallBuf[i * WALL_STRIDE];
          const y = wallBuf[i * WALL_STRIDE + 1];
          const r = wallBuf[i * WALL_STRIDE + 2];
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
        }
        ctx.fill();

        ctx.fillStyle = stonePattern(theme, pal, zoom >= 1.8);
        ctx.beginPath();
        for (let i = 0; i < wallCount; i++) {
          const x = wallBuf[i * WALL_STRIDE];
          const y = wallBuf[i * WALL_STRIDE + 1];
          const r = wallBuf[i * WALL_STRIDE + 2];
          const inner = r - wallOutlineWidth(r, sx, dpr);
          if (inner <= 0) continue;
          ctx.moveTo(x + inner, y);
          ctx.arc(x, y, inner, 0, Math.PI * 2);
        }
        ctx.fill();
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

      // 3. Ants
      const c0 = rgbCss(pal.col0, 0.95);
      const c1 = rgbCss(pal.col1, 0.95);
      const c0Dim = rgbCss(pal.col0, 0.42);
      const c1Dim = rgbCss(pal.col1, 0.42);
      const morselCss = rgbCss(pal.morsel, 1);
      const scale = antCount > 2500 ? 0.85 : 1.15;

      for (let i = 0; i < antCount; i++) {
        const o = i * ANT_STRIDE;
        const x = ants[o];
        const y = ants[o + 1];
        const heading = ants[o + 2];
        const state = ants[o + 3];
        const colony = ants[o + 4];
        const cos = Math.cos(heading) * scale;
        const sin = Math.sin(heading) * scale;

        ctx.fillStyle = state > 1.5 ? (colony < 0.5 ? c0Dim : c1Dim) : colony < 0.5 ? c0 : c1;
        // Directional teardrop / body silhouette
        ctx.beginPath();
        ctx.moveTo(x + cos * 3.2, y + sin * 3.2);
        ctx.lineTo(x - cos * 2.8 - sin * 1.6, y - sin * 2.8 + cos * 1.6);
        ctx.lineTo(x - cos * 3.8, y - sin * 3.8);
        ctx.lineTo(x - cos * 2.8 + sin * 1.6, y - sin * 2.8 - cos * 1.6);
        ctx.closePath();
        ctx.fill();

        if (state > 0.5 && state < 1.5) {
          ctx.fillStyle = morselCss;
          ctx.beginPath();
          ctx.arc(x + cos * 3.7, y + sin * 3.7, 1.35 * scale, 0, Math.PI * 2);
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
