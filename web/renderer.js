// WebGL2 instanced renderer with automatic Canvas 2D fallback.
// Zero external assets: procedural scent textures, SDF terrain/food/nests, and instanced ant geometry.

import { WORLD_W, WORLD_H, FIELD_W, FIELD_H, ANT_STRIDE, THING_STRIDE } from "./engine.js";

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function foodRadius(amount) {
  return clamp(2 * Math.sqrt(Math.max(0, amount)), 4, 40);
}

// Theme palettes (calm nature documentary: warm mineral paper in light, deep forest loam in dark)
const PALETTES = {
  light: {
    bg: [0.953, 0.937, 0.902], // #f3efe6
    grid: [0.89, 0.865, 0.815],
    foodScent0: [0.23, 0.56, 0.29],
    homeScent0: [0.68, 0.45, 0.24],
    foodScent1: [0.14, 0.52, 0.48],
    homeScent1: [0.24, 0.45, 0.56],
    col0: [0.58, 0.27, 0.09], // warm chestnut/ochre
    col0Accent: [0.82, 0.44, 0.16],
    col1: [0.11, 0.36, 0.43], // deep botanical teal
    col1Accent: [0.18, 0.53, 0.61],
    food: [0.24, 0.54, 0.24],
    foodHi: [0.46, 0.72, 0.34],
    wall: [0.39, 0.37, 0.34],
    wallHi: [0.52, 0.49, 0.45],
    nestFill: [0.86, 0.82, 0.74],
    nestCore: [0.32, 0.26, 0.21],
    morsel: [0.27, 0.66, 0.25],
    reticle: [0.15, 0.13, 0.11],
  },
  dark: {
    bg: [0.086, 0.098, 0.086], // #161916
    grid: [0.135, 0.15, 0.135],
    foodScent0: [0.34, 0.80, 0.42],
    homeScent0: [0.84, 0.56, 0.28],
    foodScent1: [0.24, 0.76, 0.72],
    homeScent1: [0.32, 0.62, 0.78],
    col0: [0.91, 0.58, 0.27], // warm amber
    col0Accent: [0.98, 0.73, 0.44],
    col1: [0.33, 0.75, 0.84], // sea-glass cyan
    col1Accent: [0.56, 0.87, 0.93],
    food: [0.34, 0.73, 0.33],
    foodHi: [0.60, 0.89, 0.47],
    wall: [0.28, 0.29, 0.27],
    wallHi: [0.39, 0.40, 0.37],
    nestFill: [0.17, 0.18, 0.16],
    nestCore: [0.06, 0.07, 0.06],
    morsel: [0.58, 0.94, 0.42],
    reticle: [0.95, 0.92, 0.84],
  },
};

function rgbCss(c, a = 1) {
  return `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;
}

// Build a crisp directional ant silhouette in local world units (+x = forward heading).
// Compact 13-triangle mesh keeps 5,000+ instanced ants fast even on software WebGL2.
// Vertex layout: [x, y, partId] where partId: 0=gaster, 1=thorax/head/antennae, 2=carried morsel.
function buildAntGeometry() {
  const verts = [];
  const pushTri = (ax, ay, bx, by, cx, cy, part) => {
    verts.push(ax, ay, part, bx, by, part, cx, cy, part);
  };
  const pushQuad = (x0, y0, x1, y1, halfW, part) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * halfW;
    const ny = (dx / len) * halfW;
    pushTri(x0 + nx, y0 + ny, x0 - nx, y0 - ny, x1 + nx, y1 + ny, part);
    pushTri(x0 - nx, y0 - ny, x1 - nx, y1 - ny, x1 + nx, y1 + ny, part);
  };

  // Gaster (abdomen) at back (-x): sleek hexagonal oval (4 tris)
  pushTri(-4.2, 0, -2.9, -1.25, -1.6, -1.2, 0);
  pushTri(-4.2, 0, -1.6, -1.2, -0.7, 0, 0);
  pushTri(-4.2, 0, -0.7, 0, -1.6, 1.2, 0);
  pushTri(-4.2, 0, -1.6, 1.2, -2.9, 1.25, 0);

  // Thorax in middle (2 tris)
  pushTri(-0.9, 0, 0.0, -0.82, 0.95, 0, 1);
  pushTri(-0.9, 0, 0.95, 0, 0.0, 0.82, 1);

  // Head at front (+x) (3 tris)
  pushTri(0.8, 0, 1.7, -0.95, 2.65, 0, 1);
  pushTri(0.8, 0, 2.65, 0, 1.7, 0.95, 1);
  // Forward antennae pair (2 slim triangles pointing along +x so heading is unmistakable)
  pushTri(2.15, -0.28, 3.75, -1.35, 2.55, -0.58, 1);
  pushTri(2.15, 0.28, 2.55, 0.58, 3.75, 1.35, 1);

  // Carried food morsel held ahead of mandibles (2 tris, visible only when state === 1)
  pushQuad(2.65, 0, 4.75, 0, 1.05, 2);

  return new Float32Array(verts);
}

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Shader compile failed: ${log}`);
  }
  return sh;
}

function createProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`Program link failed: ${log}`);
  }
  return prog;
}

const SCENT_VS = `#version 300 es
precision highp float;
const vec2 POS[6] = vec2[6](
  vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0),
  vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0)
);
out vec2 v_uv;
void main() {
  vec2 p = POS[gl_VertexID];
  v_uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const SCENT_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_scent;
uniform vec3 u_bg;
uniform vec3 u_grid;
uniform vec3 u_food0;
uniform vec3 u_home0;
uniform vec3 u_food1;
uniform vec3 u_home1;
uniform float u_showFood;
uniform float u_showHome;
uniform float u_isDark;
uniform vec2 u_worldSize;
uniform vec4 u_view; // x, y, width, height in world units
out vec4 outColor;

void main() {
  vec3 col = u_bg;

  // Subtle field survey grid (every 64 world units) for nature-documentary instrument feel
  vec2 wp = u_view.xy + v_uv * u_view.zw;
  vec2 g = abs(fract(wp / 64.0 - 0.5) - 0.5) / fwidth(wp / 64.0);
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  col = mix(col, u_grid, line * 0.28);

  // Soft scent texture (R=c0 food, G=c0 home, B=c1 food, A=c1 home)
  vec4 s = texture(u_scent, wp / u_worldSize);
  float f0 = pow(s.r, 0.78) * u_showFood;
  float h0 = pow(s.g, 0.88) * u_showHome;
  float f1 = pow(s.b, 0.78) * u_showFood;
  float h1 = pow(s.a, 0.88) * u_showHome;

  float homeBoost = mix(0.24, 0.30, u_isDark);
  float foodBoost = mix(0.58, 0.68, u_isDark);

  col = mix(col, u_home0, clamp(h0 * homeBoost, 0.0, 0.45));
  col = mix(col, u_home1, clamp(h1 * homeBoost, 0.0, 0.45));
  col = mix(col, u_food0, clamp(f0 * foodBoost, 0.0, 0.72));
  col = mix(col, u_food1, clamp(f1 * foodBoost, 0.0, 0.72));

  outColor = vec4(col, 1.0);
}`;

const THING_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_thing0; // kind, x, y, size
layout(location = 2) in float a_colony;

uniform vec4 u_view;
out vec2 v_local;
out float v_kind;
out float v_radius;
out float v_colony;

void main() {
  float kind = a_thing0.x;
  float size = a_thing0.w;
  float radius = size;
  if (kind < 1.5) {
    // Food: radius = clamp(2 * sqrt(amount), 4, 40)
    radius = clamp(2.0 * sqrt(max(0.0, size)), 4.0, 40.0);
  }
  float pad = radius + 2.0;
  vec2 worldPos = a_thing0.yz + a_corner * pad;
  vec2 clip = vec2(
    (worldPos.x - u_view.x) / u_view.z * 2.0 - 1.0,
    1.0 - (worldPos.y - u_view.y) / u_view.w * 2.0
  );
  v_local = a_corner * pad;
  v_kind = kind;
  v_radius = radius;
  v_colony = a_colony;
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

const THING_FS = `#version 300 es
precision highp float;
in vec2 v_local;
in float v_kind;
in float v_radius;
in float v_colony;

uniform vec3 u_food;
uniform vec3 u_foodHi;
uniform vec3 u_wall;
uniform vec3 u_wallHi;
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

  if (v_kind < 1.5) {
    // Food: organic lobed botanical heap
    float ang = atan(v_local.y, v_local.x);
    float lobe = 1.0 + 0.08 * sin(ang * 5.0 + v_radius) + 0.05 * cos(ang * 3.0);
    float r = v_radius * lobe;
    float alpha = 1.0 - smoothstep(r - aa, r + aa, d);
    if (alpha < 0.01) discard;
    float inner = 1.0 - smoothstep(0.0, r * 0.85, d);
    float grain = 0.5 + 0.5 * sin(v_local.x * 1.4) * cos(v_local.y * 1.4);
    vec3 col = mix(u_food, u_foodHi, inner * 0.55 + grain * 0.16);
    outColor = vec4(col, alpha * 0.94);
  } else if (v_kind < 2.5) {
    // Wall: natural mineral stone
    float alpha = 1.0 - smoothstep(v_radius - aa, v_radius + aa, d);
    if (alpha < 0.01) discard;
    float bevel = clamp((v_local.x * -0.5 + v_local.y * -0.5) / max(v_radius, 1.0) * 0.5 + 0.5, 0.0, 1.0);
    vec3 col = mix(u_wall, u_wallHi, bevel * 0.45);
    outColor = vec4(col, alpha);
  } else {
    // Nest: concentric earthen mound with colony-coded ring
    vec3 rimCol = v_colony < 0.5 ? u_col0 : u_col1;
    float outerAlpha = 1.0 - smoothstep(v_radius - aa, v_radius + aa, d);
    if (outerAlpha < 0.01) discard;
    vec3 col = u_nestFill;
    // Rim ring
    float ring = smoothstep(v_radius * 0.68, v_radius * 0.80, d) * (1.0 - smoothstep(v_radius * 0.90, v_radius, d));
    col = mix(col, rimCol, ring * (0.72 + 0.12 * u_pulse));
    // Inner dark chamber entrance
    float core = 1.0 - smoothstep(v_radius * 0.24, v_radius * 0.42, d);
    col = mix(col, u_nestCore, core * 0.85);
    outColor = vec4(col, outerAlpha * 0.96);
  }
}`;

const ANT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_mesh;          // localX, localY, partId (0,1,2)
layout(location = 1) in vec4 a_posHeadState;  // x, y, heading, state
layout(location = 2) in vec4 a_colAgeEngId;   // colony, age, energy, id

uniform vec4 u_view;
uniform float u_scale;
uniform float u_selectedId;

out float v_part;
out float v_colony;
out float v_state;
out float v_energy;
out float v_selected;

void main() {
  float state = a_posHeadState.w;
  float part = a_mesh.z;
  bool isCarrying = state > 0.5 && state < 1.5;
  bool isInside = state > 1.5;

  // Hide food morsel if not carrying
  float partScale = (part > 1.5 && !isCarrying) ? 0.0 : 1.0;
  float sizeScale = u_scale * (isInside ? 0.72 : 1.0) * partScale;

  float h = a_posHeadState.z;
  float c = cos(h);
  float s = sin(h);
  vec2 local = a_mesh.xy * sizeScale;
  vec2 rot = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
  vec2 wp = a_posHeadState.xy + rot;

  vec2 clip = vec2(
    (wp.x - u_view.x) / u_view.z * 2.0 - 1.0,
    1.0 - (wp.y - u_view.y) / u_view.w * 2.0
  );

  v_part = part;
  v_colony = a_colAgeEngId.x;
  v_state = state;
  v_energy = a_colAgeEngId.z;
  v_selected = abs(a_colAgeEngId.w - u_selectedId) < 0.5 ? 1.0 : 0.0;
  gl_Position = vec4(clip, 0.0, 1.0);
}`;

const ANT_FS = `#version 300 es
precision highp float;
in float v_part;
in float v_colony;
in float v_state;
in float v_energy;
in float v_selected;

uniform vec3 u_col0;
uniform vec3 u_col0Accent;
uniform vec3 u_col1;
uniform vec3 u_col1Accent;
uniform vec3 u_morsel;
uniform vec3 u_reticle;
out vec4 outColor;

void main() {
  if (v_part > 1.5) {
    outColor = vec4(u_morsel, 1.0);
    return;
  }
  vec3 base = v_colony < 0.5 ? u_col0 : u_col1;
  vec3 accent = v_colony < 0.5 ? u_col0Accent : u_col1Accent;
  // Slightly lighter thorax/head for clear directional polarity; subtle tint when carrying
  float carryBoost = (v_state > 0.5 && v_state < 1.5) ? 0.32 : 0.0;
  vec3 col = mix(base, accent, (v_part > 0.5 ? 0.36 : 0.0) + carryBoost);
  col *= 0.82 + 0.18 * clamp(v_energy, 0.0, 1.0);
  if (v_selected > 0.5) {
    col = mix(col, u_reticle, 0.45);
  }
  float alpha = v_state > 1.5 ? 0.42 : 0.96;
  outColor = vec4(col, alpha);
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
    antialias: true,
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
  const isSoftware = /swiftshader|llvmpipe|software|mesa offscreen|basic render/i.test(rendererInfo);

  // Programs
  const scentProg = createProgram(gl, SCENT_VS, SCENT_FS);
  const thingProg = createProgram(gl, THING_VS, THING_FS);
  const antProg = createProgram(gl, ANT_VS, ANT_FS);
  const overlayProg = createProgram(gl, OVERLAY_VS, OVERLAY_FS);

  // Scent RGBA8 texture (256 x 160)
  const scentRGBA = new Uint8Array(FIELD_W * FIELD_H * 4);
  const scentTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, scentTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FIELD_W, FIELD_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, scentRGBA);

  const scentVao = gl.createVertexArray();

  // Shared unit quad corners
  const quadCorners = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);
  const quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, quadCorners, gl.STATIC_DRAW);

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

  // Ants VAO (instanced procedural ant geometry + direct Float32Array ant records)
  const antMesh = buildAntGeometry();
  const antMeshVerts = antMesh.length / 3;
  const antVao = gl.createVertexArray();
  gl.bindVertexArray(antVao);

  const antMeshBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, antMeshBuf);
  gl.bufferData(gl.ARRAY_BUFFER, antMesh, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  const antInstBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, antInstBuf);
  gl.bufferData(gl.ARRAY_BUFFER, maxAnts * ANT_STRIDE * 4, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, ANT_STRIDE * 4, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, ANT_STRIDE * 4, 16);
  gl.vertexAttribDivisor(2, 1);

  // Overlay ring VAO
  const overlayVao = gl.createVertexArray();
  gl.bindVertexArray(overlayVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  gl.bindVertexArray(null);

  // Cache uniform locations
  const uScent = {
    scent: gl.getUniformLocation(scentProg, "u_scent"),
    bg: gl.getUniformLocation(scentProg, "u_bg"),
    grid: gl.getUniformLocation(scentProg, "u_grid"),
    food0: gl.getUniformLocation(scentProg, "u_food0"),
    home0: gl.getUniformLocation(scentProg, "u_home0"),
    food1: gl.getUniformLocation(scentProg, "u_food1"),
    home1: gl.getUniformLocation(scentProg, "u_home1"),
    showFood: gl.getUniformLocation(scentProg, "u_showFood"),
    showHome: gl.getUniformLocation(scentProg, "u_showHome"),
    isDark: gl.getUniformLocation(scentProg, "u_isDark"),
    worldSize: gl.getUniformLocation(scentProg, "u_worldSize"),
    view: gl.getUniformLocation(scentProg, "u_view"),
  };

  const uThing = {
    view: gl.getUniformLocation(thingProg, "u_view"),
    px: gl.getUniformLocation(thingProg, "u_px"),
    food: gl.getUniformLocation(thingProg, "u_food"),
    foodHi: gl.getUniformLocation(thingProg, "u_foodHi"),
    wall: gl.getUniformLocation(thingProg, "u_wall"),
    wallHi: gl.getUniformLocation(thingProg, "u_wallHi"),
    nestFill: gl.getUniformLocation(thingProg, "u_nestFill"),
    nestCore: gl.getUniformLocation(thingProg, "u_nestCore"),
    col0: gl.getUniformLocation(thingProg, "u_col0"),
    col1: gl.getUniformLocation(thingProg, "u_col1"),
    pulse: gl.getUniformLocation(thingProg, "u_pulse"),
  };

  const uAnt = {
    view: gl.getUniformLocation(antProg, "u_view"),
    scale: gl.getUniformLocation(antProg, "u_scale"),
    selectedId: gl.getUniformLocation(antProg, "u_selectedId"),
    col0: gl.getUniformLocation(antProg, "u_col0"),
    col0Accent: gl.getUniformLocation(antProg, "u_col0Accent"),
    col1: gl.getUniformLocation(antProg, "u_col1"),
    col1Accent: gl.getUniformLocation(antProg, "u_col1Accent"),
    morsel: gl.getUniformLocation(antProg, "u_morsel"),
    reticle: gl.getUniformLocation(antProg, "u_reticle"),
  };

  const uOverlay = {
    view: gl.getUniformLocation(overlayProg, "u_view"),
    px: gl.getUniformLocation(overlayProg, "u_px"),
    center: gl.getUniformLocation(overlayProg, "u_center"),
    radius: gl.getUniformLocation(overlayProg, "u_radius"),
    color: gl.getUniformLocation(overlayProg, "u_color"),
    dashed: gl.getUniformLocation(overlayProg, "u_dashed"),
  };

  let curCapacity = maxAnts;
  let uploadedVersion = -1;

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.viewport(0, 0, canvas.width, canvas.height);

  return {
    backend: "webgl2",
    rendererInfo,
    isSoftware,

    resize(cssW, cssH, dpr) {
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
        timeSec,
      } = frame;

      const pal = theme === "dark" ? PALETTES.dark : PALETTES.light;
      const showFood = scentMode === "both" || scentMode === "food" ? 1 : 0;
      const showHome = scentMode === "both" || scentMode === "home" ? 1 : 0;

      // Upload only what changed since the last draw. A new context starts with nothing uploaded.
      const changed = frame.version !== uploadedVersion;
      uploadedVersion = frame.version;

      if (changed && (showFood || showHome)) {
        // Pack the visible scent channels into the RGBA8 texture
        const nCells = FIELD_W * FIELD_H;
        for (let i = 0; i < nCells; i++) {
          const o = i << 2;
          if (showFood) {
            scentRGBA[o] = field0Food[i];
            scentRGBA[o + 2] = hasColony1 ? field1Food[i] : 0;
          }
          if (showHome) {
            scentRGBA[o + 1] = field0Home[i];
            scentRGBA[o + 3] = hasColony1 ? field1Home[i] : 0;
          }
        }
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, scentTex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FIELD_W, FIELD_H, gl.RGBA, gl.UNSIGNED_BYTE, scentRGBA);
      }

      const view = frame.view; // from camera.js
      const px = view.w / WORLD_W;

      // 1. Background + Scent pass
      gl.disable(gl.BLEND);
      gl.useProgram(scentProg);
      gl.bindVertexArray(scentVao);
      gl.uniform1i(uScent.scent, 0);
      gl.uniform3fv(uScent.bg, pal.bg);
      gl.uniform3fv(uScent.grid, pal.grid);
      gl.uniform3fv(uScent.food0, pal.foodScent0);
      gl.uniform3fv(uScent.home0, pal.homeScent0);
      gl.uniform3fv(uScent.food1, pal.foodScent1);
      gl.uniform3fv(uScent.home1, pal.homeScent1);
      gl.uniform1f(uScent.showFood, showFood);
      gl.uniform1f(uScent.showHome, showHome);
      gl.uniform1f(uScent.isDark, theme === "dark" ? 1 : 0);
      gl.uniform2f(uScent.worldSize, WORLD_W, WORLD_H);
      gl.uniform4f(uScent.view, view.x, view.y, view.w, view.h);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      gl.enable(gl.BLEND);

      // 2. Things pass (nests, walls, food)
      if (thingCount > 0) {
        gl.useProgram(thingProg);
        gl.bindVertexArray(thingVao);
        if (changed) {
          gl.bindBuffer(gl.ARRAY_BUFFER, thingInstBuf);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, things, 0, thingCount * THING_STRIDE);
        }
        gl.uniform4f(uThing.view, view.x, view.y, view.w, view.h);
        gl.uniform1f(uThing.px, px);
        gl.uniform3fv(uThing.food, pal.food);
        gl.uniform3fv(uThing.foodHi, pal.foodHi);
        gl.uniform3fv(uThing.wall, pal.wall);
        gl.uniform3fv(uThing.wallHi, pal.wallHi);
        gl.uniform3fv(uThing.nestFill, pal.nestFill);
        gl.uniform3fv(uThing.nestCore, pal.nestCore);
        gl.uniform3fv(uThing.col0, pal.col0);
        gl.uniform3fv(uThing.col1, pal.col1);
        gl.uniform1f(uThing.pulse, reducedMotion ? 0 : Math.sin(timeSec * 2.2) * 0.5 + 0.5);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, thingCount);
      }

      // 3. Ants instanced pass
      if (antCount > 0) {
        gl.useProgram(antProg);
        gl.bindVertexArray(antVao);
        if (changed) {
          gl.bindBuffer(gl.ARRAY_BUFFER, antInstBuf);
          if (antCount > curCapacity) {
            curCapacity = antCount;
            gl.bufferData(gl.ARRAY_BUFFER, curCapacity * ANT_STRIDE * 4, gl.DYNAMIC_DRAW);
          }
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, ants, 0, antCount * ANT_STRIDE);
        }
        gl.uniform4f(uAnt.view, view.x, view.y, view.w, view.h);
        // Scale ants subtly smaller when very dense (>2000) so individual headings remain legible
        const antScale = antCount > 2500 ? 0.85 : 1.15;
        gl.uniform1f(uAnt.scale, antScale);
        gl.uniform1f(uAnt.selectedId, selectedAnt ? selectedAnt.id : -1);
        gl.uniform3fv(uAnt.col0, pal.col0);
        gl.uniform3fv(uAnt.col0Accent, pal.col0Accent);
        gl.uniform3fv(uAnt.col1, pal.col1);
        gl.uniform3fv(uAnt.col1Accent, pal.col1Accent);
        gl.uniform3fv(uAnt.morsel, pal.morsel);
        gl.uniform3fv(uAnt.reticle, pal.reticle);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, antMeshVerts, antCount);
      }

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

  return {
    backend: "canvas2d",
    rendererInfo: "Canvas 2D software fallback",
    isSoftware: true,

    resize(cssW, cssH, dpr) {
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

      // 2. Things
      for (let i = 0; i < thingCount; i++) {
        const o = i * THING_STRIDE;
        const kind = things[o];
        const x = things[o + 1];
        const y = things[o + 2];
        const size = things[o + 3];
        const colony = things[o + 4];
        if (kind === 1) {
          const r = foodRadius(size);
          ctx.fillStyle = rgbCss(pal.food, 0.92);
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === 2) {
          ctx.fillStyle = rgbCss(pal.wall, 1);
          ctx.beginPath();
          ctx.arc(x, y, size, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === 3) {
          ctx.fillStyle = rgbCss(pal.nestFill, 0.96);
          ctx.beginPath();
          ctx.arc(x, y, size, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = rgbCss(colony < 0.5 ? pal.col0 : pal.col1, 0.85);
          ctx.lineWidth = 3;
          ctx.stroke();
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
export function createRenderer(canvas, maxAnts = 5000, onContext = () => {}) {
  let inner = null;
  try {
    inner = createWebGL2Renderer(canvas, maxAnts);
  } catch {
    // The canvas now belongs to WebGL and can never give a 2D context. Use a fresh one.
    const fresh = canvas.cloneNode(false);
    canvas.replaceWith(fresh);
    canvas = fresh;
  }
  if (!inner) return { ...createCanvas2DRenderer(canvas), canvas };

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
    resize(cssW, cssH, dpr) {
      size = [cssW, cssH, dpr];
      inner.resize(cssW, cssH, dpr);
      flat?.resize(cssW, cssH, dpr);
    },
    render(frame) {
      if (flat) flat.render(frame);
      else if (!lost) inner.render(frame);
    },
  };
}
