// Looks at the live site after a deploy. Usage: TAG=vX.Y.Z SHA=<commit> node tools/release/live-check.mjs <base URL>
// First it waits, at most LIVE_WAIT_SECONDS, until version.json names that version and commit.
// Then it runs the browser check. It only reads: it changes no release, tag or deployed file.
import { pathToFileURL } from "node:url";
import { check } from "../gate/browser-check.mjs";

const ATTEMPTS = 3;
const SKILL = '.claude/skills/release/SKILL.md, "When the live check is red"';

// The baseline's home page was published before pages said they were ready. It is the one version excused from
// that line of the browser check, so that a rollback to it can pass. Every other problem still counts.
const NO_READY_MARK = "0.1.0";
export const NOT_READY = "the home page never said it was ready";

/** What the site says it is, or why that cannot be read. The query gets past a cached copy. */
export async function served(base) {
  try {
    const url = new URL("simulation/version.json", base);
    url.searchParams.set("t", String(Date.now()));
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return { error: `HTTP ${response.status}` };
    const { version, commit } = await response.json();
    return { version: String(version), commit: String(commit ?? "") };
  } catch (err) {
    return { error: err.cause?.message ?? err.message };
  }
}

/** Returns { ok, message }. `message` is one line. */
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
  const version = tag.replace(/^v/, "");
  // The build writes a short commit hash, so the full one must start with it.
  const right = (site) => site.version === version && site.commit !== "" && sha.startsWith(site.commit);
  const name = (site) =>
    site.error ? `no readable version.json (${site.error})` : `version ${site.version}, commit ${site.commit || "(none)"}`.replace(/\s+/g, " ");
  const wanted = `version ${version}, commit ${sha.slice(0, 7)}`;
  const after = `after ${Math.round(waitSeconds / 6) / 10} minutes`;

  const end = now() + waitSeconds * 1000;
  let site = await read(base);
  while (!right(site) && now() < end) {
    log(`waiting for ${wanted}; the site has ${name(site)}`);
    await sleep(Math.min(15_000, end - now()));
    site = await read(base);
  }
  if (!right(site)) {
    return {
      ok: false,
      message:
        `NOT UPDATED: ${after} the live site does not serve ${wanted}. It has ${name(site)}. ` +
        `Do this: open ${base} . If it works, run the failed job again; if it is still not updated, ` +
        `start a release run with tag=${tag}. If it is broken, roll back. See ${SKILL}.`,
    };
  }

  log(`the site has ${wanted}; opening it in the browser`);
  // Other files can lag behind version.json for a short time, so one failure is not the answer.
  const pause = Math.min(60_000, waitSeconds * 100);
  let problems = [];
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await sleep(pause);
    try {
      problems = await browse(base, { version });
      if (version === NO_READY_MARK) problems = problems.filter((problem) => problem !== `${base}: ${NOT_READY}`);
    } catch (err) {
      problems = [`the browser check could not run: ${err.message}`];
    }
    if (problems.length === 0) return { ok: true, message: `live check passed: ${base} serves ${wanted} and works` };
    for (const problem of problems) log(`attempt ${attempt} of ${ATTEMPTS}: ${problem.replace(/\s+/g, " ")}`);
  }
  return {
    ok: false,
    message:
      `BROKEN: the live site serves ${wanted}, but the browser check failed ${ATTEMPTS} times ` +
      `(${problems.length} problem(s) the last time, listed above). ` +
      `Do this: open ${base} . If it is broken, pause releases and roll back to the last good tag. See ${SKILL}.`,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [address] = process.argv.slice(2);
  const { TAG: tag = "", SHA: sha = "", LIVE_WAIT_SECONDS: given = "600" } = process.env;
  const waitSeconds = Number(given);
  if (!address || !/^v\d+\.\d+\.\d+/.test(tag) || !/^[0-9a-f]{40}$/.test(sha) || !(waitSeconds > 0 && waitSeconds <= 900)) {
    console.error("usage: TAG=vX.Y.Z SHA=<full commit> [LIVE_WAIT_SECONDS=1..900] node tools/release/live-check.mjs <base URL>");
    process.exit(2);
  }
  const base = address.endsWith("/") ? address : `${address}/`;
  const { ok, message } = await liveCheck({ base, tag, sha, waitSeconds });
  console.log(ok ? message : `::error::${message}`);
  process.exitCode = ok ? 0 : 1;
}
