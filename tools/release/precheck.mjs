// Decides what the release workflow may release or rebuild. Cheap, and runs before anything is installed.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { isPureRevert } from "../gate/revert.mjs";

export function releasable(message) {
  const [subject, ...body] = message.split("\n");
  return (
    /^(feat|fix|perf|revert)(\([^)]*\))?!?: /i.test(subject) ||
    /^[a-z]+(\([^)]*\))?!: /i.test(subject) ||
    /^Revert "/.test(subject) ||
    body.some((line) => /^BREAKING[ -]CHANGE: /.test(line))
  );
}

const VERSION = /^v\d+\.\d+\.\d+$/;

// A tag name is free text: only these characters are printed as they are.
const escaped = (text) => text.replace(/[^\w.-]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

const notFound = (error) => /HTTP 404/.test(`${error.stderr ?? ""}${error.message}`);

/**
 * The numbers of the open issues labelled "stop", as the merge gate reads them: pull requests do not count.
 * Throws when the label is missing or the answer is unreadable or odd, so that not knowing never releases.
 * The `assets` and `pages` jobs in release.yml ask the same way.
 */
function openStops(repo, api) {
  const unread = () => new Error('Cannot read the "stop" label or its issues.');
  const ask = (...request) => {
    try {
      return api(...request);
    } catch (error) {
      throw notFound(error) ? new Error('The repository has no "stop" label.') : unread();
    }
  };
  // Without the label the list below is empty, and nothing could stop a release.
  if (ask(`repos/${repo}/labels/stop`, ".name") !== "stop") throw new Error('The repository has no "stop" label.');
  const body = ask(`repos/${repo}/issues?labels=stop&state=open&per_page=100`, null, "--paginate", "--slurp");
  let pages;
  try {
    pages = JSON.parse(body);
  } catch {
    throw unread();
  }
  // Checked before anything is left out: only a list of pages of numbered issues can say "no stop".
  const issue = (item) => Number.isInteger(item?.number);
  if (!Array.isArray(pages) || !pages.length || !pages.every((page) => Array.isArray(page) && page.every(issue))) throw unread();
  return pages
    .flat()
    .filter(({ pull_request: pr }) => typeof pr !== "object" || pr === null || Array.isArray(pr))
    .map((item) => `#${item.number}`);
}

/**
 * The highest version whose published release holds the stored site, or "". Only a passed live check attaches
 * that file. The `fallback` job in release.yml picks the same way.
 */
function lastGood(repo, api) {
  // An unreadable list is an error: not knowing the last good release never deploys another one.
  const releases = JSON.parse(api(`repos/${repo}/releases?per_page=100`, null, "--paginate", "--slurp")).flat();
  const stored = (release) =>
    !release.draft &&
    !release.prerelease &&
    VERSION.test(release.tag_name) &&
    release.assets.some((a) => a.name === "ai-ant-site.tar.gz" && a.state === "uploaded");
  const order = new Intl.Collator("en", { numeric: true }).compare;
  return releases.filter(stored).map((release) => release.tag_name).sort(order).pop() ?? "";
}

/** Asked again right before the tag is made, for an issue opened since the pre-check, also when a failed job is run again. */
export function beforeRelease({ repo, api, recovery }) {
  const stops = openStops(repo, api);
  if (stops.length && recovery === "true") return `Stopped by open issue ${stops.join(", ")}: releasing a pure revert.`;
  if (stops.length) throw new Error(`Not releasing: stopped by open issue ${stops.join(", ")}. Nothing was created.`);
  return 'No open "stop" issue: releasing.';
}

/**
 * git(args) and api(path, jq, ...flags), where a null jq means the whole answer, return trimmed text and throw when the command fails.
 * Returns { release, sha, tag, message }. `tag` is set only for a rebuild that was asked for.
 * `recovery` is set when a release goes out despite a "stop" issue, because it only takes a change back.
 */
export function decide({ given, paused, repo, git, api, log = () => {}, reverts = isPureRevert }) {
  // The only job in ci.yml is `blood`, so a successful run is a successful `blood`.
  const passedOnMain = (sha) => {
    const runs = `repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${sha}&branch=main&event=push&status=success`;
    // As JSON, so that a string or a missing value does not read as a number.
    const count = api(runs, ".total_count | tojson");
    if (!/^\d+$/.test(count)) throw new Error("Cannot read the ci runs.");
    return Number(count) > 0;
  };

  const published = (tag) => {
    try {
      return api(`repos/${repo}/releases/tags/${tag}`, ".draft") === "false";
    } catch (error) {
      if (notFound(error)) return false;
      throw error;
    }
  };

  const requireRelease = (tag) => {
    if (!published(tag)) {
      throw new Error(`Tag ${tag} has no GitHub Release. See "A tag without a release" in .claude/skills/release/SKILL.md.`);
    }
  };

  // What is wrong with the release of a tag, or "" when nothing is. The site file is not asked for: a release made
  // while Pages is off never gets it. An answer that cannot be read is an error.
  const halfDone = (tag) => {
    const read = (section) => `Read "${section}" in .claude/skills/release/SKILL.md.`;
    const unpublished = `Half-done: tag ${tag} has no GitHub Release that is published. ${read("A tag without a release")}`;
    let release;
    try {
      release = JSON.parse(api(`repos/${repo}/releases/tags/${tag}`, "{draft, assets: [.assets[] | {name, state}]}"));
    } catch (error) {
      if (notFound(error)) return unpublished;
      throw error;
    }
    const asset = (a) => typeof a?.name === "string" && typeof a.state === "string";
    if (typeof release?.draft !== "boolean" || !Array.isArray(release.assets) || !release.assets.every(asset)) {
      throw new Error(`Cannot read the release of ${tag}.`);
    }
    if (release.draft) return unpublished;
    const missing = ["ai-ant.html", "ai-ant.html.sha256"].filter(
      (name) => !release.assets.some((a) => a.name === name && a.state === "uploaded"),
    );
    if (!missing.length) return "";
    return `Half-done: the release ${tag} lacks ${missing.join(", ")}. ${read("Files missing after the site was deployed")}`;
  };

  if (given) {
    if (!VERSION.test(given)) throw new Error("The given tag is not a version tag.");
    const sha = git(["rev-parse", "--verify", `refs/tags/${given}^{commit}`]);
    git(["merge-base", "--is-ancestor", sha, "HEAD"]);
    requireRelease(given);
    if (!passedOnMain(sha)) throw new Error(`ci has not succeeded on main for ${sha}, the commit of ${given}.`);
    // While stopped, the only old site that may go out is the last good one. It is asked about first, so that
    // putting it back never depends on reading the issues.
    const good = lastGood(repo, api);
    if (good && given !== good) {
      const stops = openStops(repo, api);
      if (stops.length) {
        throw new Error(`Stopped by open issue ${stops.join(", ")}: only the last good release, ${good}, may be deployed.`);
      }
    }
    return { release: false, sha, tag: given, message: `Rebuilding ${given} from ${sha}.` };
  }

  const sha = git(["rev-parse", "HEAD"]);
  // Set during a rollback, so that no release can deploy over it. A run for a given tag still works.
  if (paused === "true") return { release: false, sha, tag: "", message: "Releases are paused: a rollback is open." };
  const none = (reason) => ({ release: false, sha, tag: "", message: `No release: ${reason}.` });
  const tags = git(["tag", "--list", "v*", "--merged", "HEAD", "--sort=-v:refname"]).split("\n").filter(Boolean);
  const odd = tags.filter((tag) => !VERSION.test(tag));
  const ignored = odd.length ? `Ignored, not a version tag: ${odd.map(escaped).join(" ")}` : "";
  if (ignored) log(ignored);
  const newest = tags.find((tag) => VERSION.test(tag));
  if (!newest) return none("there is no v* tag yet; the owner creates the baseline tag first");
  // Publishing can stop halfway. Without this, the next run would find nothing to do and pass. Nothing is finished
  // here: a person does that. A newer releasable commit goes first, so a broken release never blocks its own fix.
  // Only the newest tag is looked at.
  let warning = halfDone(newest);
  // While a stop issue is open, only a tag without a release fails, as it always did.
  if (warning && openStops(repo, api).length) {
    requireRelease(newest);
    warning = "";
  }
  const messages = git(["log", "--format=%B%x00", `${newest}..HEAD`]).split("\0").map((m) => m.trim());
  const newer = messages.some(releasable);
  if (warning && !newer) throw new Error(warning);
  if (!newer) return none(`no releasable commit since ${newest}`);
  if (!passedOnMain(sha)) return { ...none(`ci has not succeeded for ${sha}`), warning };
  const stops = openStops(repo, api);
  if (stops.length) {
    // What goes out must be the newest release with one commit taken back, and nothing else.
    if (!reverts(newest, sha)) return none(`stopped by open issue ${stops.join(", ")}`);
    const message = `Releasing from ${sha}: a pure revert, while stopped by open issue ${stops.join(", ")}.`;
    return { release: true, recovery: true, sha, tag: "", message, warning };
  }
  return { release: true, sha, tag: "", message: `Releasing from ${sha}.`, warning };
}

// The list of releases is about 7 KB for each release, and Node stops at 1 MiB unless told otherwise.
const PIPED = { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 };
const run = (cmd, args) => execFileSync(cmd, args, PIPED).replace(/\n+$/, "");

const gh = (path, jq, ...flags) => run("gh", ["api", path, ...(jq ? ["--jq", jq] : []), ...flags]);

function summarize(line) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

function main() {
  if (process.argv.includes("--before-release")) {
    console.log(beforeRelease({ repo: process.env.GITHUB_REPOSITORY, api: gh, recovery: process.env.RECOVERY }));
    return;
  }
  const result = decide({
    given: process.env.GIVEN_TAG ?? "",
    paused: process.env.RELEASES_PAUSED,
    repo: process.env.GITHUB_REPOSITORY,
    git: (args) => run("git", args),
    api: gh,
    log: (line) => {
      console.log(line);
      summarize(line);
    },
  });
  console.log(result.message);
  if (result.warning) {
    console.log(`::warning::${result.warning}`);
    summarize(result.warning);
  }
  // A run that releases nothing is green, so say why where the owner will see it.
  if (!result.release && !result.tag) summarize(result.message);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `should_release=${result.release}\nsha=${result.sha}\ntag=${result.tag}\nrecovery=${result.recovery ?? false}\n`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.log(`::error::${error.message.split("\n")[0]}`);
    summarize(error.message.split("\n")[0]);
    process.exit(1);
  }
}
