// Is `head` exactly `main` with one commit of its history taken back?
import { execFileSync, spawnSync } from "node:child_process";

export function revertedCommit(main, head, cwd = process.cwd(), depth = 50) {
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const wanted = git("rev-parse", `${head}^{tree}`);
  if (wanted === git("rev-parse", `${main}^{tree}`)) return null;
  // A first commit has nothing to go back to.
  return git("rev-list", "--first-parent", "--min-parents=1", `--max-count=${depth}`, main)
    .split("\n")
    .filter(Boolean)
    .find((commit) => {
      // Merging main with the commit's parent, with the commit as the base, is the revert of that commit.
      const merge = spawnSync("git", ["merge-tree", "--write-tree", `--merge-base=${commit}`, main, `${commit}^1`], { cwd, encoding: "utf8" });
      // 1 is a conflict: not this commit. Anything else is git itself failing.
      if (merge.status !== 0 && merge.status !== 1) {
        throw new Error(`git merge-tree --write-tree failed (${merge.status ?? merge.error?.code}). It needs git 2.40 or later: ${merge.stderr ?? ""}`);
      }
      return merge.status === 0 && merge.stdout.split("\n")[0] === wanted;
    }) ?? null;
}

export const isPureRevert = (...args) => revertedCommit(...args) !== null;
