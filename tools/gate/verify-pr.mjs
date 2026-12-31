// The merge gate: main's tools judge the pull request's product code. See HELP below.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { needsRead } from "../../.github/scripts/needs-read.mjs";
import { decide } from "./behaviour-needed.mjs";
import { ciResult, notTheSame } from "./ci-result.mjs";
import { findLostChanges, lostChangesMessage } from "./lost-changes.mjs";
import { revertedCommit } from "./revert.mjs";

// Loaded here, so that a broken league on main stops new pull requests but never the revert that repairs it.
const { sortPullRequest } = await import("../../arena/league/league.mjs").catch((err) => ({
  sortPullRequest: () => {
    throw new Error(`arena/league/league.mjs of main does not load: ${err.message}`);
  },
}));

const HELP = `usage: tools/gate/verify-pr.sh <pull request number> [--recovery [--revert-depth N]] [--step-seconds N]

Run from a clean checkout of main that equals origin/main. Needs git 2.40+, gh (signed in), Node 22+, Docker and
Chrome, and checks them first. CHROME names the browser when it is not "google-chrome". On macOS:
  CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
CHROME_FLAGS adds flags: root on Linux needs CHROME_FLAGS=--no-sandbox.
With an engine change it takes about 10 minutes, longer when it waits for CI or runs the scenarios.
Send the output to a file and read the end of it.
Fetches the pull request head into a temporary worktree and lays its product files over main. Main's
build, unit tests, scenarios, baseline, defaults check and browser check then judge them. A new Arena entry also
plays its matches.
The scenario results are CI's when the pull request changes no file of needs-read, the tree laid out is the
head's tree, the head is proposed to main only, and the newest ci.yml run of that head (event pull_request)
and all its behaviour jobs succeeded with the very module the gate built. It waits up to 25 minutes for that
run. In every other case the gate runs the scenarios itself. A line starting "behaviour:" says which.
Exit 0: passed, and the last lines name the head and the base it checked. Any other exit: do not merge.
New test files of the pull request are not run here; its CI runs them.

It refuses: a pull request from a fork, closed or in draft; a base other than main; a branch without the head of main, or a
main that moves during the run; product files mixed with files that .github/scripts/needs-read.mjs names
(new test files may go with product code, and so may the matching lines of tools/release/published.txt);
a changed, deleted or renamed test file together with product code; tracked files under build/; symbolic
links, submodules and file names that are not UTF-8; a new Arena entry mixed with other files or breaking a
rule of arena/league/; a step that moves HEAD of the temporary tree or
changes anything in it outside build/, files of the pull request included; a site whose module is not
build/ant.wasm; a file name that differs from one on main only in letter case; and any open issue labelled
"stop", or a label that is missing or cannot be read.
--recovery  Only for a pull request that is exactly the revert of one commit on main. It may go in while
            stopped. A proven revert may mix kinds of files, and all of it must be read.
The reverted commit is looked for in the last 50 commits of main (first parents only). An older one is
not recognised; --revert-depth N looks at the last N.
--step-seconds N  The longest one step may take (default 1200; the scenarios get at least 1800).
The gate's steps see only these variables of yours: PATH, HOME, TMPDIR, LANG, LC_*, TERM, CHROME,
CHROME_FLAGS, DOCKER_HOST, DOCKER_CONFIG and DOCKER_CONTEXT. AI_ANT_* variables are removed everywhere.

Files that decide checks, and the AGENTS.md, CLAUDE.md and .claude/ files that steer agents (needs-read), are never
taken from the pull request: an independent reviewer reads them.

Stopped with SIGINT or SIGTERM, it ends the running step and cleans up. After a harder kill, clean up by hand:
  git worktree prune; rm -rf "\${TMPDIR:-/tmp}"/ai-ant-gate-*; docker ps   (then docker stop what is left)

What of the pull request runs OUTSIDE the Docker container, on this machine:
  - its WebAssembly module, which has no imports, inside Node;
  - its product JavaScript, which main's unit tests and site build load into Node with your files and
    network. Tokens in your environment are not passed on; a login stored in a file is still readable;
  - its web pages, inside headless Chrome with Chrome's own sandbox. Those pages can reach the network.
This is not a sandbox against a hostile author. It is for pull requests from this repository's own branches.`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
// Letter case is ignored, as in needs-read.mjs.
const DOCS = /\.md$|^docs\//i;
// A new test travels with the code it tests. It is still on the read list.
const TEST = /(^|\/)test\/|\.test\.(mjs|cjs|js)$|_tests?\.blood$/i;
const PUBLISHED = "tools/release/published.txt";
const GUARDED = /^(\.github|tools|scenarios)\//i;
// What a step may see of the environment. Anything else could be a secret, and steps run the pull request's code.
// The DOCKER_ names are listed one by one, because some others hold a password. Docker needs these three to be found.
const PASSED_ON = /^(PATH|HOME|TMPDIR|LANG|LC_\w+|TERM|CHROME|CHROME_FLAGS|DOCKER_HOST|DOCKER_CONFIG|DOCKER_CONTEXT)$/;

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
  // Without the label the list below is empty, and nothing could stop a merge.
  const labels = gh(["label", "list", "--search", "stop", "--json", "name"], 'the "stop" label');
  if (!Array.isArray(labels) || !labels.some(({ name }) => name === "stop")) refuse('the repository has no "stop" label');
  const issues = gh(["issue", "list", "--label", "stop", "--state", "open", "--json", "number"], 'the "stop" label');
  if (!Array.isArray(issues)) refuse('cannot read the "stop" label');
  return issues.map((issue) => `#${issue.number}`);
}

/** The reasons to refuse that need only the list of changed files. */
export function sortChanges(changes, revert = false, tracked = []) {
  // On a disk that ignores letter case, these two would be one file.
  const onMain = new Map(tracked.map((path) => [path.toLowerCase(), path]));
  for (const { path, mode, status } of changes) {
    const twin = onMain.get(path.toLowerCase()) ?? path;
    if (twin !== path) refuse(`${JSON.stringify(path)} differs from ${JSON.stringify(twin)} on main only in letter case`);
    if (mode === "120000" || mode === "160000") refuse(`symbolic link or submodule: ${JSON.stringify(path)}`);
    if (path.includes("\uFFFD")) refuse(`a file name is not UTF-8: ${JSON.stringify(path)}`);
    if (status !== "D" && /^build\//i.test(path)) refuse(`tracked file under build/: ${JSON.stringify(path)}`);
  }
  const checks = changes.filter(({ path }) => needsRead(path));
  const product = changes.filter(({ path }) => !needsRead(path) && !DOCS.test(path));
  // A revert restores what main already had, so it may mix, and it may take tests back.
  if (!revert && product.length) {
    const test = changes.find(({ path, status }) => TEST.test(path) && status !== "A");
    if (test) {
      refuse(
        `changes an existing test (${JSON.stringify(test.path)}) together with product code. Change the test in its own ` +
          "pull request first, so that it accepts the old and the new behaviour, merge that, then open the product change. " +
          "If no test can accept both, there is no order in which both pass: ask the owner.",
      );
    }
    const guard = checks.find(({ path }) => path !== PUBLISHED && (!TEST.test(path) || GUARDED.test(path)));
    if (guard) {
      refuse(`mixes product code (${JSON.stringify(product[0].path)}) with checks or build files (${JSON.stringify(guard.path)}). Split it.`);
    }
  }
  const overlay = changes.filter(
    ({ path }) => !needsRead(path) || (path === PUBLISHED && product.length) || (revert && TEST.test(path) && !GUARDED.test(path)),
  );
  return { checks: revert ? changes : checks, overlay };
}

/** Refuses unless the pull request can be merged into main, and returns its head and body. Asked before and after the run. */
function lookUp(number) {
  const fields = "headRefOid,isCrossRepository,baseRefName,state,isDraft,body";
  const pr = gh(["pr", "view", number, "--json", fields], `pull request ${number}`);
  if (pr.isCrossRepository !== false) refuse("the pull request comes from a fork");
  if (pr.state !== "OPEN") refuse(`the pull request is ${pr.state}`);
  if (pr.isDraft !== false) refuse("the pull request is a draft");
  if (pr.baseRefName !== "main") refuse(`the pull request is against ${pr.baseRefName}, not main`);
  if (typeof pr.body !== "string") refuse("cannot read the pull request body");
  return pr;
}

/** Refuses now, not minutes into the run, if a program the gate needs is missing. */
function checkTools() {
  const need = (what, command, args, right = () => true) => {
    let out;
    try {
      out = run(command, args, { stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 });
    } catch (err) {
      const why = String(err.stderr || err.message).trim().split("\n")[0];
      return refuse(`needs ${what}: ${command} ${args.join(" ")} failed (${why})`);
    }
    if (!right(out)) refuse(`needs ${what}, found ${out.trim()}`);
  };
  need("git 2.40 or later", "git", ["--version"], (out) => {
    const [, major, minor] = out.match(/(\d+)\.(\d+)/) ?? [];
    return major > 2 || (major === "2" && Number(minor) >= 40);
  });
  if (Number(process.versions.node.split(".")[0]) < 22) refuse(`needs Node 22 or later, found ${process.version}`);
  need("a gh login", "gh", ["auth", "status"]);
  need("a running Docker", "docker", ["info", "--format", "{{.ServerVersion}}"]);
  need("Chrome (set CHROME to its path)", process.env.CHROME || "google-chrome", ["--version"]);
}

/** Everything that can be refused without building. */
function inspect(number, recovery, depth) {
  if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") refuse("run this from a checkout of main");
  if (git("status", "--porcelain")) refuse("the checkout is not clean");
  git("fetch", "--quiet", "origin", "main");
  const main = git("rev-parse", "FETCH_HEAD");
  if (git("rev-parse", "HEAD") !== main) refuse("this checkout is not at the head of origin/main");

  const claimed = lookUp(number);
  git("fetch", "--quiet", "origin", `refs/pull/${number}/head`);
  const head = git("rev-parse", "FETCH_HEAD");
  if (head !== claimed.headRefOid) refuse(`fetched ${head}, but GitHub says the head is ${claimed.headRefOid}. Run again.`);
  console.log(`head ${head}`);

  const stops = openStops();
  const revertOf = revertedCommit(main, head, ROOT, depth);
  const revert = revertOf !== null;
  if (recovery && !revert) {
    refuse(
      "--recovery is only for a pull request that is a pure revert of one commit on main. Only the last " +
        `${depth} commits of main (first parents) were looked at; --revert-depth N looks further.`,
    );
  }
  if (stops.length && !recovery) refuse(`stopped by open issue ${stops.join(", ")}`);
  try {
    git("merge-base", "--is-ancestor", main, head);
  } catch {
    refuse("the branch does not hold the head of main. Update it first.");
  }
  // Main's lane rule, as CI has it: a new Arena entry is never mixed with other files. A pure revert may mix.
  let entry = null; // the new entry, whose matches must run
  if (!revert) {
    try {
      entry = sortPullRequest(main, head, { root: ROOT });
    } catch (err) {
      refuse(err.message);
    }
  }

  if (!recovery) {
    const lost = lostChangesMessage(findLostChanges(main, head, { cwd: ROOT, body: claimed.body, revertOf }));
    if (lost) refuse(lost);
  }

  const raw = run("git", ["diff", "--no-renames", "--raw", "-z", main, head]).split("\0");
  const changes = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const [, mode, , , status] = raw[i].split(" "); // ":oldmode newmode oldsha newsha status"
    changes.push({ mode, status, path: raw[i + 1] });
  }
  const tracked = run("git", ["ls-tree", "-r", "-z", "--name-only", main]).split("\0");
  const { checks, overlay } = sortChanges(changes, revert, tracked);
  if (overlay.some(({ path }) => path === PUBLISHED)) {
    const delta = git("diff", "--unified=0", main, head, "--", PUBLISHED)
      .split("\n")
      .filter((line) => /^[+-](?![+-])/.test(line));
    console.log(`published files change; the site check holds the build to the new list:\n  ${delta.map((l) => JSON.stringify(l)).join("\n  ")}`);
  }
  if (checks.length) console.log(`read before merging, not judged here:\n${checks.map((c) => `  ${JSON.stringify(c.path)}`).join("\n")}`);
  return { main, head, body: claimed.body, revert, entry, files: changes, overlay };
}

/** What the tree holds now: its .git file, HEAD, and every tracked file as the index has it. */
function pin(tree) {
  const read = (...args) => run("git", args, { cwd: tree }).trim();
  return { link: readFileSync(join(tree, ".git"), "utf8"), head: read("rev-parse", "HEAD"), files: read("write-tree") };
}

/** Refuses if HEAD or anything in `tree` differs from what was pinned, apart from build output. */
function untouched(tree, pinned, index) {
  if (readFileSync(join(tree, ".git"), "utf8") !== pinned.link) refuse("a step rewrote the .git file of the temporary tree");
  if (run("git", ["rev-parse", "HEAD"], { cwd: tree }).trim() !== pinned.head) refuse("a step moved HEAD of the temporary tree");
  // A fresh index of our own, so that no flag or cached file time left by a step can hide a change.
  const read = (...args) => run("git", args, { cwd: tree, env: { ...process.env, GIT_INDEX_FILE: index } });
  rmSync(index, { force: true });
  read("read-tree", pinned.files);
  const changed = read("diff", "--name-only", "-z", "--no-renames", pinned.files).split("\0").filter(Boolean);
  const added = read("ls-files", "--others", "-z").split("\0").filter((path) => path && !path.startsWith("build/"));
  const found = changed[0] ?? added[0];
  if (found) refuse(`a step left ${JSON.stringify(found)} different from main with the pull request's files laid over it`);
}

let running; // the child of the current step
let stopped; // the signal that asked the gate to stop

/** Ends a step with everything it started. */
function end(child) {
  const send = (signal) => {
    try {
      process.kill(-child.pid, signal);
    } catch {
      // Already gone.
    }
  };
  send("SIGTERM");
  setTimeout(send, 10_000, "SIGKILL").unref();
}

/** Runs a program in its own process group. Gives its exit status, or why it has none. */
function program(command, args, options, limit) {
  return new Promise((done) => {
    let late = false;
    const child = spawn(command, args, { ...options, stdio: "inherit", detached: true });
    running = child;
    const timer = setTimeout(() => {
      late = true;
      end(child);
    }, limit);
    const finish = (status) => {
      clearTimeout(timer);
      running = undefined;
      done(late ? `none: stopped after ${limit / 1000} s` : status);
    };
    child.on("error", (err) => finish(err.code));
    child.on("exit", (code, signal) => finish(code ?? signal));
  });
}

async function judge({ main, head, revert, entry, files, overlay }, work, limit) {
  const tree = join(work, "tree");
  git("worktree", "add", "--quiet", "--detach", tree, main);
  let pinned = pin(tree);
  const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => PASSED_ON.test(name)));
  // Cold: no step may take a Blood result that an earlier step left behind.
  clean.AI_ANT_BLOOD_STORE = "off";
  const sha = (path) => (existsSync(join(tree, path)) ? createHash("sha256").update(readFileSync(join(tree, path))).digest("hex") : null);
  let built; // the engine that every later step must judge
  const step = async (title, command, args, { env = {}, timeout = limit, exits = [0] } = {}) => {
    if (!stopped) console.log(`\n== ${title}`);
    const status = stopped ? undefined : await program(command, args, { cwd: tree, env: { ...clean, ...env } }, timeout);
    if (stopped) refuse(`stopped by ${stopped} at: ${title}`);
    // Before anything else from the tree runs: the container mounts it writable.
    untouched(tree, pinned, join(work, "check.index"));
    if (!exits.includes(status)) refuse(`failed: ${title} (exit ${status})`);
    if (built && sha("build/ant.wasm") !== built) refuse(`a step replaced build/ant.wasm: ${title}`);
  };
  const { run: behaviour, engine } = decide(files.map((f) => f.path));
  const oldWasm = join(work, "old.wasm");
  if (engine) {
    await step("engine of main", "./dev", ["wasm"]);
    copyFileSync(join(tree, "build", "ant.wasm"), oldWasm);
  }
  // Main's tree, with the pull request's product files and documents laid over it. Deletions go first.
  const lay = (...args) => run("git", ["--literal-pathspecs", ...args], { cwd: tree });
  for (const { status, path } of overlay) if (status === "D") lay("rm", "--quiet", "--force", "--", path);
  for (const { status, path } of overlay) if (status !== "D") lay("checkout", "--quiet", head, "--", path);
  pinned = pin(tree);
  const commit = head.slice(0, 7);
  const env = { AI_ANT_COMMIT: commit, AI_ANT_VERSION: "dev" };
  if (engine) {
    await step("Blood check", "./dev", ["check"]);
    await step("Blood tests", "./dev", ["test"]);
  }
  await step("engine", "./dev", ["wasm"]);
  built = sha("build/ant.wasm");
  if (!built) refuse("the engine build left no build/ant.wasm");
  await step("site build", "node", ["web/build-site.mjs"], { env });
  await step("unit tests of main", "node", [".github/scripts/run-tests.mjs"]);
  if (entry) await step(`matches of the new entry ${entry}`, "node", ["arena/league/league.mjs", "play", entry, "--jobs", "2"]);
  if (engine) {
    const args = [oldWasm, "build/ant.wasm", "--old-root", ROOT, "--new-root", tree, ...(revert ? ["--revert"] : [])];
    await step("defaults unchanged", "node", ["tools/gate/defaults-check.mjs", ...args]);
  }
  if (behaviour) {
    rmSync(join(tree, "build", "scenarios.json"), { force: true });
    const trees = { gate: pinned.files, head: git("rev-parse", `${head}^{tree}`) };
    const why = notTheSame(files, trees);
    const ci = why ? { why } : await ciResult({ sha: head, wasm: built, into: join(work, "ci") }, () => stopped);
    if (ci.reports) {
      console.log(`\nbehaviour: taking the results of CI run ${ci.run}; the scenarios do not run here`);
      const joined = ["scenarios/parts.mjs", "join", "build/scenarios.json", ...ci.reports];
      await step("behaviour results of CI", "node", joined);
    } else {
      console.log(`\nbehaviour: running the scenarios here, because ${ci.why}`);
      // run.mjs exits 0 when all pass and 1 when a scenario failed, as the known failure does.
      // Then the baseline decides.
      const options = { exits: [0, 1], timeout: Math.max(limit, 30 * 60_000) };
      const scenarios = ["scenarios/run.mjs", "--no-bench", "--jobs", "3"];
      await step("behaviour scenarios, 10 seeds (minutes)", "node", scenarios, options);
    }
    await step("behaviour baseline", "node", ["scenarios/check-baseline.mjs"]);
  }
  await step("publishable site", "node", ["tools/release/prepare-site.mjs", "."]);
  await step("publishable site check", "node", ["tools/release/check-site.mjs", "build/site", "build/ai-ant.html"]);
  if (sha("build/site/simulation/ant.wasm") !== built) refuse("the site's engine is not the module in build/ant.wasm");
  await step("browser", "node", ["tools/gate/browser-check.mjs", "--serve", "build/site", "--expect-commit", commit]);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return console.log(HELP);
  const recovery = args.includes("--recovery");
  const rest = args.filter((a) => a !== "--recovery");
  const at = rest.indexOf("--revert-depth");
  const depth = at < 0 ? "50" : (rest.splice(at, 2)[1] ?? "");
  const from = rest.indexOf("--step-seconds");
  const seconds = from < 0 ? "1200" : (rest.splice(from, 2)[1] ?? "");
  if (rest.length !== 1 || ![rest[0], depth, seconds].every((n) => /^[1-9]\d*$/.test(n))) {
    console.error(HELP);
    process.exitCode = 2;
    return;
  }
  // Every program the gate starts inherits this environment. An override could swap what is built.
  for (const name of Object.keys(process.env)) if (name.startsWith("AI_ANT_")) delete process.env[name];
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      stopped = signal;
      if (running) end(running);
    });
  }
  let work;
  try {
    checkTools();
    const found = inspect(rest[0], recovery, Number(depth));
    work = mkdtempSync(join(tmpdir(), "ai-ant-gate-"));
    await judge(found, work, Number(seconds) * 1000);
    // All of these can change during the minutes the checks take.
    const stops = openStops();
    if (stops.length && !recovery) refuse(`stopped by open issue ${stops.join(", ")}`);
    git("fetch", "--quiet", "origin", "main");
    if (git("rev-parse", "FETCH_HEAD") !== found.main) refuse("main moved during the run. Update the branch and run again.");
    const now = lookUp(rest[0]);
    if (now.headRefOid !== found.head) refuse(`the head moved to ${now.headRefOid} during the run`);
    if (!recovery && now.body !== found.body) refuse("the pull request body changed during the run. Run again.");
    console.log(`\nPASSED head ${found.head} base ${found.main}\nMerge only this head: gh pr merge ${rest[0]} --squash --match-head-commit ${found.head}`);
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
      // A folder left behind must not hide the result above.
      try {
        rmSync(work, { recursive: true, force: true });
      } catch (err) {
        console.error(`\nCould not remove ${work} (${err.code}). Remove it, then run: git worktree prune`);
      }
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
