// Fails on a broken relative link in a tracked Markdown file, or an AGENTS.md without its CLAUDE.md.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const files = execFileSync("git", ["ls-files", "-z", "*.md"], { encoding: "utf8" }).split("\0").filter(Boolean);
const problems = [];

for (const file of files) {
  // Links inside code are examples, and links inside comments are not shown.
  const text = readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, "").replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  const targets = [...text.matchAll(/\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)|\b(?:src|srcset|href)="([^"]+)"/g)];
  for (const match of targets) {
    const target = match[1] ?? match[2];
    if (/^([a-z][a-z0-9+.-]*:|#)/i.test(target)) continue;
    const path = decodeURIComponent(target.split("#")[0].split("?")[0]);
    if (!existsSync(join(dirname(file), path))) problems.push(`${file}: broken link ${target}`);
  }
  if (file === "AGENTS.md" || file.endsWith("/AGENTS.md")) {
    const claude = join(dirname(file), "CLAUDE.md");
    if (!existsSync(claude) || readFileSync(claude, "utf8").trim() !== "@AGENTS.md") {
      problems.push(`${file}: ${claude} must exist and contain only @AGENTS.md`);
    }
  }
}

for (const problem of problems) console.error(problem);
console.log(`checked ${files.length} Markdown files, ${problems.length} problem(s)`);
process.exit(problems.length ? 1 : 0);
