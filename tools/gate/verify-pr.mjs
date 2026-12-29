// The merge gate: main's tools judge the pull request's product code. See HELP below.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { needsRead } from "../../.github/scripts/needs-read.mjs";
import { decide } from "./behaviour-needed.mjs";
import { isPureRevert } from "./revert.mjs";

const HELP = `usage: tools/gate/verify-pr.sh <pull request number> [--recovery]

Run from a clean checkout of main that equals origin/main. Needs git 2.40+, gh, Node 22, Docker and Chrome.
Fetches the pull request head into a temporary worktree and lays its product files over main. Main's
build, scenarios, baseline, defaults check and browser check then judge them. Prints the head it checked.
Exit 0: passed. Any other exit: do not merge. It does not run the unit tests; the pull request's CI does.

It refuses: a pull request from a fork; a base other than main; a branch without the head of main; a pull
request that mixes product files with files that .github/scripts/needs-read.mjs names (test files may go
with product code); symbolic links and submodules; and any open issue labelled "stop", or a label that
cannot be read.
--recovery  While stopped, allow a pull request that is exactly the revert of one commit on main.

Files that decide checks (needs-read) are never taken from the pull request: an independent reviewer reads them.

What of the pull request runs OUTSIDE the Docker container, on this machine:
  - its WebAssembly module, which has no imports, inside Node;
  - its web pages, inside headless Chrome with Chrome's own sandbox. Those pages can reach the network.
The engine is compiled inside the container. No script of the pull request is run by Node or the shell here.`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DOCS = /\.md$|^(docs|\.claude)\//;
// A test travels with the code it tests. It is still on the read list.
const TEST = /(^|\/)test\/|\.test\.(mjs|cjs|js)$/;
const GUARDED = /^(\.github|tools|scenarios)\//;

class Refused extends Error {}
const refuse = (why) => {
  throw new Refused(why);
};
const run = (command, args, options = {}) => execFileSync(command, args, { cwd: ROOT, encoding: "utf8", ...options });
const git = (...args) => run("git", args, { stdio: ["ignore", "pipe", "pipe"] }).trim();

function gh(args, what) {
  try {
    return JSON.parse(run("gh", args, { stdio: ["ignore", "pipe", "pipe"] }));
  } catch (err) {
    return refuse(`cannot read ${what}: ${String(err.stderr || err.message).trim()}`);
  }
}

function openStops() {
  const issues = gh(["issue", "list", "--label", "stop", "--state", "open", "--json", "number"], 'the "stop" label');
  if (!Array.isArray(issues)) refuse('cannot read the "stop" label');
  return issues.map((issue) => `#${issue.number}`);
}

/** The reasons to refuse that need only the list of changed files. */
export function sortChanges(changes) {
  for (const { path, mode } of changes) {
    if (mode === "120000" || mode === "160000") refuse(`symbolic link or submodule: ${JSON.stringify(path)}`);
  }
  const checks = changes.filter(({ path }) => needsRead(path));
  const guards = checks.filter(({ path }) => !TEST.test(path) || GUARDED.test(path));
  const product = changes.filter(({ path }) => !needsRead(path) && !DOCS.test(path));
  if (guards.length && product.length) {
    refuse(`mixes product code (${JSON.stringify(product[0].path)}) with checks or build files (${JSON.stringify(guards[0].path)}). Split it.`);
  }
  return { checks, overlay: changes.filter(({ path }) => !needsRead(path)) };
}

/** Everything that can be refused without building. */
function inspect(number, recovery) {
  if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") refuse("run this from a checkout of main");
  if (git("status", "--porcelain")) refuse("the checkout is not clean");
  git("fetch", "--quiet", "origin", "main");
  const main = git("rev-parse", "FETCH_HEAD");
  if (git("rev-parse", "HEAD") !== main) refuse("this checkout is not at the head of origin/main");

  const pr = gh(["pr", "view", number, "--json", "headRefOid,isCrossRepository,baseRefName,state"], `pull request ${number}`);
  if (pr.isCrossRepository !== false) refuse("the pull request comes from a fork");
  if (pr.state !== "OPEN") refuse(`the pull request is ${pr.state}`);
  if (pr.baseRefName !== "main") refuse(`the pull request is against ${pr.baseRefName}, not main`);
  git("fetch", "--quiet", "origin", `refs/pull/${number}/head`);
  const head = git("rev-parse", "FETCH_HEAD");
  if (head !== pr.headRefOid) refuse(`fetched ${head}, but GitHub says the head is ${pr.headRefOid}. Run again.`);
  console.log(`head ${head}`);

  const stops = openStops();
  const revert = isPureRevert(main, head, ROOT);
  if (stops.length && !(recovery && revert)) {
    refuse(`stopped by open issue ${stops.join(", ")}${recovery ? ", and this is not a pure revert" : ""}`);
  }
  try {
    git("merge-base", "--is-ancestor", main, head);
  } catch {
    refuse("the branch does not hold the head of main. Update it first.");
  }

  const raw = run("git", ["diff", "--no-renames", "--raw", "-z", main, head]).split("\0");
  const changes = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const [, mode, , , status] = raw[i].split(" "); // ":oldmode newmode oldsha newsha status"
    changes.push({ mode, status, path: raw[i + 1] });
  }
  const { checks, overlay } = sortChanges(changes);
  if (checks.length) console.log(`read before merging, not judged here:\n${checks.map((c) => `  ${JSON.stringify(c.path)}`).join("\n")}`);
  return { main, head, revert, files: changes, overlay };
}

function judge({ main, head, revert, files, overlay }, work) {
  const tree = join(work, "tree");
  git("worktree", "add", "--quiet", "--detach", tree, main);
  const step = (title, command, args, env = {}) => {
    console.log(`\n== ${title}`);
    try {
      run(command, args, { cwd: tree, stdio: "inherit", env: { ...process.env, ...env } });
    } catch {
      refuse(`failed: ${title}`);
    }
  };
  const { run: behaviour, engine } = decide(files.map((f) => f.path));
  const oldWasm = join(work, "old.wasm");
  if (engine) {
    step("engine of main", "./dev", ["wasm"]);
    copyFileSync(join(tree, "build", "ant.wasm"), oldWasm);
  }
  // Main's tree, with the pull request's product files and documents laid over it. Deletions go first.
  for (const { status, path } of overlay) if (status === "D") rmSync(join(tree, path), { force: true });
  for (const { status, path } of overlay) {
    if (status !== "D") run("git", ["--literal-pathspecs", "checkout", "--quiet", head, "--", path], { cwd: tree });
  }
  const commit = head.slice(0, 7);
  if (engine) {
    step("Blood check", "./dev", ["check"]);
    step("Blood tests", "./dev", ["test"]);
  }
  step("site build", "./dev", ["site"], { AI_ANT_COMMIT: commit, AI_ANT_VERSION: "dev", AI_ANT_AI_MODELS: "0" });
  if (engine) {
    const args = [oldWasm, "build/ant.wasm", "--old-root", ROOT, "--new-root", tree, ...(revert ? ["--revert"] : [])];
    step("defaults unchanged", "node", ["tools/gate/defaults-check.mjs", ...args]);
  }
  if (behaviour) {
    console.log("\n== behaviour scenarios, 10 seeds (minutes)");
    try {
      run("node", ["scenarios/run.mjs", "--no-bench", "--jobs", "3"], { cwd: tree, stdio: "inherit", timeout: 30 * 60_000 });
    } catch {
      // A known failure makes run.mjs exit 1. The baseline decides, and a run that stopped left no results.
    }
    step("behaviour baseline", "node", ["scenarios/check-baseline.mjs"]);
  }
  step("publishable site", "node", ["tools/release/prepare-site.mjs", "."]);
  step("publishable site check", "node", ["tools/release/check-site.mjs", "build/site", "build/ai-ant.html"]);
  step("browser", "node", ["tools/gate/browser-check.mjs", "--serve", "build/site", "--expect-commit", commit]);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return console.log(HELP);
  const recovery = args.includes("--recovery");
  const rest = args.filter((a) => a !== "--recovery");
  if (rest.length !== 1 || !/^[1-9]\d*$/.test(rest[0])) {
    console.error(HELP);
    process.exitCode = 2;
    return;
  }
  let work;
  try {
    const found = inspect(rest[0], recovery);
    work = mkdtempSync(join(tmpdir(), "ai-ant-gate-"));
    judge(found, work);
    // Both can change during the minutes the checks take.
    const stops = openStops();
    if (stops.length && !(recovery && found.revert)) refuse(`stopped by open issue ${stops.join(", ")}`);
    const now = gh(["pr", "view", rest[0], "--json", "headRefOid"], `pull request ${rest[0]}`).headRefOid;
    if (now !== found.head) refuse(`the head moved to ${now} during the run`);
    console.log(`\nPASSED head ${found.head}\nMerge only this head: gh pr merge ${rest[0]} --squash --match-head-commit ${found.head}`);
  } catch (err) {
    console.error(`\nREFUSED: ${err instanceof Refused ? err.message : err.stack}`);
    process.exitCode = 1;
  } finally {
    if (work) {
      try {
        git("worktree", "remove", "--force", join(work, "tree"));
      } catch {
        // Never added.
      }
      rmSync(work, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
