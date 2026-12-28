// Runner for all AI_ANT scenarios and benchmarks.
// Usage: node scenarios/run.mjs [--quick] [--no-bench] [--only <name>] [path/to/ant.wasm]

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import { runBench } from "./bench.mjs";
import { loadEngine } from "./host.mjs";
import { ALL_SCENARIOS, FULL_SEEDS, QUICK_SEEDS, RULES_VERSION } from "./scenarios.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function parseArgs(argv) {
  let quick = false;
  let skipBench = false;
  let only = null;
  let wasmPath = path.join(REPO_ROOT, "build", "ant.wasm");

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--quick") {
      quick = true;
    } else if (a === "--no-bench") {
      skipBench = true;
    } else if (a === "--only" && argv[i + 1]) {
      only = argv[++i];
    } else if (a === "--wasm" && argv[i + 1]) {
      wasmPath = path.resolve(argv[++i]);
    } else if (!a.startsWith("-")) {
      wasmPath = path.resolve(a);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return { quick, skipBench, only, wasmPath };
}

async function main() {
  const tStart = performance.now();
  const { quick, skipBench, only, wasmPath } = parseArgs(process.argv.slice(2));
  const seeds = quick ? QUICK_SEEDS : FULL_SEEDS;

  const wasmBytes = readFileSync(wasmPath);
  const engine = await loadEngine(wasmBytes);

  const selected = only
    ? ALL_SCENARIOS.filter((s) => s.name === only)
    : ALL_SCENARIOS;

  if (selected.length === 0) {
    console.error(
      `Unknown scenario "${only}". Available: ${ALL_SCENARIOS.map((s) => s.name).join(", ")}`,
    );
    process.exit(2);
  }

  console.log(
    `AI_ANT scenarios (rules v${RULES_VERSION}, ${quick ? "quick" : "full"}, ${seeds.length} seeds: ${seeds.join(",")})`,
  );

  const quickNote = quick ? " [smoke test, not a verdict]" : "";
  if (quick) console.log("smoke test, not a verdict");

  const results = [];
  let failures = 0;

  for (const scenario of selected) {
    const s0 = performance.now();
    try {
      const res = scenario.run(engine, { seeds, quick });
      const elapsedS = (performance.now() - s0) / 1000;
      const status = res.pass ? "PASS" : "FAIL";
      if (!res.pass) failures++;
      console.log(
        `${status}  ${res.name.padEnd(12)}  ${res.summary}  (${elapsedS.toFixed(2)}s)`,
      );
      results.push({ ...res, elapsedS });
    } catch (err) {
      const elapsedS = (performance.now() - s0) / 1000;
      failures++;
      console.log(
        `FAIL  ${scenario.name.padEnd(12)}  ERROR: ${err.message}  (${elapsedS.toFixed(2)}s)`,
      );
      results.push({
        name: scenario.name,
        pass: false,
        passRule: scenario.passRule,
        error: err.stack || err.message,
        elapsedS,
      });
    }
  }

  const scenariosOutPath = path.join(REPO_ROOT, "build", "scenarios.json");
  mkdirSync(path.dirname(scenariosOutPath), { recursive: true });
  writeFileSync(
    scenariosOutPath,
    JSON.stringify(
      {
        rulesVersion: RULES_VERSION,
        timestamp: new Date().toISOString(),
        quick,
        verdict: quick ? "smoke test, not a verdict" : "full run",
        seeds,
        wasmPath,
        failures,
        results,
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  let benchReport = null;
  if (!skipBench) {
    console.log("");
    benchReport = runBench(engine, wasmBytes, {
      quick,
      wasmPath,
      outPath: path.join(REPO_ROOT, "build", "bench.json"),
    });
  }

  const totalS = (performance.now() - tStart) / 1000;
  console.log(
    `\nSummary (rules v${RULES_VERSION}): ${selected.length - failures}/${selected.length} scenarios passed in ${totalS.toFixed(2)}s${quickNote}`,
  );

  if (failures > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
