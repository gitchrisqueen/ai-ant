// Rain on the page (docs/contract.md, keys 50 and 51, input 12): what the engine reports, the drawing over the
// field and in the nest, the counts, and the note about a flooded nest. Nothing is drawn while it is dry.
// An engine without rain has none of the reads, and the page then runs as before.

export const FALL_KEY = 50;
export const RAIN_KEY = 51;
export const RAIN_INPUT = 12;
/** A new colony's seconds from one shower to the next. */
export const RAIN_EVERY = 240;
export const RAIN_MOST = 64; // rows of ant_read_rain: the shower, then its splashes
export const NO_RAIN = "Rain and falling food are off: this version of the simulation does not have them.";
export const RAINING = "A shower is falling already. Wait until it ends.";
const STRIDE = 4;
const COLONIES = 8;
const COLS = 192;
const CELLS = COLS * 128;
const TAU = Math.PI * 2;

/** Which of the two keys a world of this engine takes: { falls, rain }. Asked once, on a small world. */
export function rainSupport(engine) {
  const world = engine.create({ width: 320, height: 240, maxAnts: 200, seed: 1, colonies: 1, brain0: 0, brain1: 0 });
  if (!world) return { falls: false, rain: false };
  try {
    const falls = [21, 31, 32, FALL_KEY].every((key) => world.set(0, key, 1));
    return { falls, rain: world.set(0, RAIN_KEY, RAIN_EVERY) };
  } finally {
    world.free();
  }
}

/** The counts of one colony in words. `counts` holds four numbers for each colony, as the engine writes them. */
export function rainLine(counts, colony) {
  const [drops, drowned, spoiled, brood] = counts.subarray(colony * 4, colony * 4 + 4);
  return `Rain: ${drops} ants killed by drops, ${drowned} drowned, ${spoiled} loads of food spoiled, `
    + `${brood} brood lost.`;
}

const names = (slots) => slots.map((slot) => "ABCDEFGH"[slot]).join(" and ");
export const floodNote = (slots) =>
  `Water is in the ${slots.length > 1 ? "nests of colonies" : "nest of colony"} ${names(slots)}.`;

/** Keeps what each world's rain did. `said` shows the note about water in a nest and reads it out. */
export function createRainWatch({ said }) {
  const worlds = new WeakMap();

  function state(world) {
    let s = worlds.get(world);
    if (!s) {
      s = {
        rows: 0, data: new Float32Array(RAIN_MOST * STRIDE), counts: new Uint32Array(COLONIES * 4), colonies: 0,
        rained: false, wet: new Set(), noted: false, water: new Uint8Array(CELLS),
      };
      worlds.set(world, s);
    }
    return s;
  }

  const say = (text) => {
    if (said.textContent !== text) said.textContent = text;
  };

  return {
    /** When the page copies the world out: the shower and its splashes. `slots` are the colonies there are. */
    sync(world, slots) {
      if (typeof world.readRain !== "function") return say("");
      const s = state(world);
      const before = s.rows;
      s.rows = Math.min(RAIN_MOST, world.readRain(s.data));
      if (s.rows && !before) s.noted = false; // a new shower
      s.rained ||= s.rows > 0;
      if (!s.rained) return say("");
      s.colonies = world.readRainCounts?.(s.counts) ?? 0;
      // Water stays after a shower, so it is read until every nest is dry again
      if (!s.rows && !s.wet.size) return say("");
      const flooded = [];
      for (const slot of slots) {
        const full = world.readNestWater?.(slot, s.water) ?? 0;
        if (!full) s.wet.delete(slot);
        else if (!s.wet.has(slot)) {
          s.wet.add(slot);
          flooded.push(slot);
        }
      }
      if (flooded.length && !s.noted) {
        s.noted = true;
        say(floodNote(flooded));
      } else if (!s.wet.size) say("");
    },
    /** What to draw over the field, or null while it is dry. */
    view(world) {
      const s = worlds.get(world);
      return s?.rows ? s : null;
    },
    /** The counts in words for one colony, or "" before the first rain of this world. */
    line(world, colony) {
      const s = worlds.get(world);
      return s?.rained && colony < s.colonies ? rainLine(s.counts, colony) : "";
    },
    /** Whether water may stand in a nest of this world. */
    wet: (world) => Boolean(worlds.get(world)?.rows || worlds.get(world)?.wet.size),
    /** Why `world` refused a shower. */
    refusal: (world) => (world.readRain?.(new Float32Array(RAIN_MOST * STRIDE))
      ? RAINING : "No shower fell there: it was refused."),
  };
}

// The patch and its rings: a blue grey that reads on the light and on the dark ground
const COLOURS = {
  light: { shade: "44, 62, 84", drop: "52, 86, 122" },
  dark: { shade: "2, 8, 18", drop: "168, 196, 224" },
};
const STREAKS = 70;
const FALL_SECONDS = 0.7;
const STILL_RINGS = [[-0.42, -0.2], [0.3, -0.42], [0.08, 0.05], [0.5, 0.22], [-0.24, 0.46], [0.18, 0.5], [-0.55, 0.14]];
const part = (n) => n - Math.floor(n);

/**
 * The shower on a 2D context that maps world units. `data` is what ant_read_rain wrote, `rows` of it. `seconds`
 * moves the streaks. With `still` there are no streaks, and the rings stay where they are: nothing changes.
 */
export function drawRain(ctx, data, rows, { theme, still, seconds, pixel }) {
  const { shade, drop } = COLOURS[theme === "dark" ? "dark" : "light"];
  const [x, y, radius, left] = data;
  // It thins out in the last tenth of its time
  const strength = still ? 1 : Math.min(1, 0.25 + left * 7.5);
  const shadow = ctx.createRadialGradient(x, y, radius * 0.35, x, y, radius * 1.1);
  shadow.addColorStop(0, `rgba(${shade}, ${0.2 * strength})`);
  shadow.addColorStop(1, `rgba(${shade}, 0)`);
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.arc(x, y, radius * 1.1, 0, TAU);
  ctx.fill();

  ctx.lineCap = "round";
  ctx.lineWidth = 1.1 * pixel;
  const ring = (cx, cy, r) => {
    ctx.moveTo(cx + r, cy);
    ctx.ellipse(cx, cy, r, r * 0.6, 0, 0, TAU);
  };
  if (still) {
    ctx.strokeStyle = `rgba(${drop}, 0.5)`;
    ctx.beginPath();
    for (const [dx, dy] of STILL_RINGS) ring(x + dx * radius, y + dy * radius, Math.max(3 * pixel, radius * 0.06));
    ctx.stroke();
    return;
  }
  // Splashes in four steps of fading, so that four strokes draw them all
  for (let step = 0; step < 4; step++) {
    ctx.strokeStyle = `rgba(${drop}, ${(0.18 + step * 0.14) * strength})`;
    ctx.beginPath();
    for (let i = 1; i < rows; i++) {
      const o = i * STRIDE;
      const life = data[o + 3];
      if (Math.min(3, Math.floor(life * 4)) !== step) continue;
      ring(data[o], data[o + 1], data[o + 2] * (1.4 - life) + pixel);
    }
    ctx.stroke();
  }
  const length = Math.max(9 * pixel, radius * 0.12);
  ctx.strokeStyle = `rgba(${drop}, ${0.42 * strength})`;
  ctx.beginPath();
  for (let i = 0; i < STREAKS; i++) {
    const phase = seconds / FALL_SECONDS + part(i * 0.618034);
    const turn = Math.floor(phase);
    const angle = part(i * 0.7548 + turn * 0.381) * TAU;
    const far = Math.sqrt(part(i * 0.5698 + turn * 0.237)) * radius;
    const sx = x + Math.cos(angle) * far;
    const sy = y + Math.sin(angle) * far - (1 - (phase - turn)) * radius * 0.45;
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx - length * 0.18, sy - length);
  }
  ctx.stroke();
}

/** A clear sheet over the field, made with the first shower. It costs nothing while it is dry. */
export function createRainLayer() {
  let sheet = null;
  let drawn = false;
  let seconds = 0;

  return {
    /** `canvas` is the field's canvas now, `rain` what `view` gave. */
    update(canvas, rain, { view, theme, reducedMotion, paused, timeSec }) {
      if (!paused) seconds = timeSec;
      if (!rain && !drawn) return;
      if (!sheet) {
        sheet = canvas.ownerDocument.createElement("canvas");
        sheet.className = "spider-sheet rain-sheet";
        sheet.setAttribute("aria-hidden", "true");
        canvas.after(sheet);
      }
      if (sheet.width !== canvas.width || sheet.height !== canvas.height) {
        sheet.width = canvas.width;
        sheet.height = canvas.height;
      }
      const ctx = sheet.getContext("2d");
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, sheet.width, sheet.height);
      drawn = Boolean(rain);
      if (!rain) return;
      const k = sheet.width / view.w;
      ctx.setTransform(k, 0, 0, k, -view.x * k, -view.y * k);
      const pixel = sheet.width / (canvas.clientWidth || sheet.width) / k;
      drawRain(ctx, rain.data, rain.rows, { theme, still: reducedMotion, seconds, pixel });
    },
  };
}

// Water in the nest. The side view draws it on its canvas, the 3D view as flat squares in the tunnels.
export const WATER = { light: [62, 124, 178], dark: [84, 150, 208] };
const WATER_ALPHA = 0.72;

/** The full neighbours a full cell runs into, each pair once: right, down, and across a corner that is not full. */
function runsInto(water, x, y) {
  const full = (i, j) => i >= 0 && i < COLS && j < 128 && water[j * COLS + i] > 0;
  const right = full(x + 1, y), down = full(x, y + 1), left = full(x - 1, y);
  const to = [];
  if (right) to.push([x + 1, y]);
  if (down) to.push([x, y + 1]);
  if (!right && !down && full(x + 1, y + 1)) to.push([x + 1, y + 1]);
  if (!left && !down && full(x - 1, y + 1)) to.push([x - 1, y + 1]);
  return to;
}

/**
 * The full cells in view, as one path, so that no two of them darken each other: a round for each cell, and a
 * band to each full neighbour, so that water reads as water and not as beads. `ctx` maps device pixels, `ppc`
 * of them to a cell; `atX` and `atY` say where the middle of a cell is drawn. Returns how many cells it drew.
 */
export function drawWater(ctx, water, view, ppc, theme, atX, atY) {
  const x0 = Math.max(0, Math.floor(view.x) - 1), x1 = Math.min(COLS - 1, Math.ceil(view.x + view.w) + 1);
  const y0 = Math.max(0, Math.floor(view.y) - 1), y1 = Math.min(127, Math.ceil(view.y + view.h) + 1);
  const r = 0.64 * ppc;
  let n = 0;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = `rgba(${WATER[theme].join(", ")}, ${WATER_ALPHA})`;
  ctx.beginPath();
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!water[y * COLS + x]) continue;
      const cx = (atX(x, y) - view.x) * ppc, cy = (atY(x, y) - view.y) * ppc;
      ctx.moveTo(cx + r, cy);
      ctx.arc(cx, cy, r, 0, TAU);
      for (const [i, j] of runsInto(water, x, y)) {
        const ex = (atX(i, j) - view.x) * ppc, ey = (atY(i, j) - view.y) * ppc;
        const long = Math.hypot(ex - cx, ey - cy) || 1;
        // Turned the same way as the rounds. The other way round, the band would cut holes into them.
        const nx = (-(ey - cy) / long) * r, ny = ((ex - cx) / long) * r;
        ctx.moveTo(cx - nx, cy - ny);
        ctx.lineTo(ex - nx, ey - ny);
        ctx.lineTo(ex + nx, ey + ny);
        ctx.lineTo(cx + nx, cy + ny);
        ctx.closePath();
      }
      n++;
    }
  }
  ctx.fill();
  return n;
}

/**
 * Where the 3D view draws rounds of water, as x, -y pairs: the middle of each full cell, and the point halfway to
 * each full neighbour, which closes the gap between the two.
 */
export function waterCells(water, atX, atY, out = new Float32Array(CELLS * 6)) {
  let count = 0;
  for (let i = 0; i < CELLS; i++) {
    if (!water[i]) continue;
    const x = i % COLS, y = (i - x) / COLS;
    out[count * 2] = atX(x, y);
    out[count * 2 + 1] = -atY(x, y);
    count++;
    for (const [c, r] of runsInto(water, x, y)) {
      out[count * 2] = (atX(x, y) + atX(c, r)) / 2;
      out[count * 2 + 1] = -(atY(x, y) + atY(c, r)) / 2;
      count++;
    }
  }
  return { data: out, count };
}

const WATER_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_cell;
uniform mat4 u_mvp;
uniform float u_z;
out vec2 v_local;
void main() {
  int i = gl_VertexID;
  v_local = vec2(i == 1 || i == 4 || i == 5 ? 1.0 : -1.0, i == 2 || i == 3 || i == 5 ? 1.0 : -1.0);
  gl_Position = u_mvp * vec4(a_cell + v_local * 0.64, u_z, 1.0);
}`;
const WATER_FS = `#version 300 es
precision highp float;
in vec2 v_local;
uniform vec4 u_colour;
out vec4 outColor;
void main() {
  if (dot(v_local, v_local) > 1.0) discard;
  outColor = u_colour;
}`;

/**
 * The 3D view's water: one instanced round per point of waterCells. It is made when the first water shows, and
 * uploads only when `key` changed.
 */
export function createWaterPass(gl) {
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, WATER_VS));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, WATER_FS));
  gl.linkProgram(program);
  const [mvp, z, colour] = ["u_mvp", "u_z", "u_colour"].map((name) => gl.getUniformLocation(program, name));
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(0, 1);
  let uploaded = "";
  let cells = null;
  let count = 0;
  return {
    draw({ water, key, matrix, depth, theme, atX, atY }) {
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      if (key !== uploaded) {
        uploaded = key;
        cells = waterCells(water, atX, atY, cells?.data);
        count = cells.count;
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, cells.data.subarray(0, count * 2), gl.DYNAMIC_DRAW);
      }
      if (!count) return;
      gl.uniformMatrix4fv(mvp, false, matrix);
      gl.uniform1f(z, depth);
      const [r, g, b] = WATER[theme];
      // The rounds overlap, so they are not see-through. A little darker, as the flat picture is over dark tunnels.
      gl.uniform4f(colour, r / 320, g / 320, b / 320, 1);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    },
  };
}
