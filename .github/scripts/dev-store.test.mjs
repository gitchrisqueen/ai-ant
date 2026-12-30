// ./dev keeps Blood's results in the checkout, and can be told not to. Docker is a stand-in that prints its arguments.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";

test("./dev gives Blood a store under build/, unless AI_ANT_BLOOD_STORE is off", () => {
  const root = mkdtempSync(join(tmpdir(), "ai-ant-store-"));
  try {
    cpSync("dev", join(root, "dev"));
    writeFileSync(join(root, "docker"), '#!/bin/sh\ncase "$1" in images) echo image ;; info) echo 2 ;; *) echo "$@" ;; esac\n');
    chmodSync(join(root, "docker"), 0o755);
    const check = (store) => {
      const env = { ...process.env, PATH: root + delimiter + process.env.PATH, AI_ANT_BLOOD_STORE: store };
      const run = spawnSync("./dev", ["check"], { cwd: root, env, encoding: "utf8" });
      assert.equal(run.status, 0, run.stderr);
      return run.stdout;
    };
    assert.doesNotMatch(check("off"), /BLOOD_DB|HOME=/);
    assert.equal(existsSync(join(root, "build")), false);
    // Under /work, or with BLOOD_DB, Blood 0.0.25 refuses the store as part of the checkout.
    const given = check("");
    assert.match(given, /-v \S+\/build\/blood-cache:\/blood-cache -e HOME=\/blood-cache /);
    assert.doesNotMatch(given, /BLOOD_DB/);
    assert.ok(existsSync(join(root, "build", "blood-cache")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
