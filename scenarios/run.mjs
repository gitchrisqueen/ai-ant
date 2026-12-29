// Runner for all AI_ANT scenarios.
// Usage: node scenarios/run.mjs [path/to/ant.wasm] [--jobs N] [--seeds 101,102]
//        [--only name,name] [--out results.json] [--quick] [--bench]

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import { runBench } from "./bench.mjs";
import { loadEngine } from "./host.mjs";
import { collect, runTasks } from "./pool.mjs";
import { ALL_SCENARIOS, FULL_SEEDS, QUICK_SEEDS, RULES_VERSION } from "./scenarios.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function fail(message) {
  console.error(message);
  process.exit(2);
}

function parseArgs(argv) {
  const args = {
    quick: false,
    bench: false,
    jobs: 1,
    seeds: null,
    only: null,
    wasmPath: path.join(REPO_ROOT, "build", "ant.wasm"),
    out: path.join(REPO_ROOT, "build", "scenarios.json"),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => argv[++i] ?? fail(`${a} needs a value`);
    if (a === "--quick") args.quick = true;
    else if (a === "--bench") args.bench = true;
    else if (a === "--no-bench") args.bench = false;
    else if (a === "--jobs") args.jobs = Number(value());
    else if (a === "--seeds") args.seeds = value().split(",").map(Number);
    else if (a === "--only") args.only = value().split(",");
    else if (a === "--out") args.out = path.resolve(value());
    else if (a === "--wasm") args.wasmPath = path.resolve(value());
    else if (!a.startsWith("-")) args.wasmPath = path.resolve(a);
    else fail(`Unknown argument: ${a}`);
  }
  if (!Number.isInteger(args.jobs) || args.jobs < 1) fail("--jobs needs a whole number, 1 or more");
  if (args.seeds && !args.seeds.every((s) => Number.isInteger(s) && s > 0)) {
    fail("--seeds needs a comma-separated list of positive whole numbers");
  }
  for (const name of args.only ?? []) {
    if (!ALL_SCENARIOS.some((s) => s.name === name)) {
      fail(`Unknown scenario "${name}". Available: ${ALL_SCENARIOS.map((s) => s.name).join(", ")}`);
    }
  }
  return args;
}

async function main() {
  const tStart = performance.now();
  const { quick, bench, jobs, seeds: asked, only, wasmPath, out } = parseArgs(process.argv.slice(2));
  const seeds = asked ?? [...(quick ? QUICK_SEEDS : FULL_SEEDS)];
  // Only the fixed ten seeds in full size give a verdict.
  const verdict =
    !quick && seeds.join() === FULL_SEEDS.join() ? "full run" : "smoke test, not a verdict";

  const wasmBytes = readFileSync(wasmPath);
  const wasmSha256 = createHash("sha256").update(wasmBytes).digest("hex");
  const selected = only ? ALL_SCENARIOS.filter((s) => only.includes(s.name)) : ALL_SCENARIOS;

  console.log(
    `AI_ANT scenarios (rules v${RULES_VERSION}, ${quick ? "quick" : "full"}, seeds ${seeds.join(",")}, ${jobs} job(s), module ${wasmSha256.slice(0, 12)})`,
  );
  if (verdict !== "full run") console.log(verdict);

  const tasks = selected.flatMap((s) => seeds.map((seed) => ({ scenario: s.name, seed, quick })));
  const results = [];
  const pending = new Map(selected.map((s) => [s.name, []]));
  const outcomes = await runTasks(wasmBytes, tasks, jobs, (task, outcome) => {
    pending.get(task.scenario).push(outcome);
    console.error(
      `  ${task.scenario} seed ${task.seed} ${outcome.error ? "ERROR" : "done"} (${outcome.seconds.toFixed(1)}s)`,
    );
  });

  selected.forEach((s, i) => {
    const res = collect(s, outcomes.slice(i * seeds.length, (i + 1) * seeds.length));
    console.log(`${res.pass ? "PASS" : "FAIL"}  ${res.name.padEnd(17)}  ${res.summary}`);
    results.push(res);
  });
  const failures = results.filter((r) => !r.pass).length;

  // Timed after the scenarios, so worker threads do not disturb it.
  const benchReport = bench
    ? runBench(await loadEngine(wasmBytes), wasmBytes, { quick, wasmPath, outPath: null })
    : null;

  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(
    out,
    JSON.stringify(
      {
        rulesVersion: RULES_VERSION,
        timestamp: new Date().toISOString(),
        quick,
        verdict,
        seeds,
        jobs,
        wasmPath,
        wasmSha256,
        failures,
        results,
        bench: benchReport,
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const note = verdict === "full run" ? "" : ` [${verdict}]`;
  console.log(
    `\nSummary (rules v${RULES_VERSION}): ${selected.length - failures}/${selected.length} scenarios passed in ${((performance.now() - tStart) / 1000).toFixed(2)}s${note}`,
  );
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
