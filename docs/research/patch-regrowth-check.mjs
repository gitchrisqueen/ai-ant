#!/usr/bin/env node
// The check that can stop patch-regrowth.md: does the best share of ants outside move between a rich and a poor world,
// and does regrowth do it? The rule is played from outside with ordinary inputs; the engine is not changed.
//   AI_ANT_WASM=<engine with key 37> node docs/research/patch-regrowth-check.mjs --shard 0/3 --out build/patch-regrowth/r0.jsonl
//   AI_ANT_WASM=<the same>           node docs/research/patch-regrowth-check.mjs --report   # writes patch-regrowth-check.txt
//   ... --practice                   # one match of each kind on map 930299: food put back, repeats and time; no score
// The engine c19655209b4a: git fetch origin pull/182/head, then ./dev wasm at commit f2a5a03.
// The stop line stands in patch-regrowth.md and was written before the first match.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { random } from "../../arena/scoring/trial.mjs";
import { loadEngine } from "../../scenarios/host.mjs";
import { NESTS, WORLD_HEIGHT, WORLD_TICKS, WORLD_WIDTH } from "../../web/arena-worlds.js";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const ENGINE = "c19655209b4a", SECOND = 30, FAR = 110, PATCHES = 6, GROWTH = 0.01;
const SIZE = { rich: 400, poor: 60 }, SHARES = [0.2, 0.35, 0.5, 0.65, 0.8], SEEDS = [930201, 930202, 930203, 930204];
// The best setup of the first study, without its share outside: speed, sense distance and angle, turn, wander, laid, pull, trail
const BODY = [0.381, 0.276, 0.409, 0.625, 0.301, 0.65, 0.873, 0.75], SCENT = 0.336;

function play(engine, { world: kind, growth, outside, seed }) {
  const world = engine.create({ seed, width: WORLD_WIDTH, height: WORLD_HEIGHT, maxAnts: 5000, colonies: 2, brain0: 0, brain1: 0 });
  const must = (ok, what) => { if (!ok) throw new Error(`the engine refused ${what}`); };
  for (const [key, value] of [[2, 0], [23, 1], [24, 1], [25, 1], [37, 1]]) must(world.set(0, key, value), `key ${key}`);
  const genes = new Float32Array(72);
  BODY.forEach((v, i) => { genes[i] = v; });
  must(world.setFounder(0, genes), "the genes");
  must(world.set(0, 5, outside) && world.set(0, 6, SCENT), "a setting");
  world.input(4, NESTS[1].x, NESTS[1].y, 60);
  world.input(3, WORLD_WIDTH / 2, WORLD_HEIGHT / 2, 1000); // the engine's own first heaps
  const turn = random(seed)() * 2 * Math.PI, first = SIZE[kind], things = new Float32Array(578 * 5);
  const places = Array.from({ length: PATCHES }, (_, i) => turn + (i * 2 * Math.PI) / PATCHES)
    .map((a) => [Math.fround(NESTS[0].x + FAR * Math.cos(a)), Math.fround(NESTS[0].y + FAR * Math.sin(a))]);
  for (const [x, y] of places) must(world.input(1, x, y, first), "a patch");
  let grown = 0;
  for (let tick = 0; tick < WORLD_TICKS; tick += SECOND) {
    world.step(SECOND);
    const n = world.readThings(things);
    const left = places.map(([x, y]) => { for (let i = 0; i < n; i++) if (things[i * 5] === 1 && things[i * 5 + 4] === -1 && things[i * 5 + 1] === x && things[i * 5 + 2] === y) return things[i * 5 + 3]; return 0; });
    // Without growth each patch is put back too, at the size it had, so that both arms are handled alike
    places.forEach(([x, y], i) => {
      if (left[i] < 1 || left[i] >= first) return;
      const size = Math.min(first, left[i] * (growth ? 1 + GROWTH : 1));
      world.input(3, x, y, 0.01);
      must(world.input(1, x, y, size), "a grown patch");
      grown += size - left[i];
    });
  }
  const st = new Float32Array(26);
  world.readStats(0, st);
  const out = { food: st[10], size: (st[21] * 16_777_216 + st[22]) / WORLD_TICKS, lives: st[7] ? st[20] / st[7] : 1, end: st[1], grown, hash: String(world.hash()) };
  world.free();
  return out;
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const jobs = SEEDS.flatMap((seed) => Object.keys(SIZE).flatMap((world) => [true, false].flatMap((growth) => SHARES.map((outside) => ({ world, growth, outside, seed })))));
const keyOf = (j) => [j.world, j.growth ? "growth" : "none", j.outside, j.seed].join("|");

function report(done) {
  const value = (j) => { const r = done.get(keyOf(j)); if (!r) throw new Error(`not played yet: ${keyOf(j)}`); return r.food ** 0.4 * r.size ** 0.4 * r.lives ** 0.2; };
  const out = [`Engine ${ENGINE}, hunger on. ${done.size} matches, ${([...done.values()].reduce((s, r) => s + r.cpu, 0) / 3600).toFixed(2)} CPU hours.`, "",
    "Each score is a share, in percent, of the mean of the five shares on the same map. Mean of 4 maps. Then the food brought home.", "",
    `| World | ${SHARES.join(" | ")} | Best | Best by map |`, `|---|${SHARES.map(() => "---").join("|")}|---|---|`];
  const best = {}, food = [];
  for (const growth of [true, false]) for (const world of Object.keys(SIZE)) {
    const maps = SEEDS.map((seed) => { const v = SHARES.map((outside) => value({ world, growth, outside, seed })); return v.map((x) => (100 * x) / mean(v)); });
    const line = SHARES.map((_, i) => mean(maps.map((v) => v[i]))), name = `${world}, ${growth ? "growth" : "no growth"}`;
    best[`${world}|${growth}`] = line.indexOf(Math.max(...line));
    out.push(`| ${name} | ${line.map((x) => x.toFixed(1)).join(" | ")} | ${SHARES[line.indexOf(Math.max(...line))]} | ${maps.map((v) => SHARES[v.indexOf(Math.max(...v))]).join(", ")} |`);
    const all = (f) => SHARES.map((outside) => Math.round(mean(SEEDS.map((seed) => f(done.get(keyOf({ world, growth, outside, seed }))))))).join(" / ");
    food.push(`- ${name}: food ${all((r) => r.food)}; food grown ${all((r) => r.grown)}; ants at the end ${all((r) => r.end)}`);
  }
  const steps = (growth) => Math.abs(best[`rich|${growth}`] - best[`poor|${growth}`]), [on, off] = [steps(true), steps(false)];
  out.push("", ...food, "", `The best share moves by ${(on * 0.15).toFixed(2)} with growth and by ${(off * 0.15).toFixed(2)} without.`,
    `Stop line: ${on < 1 ? "STOP, it moves by less than 0.15" : off >= on ? "STOP, it moves as much without growth" : "GO ON"}.`, "");
  return out.join("\n");
}

const { values: args } = parseArgs({ options: { shard: { type: "string", default: "0/1" }, out: { type: "string" }, dir: { type: "string", default: "build/patch-regrowth" }, report: { type: "boolean" }, practice: { type: "boolean" } } });
const wasm = readFileSync(process.env.AI_ANT_WASM || here("../../build/ant.wasm")), sha = createHash("sha256").update(wasm).digest("hex");
if (!args.report && !args.practice && !args.out) { console.error("patch-regrowth-check: --out is missing: name the file for the results of this shard, for example --out build/patch-regrowth/r0.jsonl"); process.exit(2); }
if (!sha.startsWith(ENGINE)) throw new Error(`this check needs the engine ${ENGINE}, not ${sha.slice(0, 12)}: set AI_ANT_WASM`);
const done = new Map();
if (existsSync(args.dir)) for (const f of readdirSync(args.dir).filter((x) => x.endsWith(".jsonl"))) for (const line of readFileSync(join(args.dir, f), "utf8").split("\n")) if (line) { const r = JSON.parse(line); done.set(r.key, r); }
const timed = (engine, j) => { const a = process.cpuUsage(), r = play(engine, j), b = process.cpuUsage(a); return { key: keyOf(j), ...r, engine: sha.slice(0, 12), cpu: (b.user + b.system) / 1e6 }; };
if (args.report) {
  const text = report(done);
  writeFileSync(here("patch-regrowth-check.txt"), text);
  console.log(text);
} else if (args.practice) {
  const engine = await loadEngine(wasm);
  for (const world of Object.keys(SIZE)) for (const growth of [true, false]) {
    const j = { world, growth, outside: 0.5, seed: 930299 }, [a, b] = [timed(engine, j), timed(engine, j)];
    console.log(world, growth ? "growth" : "none", `${a.cpu.toFixed(1)} s`, `grown ${a.grown.toFixed(1)}`, a.hash === b.hash ? "repeats" : "DIFFERS");
  }
} else {
  const [shard, shards] = args.shard.split("/").map(Number), engine = await loadEngine(wasm);
  const mine = jobs.filter((_, i) => i % shards === shard).filter((j) => !done.has(keyOf(j)));
  mkdirSync(dirname(args.out), { recursive: true });
  for (const j of mine) appendFileSync(args.out, `${JSON.stringify(timed(engine, j))}\n`);
  console.log(`shard ${args.shard}: ${mine.length} played`);
}
