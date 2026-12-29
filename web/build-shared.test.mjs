// An arena module may import a page module: the build moves the path and keeps the order in the single file.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { assembleSingleHtml, collectModules, toSiteImports } from "./build-site.mjs";

test("an import of a page module is rewritten for the site, and nothing else is", () => {
  assert.equal(toSiteImports('import { A } from "../web/a.js";\n'), 'import { A } from "../a.js";\n');
  assert.equal(toSiteImports('import { A } from "./a.js";\n// ../web/a.js\n'), 'import { A } from "./a.js";\n// ../web/a.js\n');
});

test("a second root is walked like the first: a shared module comes once, before both", () => {
  const dir = mkdtempSync(join(tmpdir(), "ai-ant-roots-"));
  try {
    mkdirSync(join(dir, "arena"));
    writeFileSync(join(dir, "a.js"), "export const A = 1;\n");
    writeFileSync(join(dir, "app.js"), 'import { A } from "./a.js";\nconsole.log(A);\n');
    writeFileSync(join(dir, "arena", "setup.js"), 'import { A } from "../a.js";\nexport const B = A;\n');
    const modules = collectModules(dir, ["./arena/setup.js", "./app.js"]);
    assert.deepEqual(modules.map((m) => m.id), ["./a.js", "./arena/setup.js", "./app.js"]);
    const html = assembleSingleHtml({
      htmlTemplate: '<script type="module" src="./app.js"></script>',
      cssText: "",
      modules,
      setup: "./arena/setup.js",
    });
    assert.ok(html.indexOf("__AI_ANT_ARENA_SETUP__ =") < html.indexOf('__mods["./app.js"] ='));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
