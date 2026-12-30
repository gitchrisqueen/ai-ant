// Measures each setting at its low, start and high value, and writes web/settings-measured.js.
// One colony, 640 by 400, 10 simulated minutes, seeds 1 to 10, everything else at its start value.
//   ./dev wasm && nice -n 10 node arena/measure-settings.mjs [--workers 2] [--seconds 500]
// --shard 0/2 and --shard 1/2 split the runs between two processes. Run once without it to write the file.
// With --seconds it starts no new run after that time. Run it again to go on.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

import { loadEngine } from "../scenarios/host.mjs";
import { SETTINGS } from "../web/settings.mjs";

export const RUN = Object.freeze({ width: 640, height: 400, maxAnts: 20000, ticks: 18000, seeds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
const WASM = process.env.AI_ANT_WASM || fileURLToPath(new URL("../build/ant.wasm", import.meta.url));
const OUT = fileURLToPath(new URL("../web/settings-measured.js", import.meta.url));

/** The starting genes of a rules colony: the start value of each trait, and 0 for the rest. */
function founder(gene, value) {
  const genes = new Float32Array(72);
  for (const s of SETTINGS) if (s.gene !== undefined) genes[s.gene] = s.start;
  if (gene !== undefined) genes[gene] = value;
  return genes;
}

/** One run. `config` is { brain?, first?: [[key, value]], key?, value?, founder?: [gene, value] }. Returns [ants, food, deaths]. */
export function measureRun(engine, config, seed) {
  const { width, height, maxAnts, ticks } = RUN;
  const world = engine.create({ seed, width, height, maxAnts, colonies: 1, brain0: config.brain ?? 0 });
  const accept = (ok) => {
    if (!ok) throw new Error(`the engine refused ${JSON.stringify(config)}`);
  };
  for (const [key, value] of config.first ?? []) accept(world.set(0, key, value));
  if (config.founder) accept(world.setFounder(0, founder(...config.founder)));
  if (config.key !== undefined) accept(world.set(0, config.key, config.value));
  world.step(ticks);
  const stats = new Float32Array(23);
  world.readStats(0, stats);
  world.free();
  return [stats[1], stats[10], stats[7]];
}

/** What is run for each measured setting: its levels, and for each level the world to build. */
export function plan() {
  const rows = [];
  for (const s of SETTINGS) {
    if (s.low === undefined) continue;
    // What the setting rests on is switched on in all three runs, in the order the engine needs.
    const first = [];
    for (let id = s.needs; id; id = SETTINGS.find((other) => other.id === id).needs) {
      first.unshift([SETTINGS.find((other) => other.id === id).key, 1]);
    }
    const before = first.length ? { first } : {};
    const at = (value) => (s.gene !== undefined ? { founder: [s.gene, value] } : { ...before, key: s.key, value });
    // A key at its start value is left alone. A trait is compared with the same founder genes.
    const start = s.gene !== undefined ? { founder: [s.gene, s.start] } : before;
    rows.push({ id: s.id, levels: { low: [s.low, at(s.low)], start: [s.start, start], high: [s.high, at(s.high)] } });
  }
  rows.push({ id: "network", levels: { rules: [0, {}], network: [1, { brain: 1 }] } });
  return rows;
}

async function main() {
  const bytes = readFileSync(WASM);
  const workers = Math.max(1, Number(process.argv[process.argv.indexOf("--workers") + 1]) || 2);
  const jobs = new Map();
  for (const row of plan()) {
    for (const [, config] of Object.values(row.levels)) {
      for (const seed of RUN.seeds) jobs.set(`${JSON.stringify(config)}#${seed}`, { config, seed });
    }
  }
  // Each finished run is kept in build/, under the engine's hash, so that a stopped measurement goes on.
  const engine = createHash("sha256").update(bytes).digest("hex");
  const kept = fileURLToPath(new URL(`../build/settings-runs-${engine.slice(0, 12)}-${RUN.ticks}.jsonl`, import.meta.url));
  const results = new Map(existsSync(kept) ? readFileSync(kept, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []);
  const limit = process.argv.indexOf("--seconds");
  const stopAt = limit < 0 ? Infinity : Date.now() + Number(process.argv[limit + 1]) * 1000;
  const at = process.argv.indexOf("--shard");
  const [shard, shards] = at < 0 ? [0, 1] : process.argv[at + 1].split("/").map(Number);
  const todo = [...jobs.entries()].filter(([id], i) => i % shards === shard && !results.has(id));
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(workers, 2) }, () => new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { wasm: WASM } });
      const send = () => {
        if (next >= todo.length || Date.now() >= stopAt) return worker.terminate().then(resolve);
        const [id, job] = todo[next++];
        worker.postMessage({ id, ...job });
      };
      worker.on("message", ({ id, result }) => {
        results.set(id, result);
        appendFileSync(kept, `${JSON.stringify([id, result])}\n`);
        send();
      });
      worker.on("error", reject);
      send();
    })),
  );

  if (results.size < jobs.size) return console.log(`${results.size} of ${jobs.size} runs kept. Run again to go on.`);

  const lines = plan().map((row) => {
    const levels = Object.entries(row.levels).map(([level, [value, config]]) => {
      const runs = RUN.seeds.map((seed) => results.get(`${JSON.stringify(config)}#${seed}`));
      const data = { value, ants: runs.map((r) => r[0]), food: runs.map((r) => r[1]), deaths: runs.map((r) => r[2]) };
      return `      ${level}: ${JSON.stringify(data)},`;
    });
    return `    ${JSON.stringify(row.id)}: {\n${levels.join("\n")}\n    },`;
  });
  const { seeds, ...world } = RUN;
  writeFileSync(
    OUT,
    `// Made by arena/measure-settings.mjs. Do not edit. One number for each seed, in the order of \`seeds\`.
export const MEASURED = {
  engine: ${JSON.stringify(engine)},
  colonies: 1,
  width: ${world.width},
  height: ${world.height},
  maxAnts: ${world.maxAnts},
  ticks: ${world.ticks},
  seeds: ${JSON.stringify(seeds)},
  settings: {
${lines.join("\n")}
  },
};
`,
  );
  console.log(`wrote ${OUT}`);
}

if (!isMainThread && workerData?.wasm) {
  const engine = await loadEngine(readFileSync(workerData.wasm));
  parentPort.on("message", ({ id, config, seed }) => parentPort.postMessage({ id, result: measureRun(engine, config, seed) }));
} else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
