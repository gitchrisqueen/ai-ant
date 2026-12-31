// Names the changed files that decide what is checked, built or published, so that someone reads them.
// Usage: git diff --no-renames --name-only -z BASE...HEAD | node .github/scripts/needs-read.mjs
// Product source (the engine, the page) is not listed: it is what gets checked, not what does the checking.
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Letter case is ignored: on a disk that ignores it, `.GitHub/x` is `.github/x`.
const RULES = [
  /^\.github\//i, // workflows, actions, check scripts, this list, lint settings
  /^tools\/(release|gate|watch)\//i, // release config, pre-check, site checks, their lockfile, the merge gate, the outside watcher
  /^scenarios\/baseline\.json$/i, // which scenarios must pass
  /^web\/home\/highlight\.mjs$/i, // run by the site build
  /^(dev|LICENSE|THIRD-PARTY-NOTICES\.md)$/i, // the build command, and the notices published with the site
  /(^|\/)[^/]*Dockerfile[^/]*$|(^|\/)\.dockerignore$/i,
  /(^|\/)(package(-lock)?\.json|package\.blood|\.npmrc|[^/]*\.lockb?|[^/]*-lock\.(json|yaml))$/i,
  /(^|\/)(build|bake)[^/]*\.(mjs|cjs|js|py|sh)$/i, // web/build-site.mjs and other builders
  /^arena\/(index\.js|loader\.mjs)$/i, // run by the site build, and by the real-engine test
  /^arena\/(cli\.mjs|worker\.mjs|scoring\/rules\.mjs|league\/(league|worker)\.mjs)$/i, // decide whether an Arena pull request passes, and play it
  /^web\/arena-(match|rounds|worlds|route)\.js$/i, // the match the league plays and scores
  /^(smoke\/|scenarios\/[^/]*\.mjs$)/i, // smoke test, scenario runner, rules and loader
  /(^|\/)test\/|\.test\.(mjs|cjs|js)$|_tests?\.blood$/i,
  /(^|\/)[^/]*\.config\.(mjs|cjs|js|json)$/i,
  /(^|\/)\.(gitignore|gitattributes|gitmodules|gitleaksignore|gitleaks\.toml|markdownlint[^/]*)$/i,
  /^\.claude\/|(^|\/)(AGENTS|CLAUDE)\.md$/i, // what agents that merge and release are told to do
];

export const needsRead = (path) => RULES.some((rule) => rule.test(path));

function main() {
  // A file name is text from the pull request: no control characters reach the log or the summary.
  const files = readFileSync(0, "utf8")
    .split("\0")
    .filter((path) => path && needsRead(path))
    .map((path) => path.replace(/[\x00-\x1f\x7f`]/g, "?"));
  if (files.length === 0) return;
  console.log("::warning title=Read before merging::This pull request changes the checks, the build, or what agents are told. An independent reviewer, a person or an agent, has to read those changes.");
  const summary = [
    "### Read before merging",
    "This pull request changes files that decide what gets checked, built or published. A green check does not vouch for them.",
    "```text",
    ...files,
    "```",
    "",
  ].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  else console.log(summary);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
