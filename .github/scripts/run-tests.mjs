// Runs every JavaScript test file in the repository, found by name, and fails if there are none.
// The Arena engine test needs build/ant.wasm: run ./dev wasm first.
// --without-tools leaves out the tests under tools/ and .github/. CI passes it when nothing they read changed.
// --coverage <file> also writes the line coverage of the tested JavaScript to <file>, as lcov. Run from the root, so
// that its paths are relative to it. The job `coverage` passes it, on main.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname } from "node:path";

const args = process.argv.slice(2);
let withoutTools = false;
let coverage;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--without-tools") {
    withoutTools = true;
  } else if (args[i] === "--coverage" && !coverage && args[i + 1] && !args[i + 1].startsWith("-")) {
    coverage = args[++i];
  } else {
    console.error("usage: run-tests.mjs [--without-tools] [--coverage <file>]");
    process.exit(2);
  }
}

const listing = ["ls-files", "-z", "--cached", "--others", "--exclude-standard"];
const files = execFileSync("git", listing, { encoding: "utf8" })
  .split("\0")
  .filter((file) => /\.test\.(js|mjs|cjs)$/.test(file))
  .filter((file) => !(withoutTools && /^(tools|\.github)\//.test(file)));

if (files.length === 0) {
  console.error("no test files found");
  process.exit(1);
}
console.log(`running ${files.length} test files:\n  ${files.join("\n  ")}`);
// One test file per core. Node's own default leaves one core idle.
const atOnce = `--test-concurrency=${availableParallelism()}`;
const measure = [];
if (coverage) {
  mkdirSync(dirname(coverage), { recursive: true });
  // Not counted: the tests and their fixtures, code copied from elsewhere, and built files.
  const left = ["**/*.test.{js,mjs,cjs}", "**/test/**", "web/home/vendor/**", "build/**"];
  measure.push("--experimental-test-coverage", ...left.map((glob) => `--test-coverage-exclude=${glob}`));
  // Naming a second reporter drops the default one, so name it too: Node 22 picks spec on a terminal, else tap.
  measure.push(`--test-reporter=${process.stdout.isTTY ? "spec" : "tap"}`, "--test-reporter-destination=stdout");
  measure.push("--test-reporter=lcov", `--test-reporter-destination=${coverage}`);
}
const run = spawnSync(process.execPath, ["--test", atOnce, ...measure, ...files], { stdio: "inherit" });
process.exit(run.status ?? 1);
