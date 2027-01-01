// The options of run-tests.mjs: bad usage, and what --coverage writes, on a small repository of its own.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("run-tests.mjs", import.meta.url));
// The run around this test must not reach into the inner one: its runner's mark, its coverage folder.
const { NODE_TEST_CONTEXT, NODE_V8_COVERAGE, ...env } = process.env;
const run = (cwd, ...args) => spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: "utf8" });

test("bad usage stops before any test runs", () => {
  const twice = ["--coverage", "a", "--coverage", "b"];
  for (const args of [["--nope"], ["--coverage"], ["--coverage", "--without-tools"], twice]) {
    const result = run(process.cwd(), ...args);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stderr, /^usage: run-tests\.mjs/, args.join(" "));
    assert.equal(result.stdout, "", args.join(" "));
  }
});

test("--coverage writes lcov with relative paths, without tests, copied code and built files", (t) => {
  const root = mkdtempSync(join(tmpdir(), "ai-ant-coverage-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const others = ["web/home/vendor/copied.mjs", "build/built.mjs", "arena/test/fixture.mjs"];
  write("web/code.mjs", "export const used = () => 1;\n");
  for (const path of others) write(path, "export default 1;\n");
  const imports = ["web/code.mjs", ...others].map((path) => `import "./${path}";\n`).join("");
  write("a.test.mjs", `${imports}import { test } from "node:test";\ntest("passes", () => {});\n`);
  execFileSync("git", ["init", "-q"], { cwd: root });

  const result = run(root, "--coverage", "out/lcov.info");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /passes/);
  const measured = readFileSync(join(root, "out/lcov.info"), "utf8").match(/^SF:.*$/gm);
  assert.deepEqual(measured, ["SF:web/code.mjs"]);
});
