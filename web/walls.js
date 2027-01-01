// Walls drawn as rows of fitted stones (docs/graphics.md). Only drawing: ants stop at the real circles.
// Stones, their colours and the broken edge are fixed to world positions, so nothing moves with the camera,
// and a wall that gets a neighbour keeps its stones. WebGL2 and Canvas 2D use the same numbers.

import { createProgram, uniforms } from "./gl.js";

export const STONE = 17; // world units between stones
export const NOTCH = 1.5; // how far a bridge or the broken edge may leave the circles, world units
export const MAX_SEGMENTS = 256 + 2048; // walls, then bridges
export const SEGMENT_STRIDE = 5; // ax, ay, bx, by, radius
const FACET = 7; // length of one straight-ish piece of edge
const INSIDE = 24, OUTSIDE = 8; // range of the stored distance, world units
const SHADOW = [2.4, 3.2]; // down-right, away from the light
const LIGHT = [-0.62, -0.78];
const TAU = Math.PI * 2;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** A repeatable number from 0 to 1 for a whole-number cell. The shader has the same one. */
export function cellHash(i, j, salt) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(salt, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The middle of the stone in cell (i, j). Every other row is shifted, as in laid stone. */
export function stoneSeed(i, j) {
  return [(i + (j & 1) * 0.5 + 0.1 + 0.8 * cellHash(i, j, 0)) * STONE, (j + 0.15 + 0.7 * cellHash(i, j, 1)) * STONE];
}

/** Colour of a stone as factors on the wall colour: lightness, warm or cool, now and then a little moss. */
export function stoneTint(i, j) {
  const light = 1.11 + (cellHash(i, j, 2) - 0.5) * 0.2, warm = cellHash(i, j, 3) - 0.3;
  const moss = cellHash(i, j, 4) >= 0.88 ? 1 : 0;
  return [light * (1 + warm * 0.08 - moss * 0.03), light * (1 + moss * 0.02), light * (1 - warm * 0.1 - moss * 0.07)];
}

// Straight pieces between random values: an angular edge
function facet(x, y) {
  const u = x / FACET, v = y / FACET, i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j;
  const top = cellHash(i, j, 5) * (1 - fx) + cellHash(i + 1, j, 5) * fx;
  const bottom = cellHash(i, j + 1, 5) * (1 - fx) + cellHash(i + 1, j + 1, 5) * fx;
  return top * (1 - fy) + bottom * fy;
}

/**
 * Every wall as a segment of no length, then a bridge for each pair that overlaps, which fills the notch
 * between the two circles by at most NOTCH.
 */
export function wallSegments(walls, count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const x = walls[i * 3], y = walls[i * 3 + 1];
    out.push(x, y, x, y, walls[i * 3 + 2]);
  }
  for (let i = 0; i < count; i++) {
    const ax = walls[i * 3], ay = walls[i * 3 + 1], a = walls[i * 3 + 2];
    for (let j = i + 1; j < count && out.length < MAX_SEGMENTS * SEGMENT_STRIDE; j++) {
      const bx = walls[j * 3], by = walls[j * 3 + 1], b = walls[j * 3 + 2];
      const d = Math.hypot(bx - ax, by - ay);
      if (d >= a + b || d <= Math.abs(a - b)) continue;
      const along = (d * d + a * a - b * b) / (2 * d);
      const half = Math.sqrt(Math.max(0, a * a - along * along)); // half the chord where the circles cross
      out.push(ax, ay, bx, by, Math.min(a, b, half + NOTCH));
    }
  }
  return Float32Array.from(out);
}

// The stone cells that fit in this table, from -CELL_EDGE in both directions: the world and a margin
export const CELLS_X = 96, CELLS_Y = 64, CELL_EDGE = 8;

/** How far (x, y) is from the walls and bridges; below zero inside. */
function distance(segments, x, y) {
  let best = Infinity;
  for (let o = 0; o < segments.length; o += SEGMENT_STRIDE) {
    const ax = segments[o], ay = segments[o + 1], dx = segments[o + 2] - ax, dy = segments[o + 3] - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t) - segments[o + 4]);
  }
  return best;
}

/**
 * The cells that have a stone: its middle lies inside the walls, so the edge never cuts it to a sliver and
 * its neighbours take the room instead. Every wall keeps at least the stone nearest its middle.
 */
export function keptStones(walls, count, segments = wallSegments(walls, count)) {
  const kept = new Uint8Array(CELLS_X * CELLS_Y), seen = new Set();
  const index = (i, j) => (j + CELL_EDGE) * CELLS_X + i + CELL_EDGE;
  for (let w = 0; w < count; w++) {
    const x = walls[w * 3], y = walls[w * 3 + 1], r = walls[w * 3 + 2];
    let nearest = -1, least = Infinity;
    for (let j = Math.floor((y - r) / STONE) - 1; j <= Math.floor((y + r) / STONE) + 1; j++) {
      for (let i = Math.floor((x - r) / STONE) - 1; i <= Math.floor((x + r) / STONE) + 1; i++) {
        const at = index(i, j);
        if (i < -CELL_EDGE || j < -CELL_EDGE || i >= CELLS_X - CELL_EDGE || j >= CELLS_Y - CELL_EDGE) continue;
        const [sx, sy] = stoneSeed(i, j), away = Math.hypot(sx - x, sy - y);
        if (away < least) { least = away; nearest = at; }
        if (seen.has(at) || away > r + STONE) continue;
        seen.add(at);
        if (distance(segments, sx, sy) <= -1) kept[at] = 255;
      }
    }
    if (nearest >= 0 && least > r - 1) kept[nearest] = 255;
  }
  return kept;
}

// ---------------------------------------------------------------- WebGL2

// First pass: the distance to the union of all segments, kept as the largest value of "how deep".
const FIELD_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_ends;
layout(location = 2) in float a_radius;
uniform vec4 u_view;
out vec2 v_world;
flat out vec4 v_ends;
flat out float v_radius;
void main() {
  vec2 axis = a_ends.zw - a_ends.xy;
  float len = length(axis), reach = a_radius + ${OUTSIDE}.0;
  vec2 u = len > 0.0 ? axis / len : vec2(1.0, 0.0);
  float along = mix(-reach, len + reach, a_corner.x * 0.5 + 0.5);
  vec2 world = a_ends.xy + u * along + vec2(-u.y, u.x) * a_corner.y * reach;
  v_world = world; v_ends = a_ends; v_radius = a_radius;
  vec2 at = (world - u_view.xy) / u_view.zw;
  gl_Position = vec4(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0);
}`;

const FIELD_FS = `#version 300 es
precision highp float;
in vec2 v_world;
flat in vec4 v_ends;
flat in float v_radius;
out vec4 outColor;
void main() {
  vec2 pa = v_world - v_ends.xy, ba = v_ends.zw - v_ends.xy;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  float d = length(pa - ba * h) - v_radius;
  outColor = vec4(clamp((${OUTSIDE}.0 - d) / ${INSIDE + OUTSIDE}.0, 0.0, 1.0));
}`;

// Second pass: every pixel is shaded once, however many walls cover it.
const STONE_VS = `#version 300 es
precision highp float;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const STONE_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D u_field, u_kept;
uniform vec4 u_view;
uniform vec2 u_size; // canvas, device pixels
uniform vec3 u_wall, u_joint;
uniform float u_px, u_rim, u_shadowAlpha, u_crack, u_grit;
out vec4 outColor;

float hash(ivec2 c, int salt) {
  uint h = uint(c.x) * 374761393u ^ uint(c.y) * 668265263u ^ uint(salt) * 1440662683u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return float(h ^ (h >> 16)) / 4294967296.0;
}
// Distance to the walls: below zero inside
float field(vec2 world) {
  vec2 uv = (world - u_view.xy) / u_view.zw;
  return ${OUTSIDE}.0 - texture(u_field, vec2(uv.x, 1.0 - uv.y)).r * ${INSIDE + OUTSIDE}.0;
}
float noise(vec2 p, int salt, bool smoothed) {
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  if (smoothed) f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i, salt), hash(i + ivec2(1, 0), salt), f.x),
    mix(hash(i + ivec2(0, 1), salt), hash(i + ivec2(1, 1), salt), f.x), f.y);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  vec2 p = u_view.xy + vec2(uv.x, 1.0 - uv.y) * u_view.zw;
  float depth = field(p), aa = 0.7 / u_px;
  float shade = u_shadowAlpha * (1.0 - smoothstep(-2.5, 3.5, field(p - vec2(${SHADOW[0]}, ${SHADOW[1]}))));
  if (depth > ${NOTCH} + aa) {
    if (shade < 0.004) discard;
    outColor = vec4(0.0, 0.0, 0.0, shade); return;
  }

  // The nearest stone, and how far the joint to the next one is
  vec2 q = p + (vec2(noise(p / 5.0, 13, true), noise(p / 5.0, 14, true)) - 0.5) * 2.4; // uneven joints
  int row = int(floor(q.y / ${STONE}.0));
  float d1 = 1e9;
  vec2 r1 = vec2(0.0);
  ivec2 id = ivec2(0);
  vec2 seeds[9];
  for (int j = -1; j <= 1; j++) {
    int y = row + j;
    float shift = float(y & 1) * 0.5;
    int col = int(floor(q.x / ${STONE}.0 - shift));
    for (int i = -1; i <= 1; i++) {
      ivec2 c = ivec2(col + i, y);
      vec2 jitter = vec2(shift + 0.1 + 0.8 * hash(c, 0), 0.15 + 0.7 * hash(c, 1));
      vec2 seed = (vec2(c) + jitter) * ${STONE}.0;
      vec2 r = seed - q;
      bool stone = texelFetch(u_kept, c + ${CELL_EDGE}, 0).r > 0.5;
      float d = dot(r, r) + (stone ? 0.0 : 1e6); // a cell without a stone counts only if no other is near
      seeds[(j + 1) * 3 + i + 1] = stone ? r : vec2(1e4);
      if (d < d1) { d1 = d; r1 = r; id = c; }
    }
  }
  // The distance to the nearest joint, with rounded corners
  float joint = 8.0;
  vec2 across = vec2(0.0); // towards the near joints, blended so that the light has no seams
  for (int k = 0; k < 9; k++) {
    vec2 diff = seeds[k] - r1;
    float len = length(diff);
    if (len < 0.01 || len > 1e3) continue;
    float e = dot(0.5 * (seeds[k] + r1), diff / len);
    across += diff / len * exp(-e * 0.8);
    float h = clamp(0.5 + 0.5 * (e - joint) / 3.0, 0.0, 1.0);
    joint = mix(e, joint, h) - 3.0 * h * (1.0 - h);
  }

  // The broken edge: straight-ish pieces, with a nick where a joint reaches it. A stone's own number is left
  // out on purpose: a step in the edge from one stone to the next leaves loose bits behind.
  float stand = (noise(p / ${FACET}.0, 5, false) - 0.5) * 2.4 + (1.0 - smoothstep(0.0, 3.0, joint)) * 0.9;
  float sd = depth + clamp(stand, -${NOTCH}, ${NOTCH});
  float cover = 1.0 - smoothstep(-aa, aa, sd);
  float alpha = cover + shade * (1.0 - cover);
  if (alpha < 0.004) discard;

  float light = 1.11 + (hash(id, 2) - 0.5) * 0.2, warm = hash(id, 3) - 0.3, moss = step(0.88, hash(id, 4));
  vec3 col = u_wall * light * vec3(1.0 + warm * 0.08 - moss * 0.03, 1.0 + moss * 0.02, 1.0 - warm * 0.1 - moss * 0.07);
  across /= max(length(across), 1e-6);
  vec2 lamp = vec2(${LIGHT[0]}, ${LIGHT[1]});
  // Each stone is a rough dome: a tilted face, and an edge that catches or loses the light
  col *= 1.0 + dot(-r1 / ${STONE}.0, lamp) * 0.3;
  float width = max(0.5, 0.6 / u_px);
  float bevel = 1.0 - smoothstep(width, width + 3.2, joint);
  col *= 1.0 + dot(across, lamp) * bevel * 0.3;
  // The whole wall: lit along the upper left, darker along the lower right
  vec2 slope = vec2(field(p + vec2(2.0, 0.0)) - field(p - vec2(2.0, 0.0)),
    field(p + vec2(0.0, 2.0)) - field(p - vec2(0.0, 2.0)));
  col *= 1.0 + dot(slope / max(length(slope), 1e-3), lamp) * smoothstep(-8.0, -1.0, sd) * 0.24;
  if (u_crack > 0.01) {
    col *= 1.0 + (noise(p / 4.0, 7, true) - 0.5) * 0.16 * u_crack;
    float vein = abs(noise(p / 8.0 + vec2(noise(p / 4.0, 8, true), 0.0) * 0.25, 9, false) - 0.5);
    float seen = smoothstep(0.62, 0.74, noise(p / 11.0, 10, true)) * u_crack;
    col = mix(col, u_joint, (1.0 - smoothstep(0.004, 0.004 + max(0.016, 0.1 / u_px), vein)) * seen * 0.55);
  }
  if (u_grit > 0.01) {
    float g1 = noise(p * 0.7, 11, true) - 0.5, g2 = noise(mat2(0.8, 0.6, -0.6, 0.8) * p * 1.5, 12, true);
    col *= 1.0 + (g1 * 0.12 + smoothstep(0.75, 0.95, g2) * 0.09 - smoothstep(0.75, 0.95, 1.0 - g2) * 0.1) * u_grit;
  }
  col = mix(col, u_joint, (1.0 - smoothstep(width - aa, width + aa, joint)) * 0.85);
  col = mix(col, u_joint, smoothstep(-u_rim - aa, -u_rim + aa, sd) * 0.75);
  outColor = vec4(col * cover, alpha); // premultiplied: the shadow under it is black
}`;

const jointColor = (outline) => outline.map((c) => c * 0.84);
// In the dark the stones are dimmed, so that food and ants stay the bright things
export const stoneColor = (pal, theme) => pal.wall.map((c) => c * (theme === "dark" ? 0.8 : 1));

/**
 * `draw` takes the walls as [x, y, radius] with a number that changes when they do. The distance image is
 * half the canvas each way and is drawn again only when the walls or the view change.
 */
export function createWallPass(gl) {
  const fieldProg = createProgram(gl, FIELD_VS, FIELD_FS);
  const stoneProg = createProgram(gl, STONE_VS, STONE_FS);
  const uField = uniforms(gl, fieldProg, ["u_view"]);
  const u = uniforms(gl, stoneProg, ["u_field", "u_view", "u_size", "u_wall", "u_joint", "u_px", "u_rim",
    "u_shadowAlpha", "u_crack", "u_grit", "u_kept"]);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (const [at, size, offset] of [[1, 4, 0], [2, 1, 16]]) {
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, SEGMENT_STRIDE * 4, offset);
    gl.vertexAttribDivisor(at, 1);
  }
  const empty = gl.createVertexArray();
  gl.bindVertexArray(null);

  const texture = gl.createTexture();
  const target = gl.createFramebuffer();
  const UNIT = 5; // no other pass uses it
  gl.activeTexture(gl.TEXTURE0 + UNIT);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
    gl.texParameteri(gl.TEXTURE_2D, name, value);
  }
  const cells = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + UNIT + 1);
  gl.bindTexture(gl.TEXTURE_2D, cells);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.activeTexture(gl.TEXTURE0);

  let revision = -1, count = 0, drawn = "", size = "", box = [0, 0, 0, 0];

  function upload(walls, wallCount) {
    const segments = wallSegments(walls, wallCount);
    count = segments.length / SEGMENT_STRIDE;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, segments, gl.DYNAMIC_DRAW);
    gl.activeTexture(gl.TEXTURE0 + UNIT + 1);
    gl.bindTexture(gl.TEXTURE_2D, cells);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, CELLS_X, CELLS_Y, 0, gl.RED, gl.UNSIGNED_BYTE,
      keptStones(walls, wallCount, segments));
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < wallCount; i++) {
      const x = walls[i * 3], y = walls[i * 3 + 1], reach = walls[i * 3 + 2] + 8;
      box = [Math.min(box[0], x - reach), Math.min(box[1], y - reach),
        Math.max(box[2], x + reach), Math.max(box[3], y + reach)];
    }
  }

  return {
    draw({ walls, wallCount, version, view, theme, pal, pxPerUnit, rim, detail, shadows }) {
      if (version !== revision) {
        revision = version;
        upload(walls, wallCount);
        drawn = "";
      }
      if (!wallCount) return;
      const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
      const w = Math.ceil(width / 2), h = Math.ceil(height / 2);
      gl.activeTexture(gl.TEXTURE0 + UNIT);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      if (size !== `${w} ${h}`) {
        size = `${w} ${h}`;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        drawn = "";
      }
      const key = `${view.x} ${view.y} ${view.w} ${view.h}`;
      if (key !== drawn) {
        drawn = key;
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(fieldProg);
        gl.bindVertexArray(vao);
        gl.uniform4f(uField.u_view, view.x, view.y, view.w, view.h);
        gl.blendEquation(gl.MAX);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
        gl.blendEquation(gl.FUNC_ADD);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, width, height);
      }
      const sx = width / view.w, sy = height / view.h;
      const x0 = clamp(Math.floor((box[0] - view.x) * sx), 0, width);
      const x1 = clamp(Math.ceil((box[2] - view.x) * sx), 0, width);
      const y0 = clamp(Math.floor(height - (box[3] - view.y) * sy), 0, height);
      const y1 = clamp(Math.ceil(height - (box[1] - view.y) * sy), 0, height);
      if (x1 > x0 && y1 > y0) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(x0, y0, x1 - x0, y1 - y0);
        gl.useProgram(stoneProg);
        gl.bindVertexArray(empty);
        gl.uniform1i(u.u_field, UNIT);
        gl.uniform1i(u.u_kept, UNIT + 1);
        gl.uniform4f(u.u_view, view.x, view.y, view.w, view.h);
        gl.uniform2f(u.u_size, width, height);
        gl.uniform3fv(u.u_wall, stoneColor(pal, theme));
        gl.uniform3fv(u.u_joint, jointColor(pal.wallOutline));
        gl.uniform1f(u.u_px, pxPerUnit);
        gl.uniform1f(u.u_rim, rim);
        gl.uniform1f(u.u_shadowAlpha, shadows ? pal.wallShadow : 0);
        gl.uniform1f(u.u_crack, detail.crack);
        gl.uniform1f(u.u_grit, detail.grit);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.disable(gl.SCISSOR_TEST);
      }
      gl.activeTexture(gl.TEXTURE0);
    },
  };
}

// ---------------------------------------------------------------- Canvas 2D

/** The broken outline of all walls: one polygon a circle and one strip a bridge, all turning the same way. */
function outlinePath(segments, wallCount) {
  const path = new Path2D();
  const rough = (x, y, nx, ny, first) => {
    const out = (facet(x, y) - 0.5) * 2.4;
    path[first ? "moveTo" : "lineTo"](x + nx * out, y + ny * out);
  };
  for (let o = 0; o < segments.length; o += SEGMENT_STRIDE) {
    const ax = segments[o], ay = segments[o + 1], bx = segments[o + 2], by = segments[o + 3], r = segments[o + 4];
    if (o < wallCount * SEGMENT_STRIDE) {
      const n = Math.max(10, Math.ceil((TAU * r) / FACET));
      for (let k = 0; k < n; k++) {
        const c = Math.cos((TAU * k) / n), s = Math.sin((TAU * k) / n);
        rough(ax + c * r, ay + s * r, c, s, k === 0);
      }
    } else {
      const d = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / d, uy = (by - ay) / d, n = Math.ceil(d / FACET);
      for (const [side, from] of [[1, 0], [-1, 1]]) {
        const nx = uy * side, ny = -ux * side;
        for (let k = 0; k <= n; k++) {
          const t = Math.abs(from - k / n);
          rough(ax + (bx - ax) * t + nx * r, ay + (by - ay) * t + ny * r, nx, ny, side === 1 && k === 0);
        }
      }
    }
    path.closePath();
  }
  return path;
}

/** The outline of the stone in cell (i, j) as [x, y] corners: a square cut by the joint to each neighbour. */
export function stoneShape(i, j, has = () => true) {
  const [x, y] = stoneSeed(i, j), s = STONE * 2;
  let corners = [[x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s]];
  for (let dj = -2; dj <= 2; dj++) {
    for (let di = -2; di <= 2; di++) {
      if ((!di && !dj) || !has(i + di, j + dj)) continue;
      const [nx, ny] = stoneSeed(i + di, j + dj);
      const ax = nx - x, ay = ny - y, len = Math.hypot(ax, ay);
      const over = ([px, py]) => ((px - (x + nx) / 2) * ax + (py - (y + ny) / 2) * ay) / len;
      const next = [];
      corners.forEach((from, k) => {
        const to = corners[(k + 1) % corners.length], a = over(from), b = over(to);
        if (a <= 0) next.push(from);
        const t = a / (a - b);
        if (a <= 0 !== b <= 0) next.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
      });
      corners = next;
    }
  }
  return corners;
}

function stonesOf(kept) {
  const has = (i, j) => kept[(j + CELL_EDGE) * CELLS_X + i + CELL_EDGE] > 0;
  const stones = [];
  for (let at = 0; at < kept.length; at++) {
    if (!kept[at]) continue;
    const i = (at % CELLS_X) - CELL_EDGE, j = Math.floor(at / CELLS_X) - CELL_EDGE;
    const [x, y] = stoneSeed(i, j);
    stones.push({ x, y, corners: stoneShape(i, j, has), tint: stoneTint(i, j) });
  }
  return stones;
}

const css = (c, f = [1, 1, 1]) => `rgb(${c.map((v, i) => Math.round(clamp(v * f[i], 0, 1) * 255)).join(",")})`;

/** `draw` keeps a picture of the walls the size of the canvas and makes it again only when needed. */
export function createWallLayer() {
  const layer = document.createElement("canvas");
  const g = layer.getContext("2d");
  const sheet = document.createElement("canvas");
  const s = sheet.getContext("2d");
  let revision = -1, drawn = "", path = null, stones = [];

  function paint({ view, theme, pal, pxPerUnit, rim, detail, shadows }) {
    const base = stoneColor(pal, theme);
    const joint = css(jointColor(pal.wallOutline));
    const sx = layer.width / view.w, sy = layer.height / view.h;
    const place = (dx = 0, dy = 0) => g.setTransform(sx, 0, 0, sy, (dx - view.x) * sx, (dy - view.y) * sy);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, layer.width, layer.height);
    if (shadows) {
      g.fillStyle = `rgba(0,0,0,${pal.wallShadow * 0.55})`;
      for (const part of [0.6, 1.1]) {
        place(SHADOW[0] * part, SHADOW[1] * part);
        g.fill(path);
      }
    }
    place();
    g.lineJoin = "round";
    g.strokeStyle = joint;
    g.lineWidth = rim * 1.4;
    g.stroke(path);
    g.fillStyle = joint;
    g.fill(path);

    // The stones go on their own canvas and are then cut to the outline once: a clip for each stone is slow.
    s.setTransform(1, 0, 0, 1, 0, 0);
    s.globalCompositeOperation = "source-over";
    s.clearRect(0, 0, sheet.width, sheet.height);
    s.setTransform(sx, 0, 0, sy, -view.x * sx, -view.y * sy);
    s.lineCap = "round";
    const gap = Math.max(0.5, 0.5 / pxPerUnit);
    const between = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const line = (from, to, style, width) => {
      s.strokeStyle = style;
      s.lineWidth = width;
      s.beginPath();
      s.moveTo(...from);
      s.lineTo(...to);
      s.stroke();
    };
    for (const stone of stones) {
      if (stone.x + STONE * 2 < view.x || stone.x - STONE * 2 > view.x + view.w ||
        stone.y + STONE * 2 < view.y || stone.y - STONE * 2 > view.y + view.h) continue;
      const shrink = (by) => stone.corners.map(([x, y]) => {
        const keep = Math.max(0, 1 - by / (Math.hypot(x - stone.x, y - stone.y) || 1));
        return [stone.x + (x - stone.x) * keep, stone.y + (y - stone.y) * keep];
      });
      const face = shrink(gap * 1.2), bevel = shrink(gap * 1.2 + 1.2);
      s.beginPath();
      face.forEach((corner, k) => {
        const before = face[(k + face.length - 1) % face.length], after = face[(k + 1) % face.length];
        s.lineTo(...between(corner, before, 0.2));
        s.quadraticCurveTo(...corner, ...between(corner, after, 0.2));
      });
      s.closePath();
      s.fillStyle = css(base, stone.tint);
      s.fill();
      // Light and shade along the sides that face towards or away from the lamp
      bevel.forEach((from, k) => {
        const to = bevel[(k + 1) % bevel.length], dx = to[0] - from[0], dy = to[1] - from[1];
        const facing = (dy * LIGHT[0] - dx * LIGHT[1]) / (Math.hypot(dx, dy) || 1);
        const tone = facing > 0 ? `rgba(255,248,232,${0.26 * facing})` : `rgba(0,0,0,${-0.3 * facing})`;
        line(between(from, to, 0.25), between(to, from, 0.25), tone, 2);
      });
      const ix = Math.round(stone.x), iy = Math.round(stone.y);
      if (detail.crack > 0 && cellHash(ix, iy, 15) > 0.55) {
        const from = bevel[Math.floor(cellHash(ix, iy, 13) * bevel.length)];
        const bend = [(from[0] + stone.x) / 2 + 1.2, (from[1] + stone.y) / 2 - 0.8];
        s.globalAlpha = 0.5 * detail.crack;
        line(from, bend, joint, Math.max(0.3, 0.8 / pxPerUnit));
        line(bend, [stone.x, stone.y], joint, Math.max(0.2, 0.6 / pxPerUnit));
        s.globalAlpha = 1;
      }
      if (detail.grit > 0) {
        for (let k = 0; k < 9; k++) {
          s.fillStyle = k % 2 ? `rgba(255,255,255,${0.12 * detail.grit})` : `rgba(0,0,0,${0.16 * detail.grit})`;
          s.fillRect(stone.x + (cellHash(ix, iy, 16 + k) - 0.5) * STONE * 0.7,
            stone.y + (cellHash(ix, iy, 26 + k) - 0.5) * STONE * 0.7, 0.7, 0.7);
        }
      }
    }
    s.globalCompositeOperation = "destination-in";
    s.fill(path);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(sheet, 0, 0);
  }

  return {
    draw(ctx, options) {
      const { walls, wallCount, version, view, theme, pxPerUnit, shadows } = options;
      if (version !== revision) {
        revision = version;
        const segments = wallSegments(walls, wallCount);
        path = outlinePath(segments, wallCount);
        stones = stonesOf(keptStones(walls, wallCount, segments));
        drawn = "";
      }
      if (!wallCount) return;
      const { width, height } = ctx.canvas;
      const key = `${view.x} ${view.y} ${view.w} ${view.h} ${width} ${height} ${theme} ${pxPerUnit} ${shadows}`;
      if (key !== drawn) {
        drawn = key;
        layer.width = sheet.width = width;
        layer.height = sheet.height = height;
        paint(options);
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(layer, 0, 0);
      ctx.restore();
    },
  };
}
