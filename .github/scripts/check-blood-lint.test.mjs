import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkBloodLint } from "./check-blood-lint.mjs";

const CLEAN = JSON.stringify({
  schema_version: 1,
  count: 0,
  errors: 0,
  warnings: 0,
  advice: 0,
  findings: [],
});

const ONE_ADVICE = JSON.stringify({
  schema_version: 1,
  count: 1,
  errors: 0,
  warnings: 0,
  advice: 1,
  findings: [
    {
      rule: "unmarked_copy",
      severity: "advice",
      def_name: "antcore.Push",
      span: { file: "walls.blood", line: 8, col: 1 },
      message: "struct holds only values that copy",
      suggestion: "add @derive(Copy)",
    },
  ],
});

test("clean blood lint output passes", () => {
  const res = checkBloodLint(CLEAN);
  assert.equal(res.ok, true);
  assert.deepEqual(res.lines, []);
});

test("any advice finding fails and formats the diagnostic", () => {
  const res = checkBloodLint(ONE_ADVICE);
  assert.equal(res.ok, false);
  assert.match(res.error, /1 finding\(s\).*1 advice/);
  assert.equal(res.lines.length, 1);
  assert.match(res.lines[0], /walls\.blood:8:1: advice lint\[unmarked_copy\] \(antcore\.Push\)/);
});

test("unrecognized or changed output formats fail instead of passing", () => {
  const badInputs = [
    "",
    "   \n",
    "ok: lint\n",
    "[]",
    "{}",
    JSON.stringify({ schema_version: 2, count: 0, errors: 0, warnings: 0, advice: 0, findings: [] }),
    JSON.stringify({ count: 0, errors: 0, warnings: 0, advice: 0, findings: [] }),
    JSON.stringify({ schema_version: 1, count: 0, errors: 0, warnings: 0, findings: [] }),
    JSON.stringify({ schema_version: 1, count: 0, errors: 0, warnings: 0, advice: 1, findings: [] }),
    JSON.stringify({ schema_version: 1, count: 1, errors: 0, warnings: 0, advice: 1, findings: [] }),
    JSON.stringify({ schema_version: 1, count: 1, errors: 0, warnings: 0, advice: 1, findings: [null] }),
    JSON.stringify({ schema_version: 1, count: "0", errors: 0, warnings: 0, advice: 0, findings: [] }),
  ];
  for (const input of badInputs) {
    const res = checkBloodLint(input);
    assert.equal(res.ok, false, `expected failure for: ${input}`);
  }
});

test("./dev lint and ./dev all stop on a finding, a crash or odd output", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const bin = mkdtempSync(join(tmpdir(), "ai-ant-lint-"));
  // Stands in for docker: gives the lint output from a file, and notes when the Blood tests start.
  writeFileSync(join(bin, "docker"), `#!/usr/bin/env bash
case "$*" in
  images*) echo image ;;
  info*) echo 2 ;;
  *" blood check") ;;
  *" blood lint --json") cat "$LINT_OUT"; exit "$LINT_EXIT" ;;
  *) echo reached-tests; exit 99 ;;
esac
`);
  chmodSync(join(bin, "docker"), 0o755);
  const run = (command, output, exit = "0") => {
    writeFileSync(join(bin, "out"), output);
    const env = { ...process.env, PATH: bin + delimiter + process.env.PATH, LINT_OUT: join(bin, "out"), LINT_EXIT: exit };
    return spawnSync("./dev", [command], { cwd: root, env, encoding: "utf8" });
  };
  try {
    assert.equal(run("lint", CLEAN).status, 0);
    assert.match(run("all", CLEAN).stdout, /reached-tests/);
    for (const [output, exit] of [[ONE_ADVICE], ["\0" + CLEAN], ["", "0"], [CLEAN, "42"]]) {
      const what = JSON.stringify([output, exit]);
      assert.notEqual(run("lint", output, exit).status, 0, what);
      const all = run("all", output, exit);
      assert.notEqual(all.status, 0, what);
      assert.doesNotMatch(all.stdout, /reached-tests/, what);
    }
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
});
