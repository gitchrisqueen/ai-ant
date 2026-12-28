// Node worker_threads helper for parallel match execution in arena/cli.mjs.
import { parentPort, workerData } from "node:worker_threads";
import { loadArenaEngine } from "./loader.mjs";
import { playMatch } from "./index.js";

const { modulePath, hostPath, useFake, jobs } = workerData;

const loaded = await loadArenaEngine({ modulePath, hostPath, useFake });
if (loaded.sha256 !== workerData.sha256) {
  throw new Error("Engine module changed on disk while the run was in progress.");
}
const results = [];

for (const job of jobs) {
  const m = playMatch(loaded.module, job.entryA, job.entryB, job.matchOptions);
  results.push({
    index: job.index,
    seed: job.matchOptions.seed,
    a: job.entryA.name,
    b: job.entryB.name,
    aHash: job.hashA,
    bHash: job.hashB,
    scoreA: m.a.score,
    scoreB: m.b.score,
    winner: m.winner,
    reason: m.reason,
    aliveA: m.a.alive,
    aliveB: m.b.alive,
    foodA: m.a.foodDelivered,
    foodB: m.b.foodDelivered,
    ticks: m.ticks,
    ant_hash: m.ant_hash,
    durationMs: m.durationMs,
  });
}

parentPort.postMessage(results);
