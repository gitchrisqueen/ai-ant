import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildSite } from "./build-site.mjs";

test("buildSite publishes the league standings when the file exists, byte for byte", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "ai-ant-standings-"));
  try {
    const arenaDir = join(tmp, "arena");
    mkdirSync(join(arenaDir, "league"), { recursive: true });
    const arena = resolve(dirname(fileURLToPath(import.meta.url)), "..", "arena");
    for (const file of ["index.js", "scoring/rules.mjs"]) cpSync(join(arena, file), join(arenaDir, file));
    const siteDir = join(tmp, "site");
    const published = join(siteDir, "simulation", "standings.json");
    const build = () => buildSite({ arenaDir, buildDir: tmp, siteDir, singleHtmlPath: join(tmp, "out.html") });
    await build();
    assert.equal(existsSync(published), false);
    writeFileSync(join(arenaDir, "league", "standings.json"), '{"rows":[]}\n');
    await build();
    assert.equal(readFileSync(published, "utf8"), '{"rows":[]}\n');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
