#!/usr/bin/env node
// Caterpillars (issue 223): the pass lines 1 to 6, over 20 fixed seeds.
//   ./dev wasm
//   node docs/research/caterpillar-run.mjs --out part.jsonl                 # every job, about an hour
//   node docs/research/caterpillar-run.mjs --shard 1/4 --out part1.jsonl    # one part of four
//   node docs/research/caterpillar-run.mjs --report part*.jsonl --write     # caterpillar.txt
// --seeds 101,102 takes other seeds. --minutes m stops in time (exit 3: run it again): a run goes on from what
// --out already holds. Tuning used seeds 101 to 120. The test seeds are 301 to 320.
//
// The pass lines, copied from the issue. They were written before the first run and were not moved.
//   1. In 20 of 20 worlds no ant is ever inside a body, and no step of an ant crosses one.
//   2. In 20 of 20 worlds the food in a fresh body equals the food that caterpillar ate, to the load.
//   3. In 20 of 20 worlds food is neither made nor lost: heaps, loads, stores, bodies, living caterpillars
//      and meals add up.
//   4. A dead body next to a colony is carried home, and the way through it opens.
//   5. The default colony is alive after 10 minutes with a caterpillar every 3 minutes, in at least 19 of 20
//      worlds.
//   6. In at least 15 of 20 worlds it brings home less food in those 10 minutes than without caterpillars,
//      counted without the loads from bodies.
//
// Three worlds for each seed:
//   plain   the default colony for 10 minutes, without and with a caterpillar every 3 minutes: lines 1, 2, 5, 6.
//   closed  no new food, six more heaps of 200, a caterpillar every 30 s for 5 minutes: lines 1, 2, 3.
//           What was ever there is then in heaps and bodies, in jaws, inside caterpillars, or delivered, and
//           what was delivered is what is stored or was eaten. So the count is exact, in whole loads.
//   body    one heap of 2,500 next to the nest and one caterpillar at it, for 10 minutes: line 4. The heap
//           outlasts the caterpillar, so the body lies next to the nest.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { loadEngine } from "../../scenarios/host.mjs";
import { shardArgs } from "./shard.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const SEEDS = Array.from({ length: 20 }, (_, i) => 301 + i);
const WORLDS = ["plain", "closed", "body"];
const MINUTE = 1800;
const RADIUS = 6, REACH = 10.01, CELL = 32, MAX_PARTS = 400, MAX_ANTS = 5000;

const { values } = parseArgs({
  options: {
    shard: { type: "string" }, out: { type: "string" }, seeds: { type: "string" }, minutes: { type: "string" },
    report: { type: "boolean" }, write: { type: "boolean" },
  },
  allowPositionals: true,
  strict: false,
});

const records = new Float32Array(8 * MAX_PARTS);
const antBuf = new Float32Array(8 * MAX_ANTS);
const stats = new Float32Array(20);
const things = new Float32Array(5 * 900);

// The parts of the bodies as they are now.
function readParts(world) {
  const n = world.readCaterpillars(records), parts = [];
  for (let o = 0; o < n * 8; o += 8) {
    parts.push({
      id: records[o], part: records[o + 1], x: records[o + 2], y: records[o + 3],
      dead: records[o + 5] === 1, food: records[o + 6],
    });
  }
  return parts;
}

function readAnts(world) {
  const n = world.readAnts(antBuf), ants = new Map();
  for (let o = 0; o < n * 8; o += 8) {
    ants.set(antBuf[o + 7], { x: antBuf[o], y: antBuf[o + 1], state: antBuf[o + 3], colony: antBuf[o + 4] });
  }
  return ants;
}

// The squared distance from (px, py) to the segment a-b.
function toSegment(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len2)) : 0;
  return (px - a.x - t * dx) ** 2 + (py - a.y - t * dy) ** 2;
}

const side = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const crosses = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

// Things in cells of CELL units, each filed under every cell its box touches.
function grid(items, box) {
  const cells = new Map();
  for (const item of items) {
    const [x0, y0, x1, y1] = box(item);
    for (let y = Math.floor(y0 / CELL); y <= Math.floor(y1 / CELL); y++) {
      for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) {
        const key = y * 4096 + x;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(item);
      }
    }
  }
  return (a, b) => {
    const found = new Set();
    for (let y = Math.floor(Math.min(a.y, b.y) / CELL); y <= Math.floor(Math.max(a.y, b.y) / CELL); y++) {
      for (let x = Math.floor(Math.min(a.x, b.x) / CELL); x <= Math.floor(Math.max(a.x, b.x) / CELL); x++) {
        for (const item of cells.get(y * 4096 + x) ?? []) found.add(item);
      }
    }
    return found;
  };
}

// Line 1: ants inside a part now, and steps that cross one. A step crosses if it goes into a part from outside
// it, or over the line from one part to the next of the tick before.
function breaches(before, ants, parts, spine) {
  let inside = 0, crossed = 0;
  if (!parts.length && !spine.length) return { inside, crossed };
  const near = grid(parts, (p) => [p.x - RADIUS, p.y - RADIUS, p.x + RADIUS, p.y + RADIUS]);
  const lines = grid(spine, ([a, b]) =>
    [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)]);
  const room = (RADIUS - 0.001) ** 2;
  for (const [id, ant] of ants) {
    const was = before.get(id) ?? ant;
    let isIn = false, isOver = false;
    for (const p of near(was, ant)) {
      if ((ant.x - p.x) ** 2 + (ant.y - p.y) ** 2 < room) isIn = true;
      else if ((was.x - p.x) ** 2 + (was.y - p.y) ** 2 >= room && toSegment(p.x, p.y, was, ant) < room) isOver = true;
    }
    for (const [a, b] of lines(was, ant)) if (crosses(was, ant, a, b)) isOver = true;
    inside += isIn;
    crossed += isOver;
  }
  return { inside, crossed };
}

const spineOf = (parts) => parts.slice(1)
  .map((p, i) => [parts[i], p])
  .filter(([a, b]) => a.id === b.id && b.part === a.part + 1);

// Runs `ticks` ticks and watches every one. `each(parts)` is called after each.
function watch(world, ticks, each) {
  const out = { inside: 0, crossed: 0, bodies: 0, unequal: 0, eaten: 0, bodyHome: 0, atDeath: [] };
  let ants = readAnts(world), parts = readParts(world);
  const fromBody = new Set();
  const nests = [];
  for (let o = 0, n = world.readThings(things); o < n * 5; o += 5) {
    if (things[o] === 3) nests.push({ x: things[o + 1], y: things[o + 2], colony: things[o + 4] });
  }
  for (let tick = 0; tick < ticks; tick++) {
    world.step(1);
    const now = readAnts(world), next = readParts(world);
    const { inside, crossed } = breaches(ants, now, next, spineOf(parts));
    out.inside += inside;
    out.crossed += crossed;

    // Line 2: a caterpillar that has just died. It does not eat in that tick.
    for (const head of parts.filter((p) => !p.dead && p.part === 0)) {
      const body = next.filter((p) => p.id === head.id);
      if (body.some((p) => !p.dead)) continue;
      const food = body.reduce((sum, p) => sum + p.food, 0);
      out.bodies++;
      out.eaten += head.food;
      out.unequal += food !== head.food;
      out.atDeath.push({ x: head.x, y: head.y, food: head.food, parts: body.map((p) => ({ x: p.x, y: p.y })) });
    }

    // The loads an ant takes from a dead part, and whether it brings them home.
    const left = new Map(next.filter((p) => p.dead).map((p) => [p.id * 256 + p.part, p.food]));
    const taken = parts.filter((p) => p.dead)
      .map((p) => ({ x: p.x, y: p.y, loads: p.food - (left.get(p.id * 256 + p.part) ?? 0) }))
      .filter((p) => p.loads > 0);
    for (const [id, ant] of now) {
      const was = ants.get(id);
      if (!was) continue;
      if (ant.state === 1 && was.state !== 1) {
        const part = taken.find((p) => p.loads > 0 && (ant.x - p.x) ** 2 + (ant.y - p.y) ** 2 <= REACH * REACH);
        if (part) {
          part.loads--;
          fromBody.add(id);
        }
      } else if (ant.state !== 1 && was.state === 1 && fromBody.delete(id)) {
        const nest = nests.find((c) => c.colony === ant.colony);
        if (nest && (ant.x - nest.x) ** 2 + (ant.y - nest.y) ** 2 <= 25 * 25) out.bodyHome++;
      }
    }
    ants = now;
    parts = next;
    each?.(parts, ants, tick);
  }
  return out;
}

function colony(world) {
  world.readStats(0, stats);
  return { ants: stats[1], brood: stats[2] + stats[3] + stats[4], delivered: stats[10] };
}

const nestOf = (world) => {
  for (let o = 0, n = world.readThings(things); o < n * 5; o += 5) {
    if (things[o] === 3) return { x: things[o + 1], y: things[o + 2] };
  }
  throw new Error("no nest");
};

const JOBS = {
  plain(engine, seed) {
    const make = () => engine.create({ seed, maxAnts: MAX_ANTS });
    const without = make();
    without.step(10 * MINUTE);
    const calm = colony(without);
    without.free();
    const world = make();
    if (!world.set(0, 49, 180)) throw new Error("key 49 refused");
    const seen = watch(world, 10 * MINUTE);
    const end = colony(world);
    world.free();
    delete seen.atDeath;
    return { ...seen, ants: end.ants, brood: end.brood, delivered: end.delivered, without: calm.delivered };
  },

  closed(engine, seed) {
    const world = engine.create({ seed, maxAnts: MAX_ANTS });
    world.set(0, 2, 0);
    for (const [x, y] of [[150, 120], [874, 520], [874, 120], [150, 520], [512, 90], [512, 550]]) {
      if (!world.input(1, x, y, 200)) throw new Error("heap refused");
    }
    world.set(0, 49, 30);
    const total = 400 + 6 * 200;
    let off = 0, worst = 0;
    const seen = watch(world, 5 * MINUTE, (parts, ants) => {
      let have = colony(world).delivered;
      for (let o = 0, n = world.readThings(things); o < n * 5; o += 5) if (things[o] === 1) have += things[o + 3];
      for (const ant of ants.values()) have += ant.state === 1;
      for (const p of parts) if (!p.dead) have += p.food;
      if (have !== total) {
        off++;
        worst = Math.max(worst, Math.abs(have - total));
      }
    });
    world.free();
    delete seen.atDeath;
    return { ...seen, off, worst };
  },

  body(engine, seed) {
    const world = engine.create({ seed, maxAnts: MAX_ANTS });
    world.set(0, 2, 0);
    const nest = nestOf(world);
    world.input(3, nest.x, nest.y, 2000);
    // A way round the nest that follows from the seed.
    const angle = (seed * 2.399963) % (2 * Math.PI);
    const at = (d) => [nest.x + Math.cos(angle) * d, nest.y + Math.sin(angle) * d];
    if (!world.input(1, ...at(130), 2500)) throw new Error("heap refused");
    if (!world.input(11, ...at(185), 1)) throw new Error("caterpillar refused");
    let gone = null, walked = null;
    const spots = [];
    const seen = watch(world, 10 * MINUTE, (parts, ants, tick) => {
      const dead = parts.filter((p) => p.dead);
      if (dead.length && !spots.length) spots.push(...dead.map((p) => ({ x: p.x, y: p.y })));
      if (spots.length && !dead.length) gone ??= tick;
      if (gone !== null && walked === null
        && [...ants.values()].some((a) => spots.some((s) => (a.x - s.x) ** 2 + (a.y - s.y) ** 2 < 9))) walked = tick;
    });
    const body = seen.atDeath[0];
    const end = colony(world);
    world.free();
    delete seen.atDeath;
    return {
      ...seen, gone, walked, ants: end.ants,
      food: body?.food ?? 0, distance: body ? Math.round(Math.hypot(body.x - nest.x, body.y - nest.y)) : null,
    };
  },
};

// ---- the report ----

function report(files, seeds) {
  const rows = new Map();
  for (const file of files) {
    for (const line of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
      const row = JSON.parse(line);
      rows.set(`${row.world}:${row.seed}`, row);
    }
  }
  const get = (world, seed) => rows.get(`${world}:${seed}`) ?? (() => { throw new Error(`no ${world} ${seed}`); })();
  const wasm = [...new Set([...rows.values()].map((r) => r.wasm))];
  const out = [`Caterpillars, pass lines 1 to 6. Seeds ${seeds.join(" ")}.`, `Module SHA-256: ${wasm.join(", ")}`, ""];
  const table = (title, head, cells) => {
    out.push(title, head);
    for (const seed of seeds) out.push([seed, ...cells(seed)].join("\t"));
    out.push("");
  };
  table("plain: default colony, 10 minutes, a caterpillar every 3 minutes",
    "seed\tinside\tcrossed\tbodies\tunequal\teaten\tants\tbrood\tdelivered\tfrom bodies\twithout\tless",
    (seed) => {
      const r = get("plain", seed);
      return [r.inside, r.crossed, r.bodies, r.unequal, r.eaten, r.ants, r.brood, r.delivered, r.bodyHome, r.without,
        r.delivered - r.bodyHome < r.without ? "yes" : "no"];
    });
  table("closed: no new food, a caterpillar every 30 s, 5 minutes",
    "seed\tinside\tcrossed\tbodies\tunequal\teaten\tticks off\tworst",
    (seed) => {
      const r = get("closed", seed);
      return [r.inside, r.crossed, r.bodies, r.unequal, r.eaten, r.off, r.worst];
    });
  table("body: one heap and one caterpillar next to the nest, 10 minutes",
    "seed\tinside\tcrossed\tunequal\tfood\tfrom nest\tgone at tick\tan ant there at tick\tfrom bodies\tants",
    (seed) => {
      const r = get("body", seed);
      return [r.inside, r.crossed, r.unequal, r.food, r.distance, r.gone ?? "never", r.walked ?? "never",
        r.bodyHome, r.ants];
    });

  const count = (test) => seeds.filter(test).length;
  const all = (seed) => WORLDS.map((w) => get(w, seed));
  const lines = [
    [count((s) => all(s).every((r) => r.inside === 0 && r.crossed === 0)), 20],
    [count((s) => all(s).every((r) => r.unequal === 0) && all(s).some((r) => r.bodies > 0)), 20],
    [count((s) => get("closed", s).off === 0), 20],
    [count((s) => { const r = get("body", s); return r.food > 0 && r.gone !== null && r.walked !== null; }), 20],
    [count((s) => get("plain", s).ants + get("plain", s).brood > 0), 19],
    [count((s) => { const r = get("plain", s); return r.delivered - r.bodyHome < r.without; }), 15],
  ];
  lines.forEach(([got, need], i) => {
    out.push(`Line ${i + 1}: ${got} of ${seeds.length} worlds, needs ${need}: ${got >= need ? "pass" : "MISS"}`);
  });
  return `${out.join("\n")}\n`;
}

// ---- main ----

const { mine, out, seeds: asked } = shardArgs();
const seeds = asked ?? SEEDS;
if (values.report) {
  const files = process.argv.slice(2).filter((a) => a.endsWith(".jsonl"));
  const text = report(files, seeds);
  process.stdout.write(text);
  if (values.write) writeFileSync(here("caterpillar.txt"), text);
} else {
  const { createHash } = await import("node:crypto");
  const bytes = readFileSync(process.env.AI_ANT_WASM || here("../../build/ant.wasm"));
  const wasm = createHash("sha256").update(bytes).digest("hex");
  const engine = await loadEngine(bytes);
  const done = new Set();
  if (out && existsSync(out)) {
    for (const line of readFileSync(out, "utf8").split("\n").filter(Boolean)) {
      const row = JSON.parse(line);
      if (row.wasm === wasm) done.add(`${row.world}:${row.seed}`);
    }
  }
  const jobs = seeds.flatMap((seed) => WORLDS.map((world) => ({ world, seed })));
  const stop = Date.now() + Number(values.minutes ?? Infinity) * 60_000;
  for (const { world, seed } of mine(jobs)) {
    if (done.has(`${world}:${seed}`)) continue;
    if (Date.now() > stop) process.exit(3);
    const row = JSON.stringify({ world, seed, wasm, ...JOBS[world](engine, seed) });
    if (out) appendFileSync(out, `${row}\n`);
    console.log(row);
  }
}
