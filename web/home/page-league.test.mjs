// The built home page shows a winner for each of the five league tasks. build-home.mjs leaves the table empty when
// arena/league/standings.json cannot be read, so without this test such a page could be released.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildSite } from "../build-site.mjs";

test("the built home page has five league rows, each with a name and a time", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ai-ant-league-page-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  await buildSite({ buildDir: dir, siteDir: join(dir, "site"), singleHtmlPath: join(dir, "ai-ant.html") });
  const html = readFileSync(join(dir, "site", "index.html"), "utf8");
  const [, head, body] = html.match(/<caption>([^<]*)<[^]*?<tbody>([^]*?)<\/tbody>/);
  assert.match(head, /, \d{4}-\d{2}-\d{2}$/);
  const rows = body.match(/<tr>.*?<\/tr>/gs);
  assert.equal(rows.length, 5);
  for (const row of rows) assert.match(row, /<td>[^<]+(<br>[^<]+)*<\/td><td>\d+(<br>\d+)*<\/td>/);
  assert.ok(!body.includes("nobody yet"));
});
