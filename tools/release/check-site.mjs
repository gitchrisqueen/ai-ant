// Refuses to publish anything unexpected. Usage: node check-site.mjs <folder or file> ...
import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, extname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ALLOWED = new Set([".html", ".js", ".mjs", ".css", ".json", ".wasm", ".txt", ".png", ".jpg", ".svg", ".ico", ".webp", ".mp4", ".webm"]);
// Command-line and test tooling that a browser never loads.
const NODE_ONLY = /(^|\/)(arena\/(cli|tune|loader|worker)\.mjs|package(-lock)?\.json)$/;
const MODEL_LOADER = /(^|\/)strategist\/(worker\.js|adapters\/)/;
const MODEL_HOST_OR_RUNTIME = /transformers\.js|@huggingface\/transformers|\bwllama\b|onnxruntime-web|huggingface\.co|cdn\.jsdelivr\.net/i;
const MODEL_FILE_EXT = /\.(?:gguf|onnx)\b/i;
const MODEL_BUTTON = /data-strat-mode\s*=\s*["']ai["']/i;
const HOME_PATH = /\/home\/[\w.-]+\/|\/Users\/[\w.-]+\/|[A-Za-z]:\\{1,2}Users\\/;
// Active loads from another origin (scripts, styles, workers, imports, fetches).
const EXTERNAL_URL = /(?:https?|wss?):\/\/(?!127\.0\.0\.1\b|localhost\b|www\.w3\.org\/)|(?:["'`(]|=\s*)\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+/i;
const EXTERNAL_CALL = /\b(?:fetch|import|Worker|SharedWorker|importScripts|WebSocket|EventSource)\s*\([^)\n]*(?:https?:|wss?:|["'`]\/\/)|\b(?:import|export)\b[^;\n]*?\bfrom\s*["'`](?:https?:|\/\/)|\bimport\s*["'`](?:https?:|\/\/)|\.(?:src|href)\s*=\s*["'`](?:https?:|\/\/)|\bsetAttribute\s*\(\s*["'](?:src|href)["']\s*,\s*["'`](?:https?:|\/\/)/i;
const EXTERNAL_REF = /^(?:https?:|wss?:|\/\/)/i;
const srcsetUrls = (value) => [...value.matchAll(/(?:^|,)\s*(data:[^\s,]+(?:,[^\s,]+)?|[^\s,]+)/gi)].map((m) => m[1]);
// Exact files in pre-removal trees (those that still ship simulation/flags.js) whose dead metadata names a model host.
const LEGACY_STRATEGIST_META = new Set([
  "simulation/strategist/models.json",
  "simulation/strategist/index.js",
  "simulation/strategist/schema.js",
]);
const LEGACY_APP_DISPLAY = "source: `huggingface.co/${facts.source}`,";

const hasLegacyOffFlag = (flagsPath) =>
  existsSync(flagsPath) && readFileSync(flagsPath, "utf8").trim() === "export const AI_MODELS = false;";

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : "";
}

function activeProblems(path, ext, text, rel, legacyFlags) {
  const found = [];
  if (ext === ".html") {
    const noComments = text.replace(/<!--[\s\S]*?-->/g, "");
    if (MODEL_BUTTON.test(noComments)) found.push(`${path}: offers an AI model download`);
    for (const [tag] of noComments.matchAll(/<base\b[^>]*>/gi)) {
      const href = attr(tag, "href");
      if (href && EXTERNAL_REF.test(href)) found.push(`${path}: sets an external base URL (${href})`);
    }
    for (const [tag] of noComments.matchAll(/<script\b[^>]*>/gi)) {
      const src = attr(tag, "src");
      if (src && EXTERNAL_REF.test(src)) found.push(`${path}: loads script from another origin (${src})`);
    }
    for (const [tag] of noComments.matchAll(/<link\b[^>]*>/gi)) {
      const href = attr(tag, "href");
      const relAttr = attr(tag, "rel").toLowerCase().split(/\s+/);
      if (href && EXTERNAL_REF.test(href) && !relAttr.includes("canonical")) {
        found.push(`${path}: loads linked resource from another origin (${href})`);
      }
    }
    for (const [tag] of noComments.matchAll(/<(?:img|video|audio|source|iframe|embed|object)\b[^>]*>/gi)) {
      for (const name of ["src", "poster", "data"]) {
        const val = attr(tag, name);
        if (val && EXTERNAL_REF.test(val)) found.push(`${path}: loads external resource (${val})`);
      }
      const srcset = attr(tag, "srcset");
      if (srcset) {
        for (const url of srcsetUrls(srcset)) {
          if (EXTERNAL_REF.test(url)) found.push(`${path}: loads external resource (${url})`);
        }
      }
    }
    for (const [, css] of noComments.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
      if (EXTERNAL_URL.test(css)) found.push(`${path}: loads style resource from another origin`);
    }
    for (const [, attrs, body] of noComments.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (/application\/ld\+json/i.test(attr(`<script${attrs}>`, "type"))) continue;
      if (EXTERNAL_CALL.test(body)) found.push(`${path}: loads or fetches from another origin`);
      if (MODEL_FILE_EXT.test(body)) found.push(`${path}: names a model file`);
      const checked = legacyFlags && basename(path) === "ai-ant.html" ? body.replaceAll(LEGACY_APP_DISPLAY, "") : body;
      if (MODEL_HOST_OR_RUNTIME.test(checked)) found.push(`${path}: names a model host or runtime`);
    }
  } else if (ext === ".css") {
    if (EXTERNAL_URL.test(text)) found.push(`${path}: loads style resource from another origin`);
  } else if (ext === ".js" || ext === ".mjs") {
    if (EXTERNAL_CALL.test(text)) found.push(`${path}: fetches or imports from another origin`);
    if (MODEL_FILE_EXT.test(text)) found.push(`${path}: names a model file`);
    if (!(legacyFlags && LEGACY_STRATEGIST_META.has(rel))) {
      const checked = legacyFlags && rel === "simulation/app.js" ? text.replaceAll(LEGACY_APP_DISPLAY, "") : text;
      if (MODEL_HOST_OR_RUNTIME.test(checked)) found.push(`${path}: names a model host or runtime`);
    }
  } else if (ext === ".json") {
    if (!(legacyFlags && LEGACY_STRATEGIST_META.has(rel)) && MODEL_HOST_OR_RUNTIME.test(text)) {
      found.push(`${path}: names a model host or runtime`);
    }
  }
  return found;
}

function scanProblems(path, root, legacyFlags) {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) return [`${path}: symbolic link`];
  if (basename(path).startsWith(".")) return [`${path}: hidden file`];
  if (stat.isDirectory()) return readdirSync(path).flatMap((name) => scanProblems(join(path, name), root, legacyFlags));
  const found = [];
  if (NODE_ONLY.test(path)) found.push(`${path}: Node-only file in a public build`);
  if (MODEL_LOADER.test(path)) found.push(`${path}: model loader in a public build`);
  const ext = extname(path).toLowerCase();
  if (!ALLOWED.has(ext)) found.push(`${path}: file type is not on the allow-list`);
  const text = readFileSync(path, "latin1");
  if (/[#@] sourceMappingURL=/.test(text)) found.push(`${path}: points to a source map`);
  if (HOME_PATH.test(text)) found.push(`${path}: contains a home path`);
  if (/\bAI_MODELS\s*=\s*true\b/.test(text)) found.push(`${path}: the AI models are switched on`);
  const rel = root ? relative(root, path).split(sep).join("/") : basename(path);
  found.push(...activeProblems(path, ext, text, rel, legacyFlags));
  return found;
}

export function problems(path) {
  const stat = lstatSync(path);
  if (stat.isDirectory()) {
    const legacyFlags = hasLegacyOffFlag(join(path, "simulation", "flags.js"));
    return scanProblems(path, path, legacyFlags);
  }
  const legacyFlags = basename(path) === "ai-ant.html" && hasLegacyOffFlag(join(dirname(path), "site", "simulation", "flags.js"));
  return scanProblems(path, null, legacyFlags);
}

const read = (file) => readFileSync(file, "utf8").replace(/<!--[\s\S]*?-->/g, "");
const references = (html) => [
  ...[...html.matchAll(/\s(?:src|href|poster)\s*=\s*["']([^"']*)["']/gi)].map((match) => match[1]),
  // srcset lists several files, each followed by a width or a density.
  ...[...html.matchAll(/\ssrcset\s*=\s*"([^"]*)"/gi)].flatMap((match) => srcsetUrls(match[1])),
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
  // The published page offers no model download and loads no code from another origin.
  const flags = join(site, "simulation", "flags.js");
  if (split && existsSync(flags) && !hasLegacyOffFlag(flags)) {
    found.push(`${flags}: must say AI_MODELS = false and nothing else`);
  }
  const legacyFlags = split && hasLegacyOffFlag(flags);
  for (const name of readdirSync(site, { recursive: true })) {
    const file = join(site, name);
    if (lstatSync(file).isDirectory()) continue;
    const rel = relative(site, file).split(sep).join("/");
    found.push(...activeProblems(file, extname(file).toLowerCase(), readFileSync(file, "latin1"), rel, legacyFlags));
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
  return [...new Set([...problems(path), ...layoutProblems(path), ...(split ? listProblems(path) : [])])];
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const found = process.argv.slice(2).flatMap(check);
  for (const problem of found) console.error(problem);
  console.log(found.length ? `refusing to publish: ${found.length} problem(s)` : "site check passed");
  process.exit(found.length ? 1 : 0);
}
