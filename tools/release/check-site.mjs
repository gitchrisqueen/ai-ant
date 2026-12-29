// Refuses to publish anything unexpected. Usage: node check-site.mjs <folder or file> ...
import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, extname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ALLOWED = new Set([".html", ".js", ".mjs", ".css", ".json", ".wasm", ".txt", ".png", ".jpg", ".svg", ".ico", ".webp", ".mp4", ".webm"]);
// Command-line and test tooling that a browser never loads.
const NODE_ONLY = /(^|\/)(arena\/(cli|tune|loader|worker)\.mjs|package(-lock)?\.json)$/;
const MODEL_LOADER = /(^|\/)strategist\/(worker\.js|adapters\/)/;
const MODEL_HOST_OR_RUNTIME = /transformers\.js|@huggingface\/transformers|\bwllama\b|onnxruntime-web|huggingface\.co|cdn\.jsdelivr\.net/i;
const MODEL_BUTTON = /data-strat-mode\s*=\s*["']ai["']/i;
const HOME_PATH = /\/home\/[\w.-]+\/|\/Users\/[\w.-]+\/|[A-Za-z]:\\{1,2}Users\\/;

export function problems(path) {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) return [`${path}: symbolic link`];
  if (basename(path).startsWith(".")) return [`${path}: hidden file`];
  if (stat.isDirectory()) return readdirSync(path).flatMap((name) => problems(join(path, name)));
  const found = [];
  if (NODE_ONLY.test(path)) found.push(`${path}: Node-only file in a public build`);
  if (MODEL_LOADER.test(path)) found.push(`${path}: model loader in a public build`);
  const ext = extname(path).toLowerCase();
  if (!ALLOWED.has(ext)) found.push(`${path}: file type is not on the allow-list`);
  const text = readFileSync(path, "latin1");
  if (/[#@] sourceMappingURL=/.test(text)) found.push(`${path}: points to a source map`);
  if (HOME_PATH.test(text)) found.push(`${path}: contains a home path`);
  if (/\bAI_MODELS\s*=\s*true\b/.test(text)) found.push(`${path}: the AI models are switched on`);
  if (ext === ".html" && MODEL_BUTTON.test(text)) found.push(`${path}: offers an AI model download`);
  if (ext === ".html" && !/\bAI_MODELS\s*=\s*false\b/.test(text) && MODEL_HOST_OR_RUNTIME.test(text)) {
    found.push(`${path}: names a model host or runtime`);
  }
  return found;
}

const read = (file) => readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, "");
const references = (html) => [
  ...[...html.matchAll(/\s(?:src|href|poster)\s*=\s*["']([^"']*)["']/gi)].map((match) => match[1]),
  // srcset lists several files, each followed by a width or a density.
  ...[...html.matchAll(/\ssrcset\s*=\s*"([^"]*)"/gi)].flatMap((match) => match[1].split(",").map((part) => part.trim().split(/\s+/)[0])),
];
const isLocal = (ref) => ref !== "" && !/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(ref);

/** A repository with a home page builds it at `/` and the simulation at `/simulation/`. */
const hasHomeSource = (site) => existsSync(join(site, "..", "..", "web", "home"));

/**
 * Checks the pages of a site: a home page at `/` with the simulation at `/simulation/`.
 * A tree from before the home page has one page at `/`, and is checked as that.
 */
export function layoutProblems(site) {
  const split = existsSync(join(site, "simulation")) || hasHomeSource(site);
  const found = [];
  for (const page of split ? ["index.html", "simulation/index.html"] : ["index.html"]) {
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
    // The home page stays light: the engine loads only under /simulation/.
    if (split && page === "index.html" && [file, ...loaded].some((f) => /\.wasm\b/.test(read(f)))) {
      found.push(`${file}: the home page refers to a .wasm file`);
    }
  }
  // The published page offers no model download.
  if (split) {
    const flags = join(site, "simulation", "flags.js");
    if (existsSync(flags)) {
      if (readFileSync(flags, "utf8").trim() !== "export const AI_MODELS = false;") {
        found.push(`${flags}: must say AI_MODELS = false and nothing else`);
      }
    } else {
      for (const name of readdirSync(site, { recursive: true })) {
        const file = join(site, name);
        if (lstatSync(file).isDirectory()) continue;
        if (MODEL_HOST_OR_RUNTIME.test(readFileSync(file, "latin1"))) {
          found.push(`${file}: names a model host or runtime`);
        }
      }
    }
  }
  return found;
}

// prepare-site.mjs adds this one, so a site that is only built does not have it yet.
const ADDED_WHEN_PREPARED = "THIRD-PARTY-NOTICES.txt";

/** Compares the files of a site with the list in published.txt, and names every difference. */
export function listProblems(site) {
  // The list of the tree that built the site, so that rebuilding an older tag is held to that tag's list.
  const own = join(site, "..", "..", "tools", "release", "published.txt");
  const list = existsSync(own) ? own : fileURLToPath(new URL("./published.txt", import.meta.url));
  const listed = new Set(readFileSync(list, "utf8").split(/\r?\n/).filter((line) => line && !line.startsWith("#")));
  const built = new Set(
    readdirSync(site, { recursive: true })
      .filter((name) => !lstatSync(join(site, name)).isDirectory())
      .map((name) => relative(site, join(site, name)).split(sep).join("/")),
  );
  const index = join(site, "index.html");
  const prepared = existsSync(index) && readFileSync(index, "utf8").includes("Copyright (c) 2026 Anomaly");
  if (!prepared && !built.has(ADDED_WHEN_PREPARED)) listed.delete(ADDED_WHEN_PREPARED);
  return [
    ...[...built].filter((name) => !listed.has(name)).map((name) => `${join(site, name)}: not on the list of published files`),
    ...[...listed].filter((name) => !built.has(name)).map((name) => `${join(site, name)}: listed as published, but missing`),
  ];
}

/** Everything that applies to one command-line argument. */
function check(path) {
  if (!statSync(path).isDirectory()) return problems(path);
  const split = existsSync(join(path, "simulation")) || hasHomeSource(path);
  return [...problems(path), ...layoutProblems(path), ...(split ? listProblems(path) : [])];
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = process.argv.slice(2).flatMap(check);
  for (const problem of found) console.error(problem);
  console.log(found.length ? `refusing to publish: ${found.length} problem(s)` : "site check passed");
  process.exit(found.length ? 1 : 0);
}
