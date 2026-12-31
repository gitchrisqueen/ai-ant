// Water in the nest, added to the model of issue 29 (nest-space-model.mjs). It is a model, not the engine.
// docs/nest-water.md says what the rules are for. Results: nest-water-results.txt.
//
// node docs/research/nest-water-model.mjs live|held <first world> <last world> <share> <soak>
//   One line for each world: water that blocks ("water") against water that ants walk through ("through").
// node docs/research/nest-water-model.mjs dry <first world> <last world> <share> <soak>
//   The number of ticks after the bucket until the last water is gone.
// node docs/research/nest-water-model.mjs cost
import { Colony, OPEN } from "./nest-space-model.mjs";

const W = 192;
const H = 128;
const SURFACE = 44;
const ENTRANCE = 96;
const DX = [0, 1, 1, 1, 0, -1, -1, -1];
const DY = [-1, -1, 0, 1, 1, 1, 0, -1];
const STEP = DX.map((dx, d) => DY[d] * W + dx);

// A crew of a fixed size that never ages or leaves, and the living colony of issue 29.
const HELD = { hold: true, foot: true, share: 0, supply: 0, field: 0, dig: 1, start: 200 };
const LIVE = { places: true, foot: true, feelFull: false, supply: 0.288, broodRoom: 0 };

function chance(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Wet extends Colony {
  constructor(options) {
    super(options);
    this.block = options.block;
    this.soak = options.soak;
    this.water = new Uint8Array(W * H);
    this.waiting = 0;
    this.poured = 0;
    this.soaked = 0;
    this.inside = 0;
    this.waterChance = chance(options.seed * 7919); // its own chance numbers, so the ants keep theirs
  }

  pour(units) {
    this.waiting += units;
    this.poured += units;
  }

  /** An ant in a dry cell does not step into a full one. */
  shut(from, to) {
    return this.block && this.water[to] && !this.water[from];
  }

  go(ant, i, d) {
    if (!this.shut(i, i + STEP[d])) super.go(ant, i, d);
  }

  walk(ant, i, room) {
    const r = this.r() & 7;
    const want = r === 0 ? (ant.dir + 1) & 7 : r === 1 ? (ant.dir + 7) & 7 : ant.dir;
    for (let t = 0; t < 8; t++) {
      const d = (want + (t & 1 ? (t + 1) >> 1 : 8 - (t >> 1))) & 7;
      const j = i + STEP[d];
      if (this.cell[j] === OPEN && this.occ[j] < room && !this.shut(i, j)) return super.go(ant, i, d);
    }
  }

  arrive(ant) {
    const mouth = SURFACE * W + ENTRANCE;
    if (this.block && this.water[mouth] && this.water[mouth - 1] && this.water[mouth + 1]) return;
    super.arrive(ant);
  }

  one() {
    super.one();
    if (this.waiting || this.inside) this.flow();
  }

  flow() {
    const { water, cell } = this;
    const free = (j) => cell[j] === OPEN && !water[j];
    for (let y = H - 2; y >= SURFACE; y--) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!water[i]) continue;
        const soil = cell[i + W] === 0 || cell[i - 1] === 0 || cell[i + 1] === 0;
        if (soil && this.waterChance() * this.soak < 1) {
          water[i] = 0;
          this.soaked++;
          this.inside--;
          continue;
        }
        const s = this.waterChance() < 0.5 ? 1 : -1;
        const to = [i + W, i + W + s, i + W - s, i + s].find(free);
        if (to === undefined) continue;
        water[i] = 0;
        water[to] = 1;
      }
    }
    for (let x = ENTRANCE - 1; x <= ENTRANCE + 1 && this.waiting; x++) {
      const i = SURFACE * W + x;
      if (water[i]) continue;
      water[i] = 1;
      this.waiting--;
      this.inside++;
    }
    const full = water.reduce((sum, w) => sum + w, 0);
    if (full !== this.inside || full + this.waiting + this.soaked !== this.poured) throw new Error("water lost");
  }

  antsInWater() {
    return this.ants.filter((a) => a.f & 4 && !(a.f & 2) && this.water[a.y * W + a.x]).length;
  }
}

function compare(kind, seed, share, soak) {
  const at = kind === "live" ? 9000 : 18000;
  const after = 6000;
  const [w, t] = [true, false].map((block) => {
    const c = new Wet({ ...(kind === "live" ? LIVE : HELD), seed, soak, block });
    c.step(at);
    const [dug, food] = [c.dug, c.delivered];
    c.pour(Math.floor(c.open * share));
    let ants = 0;
    let wet = 0;
    for (let tick = 1; tick <= after; tick++) {
      c.step(1);
      ants += c.ants.length;
      if (tick === 1200) wet = c.antsInWater();
    }
    return { dug: c.dug - dug, food: c.delivered - food, ants: (ants / after).toFixed(0), wet };
  });
  const ratio = t.dug ? (w.dug / t.dug).toFixed(2) : "-";
  return [kind, share, soak, seed, w.dug, t.dug, ratio, w.food, t.food, w.ants, t.ants, w.wet, t.wet].join("\t");
}

function dryAfter(seed, share, soak) {
  const c = new Wet({ ...LIVE, seed, soak, block: true });
  c.step(9000);
  c.pour(Math.floor(c.open * share));
  let ticks = 0;
  while (c.waiting || c.inside) {
    c.step(1);
    ticks++;
  }
  return `dry\t${share}\t${soak}\t${seed}\t${ticks}`;
}

const [kind, ...numbers] = process.argv.slice(2);
const [first, last, share, soak] = numbers.map(Number);
if (kind === "cost") {
  const c = new Wet({ ...LIVE, seed: 11, soak: 1000, block: true });
  c.step(9000);
  c.pour(c.open >> 1);
  c.step(150);
  const times = Array.from({ length: 500 }, () => {
    const start = performance.now();
    c.flow();
    return performance.now() - start;
  });
  console.log(`flow: median ${times.sort((a, b) => a - b)[250].toFixed(3)} ms a tick`);
} else if (["live", "held", "dry"].includes(kind) && [first, last, share, soak].every(Number.isFinite)) {
  for (let seed = first; seed <= last; seed++) {
    console.log(kind === "dry" ? dryAfter(seed, share, soak) : compare(kind, seed, share, soak));
  }
} else {
  console.error("Usage: nest-water-model.mjs live|held|dry <first world> <last world> <share> <soak>, or cost");
  process.exitCode = 2;
}
