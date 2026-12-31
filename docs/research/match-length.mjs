#!/usr/bin/env node
// How long must a match be? Plays pairs of entries in the league's worlds and notes both sides every 900 ticks.
//   ./dev wasm
//   node docs/research/match-length.mjs --seeds 1-20 --shard 0/8     # one of 8 processes; run it again after a stop
//   node docs/research/match-length.mjs --seeds 1-20 --join          # the table for each length
// --module <file> another engine   --set 24=1,25=0.5 world keys for every game   --minutes <n> stop after n minutes
// --dir <folder> where the lines are kept   --partial join only the seeds that are complete
//
// A game is one world, one seed and two entries, one on each side. A league match is 8 games: four worlds, both
// sides. It is scored with the Arena page's own functions. The pass lines are those of issue 183, fixed before any run.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";

import { checkEntry, createMatch, scoreColonies } from "../../arena/index.js";
import { random } from "../../arena/scoring/trial.mjs";
import { loadEngine } from "../../scenarios/host.mjs";
import { MATCH_MAX_ANTS } from "../../web/arena-match.js";
import { matchWinner, tally } from "../../web/arena-rounds.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const LONG = 18000, EVERY = 900;
export const NO_BROOD = "no-brood";
const MATCH_RULES = 2; // the league plays every match with rules 2

/** The shipped entries, the example strategies, and a plan that raises no brood. */
export function entries() {
  const found = {};
  for (const dir of ["arena/entries", "arena/scoring/examples"]) {
    for (const file of readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(".json")).sort()) {
      const checked = checkEntry(readFileSync(join(ROOT, dir, file), "utf8"));
      if (!checked.ok) throw new Error(`${file}: ${checked.error}`);
      found[basename(file, ".json")] = checked.entry;
    }
  }
  // Rules 2 ignores key 7: there, larvae live only if ants rest at home. So this plan also sends everyone out.
  found[NO_BROOD] = { format: 1, name: NO_BROOD, author: "ai-ant", brain: 0, settings: { 5: 1, 7: 0 } };
  return found;
}

/**
 * The league's worlds, made for `ticks` instead of their own length. The page's file is read with that one number
 * changed, so nothing is copied. In Feast and famine the crumbs lie elsewhere than in the shorter world of the
 * same seed, because the feasts are drawn first.
 */
export async function worldsFor(ticks) {
  const source = readFileSync(join(ROOT, "web/arena-worlds.js"), "utf8");
  const line = /^export const WORLD_TICKS = \d+;/m;
  if (!line.test(source)) throw new Error("web/arena-worlds.js no longer sets WORLD_TICKS on a line of its own");
  const text = source.replace(line, `export const WORLD_TICKS = ${ticks};`);
  return import(`data:text/javascript;base64,${Buffer.from(text).toString("base64")}`);
}

/** The engine, with these keys set in every new world before anything else. */
export function withKeys(engine, keys) {
  return { ...engine, create(options) {
    const world = engine.create(options);
    if (!world) return world;
    for (const [key, value] of Object.entries(keys)) {
      if (!world.set(0, Number(key), value)) throw new Error(`the engine refused key ${key} = ${value}`);
    }
    return world;
  } };
}

/** One game, looked at every `every` ticks. Each side is a list of numbers for each thing noted. */
export function playGame(engine, worlds, [left, right], { world, seed, ticks, every, keys = {} }) {
  const from = process.cpuUsage();
  const events = worlds.WORLDS.find((w) => w.id === world).events(seed);
  const match = createMatch(worlds.withEvents(withKeys(engine, keys), events), left, right, {
    seed, ticks, maxAnts: MATCH_MAX_ANTS, width: worlds.WORLD_WIDTH, height: worlds.WORLD_HEIGHT,
    worldSettings: worlds.WORLD_KEYS, rules: MATCH_RULES, keepWorld: true,
  });
  const sides = [0, 1].map(() => ({ food: [], adultTicks: [], old: [], deaths: [], births: [], alive: [] }));
  const cpu = [], stats = new Float32Array(23);
  for (let at = every; at <= ticks; at += every) {
    match.step(every);
    sides.forEach((side, colony) => {
      match.world.readStats(colony, stats);
      side.food.push(stats[10]);
      side.adultTicks.push(stats[21] * 16_777_216 + stats[22]);
      side.old.push(stats[20]);
      side.deaths.push(stats[7]);
      side.births.push(stats[6]);
      side.alive.push(stats[1] + stats[2] + stats[3] + stats[4] > 0 ? 1 : 0);
    });
    const used = process.cpuUsage(from);
    cpu.push(Math.round((used.user + used.system) / 1e4) / 100);
  }
  const hash = match.result().ant_hash;
  match.cancel();
  return { sides, cpu, hash };
}

/** What the page's scoring reads of one side, at look number `i`. The size is not divided by the ticks: only ratios count. */
export const sideAt = (side, i) => ({
  food: side.food[i], size: side.adultTicks[i], lives: side.deaths[i] ? side.old[i] / side.deaths[i] : 1,
});

// ---- running and keeping lines ----

export function seedList(text) {
  const [, a, b] = /^(\d+)-(\d+)$/.exec(text ?? "") ?? [];
  if (a === undefined || +b < +a) throw new Error("--seeds looks like 1-20");
  return Array.from({ length: b - a + 1 }, (_, i) => +a + i);
}

export function keyList(text) {
  const keys = {};
  for (const part of text ? text.split(",") : []) {
    const [, key, value] = /^(\d+)=([\d.]+)$/.exec(part) ?? [];
    if (key === undefined) throw new Error("--set looks like 24=1,25=0.5");
    keys[key] = Number(value);
  }
  return keys;
}

export function readLines(dir) {
  const lines = new Map();
  for (const file of existsSync(dir) ? readdirSync(dir).filter((f) => /\.jsonl(\.gz)?$/.test(f)).sort() : []) {
    const bytes = readFileSync(join(dir, file));
    for (const text of (file.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8").split("\n")) {
      let line;
      try { line = JSON.parse(text); } catch { continue; } // an empty line, or one cut off by a stop
      lines.set(line.key, line);
    }
  }
  return lines;
}

/** Every line must come from one engine with one set of keys. */
export function oneEngine(lines) {
  const kinds = new Set(lines.map((l) => `${l.engine} ${JSON.stringify(l.keys)}`));
  if (kinds.size !== 1) throw new Error(`these lines come from ${kinds.size} engines or sets of keys`);
  return [...kinds][0];
}

/** Plays the jobs of this shard that no file in `dir` has yet. Returns how many are left. */
export function runShard({ dir, shard, jobs, minutes, play }) {
  const [, k, n] = /^(\d+)\/(\d+)$/.exec(shard ?? "0/1") ?? [];
  if (n === undefined || +k >= +n) throw new Error("--shard looks like 0/8, and the first number is the smaller one");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `shard-${k}-of-${n}.jsonl`);
  // A stop can leave half a line. It must not swallow the next one.
  if (existsSync(file) && !readFileSync(file, "utf8").endsWith("\n")) appendFileSync(file, "\n");
  // Shuffled, always the same way, so that each shard gets a fair mix of long and short games.
  const mixed = [...jobs], dice = random(183);
  for (let i = mixed.length - 1; i > 0; i--) {
    const j = Math.floor(dice() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  const done = readLines(dir);
  const mine = mixed.filter((job, i) => i % n === +k && !done.has(job.key));
  const stop = Date.now() + Number(minutes ?? Infinity) * 60_000;
  let left = mine.length;
  for (const job of mine) {
    if (Date.now() >= stop) break;
    appendFileSync(file, `${JSON.stringify(play(job))}\n`);
    left--;
  }
  console.log(`shard ${k}/${n}: ${mine.length - left} played, ${left} left`);
  return left;
}

export async function openEngine(module) {
  const bytes = readFileSync(module ?? process.env.AI_ANT_WASM ?? join(ROOT, "build/ant.wasm"));
  return { engine: await loadEngine(bytes), sha: createHash("sha256").update(bytes).digest("hex") };
}
export const folder = (name, sha, keys) =>
  join(ROOT, "build", name, [sha.slice(0, 12), ...Object.entries(keys).map(([k, v]) => `${k}-${v}`)].join("_"));

// ---- the join ----

export function schedule(names, worlds, seeds) {
  const jobs = [];
  for (const seed of seeds) for (const [i, a] of names.entries()) for (const b of names.slice(i)) for (const world of worlds) {
    // Equal entries need one game: the other side round would be the same game again.
    for (const [left, right] of a === b ? [[a, a]] : [[a, b], [b, a]]) {
      jobs.push({ key: [seed, world, left, right].join("|"), seed, world, left, right });
    }
  }
  return jobs;
}

const mean = (list) => list.reduce((sum, x) => sum + x, 0) / list.length;
/** Who leads one game alone: the page's rule, given the game and its mirror image. "a" is the left side. */
export function gameLead(game, i) {
  const [left, right] = game.sides.map((side) => sideAt(side, i));
  const [first, second] = [{ sides: [left, right] }, { sides: [right, left] }];
  return tally([first, second, first, second], first).lead;
}
const pointsOf = (side) => (side === "a" ? 1 : side === "b" ? 0 : 0.5);

/** Everything the pass lines need, for each length. `lines` must hold every game of `seeds`. */
export function analyse(lines, seeds) {
  oneEngine(lines);
  const names = [...new Set(lines.flatMap((l) => [l.left, l.right]))].sort();
  const worlds = [...new Set(lines.map((l) => l.world))].sort();
  const byKey = new Map(lines.map((l) => [l.key, l]));
  const games = schedule(names, worlds, seeds).map((job) => {
    const line = byKey.get(job.key);
    if (!line) throw new Error(`missing: ${job.key}`);
    return line;
  });
  const { ticks, every } = games[0];
  const looks = Array.from({ length: ticks / every }, (_, i) => i), last = looks.length - 1;
  const diedAt = (game, i) => game.sides.some((side) => !side.alive[i]);

  const matches = [];
  for (const seed of seeds) for (const [i, a] of names.entries()) for (const b of names.slice(i + 1)) {
    const pairs = worlds.map((world) => [[a, b], [b, a]].map((sides) => byKey.get([seed, world, ...sides].join("|"))));
    matches.push({ seed, a, b, games: pairs.flat(), won: looks.map((look) => matchWinner(pairs.map(([one, two]) => {
      const [first, second] = [one, two].map((game) => ({ sides: game.sides.map((side) => sideAt(side, look)) }));
      return tally([first, second, first, second], first).lead;
    })).side ?? null) });
  }
  const single = games.map((game) => ({ game, won: looks.map((i) => {
    // The command line's rule: alive beats died out, then more food.
    const stats = game.sides.map((side) => { const s = new Array(20).fill(0); s[1] = side.alive[i]; s[10] = side.food[i]; return s; });
    const { winner } = scoreColonies(...stats);
    return winner === "draw" ? null : winner;
  }) }));
  const equal = games.filter((game) => game.left === game.right);

  /** Of the matches with a winner both now and at the end, the share with the same one. */
  const agree = (list, i) => {
    const both = list.filter((m) => m.won[i] && m.won[last]);
    return both.length ? both.filter((m) => m.won[i] === m.won[last]).length / both.length : null;
  };
  const points = (name, i, list) => mean(list.filter((m) => m.a === name || m.b === name)
    .map((m) => (m.a === name ? pointsOf(m.won[i]) : 1 - pointsOf(m.won[i]))));
  const order = (i, list) => {
    const value = new Map(names.map((name) => [name, points(name, i, list)]));
    return names.toSorted((x, y) => value.get(y) - value.get(x) || (x < y ? -1 : 1));
  };
  const leftWins = (list, i) => mean(list.map((game) => pointsOf(gameLead(game, i).side)));
  // One seed is one draw of the world, so the range is over the seeds.
  const leftRange = (i) => {
    const bySeed = seeds.map((seed) => leftWins(equal.filter((g) => g.seed === seed), i)), m = mean(bySeed);
    return seeds.length < 2 ? null : 1.96 * Math.sqrt(mean(bySeed.map((x) => (x - m) ** 2)) / (seeds.length - 1));
  };
  const survivors = matches.filter((m) => !m.games.some((g) => diedAt(g, last)));
  const halves = [0, 1].map((h) => matches.filter((m) => seeds.indexOf(m.seed) % 2 === h));

  const rows = looks.map((i) => {
    const orders = seeds.length > 1 ? halves.map((half) => order(i, half)) : null;
    const move = orders ? Math.max(...names.map((n) => Math.abs(orders[0].indexOf(n) - orders[1].indexOf(n)))) : null;
    const row = {
      ticks: (i + 1) * every,
      agree: agree(matches, i),
      agreeSurvivors: agree(survivors, i),
      agreeSingle: agree(single.filter((s) => s.game.left !== s.game.right), i),
      draws: matches.filter((m) => !m.won[i]).length / matches.length,
      noBrood: points(NO_BROOD, i, matches),
      noBroodExtra: points(NO_BROOD, i, matches) - points(NO_BROOD, last, matches),
      left: leftWins(equal, i),
      leftRange: leftRange(i),
      move,
      died: games.filter((g) => diedAt(g, i)).length / games.length,
      cpu: mean(matches.map((m) => m.games.reduce((sum, g) => sum + g.cpu[i], 0))),
    };
    // The last digit of a sum must not decide a line.
    const e = 1e-9;
    row.fails = [
      row.agree === null || row.agree < 0.9 - e ? "agreement" : "",
      row.noBroodExtra > 0.05 + e ? "no brood" : "",
      row.left < 0.45 - e || row.left > 0.55 + e ? "sides" : "",
      row.move === null || row.move > 1 ? "order" : "",
    ].filter(Boolean);
    return row;
  });
  const deaths = {
    games: games.length,
    died: games.filter((g) => diedAt(g, last)).length,
    both: games.filter((g) => g.sides.every((side) => !side.alive[last])).length,
    matches: matches.length,
    touched: matches.length - survivors.length,
    byWorld: Object.fromEntries(worlds.map((w) => [w, games.filter((g) => g.world === w && diedAt(g, last)).length])),
    byEntry: Object.fromEntries(names.map((n) => [n, games.reduce((sum, g) =>
      sum + [g.left, g.right].filter((name, side) => name === n && !g.sides[side].alive[last]).length, 0)])),
  };
  const firstPass = rows.find((row) => row.ticks < ticks && row.fails.length === 0)?.ticks ?? null;
  return { names, rows, deaths, firstPass, order: order(last, matches), noBroodBirths: mean(games.flatMap((g) =>
    [g.left, g.right].flatMap((name, side) => (name === NO_BROOD ? [g.sides[side].births[last] - g.sides[side].births[0]] : [])))) };
}

const pct = (x, digits = 0) => (x === null ? "-" : `${(100 * x).toFixed(digits)}%`);

export function report(result, about) {
  const { rows, deaths: d } = result;
  return [about, "",
    "| Ticks | Agrees with the long match | ... only matches where nobody died out | Single games by food agree | Draws | No-brood plan: points | More than in the long match | Left wins, equal entries (95%) | Largest move between halves | Games with a colony died out | CPU s a match | Fails |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${[r.ticks, pct(r.agree, 1), pct(r.agreeSurvivors, 1), pct(r.agreeSingle, 1), pct(r.draws), pct(r.noBrood),
      (100 * r.noBroodExtra).toFixed(1), `${pct(r.left, 1)}${r.leftRange === null ? "" : ` ± ${(100 * r.leftRange).toFixed(1)}`}`,
      r.move ?? "-", pct(r.died), r.cpu.toFixed(1), r.fails.join(", ") || "passes"].join(" | ")} |`), "",
    result.firstPass ? `Shortest length that passes every line: ${result.firstPass} ticks.` : "No length below the long match passes every line.",
    `Order in the long match: ${result.order.join(", ")}.`,
    `A colony died out in ${d.died} of ${d.games} games (both in ${d.both}). That touches ${d.touched} of ${d.matches} league matches.`,
    `By world: ${Object.entries(d.byWorld).map(([k, v]) => `${k} ${v}`).join(", ")}. By entry: ${Object.entries(d.byEntry).map(([k, v]) => `${k} ${v}`).join(", ")}.`,
    "The game goes on after that: the dead side's food and size stand still and the other side's go on rising.",
    `Ants born to the no-brood plan after the first ${rows[0].ticks} ticks, per game: ${result.noBroodBirths.toFixed(1)}.`, ""].join("\n");
}

async function main() {
  const { values: args } = parseArgs({ options: { seeds: { type: "string" }, shard: { type: "string" }, join: { type: "boolean" },
    partial: { type: "boolean" }, minutes: { type: "string" }, set: { type: "string" }, module: { type: "string" }, dir: { type: "string" } } });
  let seeds = seedList(args.seeds);
  const keys = keyList(args.set), { engine, sha } = await openEngine(args.module);
  const dir = args.dir ?? folder("match-length", sha, keys);
  const all = entries(), worlds = await worldsFor(LONG);
  const jobs = schedule(Object.keys(all).sort(), worlds.WORLDS.map((w) => w.id).sort(), seeds);
  if (!args.join) {
    const left = runShard({ dir, shard: args.shard, jobs, minutes: args.minutes, play: (job) => ({
      ...job, engine: sha, keys, ticks: LONG, every: EVERY,
      ...playGame(engine, worlds, [all[job.left], all[job.right]], { ...job, ticks: LONG, every: EVERY, keys }),
    }) });
    if (left) process.exitCode = 3;
    return;
  }
  const lines = readLines(dir);
  const missing = jobs.filter((job) => !lines.has(job.key));
  if (missing.length && !args.partial) throw new Error(`${missing.length} of ${jobs.length} games are missing`);
  const gaps = new Set(missing.map((job) => job.seed));
  seeds = seeds.filter((seed) => !gaps.has(seed));
  if (!seeds.length) throw new Error("no seed is complete");
  const used = [...lines.values()].filter((l) => seeds.includes(l.seed));
  console.log(report(analyse(used, seeds), `Engine ${oneEngine(used)}. Seeds ${seeds.join(", ")}.`));
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) await main();
