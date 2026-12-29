#!/usr/bin/env node
// Draws the sprite sheets from simple solid shapes. No downloaded art. The same script gives the
// same files. Run it from anywhere:  node assets/bake.mjs   (needs docker for cwebp)
//
// Sheets are opaque RGB, in two halves of the same cells:
//   left:  surface direction x, direction y, shade, each in 32 steps
//   right: coverage, material (0 leg, 85 body, 170 abdomen, 255 other), leg number * 40
// Values are spread 4 pixels past the edges, so filtering never reads an empty texel.
// See docs/graphics.md section 3.

import { deflateSync, crc32 } from "node:zlib";
import { writeFileSync, readFileSync, rmSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const IMAGE = "ai-ant-webp:1";
// Sheets the page carries. predators.webp waits for build step 6.
export const PAGE_SHEETS = ["field", "close", "small"];

// --- Shapes. Units: an ant is 12 long, +x is forward, z is up. ---
const LEG = 0;
const BODY = 1;
const GASTER = 2;
const OTHER = 3;

/** Ellipsoid. */
const E = (m, x, y, z, a, b, c, leg = 0) => ({ t: 0, m, leg, x, y, z, a, b, c });
/** Capsule from p (radius r) to q (radius s). */
const C = (m, p, q, r, s, leg = 0) => ({ t: 1, m, leg, p, q, r, s });
const Ball = (m, p, r, leg = 0) => E(m, p[0], p[1], p[2], r, r, r, leg);

const HIP = [[1.4, 0.6], [0.6, 0.65], [-0.3, 0.6]];
const FOOT = [[3.9, 3.3], [0.5, 4.3], [-3.6, 4.0]];
const SWING = 1.6;

function antLegs(P, { phase = 0, rest = false, dead = false, thick = 1, joints = true }) {
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const leg = i * 2 + (s > 0 ? 2 : 1);
      // Three legs on the ground, three in the air
      const t = (phase + ((i + (s > 0 ? 1 : 0)) % 2) * 0.5) % 1;
      const swinging = t < 0.5;
      const u = rest || dead ? 0 : swinging ? -1 + 4 * t : 1 - 4 * (t - 0.5);
      let fx = FOOT[i][0] + u * SWING;
      let fy = FOOT[i][1];
      const fz = swinging && !rest && !dead ? 0.8 * Math.sin(t * 2 * Math.PI) : 0;
      if (rest) {
        fx *= 0.62;
        fy *= 0.7;
      }
      const hip = [HIP[i][0], HIP[i][1] * s, 1.5];
      let knee;
      let ankle;
      let foot;
      if (dead) {
        knee = [hip[0] + (i - 1) * -0.9, 3.0 * s, 2.6];
        ankle = [hip[0] + (i - 1) * -1.5, 2.0 * s, 3.0];
        foot = [hip[0] + (i - 1) * -1.0, 0.9 * s, 3.2];
      } else {
        // The knee stands well out from the body, so the leg shows a clear elbow from above
        knee = [hip[0] + (fx - hip[0]) * 0.28, (HIP[i][1] + (fy - HIP[i][1]) * 0.74) * s, 3.1];
        const along = i === 1 ? [u * 0.3, 0.75] : [i === 0 ? 0.85 : -0.9, 0.35];
        ankle = [fx - along[0], (fy - along[1]) * s, 0.55 + fz];
        foot = [fx, fy * s, fz];
      }
      if (!joints) {
        P.push(C(LEG, hip, knee, 0.27 * thick, 0.2 * thick, leg));
        P.push(C(LEG, knee, foot, 0.2 * thick, 0.13 * thick, leg));
        continue;
      }
      P.push(
        C(LEG, hip, knee, 0.26, 0.21, leg),
        Ball(LEG, knee, 0.36, leg),
        C(LEG, knee, ankle, 0.17, 0.14, leg),
        Ball(LEG, ankle, 0.23, leg),
        C(LEG, ankle, foot, 0.12, 0.1, leg),
      );
    }
  }
}

function antHead(P, { rest = false, dead = false, thick = 1, open = false }) {
  const folded = rest || dead;
  for (const s of [-1, 1]) {
    const jaw = open ? [5.0, 1.0 * s, 1.7] : [4.7, 0.15 * s, 1.6];
    P.push(C(BODY, [3.8, 0.45 * s, 1.7], jaw, 0.22, 0.11));
    const elbow = folded ? [3.6, 1.7 * s, 2.3] : [4.4, 1.7 * s, 2.7];
    const tip = folded ? [2.0, 2.1 * s, 1.7] : [6.1, 1.5 * s, 1.8];
    P.push(C(LEG, [3.5, 0.5 * s, 2.3], elbow, 0.15 * thick, 0.13 * thick));
    P.push(Ball(LEG, elbow, 0.2 * thick));
    P.push(C(LEG, elbow, tip, 0.13 * thick, 0.11 * thick));
  }
}

function ant(pose = {}) {
  const P = [
    E(GASTER, -3.5, 0, 1.9, 2.5, 1.7, 1.6),
    E(BODY, -0.75, 0, 1.5, 0.5, 0.4, 0.5),
    E(BODY, 0.6, 0, 1.8, 1.55, 0.75, 0.85),
    E(BODY, 3.0, 0, 1.9, 1.2, 1.1, 0.85),
  ];
  antHead(P, pose);
  antLegs(P, pose);
  return P;
}

function queen(phase) {
  const P = [
    E(GASTER, -3.9, 0, 2.3, 3.5, 2.5, 2.3),
    E(BODY, -0.4, 0, 1.5, 0.5, 0.45, 0.5),
    E(BODY, 1.0, 0, 2.0, 1.7, 1.05, 1.1),
    E(BODY, 3.4, 0, 1.9, 1.2, 1.15, 0.9),
  ];
  antHead(P, {});
  antLegs(P, { phase });
  return P;
}

function spider({ phase = 0, strike = false, dead = false }) {
  const P = [E(GASTER, -5, 0, 4, 5.2, 4.4, 4), E(BODY, 2, 0, 3.2, 3, 2.6, 2)];
  const rest = [[13, 9], [5, 15], [-5, 14.5], [-14, 10]];
  for (const s of [-1, 1]) {
    P.push(C(BODY, [4.6, s, 2.5], [strike ? 8 : 6.6, (strike ? 2 : 0.8) * s, 1.5], 0.8, 0.4));
    rest.forEach(([x, y], i) => {
      const t = (phase + ((i + (s > 0 ? 1 : 0)) % 2) * 0.5) % 1;
      let fx = x + (dead || strike ? 0 : (t < 0.5 ? -1 + 4 * t : 1 - 4 * (t - 0.5)) * 1.8);
      let fy = y;
      if (strike && i === 0) [fx, fy] = [15, 3];
      if (dead) [fx, fy] = [(3 - i * 1.3) * 1.4, 4];
      const hip = [3 - i * 1.3, 2 * s, 2.5];
      const knee = [hip[0] + (fx - hip[0]) * 0.5, (hip[1] * s + (fy - hip[1] * s) * (dead ? 1.8 : 0.52)) * s, 8];
      const leg = i * 2 + (s > 0 ? 2 : 1);
      const tip = [fx, fy * s, dead ? 5 : 0];
      P.push(C(LEG, hip, knee, 0.9, 0.65, leg), Ball(LEG, knee, 0.95, leg), C(LEG, knee, tip, 0.6, 0.25, leg));
    });
    // Two pale bars on the back
    P.push(C(OTHER, [-3, 1.4 * s, 7.9], [-7, 2.2 * s, 7.4], 0.5, 0.35));
  }
  return P;
}

function beetle({ phase = 0, strike = false, dead = false }) {
  const P = [E(GASTER, -3, 0, 4, 8, 5.6, 4.4), E(BODY, 6, 0, 3.4, 2.6, 4.2, 2.6), E(BODY, 9, 0, 3, 2, 2.2, 1.6)];
  P.push(C(OTHER, [-10, 0, 7.4], [3, 0, 8.3], 0.18, 0.25));
  for (const s of [-1, 1]) {
    P.push(C(BODY, [10.4, 1.3 * s, 2.4], [13, (strike ? 2.4 : 0.5) * s, 2], 0.6, 0.2));
    P.push(C(LEG, [9.8, 1.6 * s, 3], [13, 5 * s, 3], 0.3, 0.2));
    [[10, 8], [0, 10], [-9, 9]].forEach(([x, y], i) => {
      const t = (phase + ((i + (s > 0 ? 1 : 0)) % 2) * 0.5) % 1;
      let fx = x + (dead || strike ? 0 : (t < 0.5 ? -1 + 4 * t : 1 - 4 * (t - 0.5)) * 2);
      let fy = y;
      if (dead) [fx, fy] = [6 - i * 4, 4];
      const hip = [6 - i * 4, 4 * s, 2];
      const knee = [hip[0] + (fx - hip[0]) * 0.4, (4 + (fy - 4) * (dead ? 1.6 : 0.6)) * s, 4.5];
      const leg = i * 2 + (s > 0 ? 2 : 1);
      const tip = [fx, fy * s, dead ? 4 : 0];
      P.push(C(LEG, hip, knee, 0.8, 0.6, leg), Ball(LEG, knee, 0.9, leg), C(LEG, knee, tip, 0.5, 0.25, leg));
    });
  }
  return P;
}

const egg = () => [E(BODY, 0, 0, 1.2, 2.2, 1.5, 1.2)];
const larva = () =>
  Array.from({ length: 6 }, (_, i) => {
    const a = -1.3 + i * 0.52;
    const r = 1.15 - Math.abs(i - 2.5) * 0.14;
    return E(BODY, 1.9 * Math.sin(a), 1.9 * Math.cos(a) - 1.2, 1, r, r, r * 0.9);
  });
const pupa = () => [C(BODY, [-1.6, 0, 1.2], [1.6, 0, 1.2], 1.25, 1.25), E(OTHER, 2.3, 0, 1.3, 0.8, 1.0, 0.9)];
const seed = () => [E(OTHER, -0.3, 0, 1.2, 2.5, 1.8, 1.2), C(OTHER, [0.8, 0, 1.2], [2.8, 0, 0.9], 1.3, 0.25)];
const crumb = () => [
  E(OTHER, -0.8, 0.3, 1, 1.6, 1.1, 1),
  C(OTHER, [-0.5, -1.2, 1], [2, 0.4, 1], 0.7, 0.15),
  C(OTHER, [0, 0.6, 1.2], [-1.6, 2, 0.8], 0.6, 0.15),
];
const burst = () =>
  Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2 + 0.2;
    const r = i % 2 ? 3.4 : 2.4;
    return C(OTHER, [Math.cos(a) * 1.1, Math.sin(a) * 1.1, 1], [Math.cos(a) * r, Math.sin(a) * r, 1], 0.45, 0.08);
  });

// A cell for a later build step stays empty until then, which keeps the page under 700 kB
const BUILT_STEP = 3;
const fromStep = (step, shapes) => (BUILT_STEP >= step ? shapes : []);

// --- Sheets: cell size in pixels, cell width in units, cells left to right then top to bottom ---
const walk = (n, make) => Array.from({ length: n }, (_, i) => make(i));
export const SHEETS = {
  field: { size: 64, span: 16, cols: 4, cells: walk(8, (i) => ant({ phase: i / 16, thick: 2, joints: false })) },
  close: {
    size: 256,
    span: 16,
    cols: 4,
    cells: [
      ...walk(8, (i) => ant({ phase: i / 16 })),
      ant({ rest: true }),
      fromStep(4, ant({ dead: true })),
      fromStep(6, ant({ phase: 0.1, open: true })),
      fromStep(6, ant({ phase: 0.35, open: true })),
      fromStep(4, queen(0)),
      fromStep(4, queen(0.25)),
      [],
      [],
    ],
  },
  small: { size: 128, span: 8, cols: 4, cells: [fromStep(4, egg()), fromStep(4, larva()), fromStep(4, pupa()), seed(),
    fromStep(6, crumb()), fromStep(6, burst()), [], []] },
  predators: {
    size: 256,
    span: 44,
    cols: 4,
    cells: [spider, beetle].flatMap((animal) => [
      ...walk(6, (i) => animal({ phase: i / 12 })),
      animal({ strike: true }),
      animal({ dead: true }),
    ]),
  },
};

// --- Distance to the shapes ---
function distance(p, x, y, z) {
  if (p.t === 0) {
    const a = (x - p.x) / p.a;
    const b = (y - p.y) / p.b;
    const c = (z - p.z) / p.c;
    const k0 = Math.sqrt(a * a + b * b + c * c);
    const d = a / p.a;
    const e = b / p.b;
    const f = c / p.c;
    const k1 = Math.sqrt(d * d + e * e + f * f);
    return k1 < 1e-9 ? -1 : (k0 * (k0 - 1)) / k1;
  }
  const [a, b, c] = p.p;
  const ux = p.q[0] - a;
  const uy = p.q[1] - b;
  const uz = p.q[2] - c;
  let h = ((x - a) * ux + (y - b) * uy + (z - c) * uz) / (ux * ux + uy * uy + uz * uz);
  h = h < 0 ? 0 : h > 1 ? 1 : h;
  const dx = x - a - ux * h;
  const dy = y - b - uy * h;
  const dz = z - c - uz * h;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (p.r + (p.s - p.r) * h);
}

// Body parts melt into one another. Legs stay hard, so joints read as joints.
const found = { m: 0, leg: 0 };
function sdf(P, x, y, z) {
  let body = 99;
  let limb = 99;
  let material = 0;
  let leg = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i];
    const v = distance(p, x, y, z);
    if (p.m === LEG) {
      if (v < limb) {
        limb = v;
        leg = p.leg;
      }
    } else {
      const k = p.m === OTHER ? 0.02 : 0.25;
      const q = Math.max(k - Math.abs(body - v), 0) / k;
      if (v < body) material = p.m;
      body = Math.min(body, v) - q * q * k * 0.25;
    }
  }
  if (limb < body) {
    found.m = LEG;
    found.leg = leg;
    return limb;
  }
  found.m = material;
  found.leg = 0;
  return body;
}

// Rays run straight down, so only shapes near the ray's x and y can matter.
function near(P, x, y, margin) {
  return P.filter((p) => {
    const [x0, x1, y0, y1] =
      p.t === 0
        ? [p.x - p.a, p.x + p.a, p.y - p.b, p.y + p.b]
        : [
            Math.min(p.p[0] - p.r, p.q[0] - p.s),
            Math.max(p.p[0] + p.r, p.q[0] + p.s),
            Math.min(p.p[1] - p.r, p.q[1] - p.s),
            Math.max(p.p[1] + p.r, p.q[1] + p.s),
          ];
    return x > x0 - margin && x < x1 + margin && y > y0 - margin && y < y1 + margin;
  });
}

function drawCell(shapes, size, span, samples = 3) {
  const n = size * size;
  const plane = () => new Float32Array(n);
  const out = { nx: plane(), ny: plane(), ao: plane(), a: plane(), m: plane(), leg: new Uint8Array(n) };
  if (!shapes.length) return out;
  const unit = span / 16; // distances grow with the animal
  const e = 0.04 * unit;
  const eps = 0.02 * unit;
  const margin = 2 * unit;
  const block = 8;
  for (let bj = 0; bj < size; bj += block) {
    for (let bi = 0; bi < size; bi += block) {
      const centre = (k) => ((k + block / 2) / size - 0.5) * span;
      const P = near(shapes, centre(bi), centre(bj), margin + (block / size) * span);
      if (!P.length) continue;
      for (let j = bj; j < bj + block; j++) {
        for (let i = bi; i < bi + block; i++) {
          let hits = 0;
          let X = 0;
          let Y = 0;
          let A = 0;
          let M = 0;
          let leg = 0;
          for (let s = 0; s < samples * samples; s++) {
            const x = ((i + ((s % samples) + 0.5) / samples) / size - 0.5) * span;
            const y = ((j + (Math.floor(s / samples) + 0.5) / samples) / size - 0.5) * span;
            let z = span * 0.6;
            let hit = false;
            for (let step = 0; step < 80 && z > -1; step++) {
              const d = sdf(P, x, y, z);
              if (d < eps) {
                hit = true;
                break;
              }
              z -= d * 0.9;
            }
            if (!hit) continue;
            hits++;
            const d0 = sdf(P, x, y, z);
            M += found.m;
            leg = found.leg || leg;
            const gx = sdf(P, x + e, y, z) - d0;
            const gy = sdf(P, x, y + e, z) - d0;
            const gz = sdf(P, x, y, z + e) - d0;
            const l = Math.hypot(gx, gy, gz) || 1;
            X += gx / l;
            Y += gy / l;
            let ao = 0;
            for (const r of [0.4, 0.9, 1.6]) {
              const R = r * unit;
              ao += Math.max(0, R - sdf(P, x + (gx / l) * R, y + (gy / l) * R, z + (gz / l) * R)) / R;
            }
            A += 1 - ao / 3;
          }
          if (!hits) continue;
          const q = j * size + i;
          out.nx[q] = X / hits;
          out.ny[q] = Y / hits;
          out.ao[q] = A / hits;
          out.a[q] = hits / (samples * samples);
          out.m[q] = M / hits;
          out.leg[q] = leg;
        }
      }
    }
  }
  return out;
}

// Copy surface values outwards into the empty pixels next to the shape.
function spread(cell, size, passes = 4) {
  const filled = Uint8Array.from(cell.a, (a) => (a > 0 ? 1 : 0));
  for (let pass = 0; pass < passes; pass++) {
    const before = filled.slice();
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const q = j * size + i;
        if (before[q]) continue;
        const from = [i > 0 && q - 1, i < size - 1 && q + 1, j > 0 && q - size, j < size - 1 && q + size].find(
          (k) => k !== false && before[k],
        );
        if (from === undefined) continue;
        for (const key of ["nx", "ny", "ao", "m", "leg"]) cell[key][q] = cell[key][from];
        filled[q] = 1;
      }
    }
  }
  for (let q = 0; q < filled.length; q++) if (!filled[q]) cell.ao[q] = 1;
}

function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  const line = w * 3;
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, y * line, line).copy(raw, y * (line + 1) + 1);
  const chunk = (type, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4);
    data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)) >>> 0, 8 + data.length);
    return b;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header[8] = 8;
  header[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export function sheetPixels(sheet) {
  const { size, span, cols, cells } = sheet;
  const rows = Math.ceil(cells.length / cols);
  const w = cols * size;
  const h = rows * size;
  const rgb = new Uint8Array(w * 2 * h * 3);
  // 16 steps, not the plan's 32: the close sheet is 30% smaller and the page has to stay under 700 kB
  const step = (v) => Math.round(Math.max(0, Math.min(1, v)) * 15) * 17;
  cells.forEach((shapes, c) => {
    const cell = drawCell(shapes, size, span);
    spread(cell, size);
    const cx = (c % cols) * size;
    const cy = Math.floor(c / cols) * size;
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const q = j * size + i;
        const o = ((cy + j) * w * 2 + cx + i) * 3;
        const r = o + w * 3;
        rgb[o] = step(0.5 + cell.nx[q] * 0.5);
        rgb[o + 1] = step(0.5 + cell.ny[q] * 0.5);
        rgb[o + 2] = step(cell.ao[q]);
        rgb[r] = step(cell.a[q]);
        rgb[r + 1] = Math.round(cell.m[q] * 85);
        rgb[r + 2] = cell.leg[q] * 40;
      }
    }
  });
  return { width: w * 2, height: h, rgb };
}

function cwebp(name) {
  const have = execFileSync("docker", ["images", "-q", IMAGE], { encoding: "utf8" }).trim();
  if (!have) execFileSync("docker", ["build", "-t", IMAGE, HERE], { stdio: "inherit" });
  const user = `${process.getuid()}:${process.getgid()}`;
  execFileSync("docker", ["run", "--rm", "--network", "none", "--user", user, "-v", `${HERE}:/work`, IMAGE,
    "cwebp", "-quiet", "-lossless", "-z", "9", "-metadata", "none", `/work/${name}.png`, "-o", `/work/${name}.webp`]);
}

/** web/sheets.js: the sheets the page carries, as text, so one file opened from disk has them. */
export function sheetsModule() {
  const lines = PAGE_SHEETS.map((name) => {
    const { size, cols, cells } = SHEETS[name];
    const data = readFileSync(resolve(HERE, `${name}.webp`)).toString("base64");
    return `  ${name}: { size: ${size}, cols: ${cols}, rows: ${Math.ceil(cells.length / cols)}, data: "${data}" },`;
  });
  return `// Written by assets/bake.mjs. Do not edit.\nexport const SHEETS = {\n${lines.join("\n")}\n};\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const [name, sheet] of Object.entries(SHEETS)) {
    const start = Date.now();
    const { width, height, rgb } = sheetPixels(sheet);
    const file = resolve(HERE, `${name}.png`);
    writeFileSync(file, png(width, height, rgb));
    cwebp(name);
    rmSync(file);
    const bytes = readFileSync(resolve(HERE, `${name}.webp`)).length;
    console.log(`${name}.webp ${width}x${height} ${bytes} bytes, ${((Date.now() - start) / 1000).toFixed(0)} s`);
  }
  writeFileSync(resolve(HERE, "..", "web", "sheets.js"), sheetsModule());
  console.log("wrote web/sheets.js");
}
