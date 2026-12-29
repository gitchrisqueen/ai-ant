// Ants as lit sprites, one instance each: the body, and the seed it carries.
// The sheets hold surface direction, not colour, so one sheet serves both themes and colonies.

import { SHEETS } from "./sheets.js";
import { createMotion, antLength, PACKED, STRIDE_SHARE, MAX_PHASE_STEP } from "./motion.js";
import { createProgram, uniforms } from "./gl.js";

const ANT_UNITS = 12; // length of the ant in the sheet's own units
const CELL_UNITS = 16; // width of one ant cell
const SEED_CELL = 3;
const REST_CELL = 8;

const VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_path; // old x, old y, new x, new y
layout(location = 1) in vec4 a_pose; // old heading, turn, walk phase, flags

uniform vec4 u_view;
uniform float u_blend;
uniform float u_length;    // ant length in world units
uniform float u_stride;    // ground covered in one step cycle
uniform float u_still;     // 1: legs hold one pose
uniform float u_rest;      // how solid resting ants are
uniform float u_seedScale;
uniform vec2 u_offset;     // world units, for the shadow pass

out vec2 v_uv;
out vec2 v_local;          // ant units, +x forward
flat out vec2 v_heading;
flat out float v_mirror;
flat out float v_cell;
flat out float v_colony;
flat out float v_selected;
flat out float v_seed;
flat out float v_mark;
flat out float v_mood;
flat out float v_alpha;

void main() {
  int flags = int(a_pose.w + 0.5);
  int colony = flags & 1;
  int state = (flags >> 1) & 3;
  int variant = (flags >> 4) & 7;
  int mood = (flags >> 7) & 3;
  bool mark = gl_VertexID >= 12;
  bool seed = gl_VertexID >= 6 && !mark;
  bool carrying = state == 1;

  const vec2 CORNER[6] = vec2[6](
    vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0),
    vec2(0.0, 1.0), vec2(1.0, 0.0), vec2(1.0, 1.0)
  );
  // The quad covers only the part of the cell the shape can reach: about 40% fewer pixels to shade
  vec2 reach = mark ? vec2(0.0) : seed ? vec2(0.08, 0.18) : vec2(0.07, 0.16);
  vec2 uv = mix(reach, 1.0 - reach, CORNER[gl_VertexID % 6]);

  float heading = a_pose.x + a_pose.y * u_blend;
  vec2 dir = vec2(cos(heading), sin(heading));
  vec2 pos = mix(a_path.xy, a_path.zw, u_blend);

  // Walking: 16 steps from 8 cells, the second half mirrored, which swaps the leg groups
  float moved = min(length(a_path.zw - a_path.xy) / u_stride, ${MAX_PHASE_STEP});
  float phase = fract(a_pose.z - moved * (1.0 - u_blend));
  int step = u_still > 0.5 || mood == 2 ? 2 : int(phase * 16.0) % 16;
  int cell = step % 8;
  float mirror = step >= 8 ? -1.0 : 1.0;
  if (state == 2) {
    cell = ${REST_CELL};
    mirror = 1.0;
  }

  float unit = u_length / ${ANT_UNITS}.0 * (0.93 + 0.02 * float(variant));
  vec2 local = (uv - 0.5) * ${CELL_UNITS}.0;
  if (mark) {
    local = (uv - 0.5) * 9.0;
    mirror = 1.0;
  } else if (seed) {
    // Held at the jaws
    local = (uv - 0.5) * ${CELL_UNITS / 2}.0 * u_seedScale;
    cell = ${SEED_CELL};
    mirror = 1.0;
  } else if (mood == 1) {
    // Charging: stretched forward posture
    local *= vec2(1.18, 0.88);
  } else if (mood == 2) {
    // Biting: wide braced posture
    local *= vec2(0.94, 1.20);
  } else if (mood == 3) {
    // Fleeing: tucked compact posture
    local *= vec2(0.88, 0.84);
  }
  vec2 at = local;
  if (seed) at = local + vec2(5.8, 0.0);
  else if (mark) at = local + vec2(mood == 1 ? 8.8 : mood == 2 ? 6.5 : -8.4, 0.0);
  vec2 world = pos + unit * vec2(at.x * dir.x - at.y * dir.y, at.x * dir.y + at.y * dir.x) + u_offset * unit;

  v_uv = vec2(uv.x, mirror > 0.0 ? uv.y : 1.0 - uv.y);
  v_local = local;
  v_heading = dir;
  v_mirror = mirror;
  v_cell = float(cell);
  v_colony = float(colony);
  v_selected = float((flags >> 3) & 1);
  v_seed = seed ? 1.0 : 0.0;
  v_mark = mark ? 1.0 : 0.0;
  v_mood = float(mood);
  v_alpha = state == 2 ? max(u_rest, v_selected) : 1.0;

  vec2 clip = vec2(
    (world.x - u_view.x) / u_view.z * 2.0 - 1.0,
    1.0 - (world.y - u_view.y) / u_view.w * 2.0
  );
  bool hide = (seed && !carrying) || (mark && (mood == 0 || state == 2));
  gl_Position = hide ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(clip, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec2 v_uv;
in vec2 v_local;
flat in vec2 v_heading;
flat in float v_mirror;
flat in float v_cell;
flat in float v_colony;
flat in float v_selected;
flat in float v_seed;
flat in float v_mark;
flat in float v_mood;
flat in float v_alpha;

uniform sampler2D u_field;
uniform sampler2D u_close;
uniform sampler2D u_small;
uniform vec3 u_colA;
uniform vec3 u_colB;
uniform vec3 u_oval;       // colony B's mark
uniform vec3 u_seedFill;
uniform vec3 u_seedEdge;
uniform vec3 u_ground;
uniform vec3 u_reticle;
uniform float u_closeMix;  // 0 field sheet, 1 close sheet
uniform float u_shine;
uniform float u_rim;       // strength of the ground-coloured edge that parts crowded ants
uniform float u_gain;      // below 1 where the ant colours are already light, or they wash out
uniform float u_farRim;    // share of the rim kept at the field sheet's size
uniform float u_shadow;    // 1 in the shadow pass
out vec4 outColor;

// Left half of a sheet: direction and shade. Right half: coverage, material, leg.
vec2 cellUv(vec2 grid, float cell) {
  float col = mod(cell, grid.x);
  return (vec2(col, floor(cell / grid.x)) + v_uv) / vec2(grid.x * 2.0, grid.y);
}

// Blurred samples reach into the next cell, so they fade out before the edge of this one
float inside() {
  vec2 edge = min(v_uv, 1.0 - v_uv);
  return smoothstep(0.0, 0.07, min(edge.x, edge.y));
}

// Colour (premultiplied) of one sheet at this pixel
vec4 shade(sampler2D sheet, vec2 grid, float cell, vec3 base, bool close) {
  vec2 uv = cellUv(grid, cell);
  vec3 surface = texture(sheet, uv).rgb;
  vec3 mask = texture(sheet, uv + vec2(0.5, 0.0)).rgb;
  // The outer 2% of a cell is always empty. Cutting it stops filtering from reading the next cell
  float cover = mask.r * step(0.02, min(min(v_uv.x, v_uv.y), 1.0 - max(v_uv.x, v_uv.y)));
  float material = mask.g * 3.0;

  vec2 n = surface.rg * 2.0 - 1.0;
  n.y *= v_mirror;
  n = vec2(n.x * v_heading.x - n.y * v_heading.y, n.x * v_heading.y + n.y * v_heading.x);
  vec3 N = vec3(n, sqrt(max(0.0, 1.0 - dot(n, n))));
  float diffuse = max(dot(N, vec3(-0.5, -0.62, 0.6)), 0.0);
  float light = close ? (0.5 + 0.5 * surface.b) * (0.68 + 0.5 * diffuse) : 0.85 + 0.25 * diffuse;

  vec3 col = base;
  if (v_seed < 0.5) {
    if (v_colony > 0.5) {
      float oval = length((v_local + vec2(3.5, 0.0)) / vec2(2.5, 1.7));
      float limit = close ? 0.6 : 0.64;
      if (material > 1.5) col = mix(u_oval, col, smoothstep(limit - 0.05, limit + 0.05, oval));
    }
    if (material < 0.5) light *= 0.88;
  } else if (close) {
    // An edge round the seed
    float inner = texture(sheet, uv + vec2(0.5, 0.0), 1.6).r;
    col = mix(u_seedEdge, col, smoothstep(0.45, 0.8, inner));
  }
  col *= light * (close ? u_gain : 1.05); // small ants need all the contrast there is
  if (close && u_shine > 0.5 && material > 0.5) {
    col += 0.4 * u_gain * u_gain * u_gain * pow(max(dot(N, vec3(-0.28, -0.35, 0.89)), 0.0), 24.0);
  }
  col = mix(col, u_reticle, 0.5 * v_selected * (1.0 - v_seed));

  // The rim: a blurred copy of the shape, in ground colour, under the ant
  float rim = smoothstep(0.02, 0.3, texture(sheet, uv + vec2(0.5, 0.0), 1.7).r) * inside();
  // Not on ants still fading in under the nest roof: many faint rims add up to a white wash
  rim *= u_rim * (close ? 1.0 : u_farRim) * (1.0 - v_seed) * step(0.99, v_alpha);
  float under = rim * (1.0 - cover);
  return vec4(col * cover + u_ground * under, cover + under);
}

float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  if (u_shadow > 0.5) {
    if (v_seed > 0.5 || v_mark > 0.5) discard;
    float a = texture(u_close, cellUv(vec2(4.0), v_cell) + vec2(0.5, 0.0), 1.5).r;
    outColor = vec4(0.0, 0.0, 0.0, a * inside() * 0.22 * v_alpha);
    return;
  }
  if (v_mark > 0.5) {
    float fw = max(0.28, fwidth(v_local.x));
    float d = 10.0;
    if (v_mood < 1.5) {
      // Coming: bold forward chevron ahead of head
      d = min(segDist(v_local, vec2(-1.8, -2.6), vec2(2.2, 0.0)), segDist(v_local, vec2(-1.8, 2.6), vec2(2.2, 0.0))) - 0.72;
    } else if (v_mood < 2.5) {
      // Biting: steady 6-ray ink burst at the jaws
      float r = length(v_local);
      float ang = atan(v_local.y, v_local.x);
      float ray = mix(1.15, 3.6, pow(0.5 + 0.5 * cos(ang * 6.0), 2.5));
      d = r - ray;
    } else {
      // Fleeing: double trailing chevron wake behind abdomen
      float c1 = min(segDist(v_local, vec2(0.0, -2.4), vec2(2.0, 0.0)), segDist(v_local, vec2(0.0, 2.4), vec2(2.0, 0.0)));
      float c2 = min(segDist(v_local, vec2(-2.4, -2.4), vec2(-0.4, 0.0)), segDist(v_local, vec2(-2.4, 2.4), vec2(-0.4, 0.0)));
      d = min(c1, c2) - 0.52;
    }
    float ink = 1.0 - smoothstep(-fw, fw, d);
    float halo = (1.0 - smoothstep(0.85 - fw, 0.85 + fw, d)) * (1.0 - ink);
    float a = ink + halo * 0.92;
    if (a < 0.01) discard;
    vec3 col = v_colony < 0.5 ? u_colA : u_colB;
    outColor = vec4(col * ink + u_ground * halo * 0.92, a) * v_alpha;
    return;
  }
  bool seed = v_seed > 0.5;
  vec3 base = seed ? u_seedFill : v_colony < 0.5 ? u_colA : u_colB;
  vec4 c = vec4(0.0);
  if (u_closeMix < 1.0) {
    // In the field a seed is a yellow dot
    c = seed
      ? shade(u_small, vec2(4.0, 2.0), v_cell, base, false)
      : shade(u_field, vec2(4.0, 2.0), min(v_cell, 7.0), base, false);
    c *= 1.0 - u_closeMix;
  }
  if (u_closeMix > 0.0) {
    vec4 near = seed
      ? shade(u_small, vec2(4.0, 2.0), v_cell, base, true)
      : shade(u_close, vec2(4.0), v_cell, base, true);
    c += near * u_closeMix;
  }
  c *= v_alpha;
  if (c.a < 0.004) discard;
  outColor = c;
}`;

const UNIFORMS = [
  "u_view", "u_blend", "u_length", "u_stride", "u_still", "u_rest", "u_seedScale", "u_offset",
  "u_field", "u_close", "u_small", "u_colA", "u_colB", "u_oval", "u_seedFill", "u_seedEdge",
  "u_ground", "u_reticle", "u_closeMix", "u_shine", "u_rim", "u_shadow", "u_gain", "u_farRim",
];

async function loadSheet(gl, sheet) {
  const bytes = Uint8Array.from(atob(sheet.data), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/webp" }), {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  if (gl.isContextLost()) return null;
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1); // never disturbs the scent texture on unit 0
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, bitmap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 3);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.generateMipmap(gl.TEXTURE_2D);
  bitmap.close();
  return tex;
}

export function createAntPass(gl, maxAnts) {
  const prog = createProgram(gl, VS, FS);
  const u = uniforms(gl, prog, UNIFORMS);
  const motion = createMotion();
  let data = new Float32Array(maxAnts * PACKED);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  for (const [at, offset] of [[0, 0], [1, 16]]) {
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 4, gl.FLOAT, false, PACKED * 4, offset);
    gl.vertexAttribDivisor(at, 1);
  }
  gl.bindVertexArray(null);

  const textures = {};
  // The field sheet first: it is small, and enough to show the colony
  const ready = (async () => {
    for (const name of ["field", "small", "close"]) textures[name] = await loadSheet(gl, SHEETS[name]);
  })().catch((err) => console.error("Sprite sheets did not load:", err));

  let version = -1;
  let packedFor = "";
  let n = 0;

  return {
    ready,
    seedSheet: () => textures.small,
    draw(frame, pal, pxPerUnit, zoom) {
      const { ants, antCount, view, reducedMotion } = frame;
      const length = antLength(zoom, antCount, pxPerUnit);
      const fresh = frame.version !== version;
      if (fresh) {
        version = frame.version;
        motion.update(ants, antCount, frame.tick ?? frame.version, frame.epoch ?? 0, length);
      }
      // Resting ants are under the nest roof until the view comes close. Until the roof is drawn
      // (build step 4) a heap of half-faded ants reads as a smudge, so they start at 3x, not 2.5x
      const rest = Math.min(1, Math.max(0, zoom - 3));
      const selected = frame.selectedAnt ? frame.selectedAnt.id >>> 0 : -1;
      const key = `${version} ${view.x} ${view.y} ${view.w} ${view.h} ${length} ${selected} ${rest > 0} ${Boolean(frame.hasMoods)}`;
      if (key !== packedFor) {
        packedFor = key;
        if (antCount * PACKED > data.length) {
          data = new Float32Array(antCount * PACKED);
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
        }
        n = motion.pack(ants, antCount, view, length * 1.5, selected, rest > 0, data, frame.moods || null);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * PACKED);
      }
      if (!n || !textures.field) return;

      const px = length * pxPerUnit; // ant length on screen, in device pixels
      const closeMix = textures.close && textures.small ? Math.min(1, Math.max(0, (px - 20) / 8)) : 0;
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      ["field", "close", "small"].forEach((name, i) => {
        gl.activeTexture(gl.TEXTURE1 + i);
        gl.bindTexture(gl.TEXTURE_2D, textures[name] || textures.field);
        gl.uniform1i(u[`u_${name}`], 1 + i);
      });
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform4f(u.u_view, view.x, view.y, view.w, view.h);
      gl.uniform1f(u.u_blend, reducedMotion ? 1 : Math.min(1, Math.max(0, frame.blend ?? 1)));
      gl.uniform1f(u.u_length, length);
      gl.uniform1f(u.u_stride, STRIDE_SHARE * length);
      gl.uniform1f(u.u_still, reducedMotion ? 1 : 0);
      gl.uniform1f(u.u_rest, rest);
      gl.uniform1f(u.u_seedScale, closeMix < 1 ? 1.1 - 0.4 * closeMix : 0.7);
      gl.uniform3fv(u.u_colA, pal.antA);
      gl.uniform3fv(u.u_colB, pal.antB);
      gl.uniform3fv(u.u_oval, pal.oval);
      gl.uniform3fv(u.u_seedFill, pal.foodFill);
      gl.uniform3fv(u.u_seedEdge, pal.foodEdge);
      gl.uniform3fv(u.u_ground, pal.ground);
      gl.uniform3fv(u.u_reticle, pal.reticle);
      gl.uniform1f(u.u_closeMix, closeMix);
      gl.uniform1f(u.u_shine, px > 64 ? 1 : 0);
      gl.uniform1f(u.u_rim, pal.rim);
      gl.uniform1f(u.u_gain, pal.gain);
      gl.uniform1f(u.u_farRim, pal.farRim);

      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // the shader gives premultiplied colour
      if (px > 64 && textures.close) {
        gl.uniform1f(u.u_shadow, 1);
        gl.uniform2f(u.u_offset, 0.8, 1.1);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
      }
      gl.uniform1f(u.u_shadow, 0);
      gl.uniform2f(u.u_offset, 0, 0);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, frame.hasMoods ? 18 : 12, n);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    },
  };
}
