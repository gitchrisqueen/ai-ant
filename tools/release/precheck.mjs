// Decides what the release workflow may release or rebuild. Cheap, and runs before anything is installed.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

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
const LIVE = "https://gitchrisqueen.github.io/ai-ant/simulation/version.json";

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

/** Asked again right before the tag is made, for an issue opened since the pre-check, also when a failed job is run again. */
export function beforeRelease({ repo, api }) {
  const stops = openStops(repo, api);
  if (stops.length) throw new Error(`Not releasing: stopped by open issue ${stops.join(", ")}. Nothing was created.`);
  return 'No open "stop" issue: releasing.';
}

/**
 * git(args) and api(path, jq, ...flags), where a null jq means the whole answer, return trimmed text and throw when the command fails.
 * Returns { release, sha, tag, message }. `tag` is set only for a rebuild that was asked for.
 */
export function decide({ given, paused, pages, repo, git, api, log = () => {} }) {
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

  // What the release of a tag lacks and what repairs it, or null when it is complete. Releases up to v0.2.0 never
  // had the site file, and it is attached only while Pages is on. An answer that cannot be read is an error.
  const halfDone = (tag) => {
    const rebuild = `gh workflow run release.yml --ref main -f tag=${tag}`;
    const publish = `gh release edit ${tag} --draft=false`;
    let release;
    try {
      release = JSON.parse(api(`repos/${repo}/releases/tags/${tag}`, "{draft, assets: [.assets[] | {name, state}]}"));
    } catch (error) {
      if (!notFound(error)) throw error;
      const fix =
        `a draft may exist, which this check cannot see: look with gh release list. For a draft run ${publish} ; ` +
        `only when there is none run gh release create ${tag} --verify-tag --generate-notes && ${rebuild}`;
      return { what: `${tag} has no GitHub Release`, fix };
    }
    const read = (asset) => typeof asset?.name === "string" && typeof asset.state === "string";
    if (typeof release?.draft !== "boolean" || !Array.isArray(release.assets) || !release.assets.every(read)) {
      throw new Error(`Cannot read the release of ${tag}.`);
    }
    if (release.draft) {
      return { what: `${tag} has no GitHub Release, only a draft`, fix: `find it with gh release list, then run ${publish}` };
    }
    const [major, minor, patch] = tag.slice(1).split(".").map(Number);
    const beforeSiteFile = major === 0 && (minor < 2 || (minor === 2 && patch === 0));
    const wanted = ["ai-ant.html", "ai-ant.html.sha256", ...(pages === "true" && !beforeSiteFile ? ["ai-ant-site.tar.gz"] : [])];
    const state = new Map(release.assets.map((asset) => [asset.name, asset.state]));
    const missing = wanted.filter((name) => state.get(name) !== "uploaded");
    if (!missing.length) return null;
    // A file that did not finish uploading keeps its name, and a rebuild never replaces a file.
    const unfinished = missing.filter((name) => state.has(name)).map((name) => `gh release delete-asset ${tag} ${name} --yes`);
    return { what: `the release ${tag} lacks ${missing.join(", ")}`, fix: [...unfinished, rebuild].join(" && ") };
  };

  const report = (tag, { what, fix }) =>
    `Half-done: ${what}. First look at ${LIVE}. Run a repair below only if the live version is lower than ${tag} ` +
    `and nobody rolled the site back on purpose. Otherwise read "A half-done release" in ` +
    `.claude/skills/release/SKILL.md. Repair: ${fix}`;

  if (given) {
    if (!VERSION.test(given)) throw new Error("The given tag is not a version tag.");
    const sha = git(["rev-parse", "--verify", `refs/tags/${given}^{commit}`]);
    git(["merge-base", "--is-ancestor", sha, "HEAD"]);
    requireRelease(given);
    if (!passedOnMain(sha)) throw new Error(`ci has not succeeded on main for ${sha}, the commit of ${given}.`);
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
  let missing = halfDone(newest);
  // While a stop issue is open, only a tag without a release fails, as it always did.
  if (missing && openStops(repo, api).length) {
    requireRelease(newest);
    missing = null;
  }
  const messages = git(["log", "--format=%B%x00", `${newest}..HEAD`]).split("\0").map((m) => m.trim());
  const newer = messages.some(releasable);
  const warning = missing ? report(newest, missing) : "";
  if (warning && !newer) throw new Error(warning);
  if (!newer) return none(`no releasable commit since ${newest}`);
  if (!passedOnMain(sha)) return { ...none(`ci has not succeeded for ${sha}`), warning };
  const stops = openStops(repo, api);
  if (stops.length) return none(`stopped by open issue ${stops.join(", ")}`);
  return { release: true, sha, tag: "", message: `Releasing from ${sha}.`, warning };
}

const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const gh = (path, jq, ...flags) => run("gh", ["api", path, ...(jq ? ["--jq", jq] : []), ...flags]);

function summarize(line) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

function main() {
  if (process.argv.includes("--before-release")) {
    console.log(beforeRelease({ repo: process.env.GITHUB_REPOSITORY, api: gh }));
    return;
  }
  const result = decide({
    given: process.env.GIVEN_TAG ?? "",
    paused: process.env.RELEASES_PAUSED,
    pages: process.env.PAGES_ENABLED,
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
    appendFileSync(process.env.GITHUB_OUTPUT, `should_release=${result.release}\nsha=${result.sha}\ntag=${result.tag}\nreport=${(result.release && result.warning) || ""}\n`);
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
