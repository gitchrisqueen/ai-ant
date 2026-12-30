// A small model of one colony with room in its nest (issue 29). Not the engine.
// The digging is a port of core/dig.blood. It gave the engine's nest, cell for cell, for 50, 100, 200 and
// 400 ants in worlds 1001 and 1002 at ticks 6,000 and 24,000 (nest-space-fit.mjs port).
// The field above ground is four numbers fitted to the engine; a typical error is a factor of 1.32.
// Every option in OFF is one mechanism; with OFF the colony is today's.

const W = 192, H = 128, SURF = 44, ENT = 96, FAR = 65535;
export const SOIL = 0, OPEN = 1, AIR = 2;
const DX = [0, 1, 1, 1, 0, -1, -1, -1], DY = [-1, -1, 0, 1, 1, 1, 0, -1];
const OFFS = DX.map((dx, d) => DY[d] * W + dx);
const GRAIN = 1, SURFACE = 2, IN = 4, LEFT = 8, OUT = 16, LOAD = 32, FETCH = 64, FEED = 128;
const NEST = 0, SEARCH = 1, HOME = 2;
const EGG = 300, LARVA = 540, PUPA = 360; // ticks

export const OFF = {
  dig: 1, // 0 no digging, 1 digging, 3 no ant senses another (key 21)
  foot: false, // walking alone (nest-walk): today's shaft, food and brood as counts, in and out on foot
  places: false, // food and brood have places, ants walk in and out, the queen walks. With foot: the room behind the door of nest-walk
  foodRoom: 8, broodRoom: 2, // per cell; a cell holds food or brood, not both. broodRoom 0: brood has no place, the queen does not walk
  mixed: false, // food and brood may lie in the same cell, each with its own limit
  feelFull: true, // a full cell feels like one more ant
  meet: 0, // tunnels may meet if the way between them on foot is at least this long
  feeding: "count", // count | nurses (#71) | carry
  meals: 4, join: 32, find: "count", // carry: meals per larva; 1 in `join` moves beside hungry brood; find the store by step counts, or "wander"
  // Ants as a network (nest-network.md), only with foot, places and broodRoom 0. An ant with a load and no place in its cell ...
  pass: "", // "deep": hands it to an ant without a task beside it with more steps to the entrance; "any": control, to a random one
  ask: "", // beside an ant that unloaded in the last 100 ticks, turns "back" along its path, to its "cell", or "any" way (control)
  oneIn: 1, // controls: only 1 in so many chances is used, so that the count per load is that of the real rule
  counts: false, // the taker of a load counts as outside, as every ant with a load does in the engine
  uncounted: false, // control without any handing over: an ant inside with a load does not count as outside, so another may go
  atOnce: false, // bound: the load lies in a random free cell as soon as its ant is inside, if there is one
  fast: false, // an ant with a load moves every tick, not every second
  stages: false, // an egg takes 1/4 and a pupa 1/2 of the room of a larva
  totals: false, // fallback: limits on colony totals instead of cells
  crowdOut: false, // a crowded ant may leave although enough ants are outside
  moveCost: 0, // extra energy for each bite of soil
  share: 0.35, start: 100, hold: false,
  // Food falling on the field per tick. The engine gives key 2 x 0.012 heaps of 120 on average: 0.288 at key 2 = 0.2
  // and 0.576 at 0.4. The first two rounds called 0.072 and 0.144 "half" and "all" of the default: 4 times too little.
  supply: 0.144,
  field: 400, seed: 1,
};
// Chance per tick that one searching ant finds food; the food on the field and the number of searching
// ants that halve it; ticks to walk home. Fitted to 6 engine runs, 54 stretches of 2,000 ticks.
export const FIELD = { find: 0.0068, half: 31, crowd: 126, home: 202 };

const mix = (v) => {
  let x = (v ^ (v >>> 16)) >>> 0;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  return x || 0x9e3779b9;
};
const next = (r) => {
  let x = r || 0x6d2b79f5;
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  return x >>> 0;
};

export class Colony {
  constructor(options = {}) {
    const o = (this.o = { ...OFF, ...options });
    const n = W * H;
    this.cell = new Uint8Array(n).fill(SOIL, SURF * W).fill(AIR, 0, SURF * W);
    this.way = new Uint16Array(n).fill(FAR);
    this.dugAt = new Uint32Array(n);
    this.occ = new Uint16Array(n);
    this.pile = new Uint8Array(W);
    this.food = new Uint8Array(n);
    this.room = new Float32Array(n); // room taken by brood
    this.brood = new Array(n); // brood in this cell
    this.full = new Uint8Array(n);
    this.hungry = new Uint8Array(n);
    this.toFood = new Uint8Array(n).fill(250);
    this.toBrood = new Uint8Array(n).fill(250);
    this.foodCells = [];
    this.foodAt = new Int32Array(n).fill(-1);
    this.rng = mix((o.seed ^ 0xd16d16d1) >>> 0);
    this.lot = mix((o.seed ^ 0x51ab5eed) >>> 0); // everything that is not digging
    this.open = 0; this.dug = 0; this.tick = 0; this.ants = []; this.young = []; this.fetch = true; this.arrivals = 0; this.waited = 0; this.nextId = 1;
    this.store = o.hold ? 0 : 200; this.stored = 0; // stored: whole loads lying in cells
    this.eaten = 0; this.jaws = 0; this.lost = 0; this.delivered = 0; this.lay = 0;
    this.ground = o.field; this.births = 0; this.starved = 0; this.reared = 0;
    this.wait = { food: 0, brood: 0, door: 0 }; // what the colony is short of, slow averages
    this.trips = 0; this.tripTicks = 0;
    this.placed = 0; this.search = 0; this.freed = 0; this.free = 0; this.handed = 0; this.asked = 0;
    const dig = (x, y, way) => {
      const i = y * W + x;
      this.cell[i] = OPEN; this.way[i] = way; this.open++;
    };
    for (let y = 0; y < 5; y++) for (let x = ENT - 1; x <= ENT + 1; x++) dig(x, SURF + y, y);
    if (o.places) {
      // The first room: 15 by 5 cells under the shaft. The store at the start must lie somewhere.
      for (let y = 5; y < 10; y++) for (let x = ENT - 7; x <= ENT + 7; x++) dig(x, SURF + y, o.foot ? 4 + Math.max(y - 4, Math.abs(x - ENT) - 1) : Math.max(y, y - 5 + Math.abs(x - ENT) + 4));
      this.queen = { i: (SURF + 7) * W + ENT, dir: 4 };
      for (let k = 0; k < 200; k++) {
        const x = ENT - 7 + Math.floor(k / 8 / 5);
        this.putFood((SURF + 5 + (Math.floor(k / 8) % 5)) * W + x);
      }
    }
    for (let k = 0; k < o.start; k++) {
      const max = 2700 + 1800 * this.u();
      this.hatch(max, this.u() * max * 0.25, -1);
    }
  }
  u() { this.lot = next(this.lot); return this.lot / 4294967296; }
  r() { return (this.rng = next(this.rng)); }

  hatch(max, age, at) {
    const a = { id: this.nextId++, state: NEST, e: 1, age, max, t: 0, x: 0, y: 0, dir: 0, f: 0, mem: 0, load: 0, since: 0 };
    this.ants.push(a);
    if (at >= 0) this.place(a, at, Math.floor(this.u() * 8), IN);
    return a;
  }
  place(a, i, dir, flags) {
    a.x = i % W; a.y = (i - a.x) / W; a.dir = dir; a.f = flags; a.mem = 0;
    this.occ[i]++;
  }

  // ---- things in cells
  touchFull(i) {
    this.full[i] = !this.o.totals && (this.food[i] >= this.o.foodRoom || (this.o.broodRoom && this.room[i] >= this.o.broodRoom)) ? 1 : 0;
  }
  putFood(i) {
    if (this.food[i]++ === 0) { this.foodAt[i] = this.foodCells.length; this.foodCells.push(i); }
    this.stored++; this.touchFull(i);
  }
  takeFood(i) {
    if (--this.food[i] === 0) {
      const at = this.foodAt[i], last = this.foodCells.pop();
      if (last !== i) { this.foodCells[at] = last; this.foodAt[last] = at; }
      this.foodAt[i] = -1;
    }
    this.stored--; this.touchFull(i);
  }
  eat(want) {
    const got = Math.min(want, Math.max(0, this.store));
    this.store -= got; this.eaten += got;
    // Food goes from mouth to mouth, so the eater need not stand at the store.
    if (this.o.places) while (this.stored > Math.ceil(this.store - 1e-9)) this.takeFood(this.foodCells[Math.floor(this.u() * this.foodCells.length)]);
    return got;
  }
  foodFits(i) {
    if (this.way[i] < 5 || this.cell[i] !== OPEN) return false;
    if (this.o.totals) return this.stored < this.o.foodRoom * 0.25 * this.open;
    return (this.o.mixed || this.room[i] === 0) && this.food[i] < this.o.foodRoom;
  }
  broodFits(i, size) {
    if (this.way[i] < 5) return false;
    if (this.o.totals) return this.young.length < this.o.broodRoom * 0.25 * this.open;
    return (this.o.mixed || this.food[i] === 0) && this.room[i] + size <= this.o.broodRoom;
  }
  size(stage) { return this.o.stages ? [0.25, 1, 0.5][stage] : 1; }

  // ---- digging, as in core/dig.blood
  isOpen(x, y) { return x >= 0 && x < W && y >= 0 && y < H && this.cell[y * W + x] !== SOIL; }
  openings(x, y) {
    if (x < 2 || x > 189 || y > 125 || y < 46 || this.cell[y * W + x] !== SOIL) return 0;
    let changes = 0, prev = this.isOpen(x + DX[7], y + DY[7]);
    for (let d = 0; d < 8; d++) { const o = this.isOpen(x + DX[d], y + DY[d]); if (o !== prev) changes++; prev = o; }
    return changes;
  }
  mayDig(x, y, d, own) {
    const changes = this.openings(x, y), meet = this.o.meet;
    if (changes !== 2 && !(meet && changes === 4)) return false;
    // Another tunnel is one that is far away on foot.
    const other = (i) => this.way[i] !== FAR && Math.abs(this.way[i] - own) >= meet;
    if (changes === 4) {
      let found = false;
      for (let k = 0; k < 8; k++) {
        const j = y * W + x + OFFS[k];
        if (this.cell[j] !== OPEN) continue;
        if (other(j)) found = true;
        else if (Math.abs(this.way[j] - own) > 3) return false;
      }
      return found;
    }
    for (let k = 7; k < 10; k++) {
      const e = (d + k) & 7;
      for (let q = 1; q <= 5; q++) {
        const ox = x + q * DX[e], oy = y + q * DY[e];
        if (!this.isOpen(ox, oy)) continue;
        if (!meet || oy < SURF || !other(oy * W + ox)) return false;
        break;
      }
    }
    return true;
  }
  drop(from) {
    const height = (x) => (x < 0 || x >= W ? 0 : this.pile[x]);
    const crater = (x) => { const a = Math.abs(x - 96); return a === 0 ? -1 : Math.floor((a - 1) / 2); };
    let x = from;
    for (;;) {
      if (x < 0 || x >= W) return;
      const away = x < 96 ? -1 : 1, h = height(x), inward = x - 2 * away;
      if (h >= crater(x)) x += away;
      else if (h > height(x + 2 * away)) x += 2 * away;
      else if (h > height(inward) && height(inward) < crater(inward)) x = inward;
      else break;
    }
    this.pile[x]++;
  }
  onHeap(a) {
    const side = a.f & LEFT ? -1 : 1;
    if (a.f & GRAIN) {
      a.x += side;
      const edge = a.x < 1 || a.x > 190, off = Math.abs(a.x - 96);
      if (edge || (off > 3 && this.r() >>> 22 < (this.pile[a.x] > 0 ? 60 : 25))) { this.drop(a.x); a.f &= IN | SURFACE | LEFT; }
      return;
    }
    const x = a.x - side;
    if (x >= 95 && x <= 97) {
      if (this.occ[SURF * W + x] >= 2) return;
      this.occ[SURF * W + x]++;
      a.y = SURF; a.dir = 4; a.f = IN;
    }
    a.x = x;
  }
  enter(a, flags = 0) {
    const x = ENT - 1 + (this.r() % 3), y = SURF + (this.r() % 5), dir = 3 + (this.r() % 3), i = y * W + x;
    // With places an ant without a load waits on the doorstep until there is room.
    if (this.occ[i] >= (this.o.places && !this.o.foot && !flags ? 2 : 255)) return false;
    this.place(a, i, dir, IN | flags);
    a.since = this.tick;
    return true;
  }
  // Walking alone: one of the three top cells. With 2 ants in it, or 2,000 in the nest, the ant waits outside.
  arrive(a) {
    const i = SURF * W + ENT - 1 + (this.r() % 3), dir = 3 + (this.r() % 3);
    this.arrivals++;
    if (this.occ[i] >= 2 || this.ants.reduce((n, k) => n + (k.f & IN ? 1 : 0), 0) >= 2000) { this.waited++; return; }
    if (!a.load) { a.state = NEST; this.crew--; }
    this.place(a, i, dir, IN | (a.load ? LOAD : 0));
    a.since = a.came = this.tick;
    if (this.o.uncounted && a.load) this.crew--;
  }
  unload(a) { a.load = 0; this.jaws--; this.store++; this.delivered++; }
  leave(a) {
    if (this.o.foot && a.f & LOAD) {
      // It died inside: its load is in the nest. With places it is dropped on the field, as outside.
      if (this.o.places) { a.load = 0; this.jaws--; this.ground++; } else this.unload(a);
    }
    if (a.f & IN && !(a.f & SURFACE)) this.occ[a.y * W + a.x]--;
    if (a.load) { this.jaws -= a.load; this.lost += a.load; a.load = 0; }
    a.f = 0;
  }
  go(a, i, d) {
    const j = i + OFFS[d];
    if (this.occ[j] >= 255) return;
    this.occ[i]--; this.occ[j]++;
    a.x += DX[d]; a.y += DY[d]; a.dir = d;
  }
  walk(a, i, room) {
    const r = this.r() & 7, want = r === 0 ? (a.dir + 1) & 7 : r === 1 ? (a.dir + 7) & 7 : a.dir;
    for (let t = 0; t < 8; t++) {
      const e = (want + (t & 1 ? (t + 1) >> 1 : 8 - (t >> 1))) & 7, j = i + OFFS[e];
      if (this.cell[j] === OPEN && this.occ[j] < room) return this.go(a, i, e);
    }
  }
  // Towards the lowest count beside the ant.
  follow(a, i, counts) {
    let best = counts[i], dir = -1, ties = 0;
    for (let d = 0; d < 8; d++) {
      const j = i + OFFS[d];
      if (this.cell[j] !== OPEN || counts[j] > best || counts[j] >= counts[i]) continue;
      if (counts[j] < best) ties = 0;
      best = counts[j];
      if (this.r() % ++ties === 0) dir = d;
    }
    if (dir < 0 || this.o.find === "wander") this.walk(a, i, 255);
    else this.go(a, i, dir);
  }
  near(i, map) {
    if (map[i]) return i;
    for (let d = 0; d < 8; d++) if (map[i + OFFS[d]]) return i + OFFS[d];
    return -1;
  }

  // An ant without its load: back out, or stays in if too many are outside. One that took a load inside stays in.
  done(a) {
    if (a.state === NEST) return;
    this.freed++; this.free += this.tick - a.came;
    if (this.o.uncounted) { if (this.crew < this.target) { this.crew++; a.f |= OUT; } else a.state = NEST; return; }
    if (this.crew > this.target) { a.state = NEST; this.crew--; } else a.f |= OUT;
  }
  beside(a, fits) {
    return this.ants.filter((b) => b !== a && b.f & IN && !(b.f & SURFACE) && Math.abs(b.x - a.x) <= 1 && Math.abs(b.y - a.y) <= 1 && fits(b));
  }
  // The taker keeps the state nest, so it does not count as outside and the giver may go out again.
  handOver(a, own) {
    const all = this.beside(a, (b) => b.state === NEST && b.f === IN), deep = all.filter((b) => this.way[b.y * W + b.x] > own);
    if (!deep.length || (this.o.oneIn > 1 && this.r() % this.o.oneIn)) return false;
    const from = this.o.pass === "deep" ? deep : all, b = from[this.r() % from.length];
    b.f |= LOAD; b.load = 1; b.since = a.since; a.load = 0; a.f = IN;
    if (this.o.counts) { b.state = HOME; b.came = this.tick; this.crew++; }
    this.handed++; this.done(a);
    return true;
  }
  askWay(a) {
    const know = this.beside(a, (b) => this.tick - (b.told ?? -999) <= 100);
    if (!know.length || (this.o.oneIn > 1 && this.r() % this.o.oneIn)) return;
    const b = know[this.r() % know.length], any = this.r() & 7;
    this.asked++;
    if (this.o.ask === "any") a.dir = any;
    else if (this.o.ask === "back") a.dir = (b.dir + 4) & 7;
    else {
      const dx = Math.sign((b.cell % W) - a.x), dy = Math.sign(Math.floor(b.cell / W) - a.y);
      if (dx || dy) a.dir = DX.findIndex((x, d) => x === dx && DY[d] === dy);
    }
  }
  putAnywhere(a) {
    const free = [];
    for (let i = SURF * W; i < W * H; i++) if (this.foodFits(i)) free.push(i);
    if (!free.length) return false;
    this.putFood(free[this.r() % free.length]); this.store++; this.delivered++; this.jaws--; a.load = 0; a.f = IN;
    this.placed++; this.search += this.tick - a.since;
    return true;
  }

  move(a, now) {
    if (a.f & SURFACE) return this.onHeap(a);
    const o = this.o, x = a.x, y = a.y, i = y * W + x;
    let n = 0;
    if (o.dig !== 3) {
      n = this.occ[i] - 1;
      const feel = o.places && o.feelFull;
      if (feel) n += this.full[i];
      for (let d = 0; d < 8; d++) { const j = i + OFFS[d]; n += this.occ[j]; if (feel) n += this.full[j]; }
      if (n > 8) n = 8;
    }
    a.mem = (a.mem + ((n << 20) >>> 9) - (a.mem >>> 9)) >>> 0;
    let urge = a.mem >>> 10 > 3900;
    if (o.totals) urge ||= this.stored > o.foodRoom * 0.2 * this.open || this.young.length > o.broodRoom * 0.2 * this.open;

    const own = this.way[i];
    let best = own, outDir = 8, ties = 0;
    for (let d = 0; d < 8; d++) {
      const j = i + OFFS[d];
      if (this.cell[j] !== OPEN) continue;
      const way = this.way[j];
      if (way <= best && way < own) {
        if (way < best) ties = 0;
        best = way; ties++;
        if (this.r() % ties === 0) outDir = d;
      }
    }
    if (best + 1 < own) this.way[i] = best + 1;
    if (o.feeding === "carry" && o.find === "count") {
      // Two more counts, to food and to hungry brood. They may also go up, because both run out.
      let f = 249, b = 249;
      for (let d = 0; d < 8; d++) {
        const j = i + OFFS[d];
        if (this.cell[j] !== OPEN) continue;
        if (this.toFood[j] < f) f = this.toFood[j];
        if (this.toBrood[j] < b) b = this.toBrood[j];
      }
      this.toFood[i] = this.food[i] ? 0 : f + 1;
      this.toBrood[i] = this.hungry[i] ? 0 : b + 1;
    }

    if (a.f & GRAIN) {
      if (y === SURF) { this.occ[i]--; a.f |= SURFACE | (this.r() & 1 ? 0 : LEFT); return; }
      if (outDir === 8) outDir = 0;
      if (this.cell[i + OFFS[outDir]] === OPEN) this.go(a, i, outDir);
      return;
    }
    if (a.f & LOAD && o.foot && !o.places) {
      if (own < 4) return this.walk(a, i, 255);
      this.unload(a);
      a.f = IN;
      if (this.crew > this.target) { a.state = NEST; this.crew--; } else { a.f |= OUT; a.since = this.tick; }
      return;
    }
    if (a.f & LOAD) {
      if (this.foodFits(i)) {
        this.putFood(i); this.store++; this.delivered++; this.jaws--; a.load = 0; a.f = IN;
        this.wait.food += (this.tick - a.since - this.wait.food) / 256;
        this.placed++; this.search += this.tick - a.since; a.told = this.tick; a.cell = i;
        this.done(a);
      } else if (o.atOnce && this.putAnywhere(a)) this.done(a);
      else if (!(o.pass && this.handOver(a, own))) {
        if (o.ask) this.askWay(a);
        this.walk(a, i, 255);
      }
      return;
    }
    if (a.f & OUT) {
      if (y === SURF) { this.trips++; this.tripTicks += this.tick - a.since; this.leave(a); a.state = SEARCH; }
      else if (outDir === 8 && o.foot) { if (this.cell[i + OFFS[0]] === OPEN) this.go(a, i, 0); } // as with a grain
      else if (outDir === 8) this.walk(a, i, 255);
      else this.go(a, i, outDir);
      return;
    }
    if (o.feeding === "carry") {
      if (this.fetch && !(a.f & (FETCH | FEED)) && this.stored > 0 && this.near(i, this.hungry) >= 0 && this.r() % o.join === 0) a.f |= FETCH;
      if (a.f & FETCH) {
        const at = this.near(i, this.food);
        if (at >= 0 && this.store >= 1) {
          this.takeFood(at); this.store--; a.load = 1; this.jaws++; a.f = IN | FEED;
        } else if (this.r() % 256 === 0) a.f = IN; // gives up
        else this.follow(a, i, this.toFood);
        return;
      }
      if (a.f & FEED) {
        const at = this.near(i, this.hungry);
        if (at < 0) return this.follow(a, i, this.toBrood);
        const b = this.brood[at].find((k) => k.hungry);
        b.food += 1 / o.meals; b.hungry = false; b.wait = 0; this.hungry[at]--;
        a.load -= 1 / o.meals; this.jaws -= 1 / o.meals; this.eaten += 1 / o.meals;
        if (a.load < 1e-9) { a.load = 0; a.f = IN; }
        return;
      }
    }

    if (urge && o.crowdOut && a.e >= 0.75 && this.r() % 1024 === 0) { a.f |= OUT; a.state = HOME; a.since = this.tick; this.crew++; return; }
    if (urge && o.dig) {
      const d = (a.dir + (this.r() % 3) + 7) & 7, tx = x + DX[d], ty = y + DY[d];
      if (this.mayDig(tx, ty, d, own)) {
        const t = i + OFFS[d];
        let fresh = 0;
        for (let k = 0; k < 8; k++) { const at = this.dugAt[t + OFFS[k]]; if (at && now + 1 - at < 3000) fresh++; }
        let p = 1 + Math.floor((1000 * fresh * fresh) / (fresh * fresh + 25));
        if (DY[d] === 0) p = (p * 300) >> 10; else if (DY[d] < 0) p = (p * 30) >> 10;
        if (this.r() % 1024 < p) {
          this.cell[t] = OPEN; this.dugAt[t] = now + 1; this.dug++; this.open++;
          let m = FAR;
          for (let k = 0; k < 8; k++) { const j = t + OFFS[k]; if (this.cell[j] === OPEN && this.way[j] < m) m = this.way[j]; }
          this.way[t] = m < FAR ? m + 1 : FAR;
          a.f |= GRAIN; a.e -= o.moveCost;
          return;
        }
      }
    }
    this.walk(a, i, 2);
  }

  // ---- one tick
  step(ticks = 1) { while (ticks-- > 0) this.one(); return this; }
  one() {
    const o = this.o;
    if (!o.hold) this.life();
    for (const a of this.ants) {
      if (!o.places && !o.foot && a.state !== NEST && a.f & IN) this.leave(a); // today: gone at once, from any depth
      if (a.state === NEST && !(a.f & IN)) {
        const ok = this.enter(a);
        if (o.places) this.wait.door += ((ok ? 0 : 1) - this.wait.door) / 4096;
      } else if (o.foot && a.state === HOME && !(a.f & IN) && a.t <= 0) this.arrive(a);
      else if (a.state === HOME && o.places && !(a.f & IN) && a.t <= 0) {
        // Back from the field, with a load or hungry.
        if (a.load) this.enter(a, LOAD);
        else { a.state = NEST; this.crew--; this.enter(a); }
      }
    }
    const now = this.tick >>> 1, turn = this.tick & 1;
    for (const a of this.ants) if (a.f & IN && ((a.id & 1) === turn || (o.fast && a.f & LOAD))) this.move(a, now);
    if (o.places && o.broodRoom && !o.hold && turn) this.queenMoves();
    this.tick++;
  }
  queenMoves() {
    const q = this.queen;
    if (this.lay >= 3000 && this.store >= 10 && this.ants.length) {
      const ok = this.broodFits(q.i, this.size(0));
      this.wait.brood += ((ok ? 0 : 1) - this.wait.brood) / 256;
      if (ok) { this.lay -= 3000; this.egg(q.i); }
    }
    this.lay = Math.min(this.lay, 6000); // eggs she finds no place for are not saved up
    const t = Math.floor(this.u() * 8);
    const want = t === 0 ? 1 : t === 1 ? 7 : 0;
    for (let k = 0; k < 8; k++) {
      const e = (q.dir + want + (k & 1 ? (k + 1) >> 1 : 8 - (k >> 1))) & 7, j = q.i + OFFS[e];
      if (this.cell[j] === OPEN && this.way[j] >= 5) { q.i = j; q.dir = e; return; }
    }
  }
  egg(at) {
    const b = { stage: 0, t: 0, food: 0, wait: 0, hungry: false, at };
    this.young.push(b);
    if (at >= 0) { (this.brood[at] ||= []).push(b); this.room[at] += this.size(0); this.touchFull(at); }
  }
  gone(b) {
    if (b.at < 0) return;
    const c = this.brood[b.at];
    c.splice(c.indexOf(b), 1);
    this.room[b.at] = c.reduce((s, k) => s + this.size(k.stage), 0);
    if (b.hungry) this.hungry[b.at]--;
    this.touchFull(b.at);
  }
  life() {
    const o = this.o, F = FIELD;
    this.ground += o.supply;
    let out = 0, searching = 0;
    for (const a of this.ants) { if (a.state !== NEST && !(o.uncounted && a.f & LOAD)) out++; if (a.state === SEARCH) searching++; }
    const luck = F.find / (1 + searching / F.crowd);
    this.crew = out;
    this.target = Math.floor(this.ants.length * o.share + 0.5);
    let resting = 0;
    for (let k = 0; k < this.ants.length; k++) {
      const a = this.ants[k], inside = o.places || o.foot ? (a.f & IN) !== 0 : a.state === NEST;
      a.e -= inside ? 1 / 3600 : 1 / 1800;
      a.age++;
      const canEat = o.places || o.foot ? inside : a.state === NEST || (a.state === HOME && a.t <= 1);
      if (canEat && a.e < 0.7 && this.store > 0) a.e += this.eat((1 - Math.max(0, a.e)) * 0.25) * 4;
      if (a.e <= 0 || a.age >= a.max) {
        if (a.state !== NEST && !(o.uncounted && a.f & LOAD)) this.crew--;
        this.leave(a);
        const last = this.ants.pop();
        if (last !== a) this.ants[k--] = last;
        continue;
      }
      if (a.state === NEST) {
        const idle = o.places || o.foot ? a.f === IN : true;
        if (idle) resting++;
        if (idle && a.e >= 0.75 && this.crew < this.target) {
          this.crew++;
          if (o.places || o.foot) { a.state = HOME; a.f |= OUT; a.since = this.tick; } else { a.state = SEARCH; this.trips++; }
        }
      } else if (a.state === SEARCH) {
        // Outside: finds food by chance, more often when more lies there.
        const g = this.ground;
        if (g >= 1 && this.u() < (luck * g) / (g + F.half)) {
          this.ground--; a.load = 1; this.jaws++; a.state = HOME; a.t = F.home * (0.5 + this.u());
        } else if (a.e < 0.35) { a.state = HOME; a.t = F.home * (0.5 + this.u()); }
      } else if (!(a.f & IN) && --a.t <= 0 && !o.places && !o.foot) {
        if (a.load) { a.load = 0; this.jaws--; this.store++; this.delivered++; }
        if (a.e < 0.35 || this.crew > this.target) { a.state = NEST; this.crew--; } else a.state = SEARCH;
      }
    }

    if (this.store >= 10 && this.ants.length) this.lay += this.store;
    if (!o.places || !o.broodRoom) while (this.lay >= 3000) { this.lay -= 3000; this.egg(-1); }

    let care = Infinity;
    if (o.feeding === "nurses") {
      care = Math.floor(0.4 * resting);
      this.young.sort((a, b) => b.stage - a.stage || b.t - a.t); // the most grown eat first
    }
    let gone = 0;
    for (const b of this.young) {
      if (b.stage !== 1) {
        b.t++;
        if (b.stage === 0 && b.t >= EGG) this.grow(b, 1);
        else if (b.stage === 2 && b.t >= PUPA) {
          b.stage = 9; gone++; this.births++;
          const at = b.at;
          this.gone(b);
          this.hatch(2700 + 1800 * this.u(), 0, at);
        }
        continue;
      }
      let fed = b.food >= 1 - 1e-9;
      if (!fed) {
        if (o.feeding === "carry") {
          fed = b.t < b.food * LARVA;
          if (!b.hungry && !fed) { b.hungry = true; this.hungry[b.at]++; }
        } else if (care > 0 && this.store > 0) {
          care--; b.food += this.eat(Math.min(1 / LARVA, 1 - b.food)); fed = true;
        }
      }
      if (fed) { b.t++; b.wait = 0; } else if (++b.wait >= 1800) { b.stage = 9; gone++; this.starved++; this.gone(b); continue; }
      if (b.t >= LARVA && b.food >= 1 - 1e-9) { this.grow(b, 2); this.reared++; }
    }
    if (gone) this.young = this.young.filter((b) => b.stage !== 9);
  }
  grow(b, stage) {
    b.stage = stage; b.t = 0;
    if (b.at >= 0) { this.room[b.at] = this.brood[b.at].reduce((s, k) => s + this.size(k.stage), 0); this.touchFull(b.at); }
  }

  // ---- checks
  /** Null, or what is wrong: food adds up, and no cell holds more than its limit. */
  wrong() {
    const start = this.o.hold ? 0 : 200;
    const sum = this.store + this.eaten + this.jaws + this.lost;
    const carried = this.delivered + start + this.takenFromField();
    if (Math.abs(sum - carried) > 1e-4) return `food ${sum} is not ${carried}`;
    if (!this.o.places) return null;
    let cells = 0;
    for (let i = 0; i < this.food.length; i++) {
      cells += this.food[i];
      if (!this.o.mixed && this.food[i] && this.room[i]) return "food and brood in one cell";
      if (!this.o.totals && (this.food[i] > this.o.foodRoom || (!this.o.stages && this.room[i] > this.o.broodRoom))) return "a cell above its limit";
    }
    if (cells !== this.stored || this.stored < this.store - 1e-6 || this.stored >= this.store + 1 + 1e-6) return `grid ${cells}, store ${this.store}`;
    return null;
  }
  // Loads picked up in the field and not yet delivered.
  takenFromField() {
    return this.o.field + this.o.supply * this.tick - this.ground - this.delivered;
  }
}

/** Loops: pieces of soil of 6 cells or more that tunnels close in. Hole: side of the largest open square. */
export function shape(c) {
  const seen = new Uint8Array(W * H), four = [-W, -1, 1, W];
  let loops = 0, hole = 0;
  const side = new Uint8Array(W * H);
  for (let i = SURF * W; i < W * H; i++) {
    if (c.cell[i] === OPEN) { side[i] = 1 + Math.min(side[i - 1], side[i - W], side[i - W - 1]); hole = Math.max(hole, side[i]); }
    if (c.cell[i] !== SOIL || seen[i]) continue;
    const queue = [i];
    let closed = true;
    seen[i] = 1;
    for (let q = 0; q < queue.length; q++) {
      const x = queue[q] % W, y = (queue[q] - x) / W;
      if (x === 0 || x === W - 1 || y === H - 1) closed = false;
      for (const d of four) {
        const j = queue[q] + d;
        if (j < SURF * W || j >= W * H || (x === 0 && d === -1) || (x === W - 1 && d === 1) || seen[j] || c.cell[j] !== SOIL) continue;
        seen[j] = 1; queue.push(j);
      }
    }
    if (closed && queue.length >= 6) loops++;
  }
  return { loops, hole };
}
