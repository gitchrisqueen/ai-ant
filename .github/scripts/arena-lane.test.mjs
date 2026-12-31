// An Arena entry is read by the job `blood`. That job gets no secret and no write access.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

test("the files the job takes from the base commit are all the checker needs", (t) => {
  const paths = /git archive "\$BASE" (.+) \| tar/.exec(blood)?.[1].split(" ");
  assert.ok(paths, "the lane step lists what it takes");
  const lane = mkdtempSync(join(tmpdir(), "ai-ant-lane-"));
  t.after(() => rmSync(lane, { recursive: true, force: true }));
  execFileSync("tar", ["-x", "-C", lane], { input: execFileSync("git", ["archive", "HEAD", ...paths]) });
  const usage = () => execFileSync(process.execPath, [join(lane, "arena/league/league.mjs"), "check", "HEAD", "HEAD"]);
  assert.match(usage().toString(), /Not a new Arena entry/);
});
