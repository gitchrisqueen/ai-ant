// Is `head` exactly `main` with one commit of its history taken back?
import { execFileSync, spawnSync } from "node:child_process";

export function isPureRevert(main, head, cwd = process.cwd(), depth = 50) {
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const wanted = git("rev-parse", `${head}^{tree}`);
  if (wanted === git("rev-parse", `${main}^{tree}`)) return false;
  return git("rev-list", "--first-parent", `--max-count=${depth}`, main)
    .split("\n")
    .some((commit) => {
      // Merging main with the commit's parent, with the commit as the base, is the revert of that commit.
      const merge = spawnSync("git", ["merge-tree", "--write-tree", `--merge-base=${commit}`, main, `${commit}^1`], { cwd, encoding: "utf8" });
      return merge.status === 0 && merge.stdout.split("\n")[0] === wanted;
    });
}
