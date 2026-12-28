// Runs (scenario, seed) tasks on up to `jobs` worker threads.

import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

import { loadEngine } from "./host.mjs";
import { MUTANTS } from "./mutants.mjs";
import { ALL_SCENARIOS } from "./scenarios.mjs";

/**
 * Resolves to one { record } or { error } per task, in task order.
 * A task is { scenario, seed, quick, mutant? }.
 */
export function runTasks(wasmBytes, tasks, jobs = 1, onDone) {
  const results = new Array(tasks.length);
  let next = 0;
  const runWorker = () =>
    new Promise((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { wasmBytes } });
      let current = -1;
      const feed = () => {
        if (next >= tasks.length) {
          current = -1;
          worker.terminate().then(resolve, reject);
          return;
        }
        current = next++;
        worker.postMessage(tasks[current]);
      };
      worker.on("message", (msg) => {
        results[current] = msg;
        onDone?.(tasks[current], msg);
        feed();
      });
      worker.on("error", reject);
      worker.on("exit", (code) => {
        if (current >= 0) reject(new Error(`worker exited with code ${code}`));
      });
      feed();
    });
  const n = Math.max(1, Math.min(jobs, tasks.length));
  return Promise.all(Array.from({ length: n }, runWorker)).then(() => results);
}

/** Turns one scenario's task results into its result object. */
export function collect(scenario, outcomes) {
  const errors = outcomes.filter((o) => o.error);
  if (errors.length === 0) return scenario.finish(outcomes.map((o) => o.record));
  return {
    name: scenario.name,
    pass: false,
    passRule: scenario.passRule,
    error: errors.map((o) => o.error).join("; "),
    summary: `ERROR: ${errors[0].error}`,
    perSeed: outcomes.flatMap((o) => (o.record ? [o.record] : [])),
  };
}

if (!isMainThread && workerData?.wasmBytes) {
  const engine = await loadEngine(workerData.wasmBytes);
  parentPort.on("message", ({ scenario, seed, quick, mutant }) => {
    const t0 = performance.now();
    try {
      const target = ALL_SCENARIOS.find((s) => s.name === scenario);
      const used = mutant ? MUTANTS[mutant](engine) : engine;
      const record = target.runSeed(used, seed, quick);
      parentPort.postMessage({ record, seconds: (performance.now() - t0) / 1000 });
    } catch (err) {
      parentPort.postMessage({ error: `seed ${seed}: ${err.message}`, seconds: (performance.now() - t0) / 1000 });
    }
  });
}
