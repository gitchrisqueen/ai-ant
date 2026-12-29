// An arena module may import a page module: the build moves the path and keeps the order in the single file.
import test from "node:test";
import assert from "node:assert/strict";

import { assembleSingleHtml, toSiteImports } from "./build-site.mjs";

test("an import of a page module is rewritten for the site, and nothing else is", () => {
  assert.equal(toSiteImports('import { A } from "../web/a.js";\n'), 'import { A } from "../a.js";\n');
  assert.equal(toSiteImports('import { A } from "./a.js";\n// ../web/a.js\n'), 'import { A } from "./a.js";\n// ../web/a.js\n');
});

test("the single file places a page module before the arena module that imports it, once", () => {
  const html = assembleSingleHtml({
    htmlTemplate: '<script type="module" src="./app.js"></script>',
    cssText: "",
    modules: [
      { id: "./a.js", src: "export const A = 1;", exports: ["A"] },
      { id: "./app.js", src: 'import { A } from "./a.js";\nconsole.log(A);', exports: [] },
    ],
    setupSources: [{ name: "setup.js", source: 'import { A } from "../a.js";\nexport const B = A;' }],
  });
  assert.equal(html.split('__mods["./a.js"] =').length, 2);
  assert.ok(html.indexOf('__mods["./a.js"] =') < html.indexOf('__mods["./arena/setup.js"] ='));
});
