// Refuses to publish anything unexpected. Usage: node check-site.mjs <folder or file> ...
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { pathToFileURL } from "node:url";

const ALLOWED = new Set([".html", ".js", ".mjs", ".css", ".json", ".wasm", ".txt", ".png", ".jpg", ".svg", ".ico", ".webp"]);
// Command-line and test tooling that a browser never loads.
const NODE_ONLY = /(^|\/)(arena\/(cli|tune|loader|worker)\.mjs|package(-lock)?\.json)$/;
const HOME_PATH = /\/home\/[\w.-]+\/|\/Users\/[\w.-]+\/|[A-Za-z]:\\{1,2}Users\\/;

export function problems(path) {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) return [`${path}: symbolic link`];
  if (basename(path).startsWith(".")) return [`${path}: hidden file`];
  if (stat.isDirectory()) return readdirSync(path).flatMap((name) => problems(join(path, name)));
  const found = [];
  if (NODE_ONLY.test(path)) found.push(`${path}: Node-only file in a public build`);
  if (!ALLOWED.has(extname(path).toLowerCase())) found.push(`${path}: file type is not on the allow-list`);
  const text = readFileSync(path, "latin1");
  if (/[#@] sourceMappingURL=/.test(text)) found.push(`${path}: points to a source map`);
  if (HOME_PATH.test(text)) found.push(`${path}: contains a home path`);
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = process.argv.slice(2).flatMap(problems);
  for (const problem of found) console.error(problem);
  console.log(found.length ? `refusing to publish: ${found.length} problem(s)` : "site check passed");
  process.exit(found.length ? 1 : 0);
}
