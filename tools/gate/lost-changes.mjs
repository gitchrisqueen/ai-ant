// Compare the tree Git would merge with the work already on main.
import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

import { needsRead } from "../../.github/scripts/needs-read.mjs";
import { decide } from "./behaviour-needed.mjs";
import { isPureRevert } from "./revert.mjs";

const SHA = /^[0-9a-f]{40}$/;
const squashNumber = (title) => title.match(/ \(#([1-9]\d*)\)$/)?.[1];
const options = (cwd) => ({ cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
const git = (cwd, ...args) => execFileSync("git", args, options(cwd));
const commit = (cwd, ref) => git(cwd, "rev-parse", "--verify", "--end-of-options", ref + "^{commit}").trim();
function pathsBetween(cwd, from, to) {
  const paths = git(cwd, "diff", "--no-renames", "--name-only", "-z", from, to);
  if (paths.includes("\uFFFD")) throw new Error("a changed file name is not UTF-8");
  return paths.split("\0").filter(Boolean);
}

function mergeTree(cwd, main, head) {
  const args = ["merge-tree", "--write-tree", main, head];
  const merge = spawnSync("git", args, options(cwd));
  if (merge.status === 1 && SHA.test(merge.stdout.split("\n")[0])) return null;
  const tree = merge.stdout?.trim();
  if (merge.status !== 0 || !SHA.test(tree)) {
    throw new Error(`git merge-tree failed (${merge.status ?? merge.error?.code}): ${merge.stderr?.trim() ?? ""}`);
  }
  return tree;
}

function overlap(mainFiles, branchFiles) {
  const main = new Set(mainFiles);
  return {
    shared: branchFiles.filter((path) => main.has(path)),
    behaviour: decide(mainFiles).run && decide(branchFiles).run,
    checks: mainFiles.filter((path) => !/\.md$/i.test(path) && needsRead(path)),
  };
}

/** gateBase is the main commit used for the full gate, if it has already run. */
export function inspectMerge(mainRef, headRef, { cwd = process.cwd(), gateBase } = {}) {
  if (git(cwd, "rev-parse", "--is-shallow-repository").trim() !== "false") {
    throw new Error("the lost-changes check needs full git history");
  }
  const main = commit(cwd, mainRef);
  const head = commit(cwd, headRef);
  const base = git(cwd, "merge-base", main, head).trim();
  const tree = mergeTree(cwd, main, head);
  const sides = overlap(pathsBetween(cwd, base, main), pathsBetween(cwd, base, head));
  const reasons = [];
  if (sides.shared.length) reasons.push(`shared files: ${sides.shared.map((path) => JSON.stringify(path)).join(", ")}`);
  if (sides.behaviour) reasons.push("both sides changed the engine, scenarios or Arena area");
  if (sides.checks.length) reasons.push(`main changed checks or build files: ${sides.checks.map((path) => JSON.stringify(path)).join(", ")}`);
  if (!tree) reasons.push("Git reports a merge conflict");

  if (gateBase && gateBase !== main) {
    const judged = commit(cwd, gateBase);
    if (git(cwd, "merge-base", judged, main).trim() !== judged) throw new Error("the gate base is no longer on main. Run the gate again.");
    const testedTree = mergeTree(cwd, judged, head);
    if (!testedTree) throw new Error("the PR conflicts with the gate base. Run the gate again.");
    const sinceGate = overlap(pathsBetween(cwd, judged, main), pathsBetween(cwd, judged, testedTree));
    const extraShared = sinceGate.shared.filter((path) => !sides.shared.includes(path));
    const extraChecks = sinceGate.checks.filter((path) => !sides.checks.includes(path));
    if (extraShared.length) reasons.push(`files changed since the gate: ${extraShared.map((path) => JSON.stringify(path)).join(", ")}`);
    if (sinceGate.behaviour && !sides.behaviour) reasons.push("main changed the engine, scenarios or Arena area since the gate");
    if (extraChecks.length) reasons.push(`checks or build files changed since the gate: ${extraChecks.map((path) => JSON.stringify(path)).join(", ")}`);
  }
  return { main, head, base, tree, reasons };
}

function history(cwd, ...args) {
  return git(cwd, "log", "--no-show-signature", "--no-notes", "--format=%H%x00%T%x00%ct%x00%s", ...args).trimEnd().split("\n").filter(Boolean).map((row) => {
    const [id, tree, date, title] = row.split("\0");
    if (!SHA.test(id) || !SHA.test(tree) || !/^\d+$/.test(date)) throw new Error("cannot read a commit from git log");
    return { id, tree, date: Number(date), title };
  });
}

function firstOwnCommit(cwd, { main, head, base }, onMain) {
  const own = history(cwd, "--reverse", "--topo-order", "--no-merges", `${main}..${head}`);
  if (!own.length) return history(cwd, "-1", base)[0];
  // Use the committer date of the first branch commit in ancestry order: the author date
  // can predate the branch. A prefix that reproduced an earlier squash belongs to that PR.
  const sinceFork = new Set(history(cwd, "--first-parent", `${own[0].id}^..${main}`).map(({ id }) => id));
  const landed = onMain.filter(({ id, title }) => sinceFork.has(id) && squashNumber(title));
  const squash = own.findLastIndex((candidate) => landed.some(({ id, tree, date }) =>
    candidate.tree === tree ||
    (candidate.date <= date && mergeTree(cwd, `${id}^1`, candidate.id) === tree)));
  return own[squash + 1] ?? history(cwd, "-1", base)[0];
}

// A path can be a file in one tree and a directory in another. Keep its children out of the diff.
const exactPath = (path) => [`:(literal)${path}`, `:(exclude,literal)${path}/`];

function diffLines(cwd, from, to, path) {
  const patch = git(cwd, "diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-color",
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
  const blame = git(cwd, "blame", "--line-porcelain", "-w", ...ranges.map(([a, b]) => `-L${a},${b}`), main, "--", path);
  const owners = new Map();
  for (const match of blame.matchAll(/^([0-9a-f]{40}) \d+ (\d+)(?: \d+)?$/gm)) owners.set(Number(match[2]), match[1]);
  return removed.map(({ number, text }) => {
    const id = owners.get(number);
    if (!id) throw new Error(`git blame did not account for ${JSON.stringify(path)} line ${number}`);
    return { id, text };
  });
}

const normalized = (line) => line.replace(/\s+/g, "");
const substantive = (line, minimum) => normalized(line).length >= minimum && /[\p{L}\p{N}_]/u.test(line);
const replacements = (body) => new Set(
  body.split(/\r?\n/).filter((line) => /^Replaces: #[1-9]\d*(?:, #[1-9]\d*)*$/.test(line))
    .flatMap((line) => [...line.matchAll(/#(\d+)/g)].map((match) => match[1])),
);

/** Return findings even when acknowledged, so callers can explain or audit the decision. */
export function findLostChanges(merge, { cwd = process.cwd(), body = "", revertDepth = 50, revivalMinimum = 30 } = {}) {
  const { main, tree } = merge;
  if (!tree) throw new Error("cannot check for lost changes until Git can merge without conflicts");
  const revert = isPureRevert(main, tree, cwd, revertDepth);
  const findings = [];
  if (revert) return { revert, findings };
  const onMain = history(cwd, "--first-parent", main);
  const first = firstOwnCommit(cwd, merge, onMain);
  // Git records whole seconds. Treat a tie outside the first commit's history as concurrent.
  const tied = onMain.some(({ date }) => date === first.date)
    ? new Set(history(cwd, "--first-parent", `${first.id}..${main}`).map(({ id }) => id))
    : new Set();
  const recent = new Map(onMain.filter(({ id, date }) => date > first.date || (date === first.date && tied.has(id)))
    .map((entry) => [entry.id, entry]));
  if (!recent.size) return { revert, findings };
  const named = replacements(body);
  const groups = new Map();
  function record(kind, id, file, line) {
    const { title } = recent.get(id);
    const pr = squashNumber(title);
    const key = JSON.stringify([kind, id, file]);
    if (!groups.has(key)) {
      const finding = { kind, id, title, pr, file, lines: [], acknowledged: named.has(pr) };
      groups.set(key, finding);
      findings.push(finding);
    }
    groups.get(key).lines.push(line);
  }

  for (const file of pathsBetween(cwd, main, tree)) {
    const { removed, added } = diffLines(cwd, main, tree, file);
    for (const { id, text } of blamedLines(cwd, main, file, removed.filter(({ text }) => !/^[\s()[\]{};,]*$/.test(text)))) {
      if (recent.has(id)) record("undone", id, file, text);
    }

    const candidates = new Map(added.filter((line) => substantive(line, revivalMinimum)).map((line) => [normalized(line), line]));
    if (!candidates.size) continue;
    // A file can be new in the merge; get its main-side text only when a blob exists there.
    const entries = git(cwd, "--literal-pathspecs", "ls-tree", "-z", main, "--", file);
    const blob = entries.match(/^[0-9]+ blob ([0-9a-f]{40})\t/)?.[1];
    if (blob) for (const line of git(cwd, "cat-file", "blob", blob).split("\n")) candidates.delete(normalized(line));
    if (!candidates.size) continue;
    for (const id of git(cwd, "log", "--no-show-signature", "--no-notes", "--first-parent", "--full-history", "--format=%H", main, "--", ...exactPath(file)).trim().split("\n")) {
      if (!recent.has(id)) continue;
      const { removed: deleted } = diffLines(cwd, `${id}^1`, id, file);
      for (const { text } of deleted) {
        const line = candidates.get(normalized(text));
        if (line !== undefined) record("revived", id, file, line);
      }
    }
  }
  return { revert, findings };
}

export function lostChangesMessage(findings) {
  return findings.filter(({ acknowledged }) => !acknowledged).map(({ kind, title, file, pr, lines }) => {
    const change = kind === "undone" ? "Removes work from" : "Brings back work deleted by";
    const action = pr ? `name the intended replacement on its own line: Replaces: #${pr}` : "contact the maintainer about the commit with no PR number";
    return `${change} ${JSON.stringify(title)} in ${JSON.stringify(file)}:\n` +
      lines.slice(0, 5).map((line) => `  ${JSON.stringify(line)}`).join("\n") +
      `\nKeep main's change, or ${action}.`;
  }).join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , main, head, ...extra] = process.argv;
    if (!SHA.test(main) || !SHA.test(head) || extra.length) {
      throw new Error("usage: node tools/gate/lost-changes.mjs <main SHA> <head SHA> (PR body in PR_BODY)");
    }
    const merge = inspectMerge(main, head);
    const { findings } = findLostChanges(merge, { body: process.env.PR_BODY ?? "" });
    const why = lostChangesMessage(findings);
    if (why) throw new Error(why);
  } catch (error) {
    console.error(`Lost-changes check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
