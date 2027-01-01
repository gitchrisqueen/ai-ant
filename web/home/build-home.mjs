// Writes the public home page into the site folder. Called by ../build-site.mjs; Node built-ins only.
// Code excerpts, the module's size, its imports and the number of Blood tests are read from the
// sources at build time. Status and dates live in facts.json. A missing source stops the build.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { TASKS } from "../arena-tasks.js";
import { createHighlighter } from "./highlight.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

export const SITE_URL = "https://gitchrisqueen.github.io/ai-ant/";
export const REPO_URL = "https://github.com/gitchrisqueen/ai-ant";
export const GRAMMAR_COMMIT = "3f40e349e167a8a4a0abe419c70c60bb938cefe0";

export const EXCERPTS = {
  TURN: {
    file: "core/brain.blood",
    first: /^\s*let turn: f32 = if carrying >= 0\.5 \{$/,
    // The closing brace at the same depth as the first line.
    last: (line, indent) => line === `${indent}}`,
  },
  FADE: {
    file: "core/step.blood",
    first: /^\s*let keep = 1\.0f32 - 0\.02f32 \* w\.scent_fade$/,
    last: (line) => /^\s*let neigh_w = spread \* keep$/.test(line),
  },
};

/** The lines of one excerpt, without their shared indent, and the line number they start at. */
export function extract(source, { file, first, last }) {
  const lines = source.split("\n");
  const start = lines.findIndex((line) => first.test(line));
  if (start < 0) throw new Error(`Home page: the excerpt is gone from ${file} (no line matches ${first})`);
  const indent = lines[start].match(/^ */)[0];
  const end = lines.findIndex((line, i) => i >= start && last(line, indent));
  if (end < 0 || end - start > 20) throw new Error(`Home page: the excerpt in ${file} no longer ends where expected`);
  const code = lines.slice(start, end + 1).map((line) => line.slice(indent.length));
  return { code: code.join("\n"), line: start + 1 };
}

/** The `:root` and dark theme blocks of the simulation's stylesheet. */
export function themeTokens(css) {
  const block = (selector) => {
    const found = css.match(new RegExp(`^${selector} \\{\\n([\\s\\S]*?)^\\}`, "m"));
    if (!found) throw new Error(`Home page: styles.css has no ${selector} block`);
    return found[1];
  };
  return { light: block(":root"), dark: block('\\[data-theme="dark"\\]') };
}

export const token = (block, name) => {
  const found = block.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!found) throw new Error(`Home page: styles.css has no --${name}`);
  return found[1].trim();
};

export function countBloodTests(coreDir) {
  const declared = (name) => readFileSync(join(coreDir, name), "utf8").match(/^\s*(test|prop)\s+"/gm)?.length ?? 0;
  return readdirSync(coreDir)
    .filter((name) => name.endsWith(".blood"))
    .reduce((n, name) => n + declared(name), 0);
}

// Width and height of a lossy or lossless WebP, so pictures keep their place while they load.
export function webpSize(bytes) {
  const kind = bytes.toString("latin1", 12, 16);
  if (kind === "VP8 ") return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
  if (kind === "VP8X") return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
  if (kind === "VP8L") {
    const bits = bytes.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  throw new Error("Home page: not a WebP picture");
}

const number = (n) => n.toLocaleString("en-US");

// Every picture width that exists, so a recapture with larger ones needs no edit here.
function srcset(mediaDir, name, theme) {
  return ["-640", "-860", "", "-2080"]
    .map((size) => `${name}-${theme}${size}.webp`)
    .filter((file) => existsSync(join(mediaDir, file)))
    .map((file) => `./media/${file} ${webpSize(readFileSync(join(mediaDir, file)))[0]}w`)
    .join(", ");
}

// The step time comes from the committed benchmark run, never from a typed number.
export function stepTime(bench, ants = 1000) {
  const found = bench.results.find((r) => r.targetAnts === ants);
  if (!found) throw new Error(`Home page: the benchmark file has no run with ${ants} ants`);
  return {
    ms: found.step.p50Ms.toFixed(2),
    ants,
    processor: bench.processor.model.replace(/ \d+-Core Processor$/, ""),
    cores: bench.processor.cores,
    node: bench.nodeVersion.replace(/^v(\d+).*/, "$1"),
    date: bench.timestamp.slice(0, 10),
  };
}

function bloodFacts({ facts, wasmBytes, tests, step, repoUrl, blob }) {
  const list = [];
  // Each link stands last and alone, so it can be tall enough to tap without breaking a sentence.
  const link = (href, label) => `<a class="tap" href="${href}">${label}</a>`;
  if (wasmBytes) {
    const imports = WebAssembly.Module.imports(new WebAssembly.Module(wasmBytes)).length;
    const zipped = Math.round(gzipSync(wasmBytes, { level: 9 }).byteLength / 1000);
    list.push(["Engine size", `${number(wasmBytes.byteLength)} bytes (${zipped} kB compressed)`]);
    list.push(["WebAssembly imports", `${imports}`]);
  }
  list.push(["Blood tests", `${tests}`]);
  const where = `${step.cores} cores of an ${step.processor}, Node.js ${step.node}, ${step.date}`;
  list.push([
    `One step, ${number(step.ants)} ants`,
    `Median on ${where}. ${link(`${blob}/scenarios/launch-bench.json`, `${step.ms} ms: benchmark results`)}`,
  ]);
  list.push([
    "Blood’s repository created",
    `${facts.bloodRepositoryCreated} ` +
      link("https://api.github.com/repos/anomalyco/blood", "Blood repository record on GitHub"),
  ]);
  list.push([
    "Our engine started",
    `${facts.engineStart.date} ${link(`${repoUrl}/commit/${facts.engineStart.commit}`, "Our first engine commit")}`,
  ]);
  return list.map(([term, value]) => `        <div><dt>${term}</dt><dd>${value}</dd></div>`).join("\n");
}

function testRow({ pass, question }) {
  const [kind, word] = pass ? ["pass", "✓ passes"] : ["fail", "✗ fails"];
  return `        <li class="${kind}"><b>${word}</b><span>${question}</span></li>`;
}

// The sentence under the test count. It follows facts.json, however many tests fail, and it never
// says that colonies evolve.
export function statusNote(stage, tests) {
  const failing = tests.filter((t) => !t.pass).length;
  const opening = `This is a ${stage.toLowerCase()}.`;
  if (failing === 0) return `${opening} Nothing here shows that colonies evolve.`;
  const fails = failing === 1 ? "One test still fails" : `${failing} tests still fail`;
  return `${opening} ${fails}, and nothing here shows that colonies evolve.`;
}

// "house/fast-scouts" is "Fast scouts" on the page; an entry from a visitor keeps the name of its sender.
const entryName = (entry) => {
  const [owner, name = owner] = String(entry).split("/");
  const words = name.replaceAll("-", " ");
  if (name === owner) return words;
  return owner === "house" ? words[0].toUpperCase() + words.slice(1) : `${words} (${owner})`;
};
const plain = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The league's standings. A file that is gone or broken gives an empty league: it must not stop the whole site. */
export function readStandings(path) {
  try {
    const { date, rows, tasks } = JSON.parse(readFileSync(path, "utf8"));
    if (typeof date === "string" && Array.isArray(rows) && Array.isArray(tasks)) return { date, rows, tasks };
    console.warn(`Home page: ${path} has no date, rows or tasks, so the league table is empty`);
  } catch (error) {
    console.warn(`Home page: the league table is empty: ${error.message}`);
  }
  return { date: "", rows: [], tasks: [] };
}

/** One table row for each of the league's five tasks: what is timed, who is fastest, and the time. */
export function taskRows({ tasks }) {
  return TASKS.map(({ id, name, text }) => {
    const first = (tasks.find((task) => task.id === id)?.rows ?? []).filter((row) => row.place === 1);
    const who = first.map((row) => plain(entryName(row.entry))).join("<br>") || "nobody yet";
    const times = first.map((row) => Number(row.seconds).toFixed(0)).join("<br>");
    const task = `<th scope="row">${plain(name)}<span>${plain(text)}</span></th>`;
    return `          <tr>${task}<td>${who}</td><td>${times}</td></tr>`;
  }).join("\n");
}

/** Who sent the setups so far. */
export function entriesNote({ rows }) {
  const ours = rows.filter((row) => String(row.entry).startsWith("house/")).length;
  if (rows.length === 0) return "No setup is in it yet.";
  if (ours === rows.length) return `All ${ours} setups in it are ours so far.`;
  return `${rows.length - ours} of its ${rows.length} setups came from visitors.`;
}

export function buildHome({ siteDir, root, homeDir = HERE, wasmBytes, commit, licence }) {
  const read = (...parts) => readFileSync(join(...parts), "utf8");
  const facts = JSON.parse(read(homeDir, "facts.json"));
  const appPage = read(root, "web", "index.html");
  const icon = appPage.match(/<link rel="icon" href="([^"]+)"/)?.[1];
  if (!icon) throw new Error("Home page: web/index.html has no favicon to share");
  const bloodVersion = read(root, "Dockerfile").match(/^ARG BLOOD_VERSION=(\S+)$/m)?.[1];
  if (!bloodVersion) throw new Error("Home page: Dockerfile has no BLOOD_VERSION");

  const { light, dark } = themeTokens(read(root, "web", "styles.css"));
  const css = `:root {\n${light}}\n@media (prefers-color-scheme: dark) {\n:root {\n${dark}}\n}\n${read(homeDir, "home.css")}`;

  const highlight = createHighlighter(JSON.parse(read(homeDir, "vendor", "blood", "blood.tmLanguage.json")));
  const code = {};
  for (const [name, excerpt] of Object.entries(EXCERPTS)) {
    const { code: text, line } = extract(read(root, excerpt.file), excerpt);
    code[`CODE_${name}`] = highlight(text);
    code[`${name}_LINE`] = line;
  }

  const tests = facts.behaviourTests;
  const passed = tests.filter((t) => t.pass).length;
  const description =
    "Watch ant colonies find food and lay scent trails, add walls and compare two brains, " +
    `right in your browser. ${facts.stage}: ${passed} of ${tests.length} behaviour tests pass.`;

  const mediaDir = join(homeDir, "media");
  const size = (name) => webpSize(readFileSync(join(mediaDir, name)));
  const [compareW, compareH] = size("compare-light.webp");
  const [arenaW, arenaH] = size("arena-light.webp");

  const structured = {
    "@context": "https://schema.org",
    "@type": "SoftwareSourceCode",
    name: "AI_ANT",
    description: "An ant colony simulator that runs in a web browser.",
    url: SITE_URL,
    codeRepository: REPO_URL,
    programmingLanguage: ["Blood", "JavaScript"],
    author: { "@type": "Person", name: "Christopher Queen", url: "https://christopherqueenconsulting.com" },
  };

  const blob = `${REPO_URL}/blob/${commit || "main"}`;
  const step = stepTime(JSON.parse(read(root, "scenarios", "launch-bench.json")));
  const failing = tests.filter((t) => !t.pass);
  const standings = readStandings(join(root, "arena", "league", "standings.json"));

  const values = {
    ...code,
    DESCRIPTION: description,
    URL: SITE_URL,
    REPO: REPO_URL,
    BLOB: blob,
    BLOOD_VERSION: bloodVersion,
    HERO_LIGHT_SET: srcset(mediaDir, "hero", "light"),
    HERO_DARK_SET: srcset(mediaDir, "hero", "dark"),
    FIELD_LIGHT_SET: srcset(mediaDir, "field", "light"),
    FIELD_DARK_SET: srcset(mediaDir, "field", "dark"),
    SHARE_ALT: "AI_ANT: two ant colonies and their scent trails. Watch ant colonies live in your browser.",
    PANEL_LIGHT: token(light, "panel"),
    PANEL_DARK: token(dark, "panel"),
    ICON: icon,
    STRUCTURED_DATA: JSON.stringify(structured).replace(/</g, "\\u003c"),
    CSS: css,
    SCRIPT: read(homeDir, "home.js"),
    STAGE: facts.stage,
    STATUS_DATE: facts.statusDate,
    STATUS_NOTE: statusNote(facts.stage, tests),
    PASSED: passed,
    TOTAL: tests.length,
    FAILING: failing.length
      ? `      <ul class="tests" role="list">\n${failing.map(testRow).join("\n")}\n      </ul>`
      : "",
    PASSING: tests.filter((t) => t.pass).map(testRow).join("\n"),
    BLOOD_FACTS: bloodFacts({
      facts,
      wasmBytes,
      tests: countBloodTests(join(root, "core")),
      step,
      repoUrl: REPO_URL,
      blob,
    }),
    TASK_ROWS: taskRows(standings),
    ENTRIES_NOTE: entriesNote(standings),
    LEAGUE_DATE: plain(standings.date),
    GRAMMAR_COMMIT,
    COMPARE_W: compareW,
    COMPARE_H: compareH,
    ARENA_W: arenaW,
    ARENA_H: arenaH,
    LICENCE: licence ? '<a class="tap" href="./LICENSE.txt">MIT licence</a> · ' : "",
  };

  // One pass, so nothing inside an inserted value is read as a placeholder.
  const html = read(homeDir, "index.html").replace(/\{\{([A-Z_]+)\}\}/g, (_m, name) => {
    if (!(name in values)) throw new Error(`Home page: no value for {{${name}}}`);
    return String(values[name]);
  });

  mkdirSync(join(siteDir, "media"), { recursive: true });
  cpSync(mediaDir, join(siteDir, "media"), {
    recursive: true,
    filter: (path) => !path.endsWith("share.jpg"),
  });
  const share = join(mediaDir, "share.jpg");
  if (!existsSync(share)) throw new Error("Home page: media/share.jpg is missing; run web/home/capture.mjs");
  cpSync(share, join(siteDir, "share.jpg"));
  if (licence) writeFileSync(join(siteDir, "LICENSE.txt"), licence, "utf8");
  writeFileSync(join(siteDir, "index.html"), html, "utf8");
}
