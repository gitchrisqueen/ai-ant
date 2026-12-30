// Looks at the live site after a deploy. Usage: TAG=vX.Y.Z SHA=<commit> node tools/release/live-check.mjs <base URL>
// First it waits, at most LIVE_WAIT_SECONDS, until version.json names that version and commit.
// Then it runs the browser check. It only reads: it changes no release, tag or deployed file.
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { check, OTHER_BUILD } from "../gate/browser-check.mjs";

const ATTEMPTS = 3;
const SKILL = 'see .claude/skills/release/SKILL.md, "When the live check is red"';

// The baseline's home page was published before pages said they were ready. It is the one version excused from
// that mark, so that a rollback to it can pass. Every other problem still counts.
const NO_READY_MARK = "0.1.0";

/** Text from the site or the browser, made harmless for the log: one line, and no `::name::` or `##[name]`. */
export const safe = (text) => String(text).replace(/[\r\n\u2028\u2029]+/g, " ").replace(/:(?=:)/g, ": ").replace(/#(?=#\[)/g, "# ");

/** What the site says it is, or why that cannot be read. The query gets past a cached copy. */
export async function served(base, timeout) {
  try {
    const url = new URL("simulation/version.json", base);
    url.searchParams.set("t", String(Date.now()));
    const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeout) });
    if (!response.ok) return { error: `HTTP ${response.status}` };
    const { version, commit } = await response.json();
    return { version: String(version), commit: String(commit ?? "") };
  } catch (err) {
    return { error: err.cause?.message ?? err.message };
  }
}

/** Returns { ok, verdict, message }. `message` is one line. */
export async function liveCheck({
  base,
  tag,
  sha,
  waitSeconds,
  read = served,
  browse = check,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
  now = Date.now,
  log = console.log,
}) {
  const say = (line) => log(safe(line));
  const version = tag.replace(/^v/, "");
  // The build writes a short commit hash, so the full one must start with it.
  const right = (site) => site.version === version && /^[0-9a-f]{7,40}$/.test(site.commit) && sha.startsWith(site.commit);
  const name = (site) =>
    site.error ? `no readable version.json (${site.error})` : `version ${site.version}, commit ${site.commit || "(none)"}`;
  const wanted = `version ${version}, commit ${sha.slice(0, 7)}`;

  const end = now() + waitSeconds * 1000;
  const look = () => read(base, Math.max(1000, Math.min(15_000, end - now())));
  let site = await look();
  while (!right(site) && now() < end) {
    say(`waiting for ${wanted}; the site has ${name(site)}`);
    await sleep(Math.min(15_000, end - now()));
    site = await look();
  }
  if (!right(site)) {
    const minutes = Math.round(waitSeconds / 6) / 10;
    say(`the site has ${name(site)}`);
    return { ok: false, verdict: "not-updated", message: `NOT UPDATED: after ${minutes} minutes the site does not name ${wanted}, see the line above; ${SKILL}` };
  }

  say(`the site has ${wanted}; opening it in the browser`);
  // Other files can lag behind version.json for a short time, so one failure is not the answer.
  const pause = Math.min(60_000, waitSeconds * 100);
  const expect = { version, commit: site.commit, readyMark: version !== NO_READY_MARK, live: true };
  let ran = 0;
  let otherBuild = false;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await sleep(pause);
    let problems;
    try {
      problems = await browse(base, expect);
    } catch (err) {
      // The browser check throws only when there is no browser to look with.
      say(`attempt ${attempt} of ${ATTEMPTS}: the browser check did not run: ${err.message}`);
      continue;
    }
    if (problems.length === 0) return { ok: true, verdict: "passed", message: `live check passed: ${base} serves ${wanted} and works` };
    ran++;
    // Only the script writes this mark right after the address, so page text cannot claim it.
    // Once seen it counts for the whole run: the browser was getting mixed files.
    otherBuild ||= problems.some((problem) => problem.startsWith(`${base}: ${OTHER_BUILD}`) || problem.startsWith(`${base}simulation/: ${OTHER_BUILD}`));
    for (const problem of problems) say(`attempt ${attempt} of ${ATTEMPTS}: ${problem}`);
  }
  if (ran === 0) {
    return { ok: false, verdict: "not-run", message: `CHECK DID NOT RUN: the site has ${wanted}, but no browser started; ${SKILL}` };
  }
  if (otherBuild) {
    return { ok: false, verdict: "not-updated", message: `NOT UPDATED: the site names ${wanted}, but the browser got another build, see above; ${SKILL}` };
  }
  return { ok: false, verdict: "broken", message: `BROKEN: the site has ${wanted}, and the browser check failed ${ran} time(s), problems above; ${SKILL}` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [address] = process.argv.slice(2);
  const { TAG: tag = "", SHA: sha = "", LIVE_WAIT_SECONDS: given = "600" } = process.env;
  const waitSeconds = Number(given);
  if (!address || !/^v\d+\.\d+\.\d+/.test(tag) || !/^[0-9a-f]{40}$/.test(sha) || !(waitSeconds > 0 && waitSeconds <= 600)) {
    console.error("usage: TAG=vX.Y.Z SHA=<full commit> [LIVE_WAIT_SECONDS=1..600] node tools/release/live-check.mjs <base URL>");
    process.exit(2);
  }
  const base = address.endsWith("/") ? address : `${address}/`;
  const { ok, verdict, message } = await liveCheck({ base, tag, sha, waitSeconds });
  // The job hands this on as its output `verdict`. No other job reads it yet.
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `verdict=${verdict}\n`);
  console.log(ok ? message : `::error::${message}`);
  process.exitCode = ok ? 0 : 1;
}
