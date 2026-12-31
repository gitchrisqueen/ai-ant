// Whether CI's behaviour scenarios of a head can stand in for the gate's own run. Every doubt means no.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { needsRead } from "../../.github/scripts/needs-read.mjs";
import { PARTS } from "../../scenarios/parts.mjs";

const WORKFLOW = ".github/workflows/ci.yml";
const POLL = 20_000;
const WAIT = 25 * 60_000;
export const UNREADABLE =
  "CI's result cannot be read, so the scenarios run here. If the repository is no longer public, gate.yml needs actions: read.";
const PART_JOBS = PARTS.map((_, i) => `behaviour-part (${i + 1})`);
const JOBS = ["behaviour", "behaviour-changes", ...PART_JOBS].sort();

/** Why CI cannot have judged what the gate judges, or null. `trees` are the gate's tree and the head's. */
export function notTheSame(files, trees) {
  const guard = files.find(({ path }) => needsRead(path));
  if (guard) return `${JSON.stringify(guard.path)} is a file that decides checks, so CI may not have used main's`;
  if (trees.gate !== trees.head) return "the tree the gate laid out is not the head's tree";
  return null;
}

// gh takes the repository from the checkout it runs in.
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const QUIET = { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 };
const gh = (...args) => execFileSync("gh", args, QUIET);
export const github = {
  api: (path) => JSON.parse(gh("api", `repos/{owner}/{repo}/${path}`)),
  download: (run, name, dir) => gh("run", "download", String(run), "--name", name, "--dir", dir),
  now: () => Date.now(),
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
};

/** The newest ci.yml run of exactly this head for a pull request. */
function newest(sha, { api }) {
  const { workflow_runs: runs } = api(`actions/workflows/ci.yml/runs?head_sha=${sha}&event=pull_request&per_page=100`);
  return runs
    .filter((r) => r.head_sha === sha && r.event === "pull_request" && r.path === WORKFLOW)
    .sort((a, b) => b.run_number - a.run_number)[0];
}

/** The results files of a finished run, or why they do not count. */
function read(run, { sha, wasm, into }, { api, download }) {
  const no = (why) => ({ why: `CI run ${run.id}: ${why}` });
  if (run.conclusion !== "success") return no(`ended as ${run.conclusion}`);
  // CI tests the head merged into the base. A pull request of the same head against another base tests another tree.
  const pulls = api(`commits/${sha}/pulls?per_page=100`).filter((p) => p.head.sha === sha);
  if (!pulls.length || pulls.some((p) => p.base.ref !== "main")) return no("the head is not only proposed to main");
  const listed = api(`actions/runs/${run.id}/jobs?filter=latest&per_page=100`).jobs;
  const jobs = listed.filter((j) => j.name.startsWith("behaviour"));
  const names = jobs.map((j) => j.name).sort();
  if (String(names) !== String(JOBS)) return no(`its behaviour jobs are ${names.join(", ") || "missing"}`);
  const bad = jobs.find((j) => j.status !== "completed" || j.conclusion !== "success");
  if (bad) return no(`job ${bad.name} is ${bad.conclusion ?? bad.status}`);
  // CI may take its engine from a cache. Its results count only for the module the gate built itself, cold.
  const reports = PARTS.map((_, i) => {
    const dir = join(into, String(i + 1));
    download(run.id, `behaviour-part-${i + 1}`, dir);
    return join(dir, "scenarios.json");
  });
  if (reports.some((file) => JSON.parse(readFileSync(file, "utf8")).wasmSha256 !== wasm)) {
    return no("its engine is not the module the gate built");
  }
  return { run: run.id, reports };
}

/**
 * Waits for CI while it runs. Gives { run, reports } or { why }. `wanted` names the head, the SHA-256 of the gate's
 * module and a folder for the downloads. `stopped` says that the gate was told to stop.
 */
export async function ciResult(wanted, stopped = () => false, from = github) {
  const deadline = from.now() + WAIT;
  let told;
  try {
    for (;;) {
      const run = newest(wanted.sha, from);
      if (!run) return { why: "CI has no run for this head" };
      if (run.status === "completed") return read(run, wanted, from);
      if (from.now() >= deadline) return { why: `CI run ${run.id} did not finish in ${WAIT / 60_000} minutes` };
      if (told !== run.id) console.log(`waiting for CI run ${(told = run.id)}`);
      for (let waited = 0; waited < POLL && !stopped(); waited += 1000) await from.sleep(1000);
      if (stopped()) return { why: "told to stop" };
    }
  } catch (err) {
    // On GitHub this stands on the page of the run, so that a gate that became slow says why.
    if (process.env.GITHUB_ACTIONS) console.log(`::warning title=Slow gate::${UNREADABLE}`);
    return { why: `cannot read CI's result: ${String(err.stderr || err.message).trim().split("\n")[0]}` };
  }
}
