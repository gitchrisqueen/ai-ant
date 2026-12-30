// Splits the behaviour scenarios over parallel CI jobs, and joins what the jobs wrote.
// Usage: node scenarios/parts.mjs <n>                               prints the names of part n, for run.mjs --only
//        node scenarios/parts.mjs join <out.json> <part.json>...    one results file for check-baseline.mjs
// A new scenario goes into one part; parts.test.mjs fails until it does.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Balanced by the seconds each scenario took on hosted runners: "survive" is about a third of the whole.
export const PARTS = [
  ["survive"],
  ["full-map", "queen", "turn-at-edges", "foreign-scent", "nest-room"],
  ["determinism", "trail", "reroute", "switch", "growth", "shock", "inherit-genes", "dig-size", "dig-branches", "spider-group", "nurses", "nest-walk", "body-price"],
];

/** One report from the reports of every part. Throws if they cannot be one run. */
export function join(reports) {
  if (reports.length !== PARTS.length) throw new Error(`${reports.length} results files for ${PARTS.length} parts`);
  const [first] = reports;
  for (const report of reports) {
    if (report.verdict !== "full run" || report.quick !== false) throw new Error("a part is not a full run with the ten fixed seeds");
    for (const key of ["rulesVersion", "wasmSha256", "seeds"]) {
      if (String(report[key]) !== String(first[key])) throw new Error(`the parts differ in ${key}`);
    }
  }
  const results = reports.flatMap((report) => report.results);
  return { ...first, failures: results.filter((r) => !r.pass).length, results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [what, out, ...files] = process.argv.slice(2);
  if (what === "join") {
    writeFileSync(out, `${JSON.stringify(join(files.map((file) => JSON.parse(readFileSync(file, "utf8")))), null, 2)}\n`);
  } else if (PARTS[Number(what) - 1]) {
    console.log(PARTS[Number(what) - 1].join(","));
  } else {
    console.error(`usage: parts.mjs <1 to ${PARTS.length}> | join <out.json> <part.json>...`);
    process.exit(2);
  }
}
