// Says whether a change can alter the engine or how it is judged. Prints run=true|false and engine=true|false.
// Usage: node tools/gate/behaviour-needed.mjs <base> <head>. If the change cannot be listed, everything runs.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ENGINE = /^(core\/|dev$)|(^|\/)[^/]*Dockerfile[^/]*$/;
const BEHAVIOUR = /^(scenarios|arena)\//;

export function decide(files) {
  if (files === null) return { run: true, engine: true, why: "the list of changed files could not be read" };
  const engine = files.some((f) => ENGINE.test(f));
  const run = engine || files.some((f) => BEHAVIOUR.test(f));
  const why = run ? "the engine, the scenarios or the Arena changed" : "nothing in core/, scenarios/, arena/, dev or a Dockerfile changed";
  return { run, engine, why };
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { run, engine, why } = decide(changedFiles(process.argv[2], process.argv[3]));
  console.log(`run=${run}\nengine=${engine}`);
  const note = `Behaviour scenarios ${run ? "run" : "skipped"}: ${why}.`;
  console.error(note);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${note}\n`);
}
