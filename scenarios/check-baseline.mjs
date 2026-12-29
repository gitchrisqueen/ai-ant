// Compares a results file of run.mjs with baseline.json. Exit 1 blocks a merge.
// Usage: node scenarios/check-baseline.mjs [results.json] [baseline.json] [ant.wasm]
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { FULL_SEEDS } from "./scenarios.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

export function compare(report, baseline, wasmSha256) {
  const problems = [];
  const notices = [];
  if (report?.verdict !== "full run" || !Array.isArray(report.results) || String(report.seeds) !== String(FULL_SEEDS)) {
    return { problems: ["the results are not a full run with the ten fixed seeds"], notices };
  }
  if (!wasmSha256 || report.wasmSha256 !== wasmSha256) problems.push("the results are for another engine module than the one under test");
  const expected = Object.entries(baseline.scenarios);
  if (expected.length === 0) problems.push("the baseline lists no scenario");
  for (const [name, want] of expected) {
    const got = report.results.filter((r) => r.name === name);
    if (want !== "pass" && want !== "known-failure") problems.push(`${name}: the baseline says "${want}"`);
    else if (got.length !== 1) problems.push(`${name}: ${got.length ? "more than one result" : "no result"}`);
    else if (got[0].error) problems.push(`${name}: error: ${got[0].error}`);
    else if (want === "pass" && got[0].pass !== true) problems.push(`${name}: failed, and it must pass`);
    else if (want === "known-failure" && got[0].pass === true) {
      notices.push(`${name}: passes now. Raise it to "pass" in scenarios/baseline.json, in its own pull request.`);
    }
  }
  for (const r of report.results) {
    if (!Object.hasOwn(baseline.scenarios, r.name)) problems.push(`${r.name}: not in the baseline`);
  }
  return { problems, notices };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const build = join(HERE, "..", "build");
  const [results = join(build, "scenarios.json"), baseline = join(HERE, "baseline.json"), wasm = join(build, "ant.wasm")] = process.argv.slice(2);
  let outcome;
  try {
    const sha = createHash("sha256").update(readFileSync(wasm)).digest("hex");
    outcome = compare(JSON.parse(readFileSync(results, "utf8")), JSON.parse(readFileSync(baseline, "utf8")), sha);
  } catch (err) {
    outcome = { problems: [`the scenario run left no complete results: cannot read them, the baseline or the module: ${err.message}`], notices: [] };
  }
  for (const notice of outcome.notices) console.log(`::notice::${notice}`);
  for (const problem of outcome.problems) console.log(`::error::${problem.replace(/[\r\n]+/g, " ")}`);
  console.log(outcome.problems.length ? `baseline: ${outcome.problems.length} problem(s)` : "baseline: every required scenario passes");
  process.exit(outcome.problems.length ? 1 : 0);
}
