// Says what a change can alter, so that CI runs what it has to. Prints run=, engine= and tools=, each true or false.
// run: the behaviour scenarios. engine: the engine and its Blood checks. tools: the tests under tools/ and .github/.
// Usage: node tools/gate/behaviour-needed.mjs <base> <head> [--blood]. --blood words the note for the job `blood`.
// A push, or a change that cannot be listed, makes everything run.
import { execFileSync } from "node:child_process";
import { appendFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

// What the engine is built from, and what decides how it is built and checked.
const ENGINE = /^(core\/|dev$|\.github\/actions\/toolchain\/|\.github\/workflows\/ci\.yml$|\.github\/scripts\/check-blood-lint\.mjs$|\.github\/scripts\/engine-key\.sh$)|(^|\/)[^/]*Dockerfile[^/]*$/;
// Of the Arena, only what scenarios/ imports, directly or through another file. ci-result.test.mjs holds it to that.
const BEHAVIOUR = /^(scenarios\/|arena\/(index\.js|loader\.mjs|scoring\/rules\.mjs|package\.json)$)/;
// Text for readers. No build and no scenario reads it. The one test that does, in arena/test/, runs on every change.
const TEXT = /^(core|scenarios|arena)\/.*\.md$/;
// What the tests under tools/ and .github/ read, besides the engine. Add to it when a test reads something new.
const TOOLS = /^(tools\/|\.github\/|\.claude\/skills\/release\/|scenarios\/|arena\/|web\/build-site\.mjs$|LICENSE$|THIRD-PARTY-NOTICES\.md$)/;

/** `files` is null when the change cannot be listed or on a push: then everything runs. */
export function decide(files) {
  if (files === null) return { run: true, engine: true, tools: true, why: "a push to main, or the change cannot be listed" };
  const code = files.filter((f) => !TEXT.test(f));
  const engine = code.some((f) => ENGINE.test(f));
  const run = engine || code.some((f) => BEHAVIOUR.test(f));
  const tools = engine || files.some((f) => TOOLS.test(f));
  const why = run
    ? "the engine, the scenarios or an Arena file they read changed"
    : "no code in core/, scenarios/, dev, a Dockerfile or an Arena file they read changed";
  return { run, engine, tools, why };
}

/** One line for the job `blood`. */
export function bloodNote({ engine, tools, why }) {
  const skipped = [];
  if (!engine) skipped.push("Blood check, lint and tests (no engine file changed)");
  if (!tools) skipped.push("the tests under tools/ and .github/ (nothing they read changed)");
  return skipped.length ? `Skipped: ${skipped.join("; ")}.` : `Nothing skipped: ${why}.`;
}

export function changedFiles(base, head, cwd = process.cwd()) {
  try {
    if (!base || /^0+$/.test(base)) return null;
    const out = execFileSync("git", ["diff", "--no-renames", "--name-only", "-z", `${base}...${head}`], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return out.split("\0").filter(Boolean);
  } catch {
    return null;
  }
}

// Compared as real paths, because CI runs a copy from a temporary folder, which is behind a link on macOS.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [base, head, flag] = process.argv.slice(2);
  const push = process.env.GITHUB_EVENT_NAME === "push";
  const files = push ? null : changedFiles(base, head);
  if (!push && files === null) console.error("::warning::cannot list the changed files: the base commit is missing or unreadable. Everything runs.");
  const decision = decide(files);
  const { run, engine, tools, why } = decision;
  console.log(`run=${run}\nengine=${engine}\ntools=${tools}`);
  const note = flag === "--blood" ? bloodNote(decision) : `Behaviour scenarios ${run ? "run" : "skipped"}: ${why}.`;
  console.error(note);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${note}\n`);
}
