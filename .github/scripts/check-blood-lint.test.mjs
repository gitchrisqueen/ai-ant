import assert from "node:assert/strict";
import { test } from "node:test";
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
