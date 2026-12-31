#!/usr/bin/env node
// Do duels need another share of ants outside when the food is far? Two mirrored worlds, "Close to home" and "Far from home".
// The plan and its lines are in gene-logic-plan.md, "Plan for duels". The engine is not changed.
//   export AI_ANT_WASM=<the engine e73359358ee9>                       # ./dev wasm at commit b7f249f builds it
//   node docs/research/duel-distance-run.mjs --stage check --shard 0/3     # one file for each shard, in build/duel-distance
//   node docs/research/duel-distance-run.mjs --join                        # joins all shards, writes duel-distance.txt
// Stages: check; then sides and tune in any order; then proof, which needs every shard of tune. The same command again
// plays only what is missing. --practice plays one round in each world on a seed that is never scored, and shows its time.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { random } from "../../arena/scoring/trial.mjs";
import { loadEngine } from "../../scenarios/host.mjs";
import { roundValue, tally } from "../../web/arena-rounds.js";
import { NESTS, WORLD_HEIGHT, WORLD_KEYS, WORLD_TICKS, WORLD_WIDTH, withEvents } from "../../web/arena-worlds.js";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const ENGINE = "e73359358ee9", AMOUNT = 30_000; // more than a colony can carry home
const seeds = (from, count) => Array.from({ length: count }, (_, i) => from + i);
const CHECK = { shares: [0.1, 0.25, 0.4, 0.55, 0.7], seeds: seeds(940001, 2) };
const TUNE = { shares: [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75], seeds: seeds(940101, 6) };
const SIDES = { share: 0.35, seeds: seeds(941001, 400) }, PROOF = seeds(942001, 100), PRACTICE = 949999;

const between = (rand, from, to) => from + rand() * (to - from);
const heap = (x, y) => ({ at: 0, kind: "food", x, y, amount: AMOUNT });
const clear = { at: 0, kind: "clear", x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, radius: 1000 };
/** Two equal heaps in both worlds, so that each nest has the same food to win. Only their places differ. */
const WORLDS = {
  // One heap beside each nest, 90 to 110 units away, at any angle: the right one is the mirror image of the left one. A heap
  // (radius 40) within 64 units touches the nest (radius 24), and then there is no way to walk
  close(seed) {
    const rand = random(seed), angle = between(rand, 0, 2 * Math.PI), far = between(rand, 90, 110);
    const x = NESTS[0].x + far * Math.cos(angle), y = NESTS[0].y + far * Math.sin(angle);
    return [clear, heap(x, y), heap(WORLD_WIDTH - x, y)];
  },
  // On the middle line, one at the top and one at the bottom: each is equally far from both nests, 233 to 248 units
  far(seed) {
    const rand = random(seed);
    return [clear, heap(WORLD_WIDTH / 2, between(rand, 10, 30)), heap(WORLD_WIDTH / 2, WORLD_HEIGHT - between(rand, 10, 30))];
  },
};
const NAMES = { close: "Close to home", far: "Far from home" }, IDS = Object.keys(WORLDS);

/** One round: the default colony on both sides, but for its share of ants outside. Rules version 2. */
function play(engine, { world: id, shares, seed }) {
  const world = withEvents(engine, WORLDS[id](seed)).create({ seed, width: WORLD_WIDTH, height: WORLD_HEIGHT, maxAnts: 5000, colonies: 2, brain0: 0, brain1: 0 });
  const set = (colony, key, value) => { if (!world.set(colony, key, value)) throw new Error(`the engine refused key ${key} = ${value}`); };
  for (const [key, value] of Object.entries(WORLD_KEYS)) set(0, Number(key), value);
  for (const key of [23, 24, 25]) set(0, key, 1);
  shares.forEach((share, colony) => set(colony, 5, share));
  world.step(WORLD_TICKS);
  const sides = [0, 1].map((colony) => {
    const st = new Float32Array(25);
    world.readStats(colony, st);
    return { food: st[10], size: (st[21] * 16_777_216 + st[22]) / WORLD_TICKS, lives: st[7] ? st[20] / st[7] : 1, ants: st[1] };
  });
  const out = { sides, hash: String(world.hash()) };
  world.free();
  return out;
}

// ---- what has been played ----
const keyOf = (j) => [j.world, ...j.shares, j.seed].join("|");
const played = new Map();
function get(world, shares, seed) {
  const row = played.get(keyOf({ world, shares, seed }));
  if (!row) throw new Error(`not played yet: ${keyOf({ world, shares, seed })}`);
  return row;
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const LEVEL = 1.02; // closer than 2% is a draw, as in the Arena. A draw is half a win
/** A duel is two rounds with changed sides, judged by the Arena's own rule: 1 if `a` wins, 0.5 for a draw. */
function duel(world, a, b, seed) {
  const [first, second] = [get(world, [a, b], seed), get(world, [b, a], seed)], { side } = tally([first, second, first, second], first).lead;
  return side === "a" ? 1 : side === "b" ? 0 : 0.5;
}
/** Every share against every other one. The best has the most wins; a tie goes to the larger mean lead. */
function field(world, { shares, seeds: maps }) {
  const lead = (a, b, seed) => [[get(world, [a, b], seed), 0], [get(world, [b, a], seed), 1]].reduce((s, [r, me]) => s + Math.log((1 + roundValue(r.sides[me])) / (1 + roundValue(r.sides[1 - me]))), 0) / 2;
  const table = shares.map((a) => {
    const over = (f) => mean(maps.flatMap((seed) => shares.filter((b) => b !== a).map((b) => f(world, a, b, seed))));
    return { share: a, wins: over(duel), lead: over((_, ...rest) => lead(...rest)) };
  });
  return { table, best: table.toSorted((p, q) => q.wins - p.wins || q.lead - p.lead)[0].share };
}
const shift = (plan) => { const [close, far] = IDS.map((id) => field(id, plan).best); return Math.round(100 * (far - close)) / 100; };

function jobs(stage) {
  const both = (pairs, maps) => maps.flatMap((seed) => IDS.flatMap((world) => pairs.map((shares) => ({ world, shares, seed }))));
  const robin = ({ shares, seeds: maps }) => both(shares.flatMap((a) => shares.filter((b) => b !== a).map((b) => [a, b])), maps);
  if (stage === "check") return robin(CHECK);
  if (stage === "tune") return robin(TUNE);
  if (stage === "sides") return both([[SIDES.share, SIDES.share]], SIDES.seeds);
  if (stage === "proof") {
    if (Math.abs(shift(TUNE)) < 0.2) throw new Error("the best shares differ by less than 0.20: line 2 is missed, so there is no proof to play");
    const [close, far] = IDS.map((id) => field(id, TUNE).best);
    return both([[close, far], [far, close]], PROOF);
  }
  throw new Error(`unknown stage ${stage}`);
}

// ---- join ----
const pc = (x) => `${(100 * x).toFixed(1)}%`;
function range(xs) {
  const m = mean(xs), half = 1.98 * Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) / xs.length);
  return `${pc(m)} (${pc(m - half)} to ${pc(m + half)})`;
}
function fieldText(plan) {
  return ["| World | " + plan.shares.join(" | ") + " | Best |", `|---|${plan.shares.map(() => "---").join("|")}|---|`,
    ...IDS.flatMap((id) => { const { table, best } = field(id, plan); return [`| ${NAMES[id]}: duels won | ${table.map((t) => pc(t.wins)).join(" | ")} | ${best} |`, `| mean lead, log | ${table.map((t) => t.lead.toFixed(2)).join(" | ")} | |`]; }), ""];
}
const PARTS = {
  check() {
    const s = shift(CHECK);
    return [...fieldText(CHECK), `Far less close: ${s.toFixed(2)}. Stop line 0.10: ${Math.abs(s) < 0.1 ? "STOP" : "GO ON"}.`];
  },
  sides() {
    const first = keyOf({ world: "close", shares: [SIDES.share, SIDES.share], seed: SIDES.seeds[0] });
    if (!played.has(first) && Math.abs(shift(TUNE)) < 0.2) {
      return ["Not played: line 2 was missed first, so the run stopped. Line 1 has no result."];
    }
    return IDS.map((id) => {
      const left = SIDES.seeds.map((seed) => { const [l, r] = get(id, [SIDES.share, SIDES.share], seed).sides.map(roundValue); return l > r * LEVEL ? 1 : r > l * LEVEL ? 0 : 0.5; });
      return `- ${NAMES[id]}: the left side wins ${range(left)} of ${left.length}. Line 1, 45% to 55%: ${mean(left) >= 0.45 && mean(left) <= 0.55 ? "PASS" : "MISS"}.`;
    });
  },
  tune() {
    const s = shift(TUNE);
    return [...fieldText(TUNE), `Far less close: ${s.toFixed(2)}. Line 2, first half, 0.20: ${Math.abs(s) >= 0.2 ? "PASS" : "MISS"}.`];
  },
  proof() {
    if (Math.abs(shift(TUNE)) < 0.2) return ["Not played: the first half of line 2 is missed."];
    const best = Object.fromEntries(IDS.map((id) => [id, field(id, TUNE).best]));
    return IDS.map((id) => {
      const other = best[IDS.find((x) => x !== id)], won = PROOF.map((seed) => duel(id, best[id], other, seed));
      return `- ${NAMES[id]}: its best share, ${best[id]}, beats ${other} in ${range(won)} of ${won.length} duels. Line 2, second half, 60%: ${mean(won) >= 0.6 ? "PASS" : "MISS"}.`;
    });
  },
};
function report() {
  const cpu = [...played.values()].reduce((s, r) => s + r.cpu, 0) / 3600, out = [`Engine ${ENGINE}. ${played.size} rounds, ${cpu.toFixed(2)} CPU hours.`, ""];
  for (const [stage, text] of Object.entries(PARTS)) {
    out.push(`## ${stage}`, "");
    try { out.push(...text()); } catch (error) { if (!error.message.startsWith("not played yet")) throw error; out.push(`(${error.message})`); }
    out.push("");
  }
  return out.join("\n");
}

// ---- run ----
const { values: args } = parseArgs({ options: { stage: { type: "string" }, shard: { type: "string", default: "0/1" }, dir: { type: "string", default: "build/duel-distance" }, join: { type: "boolean" }, practice: { type: "boolean" } } });
if (!args.join && !args.practice && !args.stage) { console.error("duel-distance-run: say what to do: --stage check, sides, tune or proof, or --join"); process.exit(2); }
const wasm = readFileSync(process.env.AI_ANT_WASM || here("../../build/ant.wasm")), sha = createHash("sha256").update(wasm).digest("hex").slice(0, 12);
if (sha !== ENGINE) throw new Error(`this study needs the engine ${ENGINE}, not ${sha}: set AI_ANT_WASM`);
if (existsSync(args.dir)) for (const file of readdirSync(args.dir).filter((f) => f.endsWith(".jsonl"))) {
  for (const line of readFileSync(join(args.dir, file), "utf8").split("\n")) {
    let row;
    try { row = JSON.parse(line); } catch { continue; } // an empty or half-written line: that round is played again
    if (row.engine !== ENGINE) throw new Error(`${file} holds a round of another engine`);
    if (played.has(row.key) && played.get(row.key).hash !== row.hash) throw new Error(`two results for ${row.key}`);
    played.set(row.key, row);
  }
}
const timed = (engine, job) => { const from = process.cpuUsage(), row = play(engine, job), used = process.cpuUsage(from); return { key: keyOf(job), ...row, engine: ENGINE, cpu: (used.user + used.system) / 1e6 }; };
if (args.join) {
  const text = report();
  writeFileSync(here("duel-distance.txt"), text);
  console.log(text);
} else if (args.practice) {
  const engine = await loadEngine(wasm);
  for (const world of IDS) {
    const job = { world, shares: [0.35, 0.35], seed: PRACTICE }, [a, b] = [timed(engine, job), timed(engine, job)];
    console.log(world, `${a.cpu.toFixed(1)} s`, a.hash === b.hash ? "repeats" : "DIFFERS", `food ${a.sides.map((s) => Math.round(s.food)).join(" and ")}`);
  }
} else {
  const [shard, shards] = args.shard.split("/").map(Number);
  if (!(Number.isInteger(shard) && shard >= 0 && shard < shards)) throw new Error("--shard is i/n, with i from 0 to n-1");
  // Shares by place in the whole list, so a shard's work does not depend on what is already played
  const mine = jobs(args.stage).filter((_, i) => i % shards === shard).filter((job) => !played.has(keyOf(job))), engine = await loadEngine(wasm);
  mkdirSync(args.dir, { recursive: true });
  for (const job of mine) appendFileSync(join(args.dir, `${args.stage}-${shard}-${shards}.jsonl`), `${JSON.stringify(timed(engine, job))}\n`);
  console.log(`${args.stage} ${args.shard}: ${mine.length} played`);
}
