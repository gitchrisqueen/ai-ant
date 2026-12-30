// The pass tests of issue 29 on the model in nest-space-model.mjs. The rules in TESTS were written before
// the first colony was run. Tests and results came in one commit then, so the repository cannot show that.
// AGAIN holds the pass lines of the second round. They were committed before its runs.
// node docs/research/nest-space-run.mjs <first world> <group,...> <out.json>
// Worlds are <first>, <first> + 1 ... 10 of them. Two threads.
import { readFileSync, writeFileSync } from "node:fs";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { nestSideArms } from "../../scenarios/lib.mjs";
import { Colony, shape } from "./nest-space-model.mjs";

const TICKS = 18000; // 10 minutes
const WALK = { places: true, foodRoom: 255, broodRoom: 255 };
const ROOM = { places: true };
const BOTH = { places: true, foot: true, feelFull: false, supply: 0.288 }; // food and brood have places, as first proposed
const FOOD = { ...BOTH, broodRoom: 0 }; // only food has places: key 32
const CARRY = { places: true, feeding: "carry" };
const SHARES = [0.1, 0.2, 0.35, 0.5, 0.7, 0.9, 1];

/** Every arm, by group, so that groups can run apart. All at a food supply of 0.072 a tick, an eighth of
 * the engine's default (first called half of it, by mistake), if the arm names no other. */
export const GROUPS = {
  steps: {
    today: {},
    walk: WALK, // on foot, no limit for things, but NOT walking alone: also a first room, places, a walking queen
    brood: { ...WALK, broodRoom: 2 }, // step 2
    room: ROOM, // step 3: food too
    roomNoDig: { ...ROOM, dig: 0 },
    roomBlind: { ...ROOM, dig: 3 },
    roomNotFull: { ...ROOM, feelFull: false },
    roomTotals: { ...ROOM, totals: true },
  },
  feeding: {
    nurses: { ...ROOM, feeding: "nurses" },
    carry: CARRY,
    carryWander: { ...CARRY, find: "wander" },
    carryOneMeal: { ...CARRY, meals: 1 },
    carryNobody: { ...CARRY, meals: Infinity }, // ants never fetch
    carryStages: { ...CARRY, stages: true },
    carryCrowdOut: { ...CARRY, crowdOut: true },
    carryNoDig: { ...CARRY, dig: 0 },
    carryNotFull: { ...CARRY, feelFull: false },
  },
  limits: {
    food2: { ...ROOM, foodRoom: 2 },
    food4: { ...ROOM, foodRoom: 4 },
    brood1: { ...ROOM, broodRoom: 1 },
    brood4: { ...ROOM, broodRoom: 4 },
    digCost: { ...ROOM, moveCost: 0.02 },
    poor: { ...ROOM, supply: 0.036 },
    poorToday: { supply: 0.036 },
    rich: { ...ROOM, supply: 0.144 },
  },
  shareToday: Object.fromEntries(SHARES.map((share) => [`today@${share}`, { share }])),
  shareRoom: Object.fromEntries(SHARES.map((share) => [`room@${share}`, { ...ROOM, share }])),
  shareNurses: Object.fromEntries(SHARES.map((share) => [`nurses@${share}`, { ...ROOM, feeding: "nurses", share }])),
  shareCarry: Object.fromEntries(SHARES.map((share) => [`carry@${share}`, { ...CARRY, share }])),
  // Added after the results of the other groups were seen. No test uses it: it shows which limit binds
  // when nobody digs.
  after: {
    noDigWalk: { ...WALK, dig: 0 },
    noDigBrood: { ...WALK, broodRoom: 2, dig: 0 },
    noDigFood: { ...WALK, foodRoom: 8, dig: 0 },
    noDigBoth: { ...ROOM, dig: 0 },
  },
  // Second round, new worlds: walking alone, and the room as proposed, without the sense for full cells.
  again: {
    before: {},
    walkAlone: { foot: true },
    roomPlain: { ...ROOM, feelFull: false },
    roomPlainNoDig: { ...ROOM, feelFull: false, dig: 0 },
  },
  // Third round, before any engine run of nest-room: the food of the engine at key 2 = 0.2, and the room behind the
  // door of nest-walk. dig 3 is key 21 = 3: ants that sense nobody never dig.
  scale: { today3: { supply: 0.288 }, walk3: { foot: true, supply: 0.288 }, food3: FOOD },
  scaleControl: { food3NoDig: { ...FOOD, dig: 3 }, food3All: { ...FOOD, share: 1 }, room3: BOTH, room3NoDig: { ...BOTH, dig: 3 } },
  // Ants as a network, on top of food only (nest-network.md). In five groups, so that they can run side by side.
  net1: { food4: FOOD, passDeep: { ...FOOD, pass: "deep" } },
  net2: { passAny: { ...FOOD, pass: "any", oneIn: 3 }, uncounted: { ...FOOD, uncounted: true } },
  net3: { askBack: { ...FOOD, ask: "back" }, askAny: { ...FOOD, ask: "any", oneIn: 2 } },
  net4: { fast: { ...FOOD, fast: true }, passDeepNoDig: { ...FOOD, pass: "deep", dig: 3 }, askBackNoDig: { ...FOOD, ask: "back", dig: 3 } },
  net5: { atOnce: { ...FOOD, atOnce: true } },
  // Only run on practice worlds, 1 to 4 or 11 to 20.
  netTried: {
    askCell: { ...FOOD, ask: "cell" },
    passCounts: { ...FOOD, pass: "deep", counts: true },
    passAny1: { ...FOOD, pass: "any" }, passAny6: { ...FOOD, pass: "any", oneIn: 6 },
    askAny1: { ...FOOD, ask: "any" }, askAny3: { ...FOOD, ask: "any", oneIn: 3 },
  },
  // Only run on practice worlds 1 to 7, to choose between them.
  tried: {
    mixed3: { ...BOTH, mixed: true },
    mixed3NoDig: { ...BOTH, mixed: true, dig: 3 },
    broodOnly3: { ...BOTH, mixed: true, foodRoom: 255 },
    broodOnly3NoDig: { ...BOTH, mixed: true, foodRoom: 255, dig: 3 },
  },
  held: Object.fromEntries(
    [0, 12, 20, 40].flatMap((meet) => [50, 100, 200, 400].map((n) => [`meet${meet}@${n}`, { hold: true, share: 0, start: n, meet }])),
  ),
};

/** b beats a by this factor in at least 8 of 10 worlds. */
const beats = (R, a, b, by, key = "ants") => R[b].filter((r, k) => r[key] >= R[a][k][key] * by && r[key] > 0).length;
const mean = (R, a, key = "ants") => R[a].reduce((s, r) => s + r[key], 0) / R[a].length;
const bestShare = (R, arm) => SHARES.reduce((b, s) => (mean(R, `${arm}@${s}`) > mean(R, `${arm}@${b}`) ? s : b), SHARES[0]);
const slope = (points) => {
  const x = points.map((p) => Math.log(p[0])), y = points.map((p) => Math.log(p[1]));
  const mx = x.reduce((a, b) => a + b) / x.length, my = y.reduce((a, b) => a + b) / y.length;
  return x.reduce((a, v, i) => a + (v - mx) * (y[i] - my), 0) / x.reduce((a, v) => a + (v - mx) ** 2, 0);
};
const shareTest = (arm) => (R) => {
  const b = bestShare(R, arm), n = beats(R, `${arm}@1`, `${arm}@${b}`, 1 / 0.9);
  return [b !== 0.1 && b !== 1 && n >= 8, `best share ${b}, all outside at least 10% behind in ${n}/10`];
};
const held = (R, meet) => {
  const per = R[`meet${meet}@400`].map((_, k) => [50, 100, 200, 400].map((n) => R[`meet${meet}@${n}`][k]));
  const size = per.filter((p) => {
    const s = slope(p.map((r) => [r.n, r.dug]));
    return s >= 0.8 && s <= 1.2 && p.every((r) => r.growth < 0.05);
  }).length;
  return {
    size,
    big: per.filter((p) => p[3].arms >= 2).length,
    small: per.filter((p) => p[0].arms >= 2).length,
    loops: per.filter((p) => p[3].loops >= 1).length,
    hole: Math.max(...per.map((p) => p[3].hole)),
  };
};
const meetTest = (meet) => (R) => {
  const h = held(R, meet), old = held(R, 0);
  return [h.size >= 8 && h.big >= 8 && h.small <= 3 && h.loops >= 8 && h.hole <= old.hole + 1, `${JSON.stringify(h)}, without: ${JSON.stringify(old)}`];
};
const more = (a, b, by, need = 8) => (R) => {
  const n = beats(R, a, b, by);
  return [n >= need, `${b} ${mean(R, b).toFixed(0)}, ${a} ${mean(R, a).toFixed(0)}, at least x${by} in ${n}/10`];
};
/** "ants" is the mean number of adults in the last 3,000 ticks. */
export const TESTS = {
  "food adds up and no cell is above its limit, every arm": (R) => {
    const bad = Object.entries(R).flatMap(([a, rs]) => rs.filter((r) => r.wrong).map((r) => `${a}: ${r.wrong}`));
    return [bad.length === 0, bad.slice(0, 3).join("; ") || "all right"];
  },
  "walk: colony lives, at least 80% of today's ants": more("today", "walk", 0.8),
  "brood limit: at least 80% of today's ants": more("today", "brood", 0.8),
  "food limit: at least 80% of today's ants": more("today", "room", 0.8),
  "poor world: at least 50 ants at the end in 9 of 10": (R) => {
    const n = R.poor.filter((r) => r.end >= 50).length, t = R.poorToday.filter((r) => r.end >= 50).length;
    return [n >= 9 && n >= t, `${n}/10, today ${t}/10`];
  },
  "digging gives at least 10% more ants than the first room": more("roomNoDig", "room", 1.1),
  "control: ants that sense nobody do at least 5% worse": more("roomBlind", "room", 1.05),
  "control: ants that do not feel full cells do at least 5% worse": more("roomNotFull", "room", 1.05),
  "cells per local rules: at least 95% of the ants of colony totals": more("roomTotals", "room", 0.95),
  "space follows the colony: slope 0.7 to 1.3 over three food supplies": (R) => {
    const n = R.room.filter((r, k) => {
      const s = slope([R.poor[k], r, R.rich[k]].map((q) => [Math.max(1, q.peak), q.open]));
      return s >= 0.7 && s <= 1.3;
    }).length;
    return [n >= 8, `${n}/10`];
  },
  "digging stops with the colony: under 5% more cells in the last quarter, poor world": (R) => {
    const n = R.poor.filter((r) => r.growth < 0.05).length;
    return [n >= 8, `${n}/10`];
  },
  "less room for food in a cell: at least 10% more cells per ant (2 against 8)": (R) => {
    const n = R.food2.filter((r, k) => r.open / r.peak >= (1.1 * R.room[k].open) / R.room[k].peak).length;
    return [n >= 8, `${n}/10`];
  },
  "share, today": shareTest("today"),
  "share, room": shareTest("room"),
  "share, nurses of #71": shareTest("nurses"),
  "share, carrying": shareTest("carry"),
  "tunnels meet, 12": meetTest(12),
  "tunnels meet, 20": meetTest(20),
  "tunnels meet, 40": meetTest(40),
  "carrying: at least 80% of the ants without it": more("room", "carry", 0.8),
  "carrying: nobody fetches, no larva grows up": (R) => {
    const n = R.carryNobody.filter((r) => r.reared === 0 && r.starved > 0).length;
    return [n === 10, `${n}/10`];
  },
  "carrying: 90% outside rears at least 20% fewer larvae per food brought home than 35%": (R) => {
    const n = R["carry@0.9"].filter((r, k) => r.reared / r.delivered <= (0.8 * R["carry@0.35"][k].reared) / R["carry@0.35"][k].delivered).length;
    return [n >= 8, `${n}/10`];
  },
  "carrying: step counts give at least 5% more ants than wandering": more("carryWander", "carry", 1.05),
  "carrying: digging gives at least 10% more ants": more("carryNoDig", "carry", 1.1),
  "carrying, control: ants that do not feel full cells do at least 5% worse": more("carryNotFull", "carry", 1.05),
  "stages: own room per stage changes the ants by at least 5%": (R) => {
    const up = beats(R, "carry", "carryStages", 1.05), down = beats(R, "carryStages", "carry", 1.05);
    return [up >= 8 || down >= 8, `carry ${mean(R, "carry").toFixed(0)}, stages ${mean(R, "carryStages").toFixed(0)}, more ${up}/10, fewer ${down}/10`];
  },
  "crowded ants go out: at least 5% more ants": more("carry", "carryCrowdOut", 1.05),
};

/** Both must hold in the same world: this share of the ants and of the food brought home. */
const keeps = (a, b, ants, food) => (R) => {
  const n = R[b].filter((r, k) => r.ants >= ants * R[a][k].ants && r.delivered >= food * R[a][k].delivered && r.ants > 0).length;
  const say = (x) => `${x} ${mean(R, x).toFixed(0)} ants, ${mean(R, x, "delivered").toFixed(0)} food`;
  return [n >= 8, `${say(b)}; ${say(a)}; in ${n}/10`];
};
/** Pass lines of the second round, worlds 4001 to 4010, then 5001 to 5010 to confirm. Both sets must pass. */
export const AGAIN = {
  "nest-walk: at least 80% of the ants and 90% of the food of today": keeps("before", "walkAlone", 0.8, 0.9),
  "nest-room, plain: at least 10% more ants than the same room without digging": more("roomPlainNoDig", "roomPlain", 1.1),
  "nest-room, plain: at least 80% of the ants and 90% of the food of walking alone": keeps("walkAlone", "roomPlain", 0.8, 0.9),
};
/** Pass lines of the third round, worlds 6001 to 6010, then 7001 to 7010 to confirm. Both sets must pass. */
export const SCALE = {
  "engine's food, key 32 (food only): at least 10% more ants than without digging": more("food3NoDig", "food3", 1.1),
  "engine's food, key 32 (food only): at least 80% of the ants and 90% of the food of walking alone": keeps("walk3", "food3", 0.8, 0.9),
  "engine's food, food and brood as first proposed: at least 80% of the ants and 90% of the food of walking alone": keeps("walk3", "room3", 0.8, 0.9),
  "engine's food, key 32: everyone outside brings home at least 10% less food than 35%": (R) => {
    const n = R.food3All.filter((r, k) => r.delivered <= 0.9 * R.food3[k].delivered).length;
    return [n >= 8, `${mean(R, "food3All", "delivered").toFixed(0)} against ${mean(R, "food3", "delivered").toFixed(0)} food, in ${n}/10`];
  },
};

/** Per world: b against a by this factor in one number. */
const ratio = (a, b, by, key, less = false) => (R) => {
  const n = R[b].filter((r, k) => (less ? r[key] <= by * R[a][k][key] : r[key] >= by * R[a][k][key])).length;
  return [n >= 8, `${key}: ${b} ${mean(R, b, key).toFixed(1)}, ${a} ${mean(R, a, key).toFixed(1)}, in ${n}/10`];
};
/**
 * Pass lines of the network rules, worlds 8001 to 8010, then 9001 to 9010. Committed before those runs. A rule is built
 * only if 1, 3 and 4 pass, or 2, 3 and 4 pass, in both sets. "all" is the mean number of ants from tick 6,000 on.
 */
export const NETWORK = Object.fromEntries([["passDeep", "passAny"], ["askBack", "askAny"]].flatMap(([rule, control]) => [
  [`${rule} 1a: at least 5% more ants at the end`, ratio("food4", rule, 1.05, "ants")],
  [`${rule} 1b: at least 5% more food brought home`, ratio("food4", rule, 1.05, "delivered")],
  [`${rule} 2: grows sooner, at least 5% more ants from tick 6,000 on`, ratio("food4", rule, 1.05, "all")],
  [`${rule} 3: the direction matters, at least 5% more ants from tick 6,000 on than ${control}`, ratio(control, rule, 1.05, "all")],
  [`${rule} 4: room still limits, at least 10% more ants than without digging`, ratio(`${rule}NoDig`, rule, 1.1, "ants")],
  [`${rule}, no pass line: a load finds its place 25% sooner`, ratio("food4", rule, 0.75, "search", true)],
  [`${rule}, no pass line: an ant is rid of its load 25% sooner`, ratio("food4", rule, 0.75, "free", true)],
]));

function run(name, options, seed) {
  if (options.hold) {
    const c = new Colony({ ...options, seed }).step(18000), before = c.dug;
    c.step(6000);
    return { n: options.start, dug: c.dug, growth: c.dug / before - 1, arms: nestSideArms(c.cell), ...shape(c), wrong: null };
  }
  const o = { supply: 0.072, ...options, seed };
  const nobody = o.meals === Infinity;
  const c = new Colony(nobody ? { ...o, meals: 4 } : o);
  if (nobody) c.fetch = false;
  let ants = 0, all = 0, peak = 0, wrong = null, at75 = 0, stored = 0, waits = [0, 0, 0];
  for (let t = 100; t <= TICKS; t += 100) {
    c.step(100);
    peak = Math.max(peak, c.ants.length);
    if (t > TICKS - 3000) { ants += c.ants.length / 30; stored += c.store / 30; waits = waits.map((w, k) => w + Object.values(c.wait)[k] / 30); }
    if (t > 6000) all += c.ants.length / 120; // for the table only, no test uses it
    if (t === TICKS * 0.75) at75 = c.open;
    wrong ??= c.wrong();
  }
  let rows = 0;
  for (let i = 0; i < c.cell.length; i++) if (c.cell[i] === 1) rows = Math.max(rows, Math.floor(i / 192) - 44);
  return {
    ants: Math.round(ants), all, end: c.ants.length, peak, open: c.open, growth: c.open / at75 - 1, deep: rows, store: Math.round(stored),
    delivered: c.delivered, reared: c.reared, starved: c.starved, out: Math.round(c.tripTicks / Math.max(1, c.trips)),
    ...(o.foot && { waited: c.waited / Math.max(1, c.arrivals) }),
    ...(o.places && o.foot && { search: +(c.search / c.placed).toFixed(1), free: +(c.free / c.freed).toFixed(1), handed: +(c.handed / c.placed).toFixed(2), asked: +(c.asked / c.placed).toFixed(2) }),
    waits: waits.map((w) => +w.toFixed(2)), ...shape(c), wrong,
  };
}

if (!isMainThread) {
  parentPort.on("message", ([name, options, seed]) => parentPort.postMessage({ name, seed, r: run(name, options, seed) }));
  parentPort.postMessage(null);
} else if (process.argv[2] === "cost") {
  // Milliseconds per tick for 100 ants in this model, on one thread. Not the engine.
  for (const [name, o] of Object.entries({ today: {}, room: ROOM, totals: { ...ROOM, totals: true }, nurses: GROUPS.feeding.nurses, wander: GROUPS.feeding.carryWander, carry: CARRY })) {
    let ms = 0, ants = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const c = new Colony({ supply: 0.072, ...o, seed }).step(3000);
      const t = performance.now();
      for (let k = 0; k < 12000; k++) { c.step(); ants += c.ants.length; }
      ms += performance.now() - t;
    }
    console.log(name, ((100 * ms) / ants).toFixed(4));
  }
} else if (process.argv[2] === "report") {
  const R = Object.assign({}, ...process.argv.slice(3).map((f) => JSON.parse(readFileSync(f, "utf8"))));
  for (const [name, rs] of Object.entries(R)) {
    if (rs[0].n) continue;
    const m = (k) => Math.round(rs.reduce((s, r) => s + r[k], 0) / rs.length);
    const w = [0, 1, 2].map((k) => (rs.reduce((s, r) => s + r.waits[k], 0) / rs.length).toFixed(2));
    console.log(name.padEnd(14), ["ants", "all", "open", "deep", "store", "delivered", "reared", "starved", "out", "loops", "hole"].map((k) => `${k} ${m(k)}`).join("  "), " wait", w.join("/"));
  }
  for (const [name, test] of Object.entries({ ...TESTS, ...AGAIN, ...SCALE, ...NETWORK })) {
    try { const [ok, say] = test(R); console.log(ok ? "PASS" : "FAIL", name, "|", say); } catch { console.log("----", name, "| not run"); }
  }
} else {
  const first = Number(process.argv[2]), count = Number(process.env.WORLDS ?? 10), R = {}, jobs = [];
  for (const g of process.argv[3].split(",")) {
    for (const [name, options] of Object.entries(GROUPS[g])) {
      R[name] = [];
      for (let k = 0; k < count; k++) jobs.push([name, options, first + k]);
    }
  }
  let next = 0;
  await Promise.all([0, 1].map(() => new Promise((ok, bad) => {
    const w = new Worker(new URL(import.meta.url));
    w.on("error", bad);
    w.on("message", (m) => {
      if (m) R[m.name][m.seed - first] = m.r;
      if (next < jobs.length) w.postMessage(jobs[next++]);
      else w.terminate().then(ok);
    });
  })));
  writeFileSync(process.argv[4], JSON.stringify(R));
  console.log("done", jobs.length, "runs in", Math.round(performance.now() / 1000), "s");
}
