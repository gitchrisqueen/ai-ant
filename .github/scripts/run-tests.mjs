// Runs every JavaScript test file in the repository, found by name, and fails if there are none.
// The Arena engine test needs build/ant.wasm: run ./dev wasm first.
import { execFileSync, spawnSync } from "node:child_process";

const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
  .split("\0")
  .filter((file) => /\.test\.(js|mjs|cjs)$/.test(file));

if (files.length === 0) {
  console.error("no test files found");
  process.exit(1);
}
console.log(`running ${files.length} test files:\n  ${files.join("\n  ")}`);
process.exit(spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" }).status ?? 1);
