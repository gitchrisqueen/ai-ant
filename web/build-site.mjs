#!/usr/bin/env node
// Builds build/site/ and a self-contained build/ai-ant.html that opens directly from disk (file://).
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
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const WEB_DIR = resolve(ROOT, "web");
const BUILD_DIR = resolve(ROOT, "build");
const SITE_DIR = resolve(BUILD_DIR, "site");
const SINGLE_HTML = resolve(BUILD_DIR, "ai-ant.html");

const HOST_PATH = process.env.AI_ANT_HOST_MJS
  ? resolve(process.env.AI_ANT_HOST_MJS)
  : resolve(ROOT, "scenarios", "host.mjs");

const WASM_PATH = process.env.AI_ANT_WASM
  ? resolve(process.env.AI_ANT_WASM)
  : resolve(BUILD_DIR, "ant.wasm");

const ARENA_DIR = process.env.AI_ANT_ARENA_DIR
  ? resolve(process.env.AI_ANT_ARENA_DIR)
  : resolve(ROOT, "arena");

// Verify whether a compiled .wasm file actually implements the full engine contract
// (distinguishing core/ from the placeholder smoke/antcore wasm).
async function checkEngineWasm(wasmFile) {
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

// Convert one of our clean ES modules (or scenarios/host.mjs) into an inline IIFE
// registered on __mods[id], so build/ai-ant.html runs cleanly over file:// with zero CORS errors.
function wrapModule(id, source, exportNames) {
  // Rewrite static ES imports from sibling files to __mods lookups
  let code = source.replace(
    /^import\s+\{([^}]+)\}\s+from\s+["'](\.[^"']+)["'];?\s*$/gm,
    (_m, specifiers, fromPath) => {
      const cleaned = specifiers
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => {
          const asMatch = s.match(/^(\w+)\s+as\s+(\w+)$/);
          return asMatch ? `${asMatch[1]}: ${asMatch[2]}` : s;
        })
        .join(", ");
      return `const { ${cleaned} } = __mods[${JSON.stringify(fromPath)}];`;
    }
  );

  // Strip top-level `export ` modifiers while keeping declarations intact
  code = code.replace(/^export\s+(async\s+function|function|const|let|var|class)\s+/gm, "$1 ");

  const exportsObj = exportNames.length > 0 ? `{ ${exportNames.join(", ")} }` : "{}";
  return `  __mods[${JSON.stringify(id)}] = (() => {\n${code}\n    return ${exportsObj};\n  })();\n`;
}

function copyWebToSite() {
  rmSync(SITE_DIR, { recursive: true, force: true });
  mkdirSync(SITE_DIR, { recursive: true });

  for (const entry of readdirSync(WEB_DIR)) {
    if (entry === "build-site.mjs") continue;
    const src = join(WEB_DIR, entry);
    const dst = join(SITE_DIR, entry);
    const st = statSync(src);
    if (st.isDirectory()) {
      cpSync(src, dst, { recursive: true });
    } else {
      cpSync(src, dst);
    }
  }
}

async function main() {
  mkdirSync(BUILD_DIR, { recursive: true });
  copyWebToSite();

  const hasHost = existsSync(HOST_PATH);
  let hostSource = null;
  if (hasHost) {
    // Copy scenarios/host.mjs verbatim without editing it
    cpSync(HOST_PATH, join(SITE_DIR, "host.mjs"));
    hostSource = readFileSync(HOST_PATH, "utf8");
  }

  const wasmBytes = await checkEngineWasm(WASM_PATH);
  if (wasmBytes) {
    writeFileSync(join(SITE_DIR, "ant.wasm"), wasmBytes);
  }

  let arenaSource = null;
  const arenaEntries = [];
  if (existsSync(join(ARENA_DIR, "index.js"))) {
    cpSync(ARENA_DIR, join(SITE_DIR, "arena"), { recursive: true });
    arenaSource = readFileSync(join(ARENA_DIR, "index.js"), "utf8");
    const entriesDir = join(ARENA_DIR, "entries");
    if (existsSync(entriesDir)) {
      for (const file of readdirSync(entriesDir).sort()) {
        if (!file.endsWith(".json")) continue;
        try {
          arenaEntries.push(JSON.parse(readFileSync(join(entriesDir, file), "utf8")));
        } catch {
          // Ignore malformed entry file
        }
      }
    }
    if (arenaEntries.length > 0) {
      writeFileSync(join(SITE_DIR, "arena-entries.json"), JSON.stringify(arenaEntries, null, 2), "utf8");
    }
  }

  // Build self-contained build/ai-ant.html
  const htmlTemplate = readFileSync(join(WEB_DIR, "index.html"), "utf8");
  const cssText = readFileSync(join(WEB_DIR, "styles.css"), "utf8");

  const modules = [
    {
      id: "./standin.js",
      src: readFileSync(join(WEB_DIR, "standin.js"), "utf8"),
      exports: ["loadEngine"],
    },
    {
      id: "./engine.js",
      src: readFileSync(join(WEB_DIR, "engine.js"), "utf8"),
      exports: [
        "initEngine",
        "WORLD_W",
        "WORLD_H",
        "FIELD_W",
        "FIELD_H",
        "ANT_STRIDE",
        "THING_STRIDE",
        "STATS_LEN",
        "GENES_LEN",
        "MAX_THINGS",
      ],
    },
    {
      id: "./renderer.js",
      src: readFileSync(join(WEB_DIR, "renderer.js"), "utf8"),
      exports: ["createRenderer"],
    },
    {
      id: "./charts.js",
      src: readFileSync(join(WEB_DIR, "charts.js"), "utf8"),
      exports: ["GENE_LABELS", "drawPopulationChart", "drawGenesChart", "getGeneColor"],
    },
    {
      id: "./app.js",
      src: readFileSync(join(WEB_DIR, "app.js"), "utf8"),
      exports: [],
    },
  ];

  let bundle = "(() => {\n  const __mods = Object.create(null);\n";
  if (hostSource && wasmBytes) {
    bundle += wrapModule("./host.mjs", hostSource, ["loadEngine"]);
    bundle += '  globalThis.__AI_ANT_HOST_LOAD_ENGINE__ = __mods["./host.mjs"].loadEngine;\n';
    bundle += `  globalThis.__AI_ANT_WASM_B64__ = ${JSON.stringify(wasmBytes.toString("base64"))};\n`;
  }
  if (arenaSource) {
    bundle += wrapModule("./arena/index.js", arenaSource, ["checkEntry", "playMatch", "runTournament"]);
    bundle += '  globalThis.__AI_ANT_ARENA_MODULE__ = __mods["./arena/index.js"];\n';
    if (arenaEntries.length > 0) {
      bundle += `  globalThis.__AI_ANT_ARENA_ENTRIES__ = ${JSON.stringify(arenaEntries)};\n`;
    }
  }
  for (const m of modules) {
    bundle += wrapModule(m.id, m.src, m.exports);
  }
  bundle += "})();\n";

  // Verify the bundled JS parses cleanly before writing
  try {
    new Function(bundle);
  } catch (err) {
    console.error("Failed to validate bundled JavaScript for build/ai-ant.html:", err);
    process.exit(1);
  }

  // Prevent accidental </script> closing inside inline script
  const safeBundle = bundle.replace(/<\/script>/gi, "<\\/script>");
  const safeCss = cssText.replace(/<\/style>/gi, "<\\/style>");

  const singleHtml = htmlTemplate
    .replace(/<link\s+rel="stylesheet"\s+href="\.\/styles\.css"\s*\/?>/, `<style>\n${safeCss}\n  </style>`)
    .replace(
      /<script\s+type="module"\s+src="\.\/app\.js"><\/script>/,
      `<script>\n${safeBundle}\n  </script>`
    );

  writeFileSync(SINGLE_HTML, singleHtml, "utf8");

  const modeLabel =
    hostSource && wasmBytes
      ? `real WebAssembly engine (${wasmBytes.byteLength} bytes) + host.mjs`
      : "JavaScript stand-in (core/ or scenarios/host.mjs not present)";
  console.log(`wrote ${SITE_DIR}`);
  console.log(`wrote ${SINGLE_HTML} (${Buffer.byteLength(singleHtml)} bytes) [${modeLabel}]`);
}

main();
