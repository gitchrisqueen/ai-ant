// Check what a branch would remove or revive on the main commit it already holds.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

import { revertedCommit } from "./revert.mjs";

const SHA = /^[0-9a-f]{40}$/;
const prNumber = (title) => (title.match(/^Merge pull request #([1-9]\d*)\b/) ?? title.match(/ \(#([1-9]\d*)\)$/))?.[1];
const git = (cwd, ...args) => execFileSync("git", args, {
  cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
});
const log = (cwd, format, ...args) => git(cwd, "log", "--no-show-signature", "--no-notes", `--format=${format}`, ...args);
function history(cwd, ...args) {
  return log(cwd, "%H%x00%T%x00%ct%x00%at%x00%s", ...args).trimEnd().split("\n").filter(Boolean).map((row) => {
    const [id, tree, date, author, title] = row.split("\0");
    if (!SHA.test(id) || !SHA.test(tree) || !/^\d+$/.test(date) || !/^\d+$/.test(author)) {
      throw new Error("cannot read a commit from git log");
    }
    return { id, tree, date: Number(date), author: Number(author), title };
  });
}

function recentCommits(cwd, main, head, onMain) {
  const own = history(cwd, "--reverse", "--topo-order", `${main}..${head}`);
  if (!own.length) return new Set();
  const first = own[0];
  const outside = (id) => new Set(log(cwd, "%H", "--first-parent", `${id}..${main}`).trim().split("\n"));
  const unseen = outside(first.id);
  // A reused branch may still hold the commits that went in as a squash. Its matching
  // tree starts a new interval at the squash, before any subsequent work on main.
  const trees = new Set(own.map(({ tree }) => tree));
  const squash = onMain.find(({ id, title, tree }) => unseen.has(id) && prNumber(title) && trees.has(tree));
  if (squash) return outside(squash.id);
  // Rebasing changes the committer date. Include work absent from the first commit's
  // ancestry too, since editing a stale checkout can start after newer work lands.
  const since = Math.min(first.date, first.author);
  return new Set(onMain.filter(({ id, date }) => unseen.has(id) || date > since).map(({ id }) => id));
}

// A path can be a file in one tree and a directory in another. Keep its children out of the diff.
const exactPath = (path) => [`:(literal)${path}`, `:(exclude,literal)${path}/`];

function diffLines(cwd, from, to, path) {
  const patch = git(cwd, "diff", "--text", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-color",
    "--ignore-all-space", "--unified=0", "--inter-hunk-context=0", "--output-indicator-old=-",
    "--output-indicator-new=+", "--output-indicator-context= ", from, to, "--", ...exactPath(path));
  const removed = [];
  const added = [];
  let oldLine;
  for (const line of patch.split("\n")) {
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+/);
    if (hunk) oldLine = Number(hunk[1]);
    else if (oldLine !== undefined && line.startsWith("-")) removed.push({ number: oldLine++, text: line.slice(1) });
    else if (oldLine !== undefined && line.startsWith("+")) added.push(line.slice(1));
    else if (oldLine !== undefined && line.startsWith(" ")) oldLine++;
  }
  return { removed, added };
}

function blamedLines(cwd, main, path, removed) {
  if (!removed.length) return [];
  const ranges = [];
  for (const { number } of removed) {
    const range = ranges.at(-1);
    if (range && range[1] === number - 1) range[1] = number;
    else ranges.push([number, number]);
  }
  const blame = git(cwd, "blame", "--first-parent", "--line-porcelain", "-w", ...ranges.map(([a, b]) => `-L${a},${b}`), main, "--", path);
  const owners = new Map();
  for (const match of blame.matchAll(/^([0-9a-f]{40}) \d+ (\d+)(?: \d+)?$/gm)) owners.set(Number(match[2]), match[1]);
  return removed.map(({ number, text }) => {
    const id = owners.get(number);
    if (!id) throw new Error(`git blame did not account for ${JSON.stringify(path)} line ${number}`);
    return { id, text };
  });
}

const normalized = (line) => line.replace(/\s+/g, "");
const substantive = (line) => normalized(line).length >= 30 && /[\p{L}\p{N}_]/u.test(line);
// A commit that did not come through a pull request is named by its full SHA.
const replacements = (body) => new Set(
  body.split(/\r?\n/).filter((line) => /^Replaces: (?:#[1-9]\d*|[0-9a-f]{40})(?:, (?:#[1-9]\d*|[0-9a-f]{40}))*$/.test(line))
    .flatMap((line) => line.slice("Replaces: ".length).split(", ")),
);

/** Return findings even when the PR description acknowledges them. */
export function findLostChanges(baseRef, headRef, { cwd = process.cwd(), body = "", revertOf } = {}) {
  const commit = (ref) => git(cwd, "rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).trim();
  const main = commit(baseRef);
  const head = commit(headRef);
  if (git(cwd, "rev-parse", "--is-shallow-repository").trim() !== "false") throw new Error("the lost-changes check needs full git history");
  if (git(cwd, "merge-base", main, head).trim() !== main) throw new Error("the branch does not hold the head of main. Update it first.");

  const onMain = history(cwd, "--first-parent", main);
  const recent = recentCommits(cwd, main, head, onMain);
  const byId = new Map(onMain.map((entry) => [entry.id, entry]));
  const named = replacements(body);
  const findings = new Map();
  function record(kind, id, file, line) {
    const { title } = byId.get(id);
    const pr = prNumber(title);
    const key = JSON.stringify([kind, id, file]);
    const name = pr ? `#${pr}` : id;
    if (!findings.has(key)) findings.set(key, { kind, title, pr, name, file, lines: [], acknowledged: named.has(name) });
    findings.get(key).lines.push(line);
  }

  const delta = git(cwd, "diff", "--raw", "--no-abbrev", "--no-renames", "-z", main, head).split("\0");
  for (let i = 0; i + 1 < delta.length; i += 2) {
    const [, , oldBlob, newBlob] = delta[i].split(" ");
    const file = delta[i + 1];
    if (file.includes("\uFFFD")) throw new Error("a changed file name is not UTF-8");
    const { removed, added } = diffLines(cwd, main, head, file);
    for (const { id, text } of blamedLines(cwd, main, file, removed.filter(({ text }) => !/^[\s()[\]{};,]*$/.test(text)))) {
      if (recent.has(id)) record("undone", id, file, text);
    }

    const commits = log(cwd, "%H", "--first-parent", "--full-history", "--diff-merges=first-parent",
      "--raw", "--no-abbrev", "--no-renames", main, "--", ...exactPath(file));
    // Raw records carry the old blob even for a binary or a deletion.
    const touches = [...commits.matchAll(/^([0-9a-f]{40})\n\n:\d+ \d+ ([0-9a-f]{40}) /gm)];
    if (newBlob !== oldBlob && !/^0+$/.test(newBlob) && touches.some(([, , previous]) => previous === newBlob)) {
      record("old-file", touches[0][1], file, "whole file matches an older version on main");
    }

    const candidates = new Map(added.filter(substantive).map((line) => [normalized(line), line]));
    if (!candidates.size) continue;
    if (!/^0+$/.test(oldBlob) && !delta[i].startsWith(":160000 ")) {
      for (const line of git(cwd, "cat-file", "blob", oldBlob).split("\n")) candidates.delete(normalized(line));
    }
    for (const [, id] of touches) {
      if (!candidates.size || !recent.has(id)) continue;
      // A root commit cannot delete any lines.
      if (id === onMain.at(-1).id) continue;
      for (const { text } of diffLines(cwd, `${id}^1`, id, file).removed) {
        const line = candidates.get(normalized(text));
        if (line !== undefined) record("revived", id, file, line);
      }
    }
  }
  const reverted = revertOf === undefined ? revertedCommit(main, head, cwd) : revertOf;
  if (reverted && ![...findings.values()].some(({ pr }) => pr && pr === prNumber(byId.get(reverted).title))) {
    record("revert", reverted, delta[1], "the full change is a pure revert");
  }
  return [...findings.values()];
}

export function lostChangesMessage(findings) {
  return findings.filter(({ acknowledged }) => !acknowledged).map(({ kind, title, file, name, lines }) => {
    const change = {
      undone: "Removes work from", revived: "Brings back work deleted by",
      "old-file": "Restores a file last changed by", revert: "Reverts",
    }[kind];
    return `${change} ${JSON.stringify(title)} in ${JSON.stringify(file)}:\n` +
      lines.slice(0, 5).map((line) => `  ${JSON.stringify(line)}`).join("\n") +
      `\nKeep main's change, or name the intended replacement on its own line: Replaces: ${name}.`;
  }).join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , main, head, ...extra] = process.argv;
    if (!SHA.test(main) || !SHA.test(head) || extra.length) {
      throw new Error("usage: node tools/gate/lost-changes.mjs <main SHA> <head SHA> (PR body in PR_BODY)");
    }
    const findings = findLostChanges(main, head, { body: process.env.PR_BODY ?? "" });
    const why = lostChangesMessage(findings);
    if (why) throw new Error(why);
  } catch (error) {
    console.error(`Lost-changes check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
