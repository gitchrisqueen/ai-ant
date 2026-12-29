// Says whether a change can alter the engine or how it is judged. Prints run=true|false and engine=true|false.
// Usage: node tools/gate/behaviour-needed.mjs <base> <head>. If the change cannot be listed, it exits 1.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ENGINE = /^(core\/|dev$)|(^|\/)[^/]*Dockerfile[^/]*$/;
const BEHAVIOUR = /^(scenarios|arena)\//;
// League data: no scenario reads it, and an entry pull request must stay short.
const LEAGUE_DATA = /^arena\/league\/(entries\/[^/]+\/[^/]+\.json|standings\.json|STANDINGS\.md)$/;

export function decide(files) {
  const engine = files.some((f) => ENGINE.test(f));
  const run = engine || files.some((f) => BEHAVIOUR.test(f) && !LEAGUE_DATA.test(f));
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
  const files = changedFiles(process.argv[2], process.argv[3]);
  if (files === null) {
    console.error("::error::cannot list the changed files: the base commit is missing or unreadable");
    process.exit(1);
  }
  const { run, engine, why } = decide(files);
  console.log(`run=${run}\nengine=${engine}`);
  const note = `Behaviour scenarios ${run ? "run" : "skipped"}: ${why}.`;
  console.error(note);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${note}\n`);
}
