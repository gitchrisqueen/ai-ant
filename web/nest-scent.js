// The scent of the nests after the first two (key 45). The first two nest places keep the look of colonies A and B
// (ground.js, renderer.js). Each later place is drawn over it in its own colour, with its own shape repeated on the
// scent, so colour is never the only sign. Nothing here runs in a world with two nests or fewer.

import { FIELD_W, FIELD_H, WORLD_W, WORLD_H } from "./engine.js";
import { COLONY_COLORS } from "./founding.js";
import { createProgram, uniforms } from "./gl.js";

const CELLS = FIELD_W * FIELD_H;
const FIRST_LATER = 2; // the slots before it are drawn as colonies A and B
const PITCH = 30; // world units between two marks at 1x
const SEEN = 0.16; // the strength from which a mark is drawn

/** The cell buffers of the later nests, made when a nest first needs them, and read when the page reads the world. */
export function createNestScent() {
  const buffers = [];
  /** `rows` is what readColonies gave. Returns the layers to draw, or null without a later nest. */
  return function read(world, rows, showFood, showHome) {
    const layers = [];
    for (const { slot } of rows ?? []) {
      if (slot < FIRST_LATER) continue;
      const cells = (buffers[slot] ??= [new Uint8Array(CELLS), new Uint8Array(CELLS)]);
      // Only the planes shown are read. One not shown is emptied, so a slot used again never shows old scent.
      [showFood, showHome].forEach((shown, channel) => {
        if (!shown || !world.readField(slot, channel, cells[channel])) cells[channel].fill(0);
      });
      layers.push({ slot, food: cells[0], home: cells[1] });
    }
    return layers.length ? layers : null;
  };
}

const rgb = (slot, theme) => {
  const n = parseInt(COLONY_COLORS[theme === "dark" ? "dark" : "light"][slot].slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};

/**
 * One picture of all layers: `rgba` gets the mixed colour and how solid it is, `top` the place of the strongest
 * nest in each cell, which picks the shape drawn there. A food trail shows much more than the home scent.
 */
export function composeNests(layers, theme, rgba, top) {
  const colors = layers.map(({ slot }) => rgb(slot, theme));
  for (let i = 0, o = 0; i < CELLS; i++, o += 4) {
    let clear = 1, sum = 0, r = 0, g = 0, b = 0, best = 0, place = 0;
    for (let n = 0; n < layers.length; n++) {
      const { food, home, slot } = layers[n];
      if (!food[i] && !home[i]) continue;
      const a = 1 - (1 - (food[i] / 255) * 0.62) * (1 - (home[i] / 255) * 0.3);
      clear *= 1 - a;
      sum += a;
      r += colors[n][0] * a;
      g += colors[n][1] * a;
      b += colors[n][2] * a;
      if (a > best) {
        best = a;
        place = slot;
      }
    }
    rgba[o] = sum ? r / sum : 0;
    rgba[o + 1] = sum ? g / sum : 0;
    rgba[o + 2] = sum ? b / sum : 0;
    rgba[o + 3] = (1 - clear) * 255;
    top[i] = place;
  }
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

// The shapes are NEST_SHAPES (founding.js), in the same order from place 2
const FS = `#version 300 es
precision highp float;
in vec2 v_world;
uniform sampler2D u_paint;
uniform sampler2D u_top;
uniform float u_px;    // device pixels per world unit
uniform float u_pitch; // world units between two marks
out vec4 outColor;
const vec2 WORLD = vec2(${WORLD_W}.0, ${WORLD_H}.0);

float box(vec2 p, vec2 half_) {
  vec2 d = abs(p) - half_;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// The distance to the line of one shape of size r
float shape(int place, vec2 p, float r) {
  if (place == 2) return abs(length(p) - r);
  if (place == 3) return abs(max(abs(p.x) * 0.866 + p.y * -0.5, p.y) - r * 0.6);
  if (place == 4) return abs(box(p, vec2(r * 0.85)));
  if (place == 5) return abs((abs(p.x) + abs(p.y) - r * 1.2) * 0.707);
  if (place == 6) return min(box(p - vec2(0.0, r * 0.55), vec2(r, 0.0)), box(p + vec2(0.0, r * 0.55), vec2(r, 0.0)));
  return min(box(p - vec2(r * 0.55, 0.0), vec2(0.0, r)), box(p + vec2(r * 0.55, 0.0), vec2(0.0, r)));
}

void main() {
  vec4 paint = texture(u_paint, v_world / WORLD);
  float row = floor(v_world.y / u_pitch);
  float shift = mod(row, 2.0) * 0.5;
  vec2 centre = vec2(floor(v_world.x / u_pitch - shift) + shift + 0.5, row + 0.5) * u_pitch;
  int place = int(texture(u_top, centre / WORLD).r * 255.0 + 0.5);
  float mark = 0.0;
  if (place >= ${FIRST_LATER} && texture(u_paint, centre / WORLD).a > ${SEEN}) {
    mark = clamp((u_pitch * 0.04 - shape(place, v_world - centre, u_pitch * 0.2)) * u_px + 0.5, 0.0, 1.0);
  }
  outColor = vec4(paint.rgb, max(paint.a, mark * 0.75));
}`;

/** Marks keep their size on screen about the same while the view zooms. */
const pitchAt = (zoom) => PITCH / Math.min(4, 2 ** Math.floor(Math.log2(Math.max(1, zoom)) + 1e-6));

/** The WebGL pass, over the ground. Its textures use units 7 and 8, which no other pass does. */
export function createNestScentPass(gl) {
  let made = null;
  let composed = "";
  const make = () => {
    const prog = createProgram(gl, VS, FS);
    const texture = (unit, internal, format, filter) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, FIELD_W, FIELD_H, 0, format, gl.UNSIGNED_BYTE, null);
      for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, filter);
      for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
        gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
      }
      return tex;
    };
    return {
      prog,
      u: uniforms(gl, prog, ["u_view", "u_paint", "u_top", "u_px", "u_pitch"]),
      vao: gl.createVertexArray(),
      paint: texture(7, gl.RGBA8, gl.RGBA, gl.LINEAR),
      top: texture(8, gl.R8, gl.RED, gl.NEAREST),
      rgba: new Uint8ClampedArray(CELLS * 4),
      cells: new Uint8Array(CELLS),
    };
  };
  return {
    /** Draws nothing for a frame without later nests. Blending must be on, over straight alpha. */
    draw({ nestScent, version, theme, scentMode, view }, pxPerUnit, zoom) {
      if (!nestScent) return;
      made ??= make();
      const key = `${version} ${theme} ${scentMode}`;
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, made.paint);
      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D, made.top);
      if (key !== composed) {
        composed = key;
        composeNests(nestScent, theme, made.rgba, made.cells);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FIELD_W, FIELD_H, gl.RED, gl.UNSIGNED_BYTE, made.cells);
        gl.activeTexture(gl.TEXTURE7);
        const pixels = new Uint8Array(made.rgba.buffer);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FIELD_W, FIELD_H, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.useProgram(made.prog);
      gl.bindVertexArray(made.vao);
      gl.uniform1i(made.u.u_paint, 7);
      gl.uniform1i(made.u.u_top, 8);
      gl.uniform4f(made.u.u_view, view.x, view.y, view.w, view.h);
      gl.uniform1f(made.u.u_px, pxPerUnit);
      gl.uniform1f(made.u.u_pitch, pitchAt(zoom));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

// The same shapes as the shader, as 2D paths of size r
function trace(ctx, place, x, y, r) {
  const line = (...points) => {
    ctx.moveTo(x + points[0][0] * r, y + points[0][1] * r);
    for (const [px, py] of points.slice(1)) ctx.lineTo(x + px * r, y + py * r);
  };
  if (place === 2) {
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  } else if (place === 3) line([0, -1.2], [1.04, 0.6], [-1.04, 0.6], [0, -1.2]);
  else if (place === 4) line([-0.85, -0.85], [0.85, -0.85], [0.85, 0.85], [-0.85, 0.85], [-0.85, -0.85]);
  else if (place === 5) line([0, -1.2], [1.2, 0], [0, 1.2], [-1.2, 0], [0, -1.2]);
  else {
    for (const side of [-0.55, 0.55]) {
      if (place === 6) line([-1, side], [1, side]);
      else line([side, -1], [side, 1]);
    }
  }
}

/** The Canvas 2D drawing of the later nests, over the ground picture. */
export function createNestScent2d(doc) {
  let sheet = null;
  let composed = "";
  return function draw(ctx, { nestScent, version, theme, scentMode, view }, width, height) {
    if (!nestScent) return;
    if (!sheet) {
      const canvas = doc.createElement("canvas");
      [canvas.width, canvas.height] = [FIELD_W, FIELD_H];
      const off = canvas.getContext("2d");
      sheet = { canvas, off, image: off.createImageData(FIELD_W, FIELD_H), top: new Uint8Array(CELLS) };
    }
    const key = `${version} ${theme} ${scentMode}`;
    if (key !== composed) {
      composed = key;
      composeNests(nestScent, theme, sheet.image.data, sheet.top);
      sheet.off.putImageData(sheet.image, 0, 0);
    }
    const cell = WORLD_W / FIELD_W;
    ctx.drawImage(sheet.canvas, view.x / cell, view.y / cell, view.w / cell, view.h / cell, 0, 0, width, height);
    const pitch = pitchAt(WORLD_W / view.w);
    ctx.save();
    ctx.scale(width / view.w, height / view.h);
    ctx.translate(-view.x, -view.y);
    const paths = new Map();
    for (let row = Math.floor(view.y / pitch); row * pitch < view.y + view.h; row++) {
      const shift = (((row % 2) + 2) % 2) * 0.5;
      for (let col = Math.floor(view.x / pitch - shift); (col + shift) * pitch < view.x + view.w; col++) {
        const x = (col + shift + 0.5) * pitch, y = (row + 0.5) * pitch;
        if (x >= WORLD_W || y >= WORLD_H || x < 0 || y < 0) continue;
        const i = Math.floor(y / cell) * FIELD_W + Math.floor(x / cell);
        const place = sheet.top[i];
        if (place < FIRST_LATER || sheet.image.data[i * 4 + 3] <= SEEN * 255) continue;
        if (!paths.has(place)) paths.set(place, []);
        paths.get(place).push([x, y]);
      }
    }
    ctx.lineWidth = pitch * 0.06;
    ctx.globalAlpha = 0.75;
    for (const [place, points] of paths) {
      ctx.strokeStyle = COLONY_COLORS[theme === "dark" ? "dark" : "light"][place];
      ctx.beginPath();
      for (const [x, y] of points) trace(ctx, place, x, y, pitch * 0.2);
      ctx.stroke();
    }
    ctx.restore();
  };
}
