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

/**
 * git(args) and api(path, jq) return trimmed text and throw when the command fails.
 * Returns { release, sha, tag, message }. `tag` is set only for a rebuild that was asked for.
 */
export function decide({ given, paused, repo, git, api }) {
  // The only job in ci.yml is `blood`, so a successful run is a successful `blood`.
  const passedOnMain = (sha) =>
    api(`repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${sha}&branch=main&event=push&status=success`, ".total_count") !== "0";

  const published = (tag) => {
    try {
      return api(`repos/${repo}/releases/tags/${tag}`, ".draft") === "false";
    } catch (error) {
      if (/HTTP 404/.test(`${error.stderr ?? ""}${error.message}`)) return false;
      throw error;
    }
  };

  const requireRelease = (tag) => {
    if (!published(tag)) {
      throw new Error(`Tag ${tag} has no GitHub Release. See "A tag without a release" in .claude/skills/release/SKILL.md.`);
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
  const newest = git(["tag", "--list", "v*", "--merged", "HEAD", "--sort=-v:refname"]).split("\n")[0];
  if (!newest) return none("there is no v* tag yet; the owner creates the baseline tag first");
  // Publishing can fail after the tag is pushed. Without this, the next run would find nothing to do and pass.
  requireRelease(newest);
  const messages = git(["log", "--format=%B%x00", `${newest}..HEAD`]).split("\0").map((m) => m.trim());
  if (!messages.some(releasable)) return none(`no releasable commit since ${newest}`);
  if (!passedOnMain(sha)) return none(`ci has not succeeded for ${sha}`);
  return { release: true, sha, tag: "", message: `Releasing from ${sha}.` };
}

const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function main() {
  const result = decide({
    given: process.env.GIVEN_TAG ?? "",
    paused: process.env.RELEASES_PAUSED,
    repo: process.env.GITHUB_REPOSITORY,
    git: (args) => run("git", args),
    api: (path, jq) => run("gh", ["api", path, "--jq", jq]),
  });
  console.log(result.message);
  // A run that releases nothing is green, so say why where the owner will see it.
  if (process.env.GITHUB_STEP_SUMMARY && !result.release && !result.tag) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${result.message}\n`);
  }
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `should_release=${result.release}\nsha=${result.sha}\ntag=${result.tag}\n`);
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
