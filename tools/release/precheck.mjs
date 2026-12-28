// Is there anything to release? Cheap, and runs before anything is installed.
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

const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8" }).trim();

function main() {
  const sha = run("git", ["rev-parse", "HEAD"]);
  const tag = run("git", ["tag", "--list", "v*", "--merged", "HEAD", "--sort=-v:refname"]).split("\n")[0];
  let reason = "";
  if (!tag) {
    reason = "there is no v* tag yet; the owner creates the baseline tag first";
  } else {
    const messages = run("git", ["log", "--format=%B%x00", `${tag}..HEAD`]).split("\0").map((m) => m.trim());
    if (!messages.some(releasable)) {
      reason = `no releasable commit since ${tag}`;
    } else {
      const query = `repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs?head_sha=${sha}&event=push&status=success`;
      if (run("gh", ["api", query, "--jq", ".total_count"]) === "0") {
        reason = `ci has not succeeded for ${sha}`;
      }
    }
  }
  console.log(reason ? `No release: ${reason}.` : `Releasing from ${sha}.`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `should_release=${!reason}\nsha=${sha}\n`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
