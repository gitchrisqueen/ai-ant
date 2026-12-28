#!/usr/bin/env node
// AI_ANT Arena CLI: check, run, verify, fairness.

import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { resolve, join } from "node:path";
import { Worker } from "node:worker_threads";
import {
  MAX_ENTRY_BYTES,
  RESULTS_FORMAT,
  DEFAULT_MATCH_OPTIONS,
  QUICK_TOURNAMENT_SEEDS,
  REPORT_TOURNAMENT_SEEDS,
  DEFAULT_BOOTSTRAP_SAMPLES,
  DEFAULT_BOOTSTRAP_CONFIDENCE,
  DEFAULT_BOOTSTRAP_SEED,
  DEFAULT_BT_PRIOR_DRAWS,
  checkEntry,
  playMatch,
  runTournament,
  computeRanking,
  verifyResults,
  validateResultsSchedule,
  compareReplayedResults,
} from "./index.js";
import { loadArenaEngine } from "./loader.mjs";

const USAGE = `Usage:
  node arena/cli.mjs check <FILE> [FILE2 ...]
  node arena/cli.mjs run [options] [ENTRY_FILES...]
  node arena/cli.mjs verify <RESULTS_FILE> [options]
  node arena/cli.mjs fairness [options]

Options for run / verify / fairness:
  --module <path>          Engine module (.wasm via scenarios/host.mjs, or JS engine module)
  --host <path>            Path to scenarios/host.mjs loader (default: scenarios/host.mjs)
  --fake                   Use arena/test/fake_module.mjs test stand-in
  --out <file>             Write results JSON to file (run)
  --seeds <csv>            Comma-separated uint32 seeds (default: 10 paired seeds for quick run)
  --report                 Use 25 paired seeds for a reported ranking
  --ticks <n>              Ticks per match (default: ${DEFAULT_MATCH_OPTIONS.ticks})
  --max-ants <n>           Max ants in the world (default: ${DEFAULT_MATCH_OPTIONS.maxAnts})
  --width <n>              World width, divisible by 4 (default: ${DEFAULT_MATCH_OPTIONS.width})
  --height <n>             World height, divisible by 4 (default: ${DEFAULT_MATCH_OPTIONS.height})
  --starting-adults <n>    Starting adults per colony (key 8, 1..10000)
  --world <k=v,...>        World settings for keys 1,2,3,4,9 (e.g. 1=0.1,2=0.5,3=0.1)
  --bootstrap <n>          Bootstrap resample count (default: ${DEFAULT_BOOTSTRAP_SAMPLES})
  --jobs <n>               Parallel worker threads for run/verify (default: 1)
  --json                   Output raw JSON instead of a table (run / fairness)
`;

function parseArgs(argv) {
  const opts = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--fake" || arg === "--json" || arg === "--report" || arg === "--help" || arg === "-h") {
      opts[arg.replace(/^--?/, "")] = true;
    } else if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new Error(`Missing value for option --${key}`);
      }
      opts[key] = next;
      i++;
    } else {
      positional.push(arg);
    }
  }
  return { opts, positional };
}

function parseSeeds(str) {
  return str
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const n = Number(s);
      if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) {
        throw new Error(`Invalid seed "${s}": must be a uint32 integer.`);
      }
      return n;
    });
}

function parseWorldSettings(str) {
  const out = {};
  for (const part of str.split(",").map((p) => p.trim()).filter(Boolean)) {
    const [k, v] = part.split("=").map((x) => x.trim());
    if (!k || v === undefined) {
      throw new Error(`Invalid --world pair "${part}". Expected key=value.`);
    }
    const num = Number(v);
    if (!Number.isFinite(num)) {
      throw new Error(`Invalid numeric value in --world "${part}".`);
    }
    out[k] = num;
  }
  return out;
}

function readEntryFileSafe(filePath) {
  const abs = resolve(filePath);
  const st = statSync(abs);
  if (st.size > MAX_ENTRY_BYTES) {
    return {
      ok: false,
      entry: null,
      hash: null,
      errors: [`File exceeds maximum size of ${MAX_ENTRY_BYTES} bytes (got ${st.size} bytes).`],
      error: `File exceeds maximum size of ${MAX_ENTRY_BYTES} bytes (got ${st.size} bytes).`,
    };
  }
  const bytes = readFileSync(abs);
  return checkEntry(bytes);
}

function formatTable(headers, rows) {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => String(r[i] ?? "").length)),
  );
  const line = (cols) => cols.map((c, i) => String(c ?? "").padEnd(widths[i])).join("  ");
  const sep = widths.map((w) => "-".repeat(w)).join("  ");
  return [line(headers), sep, ...rows.map(line)].join("\n");
}

function printTournamentSummary(results, engineMeta) {
  console.log(
    `Engine: ${engineMeta.kind} (${engineMeta.source})  sha256=${results.moduleSha256 ?? "none"}`,
  );
  const ms = results.matchSettings;
  console.log(
    `Match: ${ms.width}x${ms.height}, maxAnts=${ms.maxAnts}, ticks=${ms.ticks}, seeds=${results.seeds.length}, matches=${results.matches.length}`,
  );
  console.log(
    `Timing: ${results.timing.meanMatchMs.toFixed(2)} ms/match (${(results.timing.totalMs / 1000).toFixed(2)} s total)`,
  );
  console.log("");

  const confPct = Math.round((results.uncertainty?.confidence ?? 0.95) * 100);
  const headers = [
    "Rank",
    "Entry",
    "Brain",
    `Elo (${confPct}% CI)`,
    "Points",
    "W-D-L",
    "Alive%",
    "MeanFood",
    "Not separated from",
  ];
  const rows = results.ranking.map((r) => [
    r.rankLabel,
    r.name,
    r.brain === 0 ? "rules" : "net",
    r.isAnchor
      ? `${r.elo.toFixed(0)} (anchor)`
      : `${r.elo.toFixed(0)} [${r.eloCi[0].toFixed(0)}, ${r.eloCi[1].toFixed(0)}]`,
    `${r.points.toFixed(1)}/${r.games}`,
    `${r.wins}-${r.draws}-${r.losses}`,
    `${(r.survivalRate * 100).toFixed(0)}%`,
    r.meanFoodDelivered.toFixed(1),
    r.indistinguishableFrom.length > 0 ? r.indistinguishableFrom.join(", ") : "-",
  ]);
  console.log(formatTable(headers, rows));
  console.log("");
  const unc = results.uncertainty;
  const anchorText = unc.anchor?.name ? `${unc.anchor.name}=${unc.anchor.elo}` : `mean=${unc.anchor?.elo ?? 1000}`;
  console.log(
    `Rating: Bradley-Terry MLE (Elo scale, anchor ${anchorText}, prior=${unc.priorDraws} pseudo-draws/pair); ${unc.bootstrapMethod} (${unc.samples} samples, ${(unc.confidence * 100).toFixed(0)}% CI).`,
  );
  console.log(unc.note);
  const ss = results.sideSummary;
  console.log(
    `Side split across ${ss.matches} matches: side0 wins=${ss.side0Wins}, side1 wins=${ss.side1Wins}, draws=${ss.draws}`,
  );
}

async function cmdCheck(files) {
  if (files.length === 0) {
    console.error("Usage: node arena/cli.mjs check <FILE> [FILE2 ...]");
    process.exitCode = 2;
    return;
  }
  let allOk = true;
  for (const file of files) {
    let res;
    try {
      res = readEntryFileSafe(file);
    } catch (err) {
      allOk = false;
      console.error(`FAIL ${file}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    if (res.ok) {
      console.log(
        `OK   ${file}  name=${JSON.stringify(res.entry.name)}  brain=${res.entry.brain}  sha256=${res.hash.slice(0, 12)}`,
      );
    } else {
      allOk = false;
      console.error(`FAIL ${file}`);
      for (const e of res.errors) {
        console.error(`  - ${e}`);
      }
    }
  }
  if (!allOk) process.exitCode = 1;
}

async function runJobsInParallel(jobs, workerOpts, numJobs) {
  const workersCount = Math.min(Math.max(1, numJobs), jobs.length);
  const buckets = Array.from({ length: workersCount }, () => []);
  jobs.forEach((job, i) => buckets[i % workersCount].push(job));
  const workerUrl = new URL("./worker.mjs", import.meta.url);
  const parts = await Promise.all(
    buckets.map((bucket) =>
      new Promise((res, rej) => {
        const w = new Worker(workerUrl, {
          workerData: { ...workerOpts, jobs: bucket },
        });
        w.on("message", res);
        w.on("error", rej);
        w.on("exit", (code) => {
          if (code !== 0) rej(new Error(`Arena worker exited with code ${code}`));
        });
      }),
    ),
  );
  return parts.flat().sort((a, b) => a.index - b.index);
}

async function cmdRun(opts, files) {
  const entryFiles = files.length > 0
    ? files
    : readdirSync(resolve(import.meta.dirname, "entries"))
        .filter((f) => f.endsWith(".json"))
        .sort()
        .map((f) => join(import.meta.dirname, "entries", f));

  if (entryFiles.length < 2) {
    throw new Error("Need at least 2 entry files to run a tournament.");
  }

  const validated = [];
  const seenNames = new Set();
  for (const file of entryFiles) {
    const res = readEntryFileSafe(file);
    if (!res.ok) {
      throw new Error(`Invalid entry ${file}: ${res.error}`);
    }
    if (seenNames.has(res.entry.name)) {
      throw new Error(`Duplicate entry name "${res.entry.name}".`);
    }
    seenNames.add(res.entry.name);
    validated.push(res);
  }
  const entries = validated.map((v) => v.entry);

  const loaded = await loadArenaEngine({
    modulePath: opts.module,
    hostPath: opts.host,
    useFake: Boolean(opts.fake),
  });

  const seeds = opts.seeds
    ? parseSeeds(opts.seeds)
    : opts.report
      ? REPORT_TOURNAMENT_SEEDS
      : QUICK_TOURNAMENT_SEEDS;

  const jobsCount = opts.jobs ? Number(opts.jobs) : 1;
  if (!Number.isInteger(jobsCount) || jobsCount < 1) {
    throw new Error(`Invalid --jobs value "${opts.jobs}": must be a positive integer.`);
  }

  const tournamentOptions = {
    moduleSha256: loaded.sha256,
    seeds,
    ticks: opts.ticks ? Number(opts.ticks) : DEFAULT_MATCH_OPTIONS.ticks,
    maxAnts: opts["max-ants"] ? Number(opts["max-ants"]) : DEFAULT_MATCH_OPTIONS.maxAnts,
    width: opts.width ? Number(opts.width) : DEFAULT_MATCH_OPTIONS.width,
    height: opts.height ? Number(opts.height) : DEFAULT_MATCH_OPTIONS.height,
    startingAdults: opts["starting-adults"] ? Number(opts["starting-adults"]) : null,
    worldSettings: opts.world ? parseWorldSettings(opts.world) : {},
    bootstrapSamples: opts.bootstrap ? Number(opts.bootstrap) : DEFAULT_BOOTSTRAP_SAMPLES,
  };

  let results;
  if (jobsCount === 1) {
    results = runTournament(loaded.module, entries, tournamentOptions);
  } else {
    const jobs = [];
    let idx = 0;
    for (let i = 0; i < validated.length; i++) {
      for (let j = i + 1; j < validated.length; j++) {
        for (const seed of seeds) {
          for (const [sideA, sideB] of [
            [validated[i], validated[j]],
            [validated[j], validated[i]],
          ]) {
            jobs.push({
              index: idx++,
              entryA: sideA.entry,
              entryB: sideB.entry,
              hashA: sideA.hash,
              hashB: sideB.hash,
              matchOptions: {
                seed,
                width: tournamentOptions.width,
                height: tournamentOptions.height,
                maxAnts: tournamentOptions.maxAnts,
                ticks: tournamentOptions.ticks,
                startingAdults: tournamentOptions.startingAdults,
                worldSettings: tournamentOptions.worldSettings,
              },
            });
          }
        }
      }
    }
    const wallStart = performance.now();
    const rawMatches = await runJobsInParallel(
      jobs,
      {
        modulePath: opts.module ? resolve(opts.module) : undefined,
        hostPath: opts.host ? resolve(opts.host) : undefined,
        useFake: Boolean(opts.fake),
        sha256: loaded.sha256,
      },
      jobsCount,
    );
    const totalCpuMs = rawMatches.reduce((acc, m) => acc + m.durationMs, 0);
    const wallMs = performance.now() - wallStart;
    const matches = rawMatches.map(({ durationMs: _d, ...rest }) => rest);
    const summary = computeRanking(validated, matches, seeds, {
      bootstrapSamples: tournamentOptions.bootstrapSamples,
    });
    const entryHashes = {};
    for (const item of validated) entryHashes[item.entry.name] = item.hash;
    const matchSettings = {
      width: tournamentOptions.width,
      height: tournamentOptions.height,
      maxAnts: tournamentOptions.maxAnts,
      ticks: tournamentOptions.ticks,
      worldSettings: tournamentOptions.worldSettings,
    };
    if (tournamentOptions.startingAdults !== null) {
      matchSettings.startingAdults = tournamentOptions.startingAdults;
    }
    results = {
      format: RESULTS_FORMAT,
      moduleSha256: loaded.sha256,
      matchSettings,
      seeds,
      entries: validated.map((item) => ({
        name: item.entry.name,
        author: item.entry.author,
        hash: item.hash,
        entry: item.entry,
      })),
      entryHashes,
      matches,
      ranking: summary.ranking,
      pairwise: summary.pairwise,
      sideSummary: summary.sideSummary,
      uncertainty: summary.uncertainty,
      timing: {
        totalMs: Math.round(totalCpuMs * 100) / 100,
        wallMs: Math.round(wallMs * 100) / 100,
        meanMatchMs: Math.round((totalCpuMs / Math.max(1, matches.length)) * 1000) / 1000,
        matches: matches.length,
        jobs: jobsCount,
      },
    };
  }

  if (opts.out) {
    writeFileSync(resolve(opts.out), JSON.stringify(results, null, 2) + "\n", "utf8");
  }

  if (opts.json) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    printTournamentSummary(results, loaded);
    if (opts.out) {
      console.log(`Wrote results to ${resolve(opts.out)}`);
    }
  }
}

async function cmdVerify(opts, files) {
  if (files.length !== 1) {
    console.error("Usage: node arena/cli.mjs verify <RESULTS_FILE> [--module <path> | --fake]");
    process.exitCode = 2;
    return;
  }
  const abs = resolve(files[0]);
  const raw = readFileSync(abs, "utf8");
  const results = JSON.parse(raw);

  const loaded = await loadArenaEngine({
    modulePath: opts.module,
    hostPath: opts.host,
    useFake: Boolean(opts.fake),
  });

  const jobsCount = opts.jobs ? Number(opts.jobs) : 1;
  if (!Number.isInteger(jobsCount) || jobsCount < 1) {
    throw new Error(`Invalid --jobs value "${opts.jobs}": must be a positive integer.`);
  }

  let report;
  if (jobsCount === 1 || !Array.isArray(results?.matches) || results.matches.length < 2) {
    report = verifyResults(loaded.module, results, {
      moduleSha256: loaded.sha256,
    });
  } else {
    const pre = validateResultsSchedule(results, loaded.sha256);
    if (!pre.ok) {
      report = { ok: false, errors: pre.errors, checkedMatches: 0 };
    } else {
      const ms = results.matchSettings;
      const jobs = results.matches.map((rec, idx) => {
        const itemA = pre.entryMap.get(rec.a);
        const itemB = pre.entryMap.get(rec.b);
        return {
          index: idx,
          entryA: itemA.entry,
          entryB: itemB.entry,
          hashA: itemA.hash,
          hashB: itemB.hash,
          matchOptions: {
            seed: rec.seed,
            width: ms.width,
            height: ms.height,
            maxAnts: ms.maxAnts,
            ticks: ms.ticks,
            startingAdults: ms.startingAdults ?? null,
            worldSettings: ms.worldSettings,
          },
        };
      });
      const replayed = await runJobsInParallel(
        jobs,
        {
          modulePath: opts.module ? resolve(opts.module) : undefined,
          hostPath: opts.host ? resolve(opts.host) : undefined,
          useFake: Boolean(opts.fake),
          sha256: loaded.sha256,
        },
        jobsCount,
      );
      // Worker timing is not part of a match record.
      const records = replayed.map(({ durationMs: _d, ...rest }) => rest);
      const errors = compareReplayedResults(results, pre.validatedEntries, records);
      report = { ok: errors.length === 0, errors, checkedMatches: replayed.length };
    }
  }

  if (report.ok) {
    console.log(
      `VERIFIED ${abs}: ${report.checkedMatches} matches replayed, all ant_hashes, scores, entry hashes, and rankings match (module sha256=${loaded.sha256.slice(0, 12)}).`,
    );
  } else {
    console.error(`FAILED verification for ${abs} (${report.errors.length} error(s)):`);
    for (const err of report.errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
  }
}

async function cmdFairness(opts) {
  const loaded = await loadArenaEngine({
    modulePath: opts.module,
    hostPath: opts.host,
    useFake: Boolean(opts.fake),
  });
  const seeds = opts.seeds
    ? parseSeeds(opts.seeds)
    : opts.report
      ? REPORT_TOURNAMENT_SEEDS
      : QUICK_TOURNAMENT_SEEDS;
  const ticks = opts.ticks ? Number(opts.ticks) : DEFAULT_MATCH_OPTIONS.ticks;
  const maxAnts = opts["max-ants"] ? Number(opts["max-ants"]) : DEFAULT_MATCH_OPTIONS.maxAnts;

  const baseRules = {
    format: 1,
    name: "default-rules",
    author: "fairness",
    brain: 0,
  };
  const doNothing = {
    format: 1,
    name: "do-nothing-turtle",
    author: "fairness",
    brain: 0,
    genes: [0, 0, 0, 0, 0, 0, 0, 0, ...new Array(64).fill(0)],
    settings: { 5: 0, 6: 0, 7: 0 },
  };
  const noBrood = {
    format: 1,
    name: "no-brood-forager",
    author: "fairness",
    brain: 0,
    // Key 7 only, so the arm differs from default-rules in brood feeding and nothing else.
    settings: { 7: 0 },
  };

  // 1. Mirror matches: default-rules vs itself on every seed.
  let mirrorSide0Wins = 0;
  let mirrorSide1Wins = 0;
  let mirrorDraws = 0;
  let mirrorFoodDiffSum = 0;
  for (const seed of seeds) {
    const m = playMatch(loaded.module, baseRules, baseRules, { seed, ticks, maxAnts });
    if (m.winner === "a") mirrorSide0Wins++;
    else if (m.winner === "b") mirrorSide1Wins++;
    else mirrorDraws++;
    mirrorFoodDiffSum += m.a.foodDelivered - m.b.foodDelivered;
  }

  // 2. Do-nothing turtle vs default-rules (normal world & harsh scarce-food world).
  const normalTurtle = runTournament(loaded.module, [baseRules, doNothing], {
    seeds,
    ticks,
    maxAnts,
    moduleSha256: loaded.sha256,
  });
  const harshTurtle = runTournament(loaded.module, [baseRules, doNothing], {
    seeds,
    ticks,
    maxAnts,
    worldSettings: { 2: 0 },
    moduleSha256: loaded.sha256,
  });

  // 3. No-brood forager vs default-rules (short match vs full-lifespan match).
  const noBroodFull = runTournament(loaded.module, [baseRules, noBrood], {
    seeds,
    ticks,
    maxAnts,
    moduleSha256: loaded.sha256,
  });
  const noBroodShort = runTournament(loaded.module, [baseRules, noBrood], {
    seeds,
    ticks: Math.min(1800, ticks),
    maxAnts,
    moduleSha256: loaded.sha256,
  });

  const report = {
    engine: { kind: loaded.kind, source: loaded.source, sha256: loaded.sha256 },
    seeds,
    ticks,
    mirrorMatch: {
      seeds: seeds.length,
      side0Wins: mirrorSide0Wins,
      side1Wins: mirrorSide1Wins,
      draws: mirrorDraws,
      meanFoodDiffSide0MinusSide1: Number((mirrorFoodDiffSum / seeds.length).toFixed(3)),
    },
    doNothingNormal: {
      turtlePoints: normalTurtle.ranking.find((r) => r.name === "do-nothing-turtle")?.points ?? 0,
      games: seeds.length * 2,
      turtleSurvivalRate: normalTurtle.ranking.find((r) => r.name === "do-nothing-turtle")?.survivalRate ?? 0,
      turtleMeanFood: normalTurtle.ranking.find((r) => r.name === "do-nothing-turtle")?.meanFoodDelivered ?? 0,
      defaultSurvivalRate: normalTurtle.ranking.find((r) => r.name === "default-rules")?.survivalRate ?? 0,
      defaultMeanFood: normalTurtle.ranking.find((r) => r.name === "default-rules")?.meanFoodDelivered ?? 0,
    },
    doNothingScarceFood: {
      turtlePoints: harshTurtle.ranking.find((r) => r.name === "do-nothing-turtle")?.points ?? 0,
      games: seeds.length * 2,
      turtleSurvivalRate: harshTurtle.ranking.find((r) => r.name === "do-nothing-turtle")?.survivalRate ?? 0,
      turtleMeanFood: harshTurtle.ranking.find((r) => r.name === "do-nothing-turtle")?.meanFoodDelivered ?? 0,
      defaultSurvivalRate: harshTurtle.ranking.find((r) => r.name === "default-rules")?.survivalRate ?? 0,
      defaultMeanFood: harshTurtle.ranking.find((r) => r.name === "default-rules")?.meanFoodDelivered ?? 0,
    },
    noBroodFull: {
      ticks,
      noBroodPoints: noBroodFull.ranking.find((r) => r.name === "no-brood-forager")?.points ?? 0,
      games: seeds.length * 2,
      noBroodSurvivalRate: noBroodFull.ranking.find((r) => r.name === "no-brood-forager")?.survivalRate ?? 0,
      noBroodMeanFood: noBroodFull.ranking.find((r) => r.name === "no-brood-forager")?.meanFoodDelivered ?? 0,
      defaultMeanFood: noBroodFull.ranking.find((r) => r.name === "default-rules")?.meanFoodDelivered ?? 0,
    },
    noBroodShort: {
      ticks: Math.min(1800, ticks),
      noBroodPoints: noBroodShort.ranking.find((r) => r.name === "no-brood-forager")?.points ?? 0,
      games: seeds.length * 2,
      noBroodSurvivalRate: noBroodShort.ranking.find((r) => r.name === "no-brood-forager")?.survivalRate ?? 0,
      noBroodMeanFood: noBroodShort.ranking.find((r) => r.name === "no-brood-forager")?.meanFoodDelivered ?? 0,
      defaultMeanFood: noBroodShort.ranking.find((r) => r.name === "default-rules")?.meanFoodDelivered ?? 0,
    },
  };

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Fairness audit (${loaded.kind}, ${seeds.length} seeds, ${ticks} ticks)`);
    console.log(
      `1. Mirror (default-rules vs itself): side0=${report.mirrorMatch.side0Wins}, side1=${report.mirrorMatch.side1Wins}, draws=${report.mirrorMatch.draws}, meanFoodDiff=${report.mirrorMatch.meanFoodDiffSide0MinusSide1}`,
    );
    console.log(
      `2. Do-nothing turtle (normal world): ${report.doNothingNormal.turtlePoints}/${report.doNothingNormal.games} pts (turtle alive=${(report.doNothingNormal.turtleSurvivalRate * 100).toFixed(0)}%, food=${report.doNothingNormal.turtleMeanFood}; default alive=${(report.doNothingNormal.defaultSurvivalRate * 100).toFixed(0)}%, food=${report.doNothingNormal.defaultMeanFood})`,
    );
    console.log(
      `3. Do-nothing turtle (scarce food key 2=0): ${report.doNothingScarceFood.turtlePoints}/${report.doNothingScarceFood.games} pts (turtle alive=${(report.doNothingScarceFood.turtleSurvivalRate * 100).toFixed(0)}%, food=${report.doNothingScarceFood.turtleMeanFood}; default alive=${(report.doNothingScarceFood.defaultSurvivalRate * 100).toFixed(0)}%, food=${report.doNothingScarceFood.defaultMeanFood})`,
    );
    console.log(
      `4. No-brood forager (${report.noBroodFull.ticks} ticks): ${report.noBroodFull.noBroodPoints}/${report.noBroodFull.games} pts (alive=${(report.noBroodFull.noBroodSurvivalRate * 100).toFixed(0)}%, food=${report.noBroodFull.noBroodMeanFood} vs default ${report.noBroodFull.defaultMeanFood})`,
    );
    console.log(
      `5. No-brood forager (short ${report.noBroodShort.ticks} ticks): ${report.noBroodShort.noBroodPoints}/${report.noBroodShort.games} pts (alive=${(report.noBroodShort.noBroodSurvivalRate * 100).toFixed(0)}%, food=${report.noBroodShort.noBroodMeanFood} vs default ${report.noBroodShort.defaultMeanFood})`,
    );
  }
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === "--help" || cmd === "-h") {
    console.log(USAGE);
    return;
  }
  const { opts, positional } = parseArgs(rest);
  if (opts.help || opts.h) {
    console.log(USAGE);
    return;
  }
  if (cmd === "check") {
    await cmdCheck(positional);
  } else if (cmd === "run") {
    await cmdRun(opts, positional);
  } else if (cmd === "verify") {
    await cmdVerify(opts, positional);
  } else if (cmd === "fairness") {
    await cmdFairness(opts);
  } else {
    console.error(`Unknown command "${cmd}".\n\n${USAGE}`);
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
