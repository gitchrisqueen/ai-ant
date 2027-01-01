#!/usr/bin/env node
// Builds build/bench.html: one self-contained file that times the drawing code in web/ against the
// frozen copy in bench/renderer-before.js. Open it from disk.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { wrapModule, sanitizeScriptForHtml } from "../web/build-site.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(ROOT, path), "utf8");

// [id other modules import it by, file, exports]. Order matters: dependencies first.
const MODULES = [
  ["./standin.js", "web/standin.js", ["loadEngine"]],
  ["./engine.js", "web/engine.js", [
    "WORLD_W", "WORLD_H", "FIELD_W", "FIELD_H", "ANT_STRIDE", "THING_STRIDE",
    "COLONY_SLOTS", "NEST_RECORD_LEN", "STATS_LEN", "FAMILY_RECORD_LEN", "FAMILY_MAX",
  ]],
  ["./camera.js", "web/camera.js", ["createCamera"]],
  ["./before.js", "bench/renderer-before.js", ["createRenderer"]],
  ["./sheets.js", "web/sheets.js", ["SHEETS"]],
  ["./gl.js", "web/gl.js", ["createProgram", "uniforms"]],
  ["./motion.js", "web/motion.js", ["createMotion", "antLength", "PACKED", "STRIDE_SHARE", "MAX_PHASE_STEP"]],
  ["./ground.js", "web/ground.js", ["createGroundPass"]],
  ["./harvest.js", "web/harvest.js", ["kindKey", "SECOND_FOOD"]],
  ["./hunger.js", "web/hunger.js", ["FED_WORDS", "fedState"]],
  ["./nest-kinds.js", "web/nest-kinds.js", ["familyRoot"]],
  ["./founding.js", "web/founding.js", ["COLONY_COLORS"]],
  ["./food.js", "web/food.js", ["createFoodPass", "diamondReach", "heapRadius", "MAX_GRAINS"]],
  ["./visits.js", "web/visits.js", ["SPIDER_RANGE"]],
  ["./spider.js", "web/spider.js", ["SOFT", "biters", "createSpiderLayer", "drawHealth", "marks", "mix"]],
  ["./fights.js", "web/fights.js", ["beetleNear", "createFightLayer"]],
  ["./labels.js", "web/labels.js", ["createLabels"]],
  ["./ants.js", "web/ants.js", ["createAntPass"]],
  ["./walls.js", "web/walls.js", ["createWallPass", "createWallLayer"]],
  ["./nest-scent.js", "web/nest-scent.js", ["createNestScentPass", "createNestScent2d"]],
  ["./renderer.js", "web/renderer.js", ["createRenderer"]],
  ["./bench.js", "bench/bench.js", []],
];

let commit = "unknown";
try {
  commit = execFileSync("git", ["describe", "--always", "--dirty"], { cwd: ROOT, encoding: "utf8" }).trim();
} catch {
  // Not a checkout
}

let bundle = `(() => {\n  const __mods = Object.create(null);\n  globalThis.__BENCH_COMMIT__ = ${JSON.stringify(commit)};\n`;
for (const [id, file, names] of MODULES) {
  bundle += wrapModule(id, read(file), names);
}
bundle += "})();\n";
const safe = sanitizeScriptForHtml(bundle);
new Function(safe); // what goes into the page must parse

mkdirSync(resolve(ROOT, "build"), { recursive: true });
const out = resolve(ROOT, "build", "bench.html");
writeFileSync(out, read("bench/bench.html").replace("<!--BUNDLE-->", () => `<script>\n${safe}</script>`));
console.log(`wrote ${out}\nOpen that file in a browser with a GPU and press "Run full".`);
