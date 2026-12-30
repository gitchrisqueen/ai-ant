// Looks at the live site, `main` and the releases from outside GitHub Actions. Usage: node tools/watch/watch.mjs
// It only reads public addresses, prints one line for each check and exits 1 if any failed. See README.md here.
import { pathToFileURL } from "node:url";

const API = "https://api.github.com/repos/gitchrisqueen/ai-ant";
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
      results.push({ name, ok: true, text: await look() });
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
      if (await releasing) return `not judged, a release run is going (${error.message})`;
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = await watch({ get });
  for (const result of results) console.log(line(result));
  process.exitCode = results.every((result) => result.ok) ? 0 : 1;
}
