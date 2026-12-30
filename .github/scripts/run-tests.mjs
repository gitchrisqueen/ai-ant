// Runs every JavaScript test file in the repository, found by name, and fails if there are none.
// The Arena engine test needs build/ant.wasm: run ./dev wasm first.
// --without-tools leaves out the tests under tools/ and .github/. CI passes it when nothing they read changed.
import { execFileSync, spawnSync } from "node:child_process";
import { availableParallelism } from "node:os";

const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--without-tools")) {
  console.error("usage: run-tests.mjs [--without-tools]");
  process.exit(2);
}

const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
  .split("\0")
  .filter((file) => /\.test\.(js|mjs|cjs)$/.test(file))
  .filter((file) => !(args.includes("--without-tools") && /^(tools|\.github)\//.test(file)));

if (files.length === 0) {
  console.error("no test files found");
  process.exit(1);
}
console.log(`running ${files.length} test files:\n  ${files.join("\n  ")}`);
// One test file per core. Node's own default leaves one core idle.
const atOnce = `--test-concurrency=${availableParallelism()}`;
process.exit(spawnSync(process.execPath, ["--test", atOnce, ...files], { stdio: "inherit" }).status ?? 1);
