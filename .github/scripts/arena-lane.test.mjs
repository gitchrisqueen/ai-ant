// An Arena entry is read by the job `blood`. That job gets no secret and no write access.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const yml = readFileSync(".github/workflows/ci.yml", "utf8");
const [head, jobs] = yml.split("\njobs:\n");
const blood = jobs.split("\n  behaviour-changes:")[0];

test("the job that reads an entry can only read the repository", () => {
  assert.match(head, /\npermissions:\n {2}contents: read\n(?! )/);
  assert.match(blood, /name: Arena lane/);
  assert.doesNotMatch(blood, /permissions:/);
  assert.doesNotMatch(yml, /pull_request_target|workflow_run/);
});

test("the job that reads an entry is given no secret and keeps no token on disk", () => {
  assert.doesNotMatch(blood, /secrets\.|github\.token|GITHUB_TOKEN/);
  assert.match(blood, /persist-credentials: false/);
});
