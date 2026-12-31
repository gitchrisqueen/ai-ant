// Looks at the live site, `main` and the releases from outside GitHub Actions. Usage: node tools/watch/watch.mjs [--act]
// It prints one line for each check and exits 1 if any failed. Without --act it only reads public addresses. With
// --act it also opens or closes its own "stop" issue through `gh`, one write at most. See README.md here.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const REPO = "gitchrisqueen/ai-ant";
const API = `https://api.github.com/repos/${REPO}`;
const SITE = "https://gitchrisqueen.github.io/ai-ant/";
const VERSION = /^v\d+\.\d+\.\d+$/;
const HOUR = 60 * 60_000;
// Longer than all job limits of release.yml added up: a run that is younger may still be at work.
const AT_WORK = 2 * HOUR;
// release.yml is scheduled every hour, and GitHub starts scheduled runs late. This much silence is not lateness.
const SILENT = 6 * HOUR;

/** Returns [{ name, ok, text }]. `get(url)` returns the parsed JSON of a 2xx answer and throws otherwise. */
export async function watch({ get, now = Date.now() }) {
  const results = [];
  const check = async (name, look) => {
    try {
      const found = await look();
      results.push(found.excused ? { name, ok: true, excused: true, text: found.excused } : { name, ok: true, text: found });
    } catch (error) {
      results.push({ name, ok: false, text: error.message });
    }
  };
  const fail = (text) => {
    throw new Error(text);
  };
  const runs = async (workflow, query = "") => {
    const { workflow_runs: list } = await get(`${API}/actions/workflows/${workflow}/runs?branch=main&per_page=30${query}`);
    return Array.isArray(list) ? list : fail(`cannot read the runs of ${workflow}`);
  };
  const age = (run) => now - Date.parse(run.run_started_at ?? run.created_at);

  // A release that is going on looks unfinished, and its site looks old. Asked once, used by both checks.
  const releasing = runs("release.yml").then(
    (list) => list.some((run) => run.status !== "completed" && age(run) < AT_WORK),
    () => false,
  );
  const unlessReleasing = async (look) => {
    try {
      return await look();
    } catch (error) {
      if (await releasing) return { excused: `not judged, a release run is going (${error.message})` };
      throw error;
    }
  };

  await check("live site", () =>
    unlessReleasing(async () => {
      const site = await get(`${SITE}simulation/version.json?t=${now}`);
      const { tag_name: tag } = await get(`${API}/releases/latest`);
      if (!VERSION.test(tag)) fail("the latest release has no version tag");
      const { sha } = await get(`${API}/commits/${tag}`);
      const commit = String(site.commit ?? "");
      if (`v${site.version}` !== tag || !/^[0-9a-f]{7,40}$/.test(commit) || !String(sha).startsWith(commit)) {
        fail(`the site has version ${site.version}, commit ${commit || "(none)"}; the latest release is ${tag}`);
      }
      return `${tag}, commit ${commit}`;
    }),
  );

  for (const workflow of ["ci.yml", "release.yml"]) {
    await check(`last ${workflow} run on main`, async () => {
      // A cancelled or skipped run says nothing either way.
      const last = (await runs(workflow, "&status=completed")).find((run) => run.status === "completed" && !["cancelled", "skipped"].includes(run.conclusion));
      if (!last) fail("no finished run found");
      if (last.conclusion !== "success") fail(`${last.conclusion}: ${last.html_url}`);
      return "success";
    });
  }

  await check("release schedule", async () => {
    const { state } = await get(`${API}/actions/workflows/release.yml`);
    if (state !== "active") fail(`release.yml is ${state}`);
    const [last] = await runs("release.yml", "&event=schedule");
    if (!last) fail("no scheduled run found");
    const hours = Math.floor((now - Date.parse(last.created_at)) / HOUR);
    if (now - Date.parse(last.created_at) > SILENT) fail(`no scheduled run for ${hours} hours`);
    return `active, last scheduled run ${hours} hours ago`;
  });

  await check("no unfinished release", () =>
    unlessReleasing(async () => {
      const tags = await get(`${API}/tags?per_page=100`);
      const order = new Intl.Collator("en", { numeric: true }).compare;
      const tag = tags.map((t) => t.name).filter((name) => VERSION.test(name)).sort(order).pop();
      if (!tag) fail("no version tag found");
      // A draft is not visible without a login, so it reads as a missing release.
      const release = await get(`${API}/releases/tags/${tag}`).catch((error) => fail(`tag ${tag}, no release: ${error.message}`));
      const missing = ["ai-ant.html", "ai-ant.html.sha256"].filter(
        (name) => !release.assets.some((a) => a.name === name && a.state === "uploaded"),
      );
      if (release.draft || missing.length) fail(`${tag} is a draft or lacks ${missing.join(", ") || "nothing"}`);
      return `${tag} has its files`;
    }),
  );

  return results;
}

// Hidden in the body of an issue this program opened. With the author, it says which issues it may close.
const MARK = "<!-- ai-ant-watch run=";
const TITLE = "Stopped: a release failed its live check";

/** Fixed sentences and the address of the run, built from its number. Nothing read from a page or an issue. */
const report = (run) =>
  [
    "The outside watcher opened this: the live check of a release run failed, or the run put an older site back.",
    `Run: https://github.com/${REPO}/actions/runs/${Number(run.id)}`,
    "While this is open, only a pure revert of the newest release or the last good site goes out.",
    "The watcher closes it when the newest CI run on main is green, the newest release run that deployed passed its " +
      "live check, and the live site names the latest release. See .claude/skills/release/SKILL.md.",
    `${MARK}${Number(run.id)} attempt=${Number(run.run_attempt ?? 1)} -->`,
  ].join("\n\n");

/** The newest finished release run whose live check ran to an end. Runs that deployed nothing are passed over. */
async function lastDeploy(get) {
  const { workflow_runs: runs } = await get(`${API}/actions/workflows/release.yml/runs?branch=main&status=completed&per_page=100`);
  for (const run of runs) {
    const { jobs } = await get(`${API}/actions/runs/${Number(run.id)}/jobs?per_page=30`);
    const ended = (name) => jobs.find((job) => job.name === name && ["success", "failure", "timed_out"].includes(job.conclusion));
    const live = ended("live");
    const restored = Boolean(ended("redeploy"));
    if (live || restored) return { run, passed: live?.conclusion === "success" && !restored };
  }
  return null;
}

/**
 * Opens or closes this program's own "stop" issue, at most one write. `gh(args)` runs the gh program and returns
 * its output. `results` are the checks above. Returns what was done, in one sentence.
 */
export async function act({ get, gh, results }) {
  const login = JSON.parse(gh(["api", "user"])).login;
  if (!login) throw new Error("gh names no login");
  const issues = async (state) =>
    (await get(`${API}/issues?labels=stop&state=${state}&per_page=100`)).filter((issue) => !issue.pull_request);
  const open = await issues("open");
  const deploy = await lastDeploy(get);

  if (open.length) {
    const own = open.find((issue) => issue.user?.login === login && String(issue.body).includes(MARK));
    if (!own) return "nothing done: the open stop issue is not one this program opened";
    const live = results.find((result) => result.name === "live site");
    const { workflow_runs: ci } = await get(`${API}/actions/workflows/ci.yml/runs?branch=main&event=push&per_page=1`);
    if (ci[0]?.status !== "completed" || ci[0].conclusion !== "success") return "stop stays: main's newest CI run is not green";
    if (!deploy?.passed) return "stop stays: the newest release run that deployed did not pass its live check";
    if (!live?.ok || live.excused) return "stop stays: the live site does not pass";
    gh(["api", "--method", "PATCH", `repos/${REPO}/issues/${Number(own.number)}`, "-f", "state=closed"]);
    return `closed stop issue #${Number(own.number)}`;
  }

  if (!deploy || deploy.passed) return "nothing to do";
  // One issue for each failed run: once somebody closed it, it is not opened again.
  const mark = `${MARK}${Number(deploy.run.id)} attempt=${Number(deploy.run.run_attempt ?? 1)} -->`;
  if ((await issues("all")).some((issue) => String(issue.body).includes(mark))) {
    return `nothing done: run ${Number(deploy.run.id)} already had its stop issue`;
  }
  gh(["api", "--method", "POST", `repos/${REPO}/issues`, "-f", `title=${TITLE}`, "-f", `body=${report(deploy.run)}`, "-f", "labels[]=stop"]);
  return `opened a stop issue for run ${Number(deploy.run.id)}`;
}

/** One printed line. Text from outside cannot break out of it. */
export const line = ({ name, ok, text }) => `${ok ? "OK  " : "FAIL"} ${name}: ${String(text).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]+/g, " ")}`;

/** GitHub's answers, without a login. A token in GITHUB_TOKEN only raises the request limit; it goes to the API alone. */
export async function get(url, { token = process.env.GITHUB_TOKEN, request = fetch } = {}) {
  const headers = url.startsWith(`${API}/`) ? { accept: "application/vnd.github+json" } : {};
  if (token && url.startsWith(`${API}/`)) headers.authorization = `Bearer ${token}`;
  const response = await request(url, { headers, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).pathname}`);
  return response.json();
}

// 100 runs are more than 1 MiB of JSON, which is where Node stops reading unless it is told otherwise (ENOBUFS).
const runGh = (args) =>
  execFileSync("gh", args, {
    encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30_000, maxBuffer: 64 * 1024 * 1024,
  });

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const acting = process.argv.includes("--act");
  // With --act the API is read through gh too, with the login it holds. The site is always read without one.
  const read = acting
    ? async (url) => (url.startsWith(`${API}/`) ? JSON.parse(runGh(["api", url.slice("https://api.github.com/".length)])) : get(url))
    : get;
  const results = await watch({ get: read });
  if (acting) {
    try {
      results.push({ name: "stop switch", ok: true, text: await act({ get: read, gh: runGh, results }) });
    } catch (error) {
      results.push({ name: "stop switch", ok: false, text: error.message });
    }
  }
  for (const result of results) console.log(line(result));
  process.exitCode = results.every((result) => result.ok) ? 0 : 1;
}
