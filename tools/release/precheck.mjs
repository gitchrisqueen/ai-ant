// Decides what the release workflow may release or rebuild. Cheap, and runs before anything is installed.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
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

const BOT = "github-actions[bot]";
const PAGE = "ai-ant.html";
const SUM = "ai-ant.html.sha256";
const SITE = "ai-ant-site.tar.gz";

/**
 * git(args) and api(path, jq, ...flags), where a null jq means the whole answer, return trimmed text and throw when the command fails.
 * fetchAsset(tag, name) returns the bytes of an attached file. `pages` is the value of PAGES_ENABLED.
 * Returns { release, sha, tag, create, message }. `tag` is set for a rebuild that was asked for, and for a half-done
 * release that this run finishes. `create` says that its GitHub Release is still to be made.
 */
export function decide({ given, paused, pages, repo, git, api, fetchAsset }) {
  // The only job in ci.yml is `blood`, so a successful run is a successful `blood`.
  const passedOnMain = (sha) =>
    api(`repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${sha}&branch=main&event=push&status=success`, ".total_count") !== "0";

  const published = (tag) => {
    try {
      return api(`repos/${repo}/releases/tags/${tag}`, ".draft") === "false";
    } catch (error) {
      if (notFound(error)) return false;
      throw error;
    }
  };

  const noRelease = (tag) =>
    new Error(`Tag ${tag} has no GitHub Release. See "A tag without a release" in .claude/skills/release/SKILL.md.`);

  const requireRelease = (tag) => {
    if (!published(tag)) throw noRelease(tag);
  };

  // semantic-release pushes this note with each tag it makes. A tag made by hand has none.
  const madeByWorkflow = (tag) => {
    const ref = `notes/semantic-release-${tag}`;
    try {
      return api(`repos/${repo}/git/ref/${ref}`, ".ref") === `refs/${ref}`;
    } catch (error) {
      if (notFound(error)) return false;
      throw error;
    }
  };

  const missingRelease = (tag) => {
    try {
      api(`repos/${repo}/releases/tags/${tag}`, ".draft");
      return false;
    } catch (error) {
      if (notFound(error)) return true;
      throw error;
    }
  };

  // Someone who puts an older version back does it with a run named "rebuild vX.Y.Z". After such a run, an hourly
  // run must not push the newer version again.
  const putBack = (tag, since) => {
    const query = `event=workflow_dispatch&created=${encodeURIComponent(`>=${since}`)}&per_page=100`;
    const [total, ...titles] = JSON.parse(
      api(`repos/${repo}/actions/workflows/release.yml/runs?${query}`, "[.total_count, .workflow_runs[].display_title]"),
    );
    if (!Number.isInteger(total)) throw new Error("Cannot read the earlier release runs.");
    // More runs than one page holds: not knowing never deploys.
    return total > titles.length || titles.some((title) => title.startsWith("rebuild ") && title !== `rebuild ${tag}`);
  };

  // Every file that stays attached must still be the one GitHub recorded.
  const checkDigests = (tag, assets) => {
    const hex = {};
    let listed;
    for (const { name, digest } of assets) {
      const bytes = /^sha256:[0-9a-f]{64}$/.test(digest) ? fetchAsset(tag, name) : null;
      hex[name] = bytes && createHash("sha256").update(bytes).digest("hex");
      if (!bytes || digest !== `sha256:${hex[name]}`) {
        throw new Error(`${name} of ${tag} does not match a recorded digest. Nothing was changed.`);
      }
      if (name === SUM) listed = bytes.toString().trim();
    }
    if (listed !== undefined && hex[PAGE] && listed !== `${hex[PAGE]}  ${PAGE}`) {
      throw new Error(`${SUM} of ${tag} is not the checksum of its ${PAGE}. Nothing was changed.`);
    }
  };

  if (given) {
    if (!/^v\d+\.\d+\.\d+$/.test(given)) throw new Error("The given tag is not a version tag.");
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
  const stopped = () => {
    const stops = openStops(repo, api);
    return stops.length ? none(`stopped by open issue ${stops.join(", ")}`) : null;
  };

  // What to do about a half-done newest release. null means that it is complete.
  // `create` means that there is a tag from this workflow and no GitHub Release yet.
  const finish = (tag, reason, create) => {
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) return null;
    const leave = (why) => none(`${reason}; ${tag} is not finished, because ${why}`);
    const tagged = git(["rev-parse", "--verify", `refs/tags/${tag}^{commit}`]);
    let assets = [];
    let since;
    if (create) {
      since = git(["log", "-1", "--format=%cI", tagged]);
    } else {
      const release = JSON.parse(
        api(
          `repos/${repo}/releases/tags/${tag}`,
          "{author: .author.login, published: .published_at, assets: [.assets[] | {name, digest, uploader: .uploader.login}]}",
        ),
      );
      assets = release.assets ?? [];
      const has = (name) => assets.some((asset) => asset.name === name);
      // The site file is attached only after a deploy, so this release was live. It is never deployed again from here:
      // if the site shows something else now, a person put it there.
      if (has(PAGE) && has(SUM) && (has(SITE) || pages !== "true")) return null;
      if (release.author !== BOT || assets.some((asset) => asset.uploader !== BOT)) {
        return leave("this workflow did not make all of it");
      }
      if (has(SITE)) return leave("its site was live and a file is gone, which a person has to look at");
      since = release.published;
    }
    checkDigests(tag, assets);
    if (putBack(tag, since)) return leave("an older version was put back by hand after it");
    const held = stopped();
    if (held) return held;
    if (!passedOnMain(tagged)) return leave(`ci has not succeeded on main for ${tagged}`);
    return { release: false, sha: tagged, tag, create, message: `Finishing ${tag} from ${tagged}.` };
  };

  const newest = git(["tag", "--list", "v*", "--merged", "HEAD", "--sort=-v:refname"]).split("\n")[0];
  if (!newest) return none("there is no v* tag yet; the owner creates the baseline tag first");
  // Publishing can fail after the tag is pushed. Without this, the next run would find nothing to do and pass.
  if (!published(newest)) {
    // A draft answers 404 or "true". Only a tag of this workflow without any release is finished here.
    if (!missingRelease(newest) || !madeByWorkflow(newest)) throw noRelease(newest);
    const result = finish(newest, `${newest} has no GitHub Release`, true);
    // Held by a rollback or by ci: fail as before, so that a person sees it.
    if (!result?.tag && !/stopped by open issue/.test(result?.message)) throw noRelease(newest);
    return result;
  }
  const messages = git(["log", "--format=%B%x00", `${newest}..HEAD`]).split("\0").map((m) => m.trim());
  let reason = `no releasable commit since ${newest}`;
  if (messages.some(releasable)) {
    // A new release comes first: it carries everything, and a half-done one that cannot be finished never blocks it.
    if (passedOnMain(sha)) return stopped() ?? { release: true, sha, tag: "", message: `Releasing from ${sha}.` };
    reason = `ci has not succeeded for ${sha}`;
  }
  return finish(newest, reason, false) ?? none(reason);
}

const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const gh = (path, jq, ...flags) => run("gh", ["api", path, ...(jq ? ["--jq", jq] : []), ...flags]);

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
    fetchAsset: (tag, name) =>
      execFileSync("gh", ["release", "download", tag, "--repo", process.env.GITHUB_REPOSITORY, "--pattern", name, "--output", "-"], {
        maxBuffer: 256 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      }),
  });
  console.log(result.message);
  // A run that releases nothing is green, so say why where the owner will see it.
  if (process.env.GITHUB_STEP_SUMMARY && !result.release) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${result.message}\n`);
  }
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `should_release=${result.release}\nsha=${result.sha}\ntag=${result.tag}\ncreate=${result.create === true}\n`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.log(`::error::${error.message.split("\n")[0]}`);
    process.exit(1);
  }
}
