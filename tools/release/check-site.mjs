// Refuses to publish anything unexpected. Usage: node check-site.mjs <folder or file> ...
import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { pathToFileURL } from "node:url";

const ALLOWED = new Set([".html", ".js", ".mjs", ".css", ".json", ".wasm", ".txt", ".png", ".jpg", ".svg", ".ico", ".webp", ".mp4", ".webm"]);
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
  if (/\bAI_MODELS\s*=\s*true\b/.test(text)) found.push(`${path}: the AI models are switched on`);
  return found;
}

const read = (file) => readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, "");
const references = (html) => [
  ...[...html.matchAll(/\s(?:src|href|poster)\s*=\s*["']([^"']*)["']/gi)].map((match) => match[1]),
  // srcset lists several files, each followed by a width or a density.
  ...[...html.matchAll(/\ssrcset\s*=\s*"([^"]*)"/gi)].flatMap((match) => match[1].split(",").map((part) => part.trim().split(/\s+/)[0])),
];
const isLocal = (ref) => ref !== "" && !/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(ref);

/** A repository with a home page builds it at `/` and the simulation at `/play/`. */
const hasHomeSource = (site) => existsSync(join(site, "..", "..", "web", "home"));

/**
 * Checks the pages of a site: a home page at `/` with the simulation at `/play/`.
 * A tree from before the home page has one page at `/`, and is checked as that.
 */
export function layoutProblems(site) {
  const split = existsSync(join(site, "play")) || hasHomeSource(site);
  const found = [];
  for (const page of split ? ["index.html", "play/index.html"] : ["index.html"]) {
    const file = join(site, page);
    if (!existsSync(file)) {
      found.push(`${file}: page is missing`);
      continue;
    }
    const loaded = [];
    for (const ref of references(read(file)).filter(isLocal)) {
      // The site is served from a sub-folder, where a path from the root points outside it.
      if (ref.startsWith("/")) {
        found.push(`${file}: ${ref} starts at the server root`);
        continue;
      }
      let target = join(dirname(file), ref.split(/[?#]/)[0]);
      if (existsSync(target) && statSync(target).isDirectory()) target = join(target, "index.html");
      if (!existsSync(target)) found.push(`${file}: ${ref} is not in the site`);
      else if (/\.(m?js|css)$/.test(target)) loaded.push(target);
    }
    // The home page stays light: the engine loads only under /play/.
    if (split && page === "index.html" && [file, ...loaded].some((f) => /\.wasm\b/.test(read(f)))) {
      found.push(`${file}: the home page refers to a .wasm file`);
    }
  }
  // The published page offers no model download.
  if (split) {
    const flags = join(site, "play", "flags.js");
    if (!existsSync(flags) || readFileSync(flags, "utf8").trim() !== "export const AI_MODELS = false;") {
      found.push(`${flags}: must say AI_MODELS = false and nothing else`);
    }
  }
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = process.argv
    .slice(2)
    .flatMap((path) => [...problems(path), ...(statSync(path).isDirectory() ? layoutProblems(path) : [])]);
  for (const problem of found) console.error(problem);
  console.log(found.length ? `refusing to publish: ${found.length} problem(s)` : "site check passed");
  process.exit(found.length ? 1 : 0);
}
