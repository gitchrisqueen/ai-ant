#!/usr/bin/env node
// Builds build/site/ (the home page, with the simulation under simulation/) and a self-contained
// build/ai-ant.html of the simulation alone, which opens directly from disk (file://).
// Zero external dependencies; uses only Node built-ins.

import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  cpSync,
  existsSync,
  rmSync,
  readdirSync,
  statSync,
} from "node:fs";
import { resolve, dirname, join, posix } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

import { buildHome } from "./home/build-home.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

/**
 * Serialize a JS value as JSON that is safe to embed inside an HTML <script> tag.
 * Escapes every `<` as `\u003c`, `>` as `\u003e`, `&` as `\u0026`, and JS line separators
 * so no HTML closing tag (`</script`, `<!--`, `-->`) can ever appear raw.
 */
export function safeJsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Escape inline CSS for safe placement inside an HTML <style> element.
 */
export function escapeInlineStyle(css) {
  return css.replace(/<\/style(?=[\s/>]|$)/gi, "<\\/style");
}

// Cleanly rewrite `<script` / `</script` / `<!--` for HTML5 script-data safety without breaking valid JS syntax.
export function sanitizeScriptForHtml(code) {
  // Replace every case-insensitive `</script` (regardless of trailing `>`, space, `/`, tab, newline)
  // with `<\/script` and every `<!--` with `<\!--` so HTML5 never terminates or double-escapes <script>.
  return code
    .replace(/<\/(script)(?=[\s/>]|$)/gi, "<\\/$1")
    .replace(/<!--/g, "<\\!--");
}

// Verify whether a compiled .wasm file actually implements the full engine contract
// (distinguishing core/ from the placeholder smoke/antcore wasm).
export async function checkEngineWasm(wasmFile) {
  if (!existsSync(wasmFile)) return null;
  try {
    const bytes = readFileSync(wasmFile);
    const mod = await WebAssembly.compile(bytes);
    if (WebAssembly.Module.imports(mod).length > 0) return null;
    const names = new Set(WebAssembly.Module.exports(mod).map((e) => e.name));
    const required = [
      "memory",
      "blood_alloc",
      "ant_new",
      "ant_free",
      "ant_step",
      "ant_read_ants",
      "ant_read_things",
      "ant_read_field",
      "ant_read_stats",
      "ant_read_genes",
      "ant_read_nest",
      "ant_read_nest_ants",
      "ant_input",
      "ant_set",
      "ant_set_founder",
      "ant_hash",
    ];
    for (const r of required) {
      if (!names.has(r)) return null;
    }
    return bytes;
  } catch {
    return null;
  }
}

const STATIC_IMPORT_RE = /^import\s+\{([^}]+)\}\s+from\s+(["'])(\.\.?\/[^"']+)\2;?[ \t]*(?=\r?\n|$)/gm;
const EXPORT_DECL_RE = /^export\s+(async\s+function|function|const|let|var|class)\s+([A-Za-z_$][\w$]*)(?![\w$\\]|[^\x00-\x7f])/gm;
// Dynamic imports already handled outside the single-file module graph (optional or via globalThis).
const ALLOWED_DYNAMIC = new Map([
  ["./app.js", new Set(['import("./strategist/index.js")', "import(url)"])],
  ["./engine.js", new Set(["import(candidate)"])],
]);

function resolveModuleId(fromId, specifier) {
  const rel = posix.normalize(posix.join(posix.dirname(fromId), specifier));
  if (rel === ".." || rel.startsWith("../") || posix.isAbsolute(rel)) {
    throw new Error(`Import "${specifier}" in ${fromId} leaves the web directory`);
  }
  return `./${rel}`;
}

export function parseModule(id, source) {
  // A comment may stand between `import` and its bracket.
  const hidden = source.match(/\bimport\s*\/[*/].*/);
  if (hidden) throw new Error(`Unsupported import form in ${id}: ${hidden[0]} (reword if inside a comment or string)`);
  for (const m of source.matchAll(/\bimport\s*\(/g)) {
    const call = source.slice(m.index).match(/^import\s*\([^)]*\)/)?.[0] || "import(...)";
    if (!ALLOWED_DYNAMIC.get(id)?.has(call)) {
      throw new Error(`Unsupported dynamic import in ${id}: ${call} (reword if inside a comment or string)`);
    }
  }
  const imports = [], exports = [];
  const staticImports = new Map([...source.matchAll(STATIC_IMPORT_RE)].map((m) => [m.index, m]));
  // Where the leading run of blank space, comments and imports ends. An import after other code would run
  // too late in the single file, because the browser runs every import first.
  const blank = /\s+|\/\/.*|\/\*[\s\S]*?\*\//y;
  let top = 0;
  for (let step = 1; step > 0; top += step) {
    blank.lastIndex = top;
    step = (staticImports.get(top) ?? blank.exec(source))?.[0].length ?? 0;
  }
  for (const m of source.matchAll(/^[ \t]*import\b(?!\s*\()/gm)) {
    const match = staticImports.get(m.index);
    if (!match) {
      const line = source.slice(m.index).split(/\r?\n/, 1)[0].trim();
      throw new Error(`Unsupported import form in ${id}: ${line} (reword if inside a comment or string)`);
    }
    if (m.index >= top) throw new Error(`Import after other code in ${id} (move it to the top): ${match[0].split(/\r?\n/, 1)[0]}`);
    const names = match[1].split(",").map((s) => s.trim()).filter(Boolean).map((raw) => {
      const spec = raw.match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
      if (!spec || spec[1] === "default") throw new Error(`Unsupported import specifier "${raw}" in ${id}`);
      return spec[1];
    });
    imports.push({ targetId: resolveModuleId(id, match[3]), names });
  }
  const exportDecls = new Map([...source.matchAll(EXPORT_DECL_RE)].map((m) => [m.index, m]));
  for (const m of source.matchAll(/^[ \t]*export\b/gm)) {
    const match = exportDecls.get(m.index);
    if (!match) {
      const line = source.slice(m.index).split(/\r?\n/, 1)[0].trim();
      throw new Error(`Unsupported export form in ${id}: ${line} (reword if inside a comment or string)`);
    }
    // The single file hands over a value once, so a later change would not reach the importer.
    if (/^(let|var)$/.test(match[1])) throw new Error(`Unsupported export form in ${id}: ${match[0]} (export a const or a function)`);
    exports.push(match[2]);
  }
  return { imports, exports };
}

/** Every module the roots import, each one after what it imports. `roots` is one id or a list of them. */
export function collectModules(rootDir, roots = "./app.js") {
  const root = resolve(rootDir);
  const visited = new Map(), seenLower = new Map(), visiting = [], ordered = [];
  const visit = (id, fromId) => {
    if (visited.has(id)) return visited.get(id);
    const cycleAt = visiting.indexOf(id);
    if (cycleAt !== -1) throw new Error(`Circular import: ${[...visiting.slice(cycleAt), id].join(" -> ")}`);
    const lower = id.toLowerCase();
    if (seenLower.has(lower)) throw new Error(`Module "${id}" clashes with "${seenLower.get(lower)}" in the single-file build`);
    const file = resolve(root, id);
    if (!existsSync(file) || !statSync(file).isFile()) {
      throw new Error(`Imported module does not exist: ${id}${fromId ? ` (from ${fromId})` : ""}`);
    }
    seenLower.set(lower, id);
    visiting.push(id);
    const src = readFileSync(file, "utf8");
    const { imports, exports } = parseModule(id, src);
    for (const imp of imports) {
      const depExports = new Set(visit(imp.targetId, id).exports);
      for (const name of imp.names) {
        if (!depExports.has(name)) throw new Error(`${id} imports "${name}" from ${imp.targetId}, which does not export it`);
      }
    }
    visiting.pop();
    const mod = { id, src, exports };
    visited.set(id, mod);
    ordered.push(mod);
    return mod;
  };
  for (const id of [roots].flat()) visit(id, null);
  return ordered;
}

// Convert one of our clean ES modules (or scenarios/host.mjs / arena/index.js) into an inline IIFE
// registered on __mods[id], so build/ai-ant.html runs cleanly over file:// with zero CORS errors.
export function wrapModule(id, source, exportNames) {
  const edits = [];
  for (const m of source.matchAll(STATIC_IMPORT_RE)) {
    const cleaned = m[1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const asMatch = s.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
        return asMatch ? `${asMatch[1]}: ${asMatch[2]}` : s;
      })
      .join(", ");
    const targetId = resolveModuleId(id, m[3]);
    edits.push({ start: m.index, end: m.index + m[0].length, orig: m[0], repl: `const { ${cleaned} } = __mods[${JSON.stringify(targetId)}];` });
  }
  for (const m of source.matchAll(EXPORT_DECL_RE)) {
    edits.push({ start: m.index, end: m.index + m[0].length, orig: m[0], repl: `${m[1]} ${m[2]}` });
  }
  edits.sort((a, b) => a.start - b.start);
  const chunks = [];
  let pos = 0;
  for (const e of edits) {
    chunks.push(source.slice(pos, e.start), e);
    pos = e.end;
  }
  chunks.push(source.slice(pos));
  const code = chunks.map((c) => (typeof c === "string" ? c : c.repl)).join("");
  // Prove every rewritten line is real top-level syntax, never inside a string or comment.
  new Function(code);
  for (let i = 0; i < chunks.length; i++) {
    if (typeof chunks[i] === "string") continue;
    const probe = chunks.map((c, j) => (typeof c === "string" ? c : j === i ? c.orig : c.repl)).join("");
    let isReal = false;
    try { new Function(probe); } catch { isReal = true; }
    if (!isReal) {
      throw new Error(`Matched import/export in ${id} is inside a string or comment (reword it): ${chunks[i].orig.split(/\r?\n/, 1)[0].trim()}`);
    }
  }

  const exportsObj = exportNames.length > 0 ? `{ ${exportNames.join(", ")} }` : "{}";
  return `  __mods[${JSON.stringify(id)}] = (() => {\n${code}\n    return ${exportsObj};\n  })();\n`;
}

/**
 * Load and validate every preset JSON file in `entriesDir` through Arena's `checkEntry`
 * (passing the raw text so the 16 KiB size limit is enforced before JSON.parse).
 * Throws on any invalid or malformed entry file.
 */
export async function loadValidatedArenaEntries(arenaDir) {
  const indexPath = join(arenaDir, "index.js");
  if (!existsSync(indexPath)) return { arenaSource: null, arenaEntries: [] };

  const arenaSource = readFileSync(indexPath, "utf8");
  const arenaMod = await import(pathToFileURL(indexPath).href);
  if (typeof arenaMod.checkEntry !== "function") {
    throw new Error(`Arena module ${indexPath} does not export checkEntry`);
  }

  const arenaEntries = [];
  const entriesDir = join(arenaDir, "entries");
  if (existsSync(entriesDir)) {
    for (const file of readdirSync(entriesDir).sort()) {
      if (!file.endsWith(".json")) continue;
      const fullPath = join(entriesDir, file);
      const rawText = readFileSync(fullPath, "utf8");
      const checked = arenaMod.checkEntry(rawText);
      if (!checked || checked.ok !== true) {
        const reason = checked?.error || (Array.isArray(checked?.errors) ? checked.errors.join("; ") : "invalid entry");
        throw new Error(`Invalid Arena preset ${file}: ${reason}`);
      }
      arenaEntries.push(checked.entry);
    }
  }
  return { arenaSource, arenaEntries };
}

/**
 * Assemble the self-contained single HTML string using safe JSON escaping,
 * script-tag sanitization, and function-callback `.replace()` (so `$&`/`$'` are never expanded).
 */
export function assembleSingleHtml(parts) {
  const { htmlTemplate, cssText, hostSource, wasmBytes, arenaSource, rulesSource, strategyText, arenaEntries, setup, modules } =
    parts;
  let bundle = "(() => {\n  const __mods = Object.create(null);\n";
  const seenIds = new Map();
  const addMod = (id, src, exports) => {
    const key = id.toLowerCase();
    if (seenIds.has(key)) throw new Error(`Module "${id}" clashes with "${seenIds.get(key)}" in the single-file build`);
    seenIds.set(key, id);
    bundle += wrapModule(id, src, exports);
  };
  if (hostSource && wasmBytes) {
    addMod("./host.mjs", hostSource, ["loadEngine"]);
    bundle += '  globalThis.__AI_ANT_HOST_LOAD_ENGINE__ = __mods["./host.mjs"].loadEngine;\n';
    bundle += `  globalThis.__AI_ANT_WASM_B64__ = ${safeJsonForScript(wasmBytes.toString("base64"))};\n`;
  }
  if (arenaSource) {
    const arenaExports = ["checkEntry", "playMatch", "runTournament", "scoreColonies", "sha256Hex"];
    if (/^export\s+(?:async\s+)?function\s+createMatch\b/m.test(arenaSource)) {
      arenaExports.push("createMatch");
    }
    // The Arena's one import goes in before it.
    if (rulesSource) {
      addMod("./arena/scoring/rules.mjs", rulesSource, ["BODY", "DECIDE_TICKS", "STATS_NEEDED", "nestRules", "readEntry"]);
    }
    addMod("./arena/index.js", arenaSource, arenaExports);
    bundle += '  globalThis.__AI_ANT_ARENA_MODULE__ = __mods["./arena/index.js"];\n';
    if (arenaEntries && arenaEntries.length > 0) {
      bundle += `  globalThis.__AI_ANT_ARENA_ENTRIES__ = ${safeJsonForScript(arenaEntries)};\n`;
    }
  }
  if (strategyText) bundle += `  globalThis.__AI_ANT_STRATEGY_RULES__ = ${safeJsonForScript(strategyText)};\n`;
  for (const m of modules) {
    addMod(m.id, m.src, m.exports);
    // The page's way into the AI setup modules, set before the page's own modules run.
    if (m.id === setup) bundle += `  globalThis.__AI_ANT_ARENA_SETUP__ = __mods[${JSON.stringify(m.id)}];\n`;
  }
  bundle += "})();\n";

  // Prove every module an import refers to was placed in the bundle before the module that uses it.
  const defined = new Set();
  let current = null;
  for (const m of bundle.matchAll(/^  __mods\[("[^"]+")\] = \(\(\) => \{|^const \{[^}]+\} = __mods\[("[^"]+")\];$/gm)) {
    if (m[1]) {
      if (current) defined.add(current);
      current = JSON.parse(m[1]);
    } else {
      const target = JSON.parse(m[2]);
      if (!defined.has(target)) {
        throw new Error(`Bundle order error: ${current} imports ${target} before it is defined`);
      }
    }
  }

  const safeBundle = sanitizeScriptForHtml(bundle);
  // What goes into the page must still parse, so check it after escaping
  new Function(safeBundle);
  const safeCss = escapeInlineStyle(cssText);

  // Use function callbacks so `$&`, `$'`, `` $` ``, and `$$` inside bundle/CSS are NEVER expanded!
  return htmlTemplate
    .replace(/<link\s+rel="stylesheet"\s+href="\.\/styles\.css"\s*\/?>/, () => `<style>\n${safeCss}\n  </style>`)
    .replace(/<script\s+type="module"\s+src="\.\/app\.js"><\/script>/, () => `<script>\n${safeBundle}\n  </script>`);
}

/** Version and commit from the environment, else "dev" and the short git commit if git can say. */
export function readVersion(env = process.env, root = ROOT) {
  let commit = env.AI_ANT_COMMIT || "";
  if (!commit) {
    try {
      commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      // No git, or not a checkout
    }
  }
  return { version: env.AI_ANT_VERSION || "dev", commit };
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function stampVersion(html, { version, commit }) {
  const title = commit ? ` title="commit ${escapeHtml(commit)}"` : "";
  return html.replace(
    /<span id="app-version" class="engine-badge" hidden>dev<\/span>/,
    // An unreleased build shows no badge. A release shows its version.
    (badge) =>
      version === "dev" ? badge : `<span id="app-version" class="engine-badge"${title}>${escapeHtml(version)}</span>`,
  );
}

/**
 * Point the header's licence link at what was built. The site links the copied file. The single file
 * has no neighbour to link to, so it carries the text. With no LICENSE there is no link to show.
 */
export function stampLicence(html, licence, { inline = false } = {}) {
  return html.replace(/<a id="licence-link"[^>]*>([^<]*)<\/a>/, (link, label) => {
    if (!licence) return "";
    if (!inline) return link;
    return `<details class="licence-link"><summary>${label}</summary><pre>${escapeHtml(licence)}</pre></details>`;
  });
}

// Notes for developers, tests and package manifests are not part of the published site.
function isPublished(path) {
  return !/(\.md|\.test\.m?js|(^|[\\/])package\.json|[\\/]strategist[\\/]bench\.html)$|[\\/]test$/.test(path);
}

const readText = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");

// Removes model-only files if a tree still has them.
const UNPUBLISHED_STRATEGIST_FILES = ["strategist/worker.js", "strategist/adapters", "strategist/sensible.js"];

function stripModelButton(html) {
  if (!/data-strat-mode="ai"/.test(html)) return html;
  return html
    .replace(/\s*<button[^>]*data-strat-mode="ai"[^>]*>[^<]*<\/button>/g, "")
    .replace(/(<p[^>]*id="strat-env-note"[^>]*>)[^<]*(<\/p>)/, "$1Off by default. Scripted adjusts colony A locally.$2");
}

// The rules text for an AI assistant and the converter of its answer. setup.js is the page's way in.
const AI_SETUP_FILES = ["options.js", "setup.js"];

// In the site the page's modules sit beside arena/, so an arena module's "../web/x.js" becomes "../x.js".
export function toSiteImports(source) {
  return source.replace(/^(import\s+\{[^}]+\}\s+from\s+["'])\.\.\/web\//gm, "$1../");
}

function copyWebToSite(webDir, siteDir) {
  rmSync(siteDir, { recursive: true, force: true });
  mkdirSync(siteDir, { recursive: true });

  for (const entry of readdirSync(webDir)) {
    // home/ is the source of the home page, which buildHome writes to the site's root.
    if (entry === "build-site.mjs" || entry === "home" || !isPublished(entry)) continue;
    const src = join(webDir, entry);
    const dst = join(siteDir, entry);
    const st = statSync(src);
    if (st.isDirectory()) {
      cpSync(src, dst, { recursive: true, filter: isPublished });
    } else {
      cpSync(src, dst);
    }
  }
}

export async function buildSite(options = {}) {
  const webDir = options.webDir || resolve(ROOT, "web");
  const buildDir = options.buildDir || resolve(ROOT, "build");
  const siteDir = options.siteDir || resolve(buildDir, "site");
  const singleHtmlPath = options.singleHtmlPath || resolve(buildDir, "ai-ant.html");
  const hostPath =
    options.hostPath ||
    (process.env.AI_ANT_HOST_MJS ? resolve(process.env.AI_ANT_HOST_MJS) : resolve(ROOT, "scenarios", "host.mjs"));
  const wasmPath =
    options.wasmPath || (process.env.AI_ANT_WASM ? resolve(process.env.AI_ANT_WASM) : resolve(buildDir, "ant.wasm"));
  const arenaDir =
    options.arenaDir || (process.env.AI_ANT_ARENA_DIR ? resolve(process.env.AI_ANT_ARENA_DIR) : resolve(ROOT, "arena"));

  mkdirSync(buildDir, { recursive: true });
  rmSync(siteDir, { recursive: true, force: true });
  const simulationDir = join(siteDir, "simulation");
  copyWebToSite(webDir, simulationDir);
  const flagsFile = join(simulationDir, "flags.js");
  if (existsSync(flagsFile)) {
    const line = readFileSync(flagsFile, "utf8").trimEnd().split("\n").at(-1).replace(/= true\b/, "= false");
    writeFileSync(flagsFile, `${line}\n`, "utf8");
  }
  for (const path of UNPUBLISHED_STRATEGIST_FILES) rmSync(join(simulationDir, path), { recursive: true, force: true });

  let hostSource = null;
  if (existsSync(hostPath)) {
    // Copy scenarios/host.mjs verbatim without editing it
    cpSync(hostPath, join(simulationDir, "host.mjs"));
    hostSource = readFileSync(hostPath, "utf8");
  }

  const wasmBytes = await checkEngineWasm(wasmPath);
  if (wasmBytes) {
    writeFileSync(join(simulationDir, "ant.wasm"), wasmBytes);
  }

  const { arenaSource, arenaEntries } = await loadValidatedArenaEntries(arenaDir);
  let setup = null;
  let rulesSource = null;
  if (arenaSource) {
    // Only the modules the browser imports. The rest of arena/ is command-line tooling for Node.
    mkdirSync(join(simulationDir, "arena"), { recursive: true });
    cpSync(join(arenaDir, "index.js"), join(simulationDir, "arena", "index.js"));
    // The checker of strategies with rules, which index.js imports
    const rulesPath = join(arenaDir, "scoring", "rules.mjs");
    if (existsSync(rulesPath)) {
      rulesSource = readFileSync(rulesPath, "utf8");
      mkdirSync(join(simulationDir, "arena", "scoring"), { recursive: true });
      writeFileSync(join(simulationDir, "arena", "scoring", "rules.mjs"), rulesSource, "utf8");
    }
    for (const name of AI_SETUP_FILES) {
      const source = join(arenaDir, name);
      if (!existsSync(source)) continue;
      writeFileSync(join(simulationDir, "arena", name), toSiteImports(readFileSync(source, "utf8")), "utf8");
      if (name === "setup.js") setup = "./arena/setup.js";
    }
    // The league standings the Arena view shows. Without the file the view hides that section.
    const standings = join(arenaDir, "league", "standings.json");
    if (existsSync(standings)) cpSync(standings, join(simulationDir, "standings.json"));
    if (arenaEntries.length > 0) {
      writeFileSync(join(simulationDir, "arena-entries.json"), JSON.stringify(arenaEntries, null, 2), "utf8");
    }
  }

  const version = options.version || readVersion();
  writeFileSync(join(simulationDir, "version.json"), `${JSON.stringify(version)}\n`, "utf8");
  const licencePath = options.licencePath || resolve(ROOT, "LICENSE");
  const licence = existsSync(licencePath) ? readFileSync(licencePath, "utf8") : "";
  if (licence) writeFileSync(join(simulationDir, "LICENSE.txt"), licence, "utf8");
  const template = stripModelButton(stampVersion(readFileSync(join(webDir, "index.html"), "utf8"), version));
  writeFileSync(join(simulationDir, "index.html"), stampLicence(template, licence), "utf8");
  buildHome({ siteDir, root: ROOT, wasmBytes, commit: version.commit, licence });
  const htmlTemplate = stampLicence(template, licence, { inline: true });
  const cssText = readFileSync(join(webDir, "styles.css"), "utf8");
  // The page loads the setup module at run time, so it is a root of its own, ahead of the page.
  const modules = collectModules(simulationDir, setup ? [setup, "./app.js"] : "./app.js");

  const singleHtml = assembleSingleHtml({
    htmlTemplate,
    cssText,
    hostSource,
    wasmBytes,
    arenaSource,
    rulesSource,
    strategyText: readText(join(webDir, "strategy-rules.txt")),
    arenaEntries,
    setup,
    modules,
  });

  writeFileSync(singleHtmlPath, singleHtml, "utf8");
  return { siteDir, singleHtmlPath, singleHtmlBytes: Buffer.byteLength(singleHtml), hostSource, wasmBytes, arenaEntries };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildSite()
    .then((res) => {
      const modeLabel =
        res.hostSource && res.wasmBytes
          ? `real WebAssembly engine (${res.wasmBytes.byteLength} bytes) + host.mjs`
          : "JavaScript stand-in (core/ or scenarios/host.mjs not present)";
      console.log(`wrote ${res.siteDir}`);
      console.log(`wrote ${res.singleHtmlPath} (${res.singleHtmlBytes} bytes) [${modeLabel}]`);
    })
    .catch((err) => {
      console.error(err?.message || err);
      process.exit(1);
    });
}
