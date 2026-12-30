// The ground and the two scents, in one pass over the whole field.
//   Food scent: a soft fill with contour lines. Solid lines for colony A, dashed for B.
//   Home scent: marks. Small close dots for colony A, which grow with strength; large sparse
//   crosses for colony B, which darken with strength, so they never shrink into dots.
// Shape tells colonies and scents apart, so it still reads without colour.

import { WORLD_W, WORLD_H, FIELD_W, FIELD_H } from "./engine.js";
import { createProgram, uniforms } from "./gl.js";

const TILE = 512;

/** Soft speckled noise that repeats without a seam, around 128. */
export function makeGroundTile(size = TILE) {
  let seed = 1155;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const value = new Float32Array(size * size);
  // Smooth noise at three scales, each wrapping at the edge of the tile
  for (const [cells, strength] of [[8, 0.5], [32, 0.3], [128, 0.2]]) {
    const lattice = Float32Array.from({ length: cells * cells }, () => rand() - 0.5);
    for (let y = 0; y < size; y++) {
      const v = (y / size) * cells;
      const j = Math.floor(v);
      const fy = (v - j) * (v - j) * (3 - 2 * (v - j));
      for (let x = 0; x < size; x++) {
        const u = (x / size) * cells;
        const i = Math.floor(u);
        const fx = (u - i) * (u - i) * (3 - 2 * (u - i));
        const at = (a, b) => lattice[((b % cells) * cells) + (a % cells)];
        const top = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
        const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
        value[y * size + x] += (top + (bottom - top) * fy) * strength;
      }
    }
  }
  // Round grains with soft edges, light and dark
  for (let n = 0; n < 1400; n++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 1.2 + rand() * 2.6;
    const tone = rand() < 0.6 ? -0.45 : 0.4;
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) {
      for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
        const a = Math.min(1, Math.max(0, r - Math.hypot(x - cx, y - cy) + 0.5));
        value[((y + size) % size) * size + ((x + size) % size)] += tone * a;
      }
    }
  }
  return Uint8Array.from(value, (v) => Math.max(0, Math.min(255, Math.round(128 + v * 200))));
}

const VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
uniform vec4 u_view;
out vec2 v_world;
void main() {
  vec2 p = POS[gl_VertexID];
  v_world = u_view.xy + vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5) * u_view.zw;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec2 v_world;
uniform sampler2D u_scent;  // r food A, g home A, b food B, a home B
uniform sampler2D u_tile;
uniform vec3 u_ground;
uniform vec3 u_fillA;
uniform vec3 u_fillB;
uniform vec3 u_lineA;
uniform vec3 u_lineB;
uniform float u_showFood;
uniform float u_showHome;
uniform float u_px;         // device pixels per world unit
uniform float u_dpr;
uniform float u_pitch;      // half the spacing of colony B's home marks, world units
uniform float u_small;      // 1 on a phone-sized field
uniform float u_dash;       // length of one dash and gap, world units
uniform float u_markAlpha;
out vec4 outColor;

const vec2 FIELD = vec2(${FIELD_W}.0, ${FIELD_H}.0);
const vec2 WORLD = vec2(${WORLD_W}.0, ${WORLD_H}.0);

// Cubic filtering from four linear reads, so 4-unit cells show no corners
vec4 smoothField(vec2 world) {
  vec2 p = world / WORLD * FIELD - 0.5;
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (3.0 * f3 - 6.0 * f2 + 4.0) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1;
  vec2 g1 = w2 + w3;
  vec2 a = (i - 0.5 + w1 / g0) / FIELD;
  vec2 b = (i + 1.5 + w3 / g1) / FIELD;
  return g0.y * (g0.x * textureLod(u_scent, a, 0.0) + g1.x * textureLod(u_scent, vec2(b.x, a.y), 0.0))
       + g1.y * (g0.x * textureLod(u_scent, vec2(a.x, b.y), 0.0) + g1.x * textureLod(u_scent, b, 0.0));
}

// Contour lines at four strengths. Flat stretches get none, or the 8-bit steps would show.
float contours(float s, vec2 slope) {
  float perPixel = max(length(slope), 1e-6);
  float steep = smoothstep(0.0006, 0.002, perPixel * u_px);
  if (steep <= 0.0) return 0.0;
  vec4 away = abs(vec4(s) - vec4(0.10, 0.30, 0.55, 0.80)) / perPixel; // in pixels
  vec4 half_ = vec4(0.35, 0.55, 0.35, 0.55) * u_dpr;
  vec4 line = 1.0 - smoothstep(half_, half_ + 1.0, away);
  return max(max(line.x, line.y), max(line.z, line.w)) * steep;
}

// The nearest point of a staggered grid
vec2 markCentre(float pitch, vec2 shift) {
  vec2 p = v_world - shift;
  float row = floor(p.y / (pitch * 0.866) + 0.5);
  float off = mod(row, 2.0) * 0.5;
  float col = floor(p.x / pitch - off + 0.5);
  return vec2((col + off) * pitch, row * pitch * 0.866) + shift;
}

float homeAt(vec2 centre, vec2 channel) {
  return dot(textureLod(u_scent, centre / WORLD, 0.0).ga, channel);
}

void main() {
  // Two looks at one tile: broad patches, and fine grain that shows up close
  float broad = texture(u_tile, v_world / 300.0).r - 0.5;
  float fine = texture(u_tile, v_world.yx / 71.0 + 0.37).r - 0.5;
  vec3 col = u_ground + broad * 0.03 + fine * 0.025;

  vec4 s = smoothField(v_world);
  vec2 food = s.rb * u_showFood;
  vec2 slopeA = vec2(dFdx(food.x), dFdy(food.x));
  vec2 slopeB = vec2(dFdx(food.y), dFdy(food.y));

  col = mix(col, u_fillA, 0.7 * smoothstep(0.02, 0.75, food.x));
  col = mix(col, u_fillB, 0.7 * smoothstep(0.02, 0.75, food.y));

  // Home marks, fainter where a food trail already fills the ground
  // Most of the field has no home scent: skip the two extra reads there
  if (u_showHome > 0.5 && max(s.g, s.a) > 0.001) {
    // On a small field A's dots would be a pixel wide, so there they are larger, darker and further apart
    float pitchA = u_pitch * (1.0 + u_small);
    vec2 centre = markCentre(pitchA, vec2(0.0));
    float h = homeAt(centre, vec2(1.0, 0.0));
    if (h > 0.04) {
      float r = pitchA * (0.17 + 0.09 * u_small) * sqrt(h);
      r = max(r, u_small * u_dpr / u_px);
      float dot_ = clamp((r - length(v_world - centre)) * u_px + 0.5, 0.0, 1.0);
      float a = dot_ * mix(1.0, smoothstep(0.04, 0.35, h), u_small);
      vec3 ink = mix(u_fillA, u_lineA, 0.5 * u_small);
      col = mix(col, ink, a * (u_markAlpha + 0.15 * u_small) * (1.0 - 0.7 * smoothstep(0.1, 0.5, food.x)));
    }
    // Crosses: several times the width of a dot, and on a large field twice as far apart
    float pitchB = u_pitch * 2.0;
    centre = markCentre(pitchB, vec2(pitchB * 0.25, pitchB * 0.3));
    h = homeAt(centre, vec2(0.0, 1.0));
    if (h > 0.04) {
      float arm = pitchB * 0.29;
      float thick = max(0.7 * u_dpr / u_px, pitchB * 0.03);
      vec2 d = abs(v_world - centre);
      float cross_ = min(max(d.x - arm, d.y - thick), max(d.y - arm, d.x - thick));
      float a = clamp(0.5 - cross_ * u_px, 0.0, 1.0) * smoothstep(0.04, 0.35, h);
      vec3 ink = mix(u_fillB, u_lineB, 0.5);
      col = mix(col, ink, a * u_markAlpha * (1.0 - 0.7 * smoothstep(0.1, 0.5, food.y)));
    }
  }

  col = mix(col, u_lineA, contours(food.x, slopeA) * 0.6);
  // B's dashes run along whichever axis the line is closer to
  float along = abs(slopeB.x) > abs(slopeB.y) ? v_world.y : v_world.x;
  float dash = step(fract(along / u_dash), 0.55);
  col = mix(col, u_lineB, contours(food.y, slopeB) * dash * 0.75);

  outColor = vec4(col, 1.0);
}`;

const UNIFORMS = [
  "u_view", "u_scent", "u_tile", "u_ground", "u_fillA", "u_fillB", "u_lineA", "u_lineB",
  "u_showFood", "u_showHome", "u_px", "u_dpr", "u_pitch", "u_small", "u_dash", "u_markAlpha",
];

function texture(gl, format, internal, width, height, pixels, wrap, mipmaps) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, format, gl.UNSIGNED_BYTE, pixels);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (mipmaps) gl.generateMipmap(gl.TEXTURE_2D);
  return tex;
}

/** True where the whole field is less than about 820 CSS pixels wide, as on a phone. */
export function isSmallField(pxPerUnit, zoom, dpr) {
  return pxPerUnit / (zoom * dpr) < 0.8;
}

export function createGroundPass(gl) {
  const prog = createProgram(gl, VS, FS);
  const u = uniforms(gl, prog, UNIFORMS);
  const vao = gl.createVertexArray();
  const rgba = new Uint8Array(FIELD_W * FIELD_H * 4);
  gl.activeTexture(gl.TEXTURE0);
  const scent = texture(gl, gl.RGBA, gl.RGBA8, FIELD_W, FIELD_H, rgba, gl.CLAMP_TO_EDGE, false);
  const tile = texture(gl, gl.RED, gl.R8, TILE, TILE, makeGroundTile(), gl.REPEAT, true);
  let uploaded = "";
  let halfFbo = null;
  let halfTex = null;
  let halfW = 0;
  let halfH = 0;

  function ensureHalfTarget(w, h) {
    const hw = Math.max(1, Math.ceil(w / 2));
    const hh = Math.max(1, Math.ceil(h / 2));
    if (halfFbo && halfW === hw && halfH === hh) return true;
    if (!halfTex) {
      halfTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, halfTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, halfTex);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, hw, hh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    if (!halfFbo) {
      halfFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, halfFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, halfTex, 0);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, halfFbo);
    }
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (ok) {
      halfW = hw;
      halfH = hh;
    }
    return ok;
  }

  return {
    draw(frame, pal, pxPerUnit, zoom, dpr) {
      const { view, scentMode, hasColony1, field0Food, field0Home, field1Food, field1Home } = frame;
      const showFood = scentMode === "both" || scentMode === "food" ? 1 : 0;
      const showHome = scentMode === "both" || scentMode === "home" ? 1 : 0;
      const cw = gl.drawingBufferWidth;
      const ch = gl.drawingBufferHeight;
      const useHalf = Boolean(frame.quality?.halfScent) && cw > 2 && ch > 2 && ensureHalfTarget(cw, ch);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, scent);
      const key = `${frame.version} ${scentMode}`;
      if (key !== uploaded && (showFood || showHome)) {
        uploaded = key;
        for (let i = 0, o = 0; i < FIELD_W * FIELD_H; i++, o += 4) {
          rgba[o] = field0Food[i];
          rgba[o + 1] = field0Home[i];
          rgba[o + 2] = hasColony1 ? field1Food[i] : 0;
          rgba[o + 3] = hasColony1 ? field1Home[i] : 0;
        }
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FIELD_W, FIELD_H, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      }
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, tile);
      gl.activeTexture(gl.TEXTURE0);

      const scale = useHalf ? halfW / cw : 1;
      if (useHalf) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, halfFbo);
        gl.viewport(0, 0, halfW, halfH);
      }

      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.uniform1i(u.u_scent, 0);
      gl.uniform1i(u.u_tile, 4);
      gl.uniform4f(u.u_view, view.x, view.y, view.w, view.h);
      gl.uniform3fv(u.u_ground, pal.ground);
      gl.uniform3fv(u.u_fillA, pal.fillA);
      gl.uniform3fv(u.u_fillB, pal.fillB);
      gl.uniform3fv(u.u_lineA, pal.antA);
      gl.uniform3fv(u.u_lineB, pal.antB);
      gl.uniform1f(u.u_showFood, showFood);
      gl.uniform1f(u.u_showHome, showHome);
      gl.uniform1f(u.u_px, pxPerUnit * scale);
      gl.uniform1f(u.u_dpr, dpr * scale);
      // Spacing halves at 2x and 4x. Halving again at 8x made a dense screen tone behind the ants
      const level = Math.min(4, 2 ** Math.floor(Math.log2(Math.max(1, zoom)) + 1e-6));
      gl.uniform1f(u.u_pitch, 8 / level);
      gl.uniform1f(u.u_small, isSmallField(pxPerUnit, zoom, dpr) ? 1 : 0);
      gl.uniform1f(u.u_dash, 12 / level);
      // Quiet at the whole field, where marks would compete with the ants
      gl.uniform1f(u.u_markAlpha, pal.mark + 0.25 * Math.min(1, Math.log2(Math.max(1, zoom))));
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      if (useHalf) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, halfFbo);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
        gl.blitFramebuffer(0, 0, halfW, halfH, 0, 0, cw, ch, gl.COLOR_BUFFER_BIT, gl.LINEAR);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, cw, ch);
      }
    },
  };
}
