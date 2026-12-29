// Runs the release workflow's own "attach the files" script against a stand-in for gh.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const workflow = readFileSync(new URL("../../.github/workflows/release.yml", import.meta.url), "utf8");
const step = workflow.slice(workflow.indexOf("- name: Attach the files to the GitHub Release"), workflow.indexOf("# Off unless the owner"));
const script = step.slice(step.indexOf("run: |\n") + 7).replace(/^ {10}/gm, "");

const sum = (text) => `${createHash("sha256").update(text).digest("hex")}  ai-ant.html\n`;

// `attached` maps asset names to their contents. Uploads are recorded, and refuse to replace a file.
const FAKE_GH = `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
const attached = JSON.parse(fs.readFileSync("attached.json", "utf8"));
const [, verb, , ...rest] = process.argv.slice(2);
if (verb === "view") console.log(Object.keys(attached).join("\\n"));
if (verb === "download") {
  const name = rest[rest.indexOf("--pattern") + 1], dir = rest[rest.indexOf("--dir") + 1];
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), attached[name]);
}
if (verb === "upload") {
  for (const file of rest) {
    const name = path.basename(file);
    if (file.startsWith("--") || name in attached) process.exit(9);
    attached[name] = fs.readFileSync(file, "utf8");
  }
  fs.writeFileSync("attached.json", JSON.stringify(attached));
}
`;

function attach(attached, built = "rebuilt") {
  const dir = mkdtempSync(join(tmpdir(), "attach-"));
  writeFileSync(join(dir, "gh"), FAKE_GH);
  chmodSync(join(dir, "gh"), 0o755);
  writeFileSync(join(dir, "attached.json"), JSON.stringify(attached));
  writeFileSync(join(dir, "ai-ant.html"), built);
  writeFileSync(join(dir, "ai-ant.html.sha256"), sum(built));
  const run = spawnSync("bash", ["-e", "-c", script], { cwd: dir, encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH}`, TAG: "v0.1.0" } });
  return { status: run.status, output: run.stdout + run.stderr, after: JSON.parse(readFileSync(join(dir, "attached.json"), "utf8")) };
}

test("only missing release files are added, and the checksum matches the attached page", () => {
  assert.doesNotMatch(script, /--clobber/);
  const fresh = attach({});
  assert.deepEqual(fresh.after, { "ai-ant.html": "rebuilt", "ai-ant.html.sha256": sum("rebuilt") });

  const both = { "ai-ant.html": "old", "ai-ant.html.sha256": sum("old") };
  assert.deepEqual(attach(both).after, both);

  const pageOnly = attach({ "ai-ant.html": "old" });
  assert.equal(pageOnly.status, 0, pageOnly.output);
  assert.deepEqual(pageOnly.after, both);

  const sumOnly = attach({ "ai-ant.html.sha256": sum("rebuilt") });
  assert.equal(sumOnly.status, 0, sumOnly.output);
  assert.equal(sumOnly.after["ai-ant.html"], "rebuilt");
});

test("a checksum that the rebuild cannot match fails the run and changes nothing", () => {
  const result = attach({ "ai-ant.html.sha256": sum("old") });
  assert.notEqual(result.status, 0);
  assert.match(result.output, /Nothing was changed/);
  assert.deepEqual(result.after, { "ai-ant.html.sha256": sum("old") });
});
