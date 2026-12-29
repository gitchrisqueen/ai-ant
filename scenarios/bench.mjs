// Microbenchmark for the AI_ANT WebAssembly engine.
// Measures median (p50) and p95 tick time at 100, 1,000, 5,000, and 20,000 ants,
// plus time to read ants and fields. Writes JSON results under build/bench.json.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

import {
  ANT_STRIDE,
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  FIELD_CHANNEL,
  SETTING,
  STAT,
  STATS_LEN,
  fieldSize,
  loadEngine,
} from "./host.mjs";
import { fmt, mean, percentile } from "./lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

export const BENCH_COUNTS = Object.freeze([100, 1000, 5000, 20000]);

function summarize(samplesMs) {
  return {
    samples: samplesMs.length,
    p50Ms: percentile(samplesMs, 50),
    p95Ms: percentile(samplesMs, 95),
    meanMs: mean(samplesMs),
    minMs: Math.min(...samplesMs),
    maxMs: Math.max(...samplesMs),
  };
}

function getProcessorInfo() {
  const cpus = os.cpus();
  return {
    model: cpus.length > 0 ? cpus[0].model.trim() : "unknown",
    cores: cpus.length,
    arch: os.arch(),
    platform: os.platform(),
    release: os.release(),
  };
}

function totalAlive(world, statsBuf) {
  let sum = 0;
  for (let c = 0; c < world.colonies; c++) {
    if (world.readStats(c, statsBuf) > 0) {
      sum += statsBuf[STAT.ANTS_ALIVE];
    }
  }
  return sum;
}

export function runBench(engine, wasmBytes, options = {}) {
  const {
    quick = false,
    counts = BENCH_COUNTS,
    seed = 42,
    outPath = path.join(REPO_ROOT, "build", "bench.json"),
    wasmPath = "build/ant.wasm",
    quiet = false,
  } = options;

  const cpu = getProcessorInfo();
  const nodeVersion = process.version;
  const wasmSha256 = createHash("sha256").update(wasmBytes).digest("hex");
  const wasmBytesLen = wasmBytes.byteLength;
  const wasmGzipBytes = gzipSync(wasmBytes, { level: 9 }).byteLength;

  const fSize = fieldSize(DEFAULT_WIDTH, DEFAULT_HEIGHT);
  const fieldBuf = new Uint8Array(fSize.cells);
  const statsBuf = new Float32Array(STATS_LEN);
  const results = [];

  for (const targetAnts of counts) {
    // Key 8 allows 1..10,000 adults per colony, and max_ants allows up to 20,000
    // across 1 or 2 colonies. Use 2 colonies of 10,000 each for 20,000 ants.
    const colonies = targetAnts > 10000 ? 2 : 1;
    const perColony = Math.floor(targetAnts / colonies);
    const maxAnts = targetAnts;

    const world = engine.create({
      seed,
      width: DEFAULT_WIDTH,
      height: DEFAULT_HEIGHT,
      maxAnts,
      colonies,
    });
    if (!world) {
      throw new Error(
        `engine.create failed for bench targetAnts=${targetAnts} (colonies=${colonies})`,
      );
    }

    const setOk = [];
    for (let c = 0; c < colonies; c++) {
      setOk.push(world.set(c, SETTING.START_ADULTS, perColony));
    }

    const warmupTicks = quick ? 5 : 20;
    const stepSamplesCount = quick
      ? targetAnts >= 20000
        ? 8
        : 20
      : targetAnts >= 20000
        ? 40
        : 100;
    const readSamplesCount = quick ? 15 : 50;

    world.step(warmupTicks);
    const aliveBefore = totalAlive(world, statsBuf);

    const stepSamples = [];
    for (let i = 0; i < stepSamplesCount; i++) {
      const t0 = performance.now();
      world.step(1);
      stepSamples.push(performance.now() - t0);
    }
    const aliveAfter = totalAlive(world, statsBuf);

    const antsBuf = new Float32Array(maxAnts * ANT_STRIDE);
    let antRecords = 0;
    const readAntsSamples = [];
    for (let i = 0; i < readSamplesCount; i++) {
      const t0 = performance.now();
      antRecords = world.readAnts(antsBuf);
      readAntsSamples.push(performance.now() - t0);
    }

    let fieldCells = 0;
    const readFieldSamples = [];
    for (let i = 0; i < readSamplesCount; i++) {
      const t0 = performance.now();
      fieldCells = world.readField(0, FIELD_CHANNEL.FOOD, fieldBuf);
      readFieldSamples.push(performance.now() - t0);
    }

    world.free();

    results.push({
      targetAnts,
      colonies,
      startAdultsSettingOk: setOk.every(Boolean),
      actualAntsBefore: aliveBefore,
      actualAntsAfter: aliveAfter,
      antRecordsRead: antRecords,
      fieldCellsRead: fieldCells,
      step: summarize(stepSamples),
      readAnts: summarize(readAntsSamples),
      readField: summarize(readFieldSamples),
    });
  }

  const report = {
    timestamp: new Date().toISOString(),
    quick,
    processor: cpu,
    nodeVersion,
    wasm: {
      path: wasmPath,
      sha256: wasmSha256,
      bytes: wasmBytesLen,
      gzipBytes: wasmGzipBytes,
    },
    world: { width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT, fieldCells: fSize.cells },
    results,
  };

  if (outPath) {
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  }

  if (!quiet) {
    printBenchReport(report, outPath);
  }

  return report;
}

export function printBenchReport(report, outPath) {
  const { processor, nodeVersion, wasm, results } = report;
  console.log(
    `Processor: ${processor.model} (${processor.cores} cores, ${processor.platform}/${processor.arch})`,
  );
  console.log(
    `Node: ${nodeVersion} | WASM: ${wasm.bytes} B raw, ${wasm.gzipBytes} B gzip (${(wasm.gzipBytes / 1024).toFixed(1)} KB, sha256=${wasm.sha256.slice(0, 12)})`,
  );
  console.log(
    "  target | actual | step p50 (ms) | step p95 (ms) | readAnts p50/p95 (ms) | readField p50/p95 (ms)",
  );
  console.log(
    "  -------+--------+---------------+---------------+-----------------------+-----------------------",
  );
  for (const r of results) {
    const tgt = String(r.targetAnts).padStart(6);
    const act = String(Math.round(r.actualAntsAfter)).padStart(6);
    const sp50 = fmt(r.step.p50Ms, 3).padStart(13);
    const sp95 = fmt(r.step.p95Ms, 3).padStart(13);
    const ra = `${fmt(r.readAnts.p50Ms, 3)} / ${fmt(r.readAnts.p95Ms, 3)}`.padStart(21);
    const rf = `${fmt(r.readField.p50Ms, 3)} / ${fmt(r.readField.p95Ms, 3)}`.padStart(21);
    console.log(`  ${tgt} | ${act} | ${sp50} | ${sp95} | ${ra} | ${rf}`);
  }
  if (outPath) {
    console.log(`Wrote benchmark JSON: ${path.relative(REPO_ROOT, outPath)}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  let quick = false;
  let wasmPath = path.join(REPO_ROOT, "build", "ant.wasm");
  let outPath = path.join(REPO_ROOT, "build", "bench.json");

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--quick") {
      quick = true;
    } else if (a === "--out" && args[i + 1]) {
      outPath = path.resolve(args[++i]);
    } else if (!a.startsWith("-")) {
      wasmPath = path.resolve(a);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }

  const wasmBytes = readFileSync(wasmPath);
  const engine = await loadEngine(wasmBytes);
  runBench(engine, wasmBytes, { quick, outPath, wasmPath });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
