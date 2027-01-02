// Food heaps: one grain per unit of food, drawn with the same seed sprite the ants carry.
// Grain i sits at distance 2 * sqrt(i + 0.5) from the middle, which fills the engine's radius. Each
// load takes the outermost grain. See docs/graphics.md section 1.

import { THING_STRIDE } from "./engine.js";
import { createProgram, uniforms } from "./gl.js";
import { kindKey } from "./harvest.js";

export const MAX_GRAINS = 400; // per heap
export const GRAIN_FLOATS = 5; // x, y, size, angle, tone
const GRAIN_SIZE = 6.6; // width of the sprite cell in world units, so a grain is about 4.6 long
const GAP = 1.5; // ground colour round a heap, so neighbours stay apart
const GOLDEN = 2.39996;

// A repeatable number from 0 to 1 for grain i of the heap at (x, y)
function scatter(i, x, y) {
  let h = Math.imul((i + 1) ^ Math.imul(Math.round(x), 374761393) ^ Math.imul(Math.round(y), 668265263), 1274126177);
  h ^= h >>> 15;
  return (Math.imul(h, 2246822519) >>> 0) / 4294967296;
}

// The second food of Two harvests lies in a diamond-shaped heap of about the same area, so that the two
// differ by shape at any zoom. This is how far out a grain at angle `a` goes, against a round heap.
export function diamondReach(a) {
  return 1.25 / (Math.abs(Math.cos(a)) + Math.abs(Math.sin(a)));
}

export function heapRadius(amount) {
  return Math.min(40, Math.max(4, 2 * Math.sqrt(amount)));
}

/**
 * The instances for every heap, in draw order: a shadow, a gap disc, then grains from the outside
 * in. A disc has a negative size (its radius), and angle 1 for the shadow, 0 for the gap, 2 for the outline of a
 * diamond heap.
 */
// A grain of the second food (Two harvests) has its tone below zero: the shader draws it as a diamond.
export function layHeaps(things, thingCount, kinds) {
  const out = [];
  for (let t = 0; t < thingCount; t++) {
    const o = t * THING_STRIDE;
    const amount = things[o + 3];
    // Dead caterpillar parts read as kind 1 with colony -3: drawn by caterpillar.js, not as seed heaps.
    if (things[o] !== 1 || amount < 1 || things[o + 4] === -3) continue;
    const x = things[o + 1];
    const y = things[o + 2];
    const radius = heapRadius(amount);
    const grains = Math.min(MAX_GRAINS, Math.floor(amount));
    const side = kinds?.[t] === 2 ? -1 : 1;
    // The round shadow and gap would show through a diamond's sides. A diamond heap gets an outline instead,
    // which still shows its shape when the grains are too small to.
    if (side > 0) {
      out.push(x + 1.2, y + 1.8, -(radius + 0.6), 1, 1);
      out.push(x, y, -(radius + GAP), 0, 1);
    } else {
      out.push(x, y, -(radius * 1.25 + 3), 2, 1);
    }
    for (let i = grains - 1; i >= 0; i--) {
      const a = i * GOLDEN + x;
      const r = 2 * Math.sqrt(i + 0.5) * (side < 0 ? diamondReach(a) : 1);
      // Lighter towards the middle, so a heap reads as a mound
      const tone = 0.86 + 0.22 * (1 - Math.sqrt(i / grains)) + 0.12 * (scatter(i, y, x) - 0.5);
      out.push(x + r * Math.cos(a), y + r * Math.sin(a), GRAIN_SIZE, scatter(i, x, y) * Math.PI * 2, side * tone);
    }
  }
  return Float32Array.from(out);
}

const VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_grain; // x, y, size, angle
layout(location = 1) in float a_tone;
uniform vec4 u_view;
out vec2 v_uv;
out vec2 v_disc;
flat out vec2 v_dir;
flat out float v_size;
flat out float v_kind;  // 0 grain, 1 gap disc, 2 shadow, 3 diamond outline
flat out float v_tone;

void main() {
  const vec2 CORNER[6] = vec2[6](
    vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0),
    vec2(0.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0)
  );
  vec2 corner = CORNER[gl_VertexID];
  bool disc = a_grain.z < 0.0;
  vec2 dir = vec2(cos(a_grain.w), sin(a_grain.w));
  vec2 world;
  if (disc) {
    v_uv = vec2(0.0);
    v_disc = (corner * 2.0 - 1.0) * (1.0 - a_grain.z);
    world = a_grain.xy + v_disc;
  } else {
    // Only the part of the cell the grain reaches
    v_uv = mix(vec2(0.08, 0.18), vec2(0.92, 0.82), corner);
    v_disc = vec2(0.0);
    vec2 local = (v_uv - 0.5) * a_grain.z;
    world = a_grain.xy + vec2(local.x * dir.x - local.y * dir.y, local.x * dir.y + local.y * dir.x);
  }
  v_dir = dir;
  v_size = a_grain.z;
  v_kind = disc ? (a_grain.w > 1.5 ? 3.0 : a_grain.w > 0.5 ? 2.0 : 1.0) : 0.0;
  v_tone = a_tone;
  gl_Position = vec4(
    (world.x - u_view.x) / u_view.z * 2.0 - 1.0,
    1.0 - (world.y - u_view.y) / u_view.w * 2.0,
    0.0, 1.0
  );
}`;

const FS = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec2 v_disc;
flat in vec2 v_dir;
flat in float v_size;
flat in float v_kind;
flat in float v_tone;
uniform sampler2D u_small;
uniform vec3 u_fill;
uniform vec3 u_edge;
uniform vec3 u_ground;
uniform float u_edgeMix; // how strong the dark edge is: less when a grain is a few pixels
uniform float u_shine;
uniform float u_shadow;
uniform vec3 u_fill2;
uniform vec3 u_edge2;
uniform float u_line; // width of a diamond outline, in world units
out vec4 outColor;

void main() {
  if (v_kind > 2.5) {
    float inside = (-v_size - abs(v_disc.x) - abs(v_disc.y)) * 0.707;
    float a = smoothstep(-0.5, 0.5, inside) * (1.0 - smoothstep(u_line - 0.5, u_line + 0.5, inside));
    if (a < 0.004) discard;
    outColor = vec4(u_edge2, 1.0) * a;
    return;
  }
  if (v_kind > 0.5) {
    if (v_kind > 1.5 && u_shadow < 0.5) discard;
    float radius = -v_size;
    float soft = v_kind > 1.5 ? 2.5 : 1.4;
    float a = 1.0 - smoothstep(radius - soft, radius + 0.5, length(v_disc));
    outColor = v_kind > 1.5 ? vec4(0.0, 0.0, 0.0, 0.16 * a) : vec4(u_ground, 1.0) * (0.72 * a);
    return;
  }
  if (v_tone < 0.0) {
    vec2 p = v_uv - 0.5;
    float d = abs(p.x) / 0.40 + abs(p.y) / 0.31;
    float shape = 1.0 - smoothstep(0.9, 1.0, d);
    if (shape < 0.004) discard;
    vec3 face = u_fill2 * -v_tone * (p.x + p.y < 0.0 ? 1.15 : 0.9);
    outColor = vec4(mix(face, u_edge2, u_edgeMix * smoothstep(0.55, 0.85, d)), 1.0) * shape;
    return;
  }
  // Cell 3 of the small sheet, the seed
  vec2 uv = (vec2(3.0, 0.0) + v_uv) / vec2(8.0, 2.0);
  vec3 surface = texture(u_small, uv).rgb;
  vec2 right = uv + vec2(0.5, 0.0);
  float cover = texture(u_small, right).r;
  float inner = texture(u_small, right, 1.2).r;

  vec2 n = surface.rg * 2.0 - 1.0;
  n = vec2(n.x * v_dir.x - n.y * v_dir.y, n.x * v_dir.y + n.y * v_dir.x);
  vec3 N = vec3(n, sqrt(max(0.0, 1.0 - dot(n, n))));
  float light = (0.5 + 0.5 * surface.b) * (0.68 + 0.5 * max(dot(N, vec3(-0.5, -0.62, 0.6)), 0.0));
  vec3 col = u_fill * light * v_tone;
  col = mix(col, u_edge, u_edgeMix * (1.0 - smoothstep(0.45, 0.85, inner)));
  col += u_shine * 0.35 * pow(max(dot(N, vec3(-0.28, -0.35, 0.89)), 0.0), 24.0);
  if (cover < 0.004) discard;
  outColor = vec4(col, 1.0) * cover;
}`;

/** `seedSheet()` gives the small sheet's texture, or nothing while it loads. */
export function createFoodPass(gl, seedSheet) {
  const prog = createProgram(gl, VS, FS);
  const u = uniforms(gl, prog, ["u_view", "u_small", "u_fill", "u_edge", "u_ground", "u_edgeMix", "u_shine", "u_shadow",
    "u_fill2", "u_edge2", "u_line"]);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (const [at, size, offset] of [[0, 4, 0], [1, 1, 16]]) {
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, GRAIN_FLOATS * 4, offset);
    gl.vertexAttribDivisor(at, 1);
  }
  gl.bindVertexArray(null);

  let version = -1;
  let laid = "";
  let count = 0;

  return {
    draw(frame, pal, pxPerUnit) {
      const { things, thingCount, view, thingKinds } = frame;
      if (frame.version !== version) {
        version = frame.version;
        let key = "";
        for (let o = 0; o < thingCount * THING_STRIDE; o += THING_STRIDE) {
          if (things[o] === 1 && things[o + 4] !== -3) {
            key += `${things[o + 1]},${things[o + 2]},${Math.floor(things[o + 3])};`;
          }
        }
        key += kindKey(thingKinds, thingCount, things);
        // Heaps change far less often than ticks pass
        if (key !== laid) {
          laid = key;
          const data = layHeaps(things, thingCount, thingKinds);
          count = data.length / GRAIN_FLOATS;
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        }
      }
      const sheet = seedSheet();
      if (!count || !sheet) return;
      const q = frame.quality;
      const allowShine = q ? q.shine !== false : true;
      const allowShadows = q ? q.shadows !== false : true;
      const px = GRAIN_SIZE * pxPerUnit; // cell width on screen
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, sheet);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(u.u_small, 1);
      gl.uniform4f(u.u_view, view.x, view.y, view.w, view.h);
      gl.uniform3fv(u.u_fill, pal.foodFill);
      gl.uniform3fv(u.u_edge, pal.foodEdge);
      gl.uniform3fv(u.u_fill2, pal.food2Fill);
      gl.uniform3fv(u.u_edge2, pal.food2Edge);
      gl.uniform3fv(u.u_ground, pal.ground);
      // At least about 2 screen pixels, on a phone too
      gl.uniform1f(u.u_line, Math.max(2.5, 2 / pxPerUnit));
      gl.uniform1f(u.u_edgeMix, Math.min(1, Math.max(0.45, px / 24)));
      gl.uniform1f(u.u_shine, allowShine && px > 40 ? 1 : 0);
      gl.uniform1f(u.u_shadow, allowShadows ? 1 : 0);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    },
  };
}
