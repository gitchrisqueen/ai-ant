#!/usr/bin/env node
// AI_ANT Arena CLI: check, run, verify, fairness.

import { readFileSync, writeFileSync, readdirSync, statSync, realpathSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import {
  ENTRY_FORMAT,
  GENE_COUNT,
  MAX_ENTRY_BYTES,
  MAX_NAME_LENGTH,
  MAX_AUTHOR_LENGTH,
  MAX_NOTES_LENGTH,
  ALLOWED_ENTRY_KEYS,
  ALLOWED_ENTRY_SETTING_KEYS,
  SETTING_RANGES,
  RESULTS_FORMAT,
  DEFAULT_MATCH_OPTIONS,
  QUICK_TOURNAMENT_SEEDS,
  REPORT_TOURNAMENT_SEEDS,
  DEFAULT_BOOTSTRAP_SAMPLES,
  DEFAULT_BOOTSTRAP_CONFIDENCE,
  DEFAULT_BOOTSTRAP_SEED,
  DEFAULT_BT_PRIOR_DRAWS,
  geneRange,
  checkEntry,
  playMatch,
  runTournament,
  computeRanking,
  verifyResults,
  validateResultsSchedule,
  compareReplayedResults,
} from "./index.js";
import { loadArenaEngine } from "./loader.mjs";

export const CHECK_ERROR_CODES = Object.freeze([
  "file_not_found",
  "read_error",
  "empty_input",
  "too_large",
  "invalid_utf8",
  "nul_byte",
  "invalid_json",
  "duplicate_key",
  "not_object",
  "unknown_field",
  "missing_field",
  "invalid_type",
  "invalid_value",
  "empty_string",
  "too_long",
  "invalid_chars",
  "wrong_length",
  "out_of_range",
  "invalid_entry",
]);

const ALLOWED_TOP_SET = new Set(ALLOWED_ENTRY_KEYS);
const ALLOWED_SETTING_SET = new Set(ALLOWED_ENTRY_SETTING_KEYS);

const USAGE = `Usage:
  node arena/cli.mjs check [--json] <FILE> [FILE2 ...]
  node arena/cli.mjs run [options] [ENTRY_FILES...]
  node arena/cli.mjs verify <RESULTS_FILE> [options]
  node arena/cli.mjs fairness [options]

Options for check / run / verify / fairness:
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
  --json                   Output raw JSON instead of text/tables (check / run / fairness)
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

function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasDisallowedControlChars(str, allowNewlines) {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code === 0x7f) return true;
    if (code < 0x20) {
      if (allowNewlines && code === 0x0a) continue;
      return true;
    }
    if (
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069) ||
      code === 0x200e ||
      code === 0x200f
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Scan valid RFC 8259 JSON text iteratively for repeated object keys.
 * Returns fixed { code: "duplicate_key", field } errors without ever echoing untrusted keys.
 */
export function findDuplicateJsonKeys(text) {
  const errors = [];
  const stack = [];
  let i = 0;
  const len = text.length;

  while (i < len) {
    const ch = text[i];
    if (ch === '"') {
      const start = i;
      i++;
      while (i < len) {
        const c = text[i];
        if (c === "\\") {
          i += 2;
        } else if (c === '"') {
          i++;
          break;
        } else {
          i++;
        }
      }
      const top = stack[stack.length - 1];
      if (top && top.kind === "object" && top.expectKey) {
        const key = JSON.parse(text.slice(start, i));
        if (top.keys.has(key)) {
          let field = null;
          if (top.scope === "root") {
            field = ALLOWED_TOP_SET.has(key) ? key : null;
          } else if (top.scope === "settings") {
            field = ALLOWED_SETTING_SET.has(key) ? `settings.${key}` : "settings";
          }
          errors.push({ code: "duplicate_key", field });
        } else {
          top.keys.add(key);
        }
        top.lastKey = key;
        top.expectKey = false;
      }
    } else if (ch === "{") {
      const parent = stack[stack.length - 1];
      let scope = "other";
      if (stack.length === 0) {
        scope = "root";
      } else if (parent.kind === "object" && parent.scope === "root" && parent.lastKey === "settings") {
        scope = "settings";
      }
      stack.push({ kind: "object", keys: new Set(), expectKey: true, lastKey: null, scope });
      i++;
    } else if (ch === "[") {
      stack.push({ kind: "array" });
      i++;
    } else if (ch === "}" || ch === "]") {
      stack.pop();
      i++;
    } else if (ch === ",") {
      const top = stack[stack.length - 1];
      if (top && top.kind === "object") {
        top.expectKey = true;
      }
      i++;
    } else {
      i++;
    }
  }
  return errors;
}

function classifyParsedEntryErrors(raw) {
  if (!isPlainObject(raw)) {
    return [{ code: "not_object", field: null }];
  }

  const errors = [];

  for (const key of Object.keys(raw)) {
    if (!ALLOWED_TOP_SET.has(key)) {
      errors.push({ code: "unknown_field", field: null });
    }
  }

  if (!Object.hasOwn(raw, "format")) {
    errors.push({ code: "missing_field", field: "format" });
  } else if (typeof raw.format !== "number") {
    errors.push({ code: "invalid_type", field: "format" });
  } else if (raw.format !== ENTRY_FORMAT) {
    errors.push({ code: "invalid_value", field: "format" });
  }

  if (!Object.hasOwn(raw, "name")) {
    errors.push({ code: "missing_field", field: "name" });
  } else if (typeof raw.name !== "string") {
    errors.push({ code: "invalid_type", field: "name" });
  } else if (raw.name.trim().length === 0) {
    errors.push({ code: "empty_string", field: "name" });
  } else if (raw.name.length > MAX_NAME_LENGTH) {
    errors.push({ code: "too_long", field: "name" });
  } else if (hasDisallowedControlChars(raw.name, false)) {
    errors.push({ code: "invalid_chars", field: "name" });
  }

  if (!Object.hasOwn(raw, "author")) {
    errors.push({ code: "missing_field", field: "author" });
  } else if (typeof raw.author !== "string") {
    errors.push({ code: "invalid_type", field: "author" });
  } else if (raw.author.trim().length === 0) {
    errors.push({ code: "empty_string", field: "author" });
  } else if (raw.author.length > MAX_AUTHOR_LENGTH) {
    errors.push({ code: "too_long", field: "author" });
  } else if (hasDisallowedControlChars(raw.author, false)) {
    errors.push({ code: "invalid_chars", field: "author" });
  }

  if (!Object.hasOwn(raw, "brain")) {
    errors.push({ code: "missing_field", field: "brain" });
  } else if (typeof raw.brain !== "number") {
    errors.push({ code: "invalid_type", field: "brain" });
  } else if (raw.brain !== 0 && raw.brain !== 1) {
    errors.push({ code: "invalid_value", field: "brain" });
  }

  if (Object.hasOwn(raw, "genes") && raw.genes !== undefined) {
    if (!Array.isArray(raw.genes)) {
      errors.push({ code: "invalid_type", field: "genes" });
    } else if (raw.genes.length !== GENE_COUNT) {
      errors.push({ code: "wrong_length", field: "genes" });
    } else {
      for (let i = 0; i < GENE_COUNT; i++) {
        const val = raw.genes[i];
        const [min, max] = geneRange(i);
        if (typeof val !== "number" || !Number.isFinite(val)) {
          errors.push({ code: "invalid_type", field: `genes[${i}]` });
        } else if (val < min || val > max) {
          errors.push({ code: "out_of_range", field: `genes[${i}]` });
        }
      }
    }
  }

  if (Object.hasOwn(raw, "settings") && raw.settings !== undefined) {
    if (!isPlainObject(raw.settings)) {
      errors.push({ code: "invalid_type", field: "settings" });
    } else {
      for (const key of Object.keys(raw.settings)) {
        if (!ALLOWED_SETTING_SET.has(key)) {
          errors.push({ code: "unknown_field", field: "settings" });
          continue;
        }
        const val = raw.settings[key];
        const [min, max] = SETTING_RANGES[key];
        if (typeof val !== "number" || !Number.isFinite(val)) {
          errors.push({ code: "invalid_type", field: `settings.${key}` });
        } else if (val < min || val > max) {
          errors.push({ code: "out_of_range", field: `settings.${key}` });
        }
      }
    }
  }

  if (Object.hasOwn(raw, "notes") && raw.notes !== undefined) {
    if (typeof raw.notes !== "string") {
      errors.push({ code: "invalid_type", field: "notes" });
    } else if (raw.notes.length > MAX_NOTES_LENGTH) {
      errors.push({ code: "too_long", field: "notes" });
    } else if (hasDisallowedControlChars(raw.notes, true)) {
      errors.push({ code: "invalid_chars", field: "notes" });
    }
  }

  return errors;
}

function dedupeStructuredErrors(errors) {
  const seen = new Set();
  const out = [];
  for (const err of errors) {
    const k = `${err.code}\0${err.field ?? ""}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push(err);
    }
  }
  return out;
}

/**
 * Validate an entry file and return only fixed codes, fixed field names, and a hex hash.
 * Never echoes any untrusted text from the file or path.
 */
export function checkEntryFileJson(filePath) {
  const abs = resolve(filePath);
  let st;
  try {
    st = statSync(abs);
  } catch (err) {
    const code = err && typeof err === "object" && err.code === "ENOENT" ? "file_not_found" : "read_error";
    return { ok: false, hash: null, errors: [{ code, field: null }] };
  }
  if (!st.isFile()) {
    return { ok: false, hash: null, errors: [{ code: "read_error", field: null }] };
  }
  if (st.size === 0) {
    return { ok: false, hash: null, errors: [{ code: "empty_input", field: null }] };
  }
  if (st.size > MAX_ENTRY_BYTES) {
    return { ok: false, hash: null, errors: [{ code: "too_large", field: null }] };
  }

  let bytes;
  try {
    bytes = readFileSync(abs);
  } catch {
    return { ok: false, hash: null, errors: [{ code: "read_error", field: null }] };
  }
  if (bytes.length === 0) {
    return { ok: false, hash: null, errors: [{ code: "empty_input", field: null }] };
  }
  if (bytes.length > MAX_ENTRY_BYTES) {
    return { ok: false, hash: null, errors: [{ code: "too_large", field: null }] };
  }

  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, hash: null, errors: [{ code: "invalid_utf8", field: null }] };
  }
  if (text.includes("\0")) {
    return { ok: false, hash: null, errors: [{ code: "nul_byte", field: null }] };
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, hash: null, errors: [{ code: "invalid_json", field: null }] };
  }

  const dupErrors = findDuplicateJsonKeys(text);
  const res = checkEntry(bytes);
  if (dupErrors.length === 0 && res.ok) {
    return { ok: true, hash: res.hash, errors: [] };
  }

  const combined = dedupeStructuredErrors([...dupErrors, ...classifyParsedEntryErrors(parsed)]);
  if (combined.length === 0) {
    combined.push({ code: "invalid_entry", field: null });
  }
  return { ok: false, hash: null, errors: combined };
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
  const res = checkEntry(bytes);
  if (!res.ok) {
    return res;
  }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (findDuplicateJsonKeys(text).length > 0) {
    return {
      ok: false,
      entry: null,
      hash: null,
      errors: ["Entry JSON contains a duplicate key."],
      error: "Entry JSON contains a duplicate key.",
    };
  }
  return res;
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

async function cmdCheck(opts, files) {
  if (files.length === 0) {
    console.error("Usage: node arena/cli.mjs check [--json] <FILE> [FILE2 ...]");
    process.exitCode = 2;
    return;
  }
  let allOk = true;
  if (opts.json) {
    for (const file of files) {
      const res = checkEntryFileJson(file);
      if (!res.ok) allOk = false;
      console.log(JSON.stringify(res));
    }
    if (!allOk) process.exitCode = 1;
    return;
  }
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
    await cmdCheck(opts, positional);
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

function isCliEntrypoint() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isCliEntrypoint()) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
