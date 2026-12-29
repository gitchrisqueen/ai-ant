// Reads `blood lint --json` from stdin and fails on any finding (including advice)
// or any output format it does not recognize.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const isNonNegInt = (value) => Number.isInteger(value) && value >= 0;

function formatFinding(finding) {
  const span = finding.span && typeof finding.span === "object" ? finding.span : null;
  const loc = span && typeof span.file === "string"
    ? `${span.file}:${span.line ?? 0}:${span.col ?? 0}`
    : "<unknown>";
  const severity = typeof finding.severity === "string" ? finding.severity : "unknown";
  const rule = typeof finding.rule === "string" ? finding.rule : "unknown";
  const def = typeof finding.def_name === "string" && finding.def_name ? ` (${finding.def_name})` : "";
  const message = typeof finding.message === "string" ? finding.message : "";
  const fix = typeof finding.suggestion === "string" && finding.suggestion ? ` | fix: ${finding.suggestion}` : "";
  return `${loc}: ${severity} lint[${rule}]${def}: ${message}${fix}`;
}

export function checkBloodLint(text) {
  if (typeof text !== "string" || text.trim() === "") {
    return { ok: false, error: "blood lint produced empty output", lines: [] };
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `blood lint output is not valid JSON: ${err.message}`, lines: [] };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { ok: false, error: "blood lint output is not a JSON object", lines: [] };
  }
  if (data.schema_version !== 1) {
    return { ok: false, error: `unsupported blood lint schema_version: ${String(data.schema_version)}`, lines: [] };
  }
  if (
    !isNonNegInt(data.count) ||
    !isNonNegInt(data.errors) ||
    !isNonNegInt(data.warnings) ||
    !isNonNegInt(data.advice) ||
    !Array.isArray(data.findings)
  ) {
    return { ok: false, error: "blood lint JSON is missing required count or findings fields", lines: [] };
  }
  if (data.findings.length !== data.count || data.errors + data.warnings + data.advice !== data.count) {
    return { ok: false, error: "blood lint JSON counts do not match findings", lines: [] };
  }
  for (const finding of data.findings) {
    if (typeof finding !== "object" || finding === null || Array.isArray(finding)) {
      return { ok: false, error: "blood lint JSON contains a malformed finding", lines: [] };
    }
  }
  if (data.count === 0) {
    return { ok: true, error: null, lines: [] };
  }
  return {
    ok: false,
    error: `blood lint reported ${data.count} finding(s) (${data.errors} error, ${data.warnings} warning, ${data.advice} advice)`,
    lines: data.findings.map(formatFinding),
  };
}

function main() {
  const result = checkBloodLint(readFileSync(0, "utf8"));
  if (result.ok) {
    console.log("ok: lint (0 findings)");
    return;
  }
  for (const line of result.lines) console.error(line);
  console.error(result.error);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
