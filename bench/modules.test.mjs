import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the speed page's list holds every module and name that its files import, in order", () => {
  const list = read("bench/build.mjs").match(/const MODULES = \[([\s\S]*?)\n\];/)[1];
  const modules = [...list.matchAll(/\["(\.\/[\w-]+\.js)", "([^"]+)", \[([^\]]*)\]\]/g)]
    .map(([, id, file, names]) => ({ id, file, names: [...names.matchAll(/"(\w+)"/g)].map(([, name]) => name) }));
  assert.ok(modules.length > 10);
  const before = new Map();
  for (const { id, file, names } of modules) {
    for (const [, wanted, from] of read(file).matchAll(/^import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/gm)) {
      assert.ok(before.has(from), `${file} imports ${from}, which must come before it in the list`);
      for (const name of wanted.split(",").map((part) => part.trim().split(" as ")[0]).filter(Boolean)) {
        assert.ok(before.get(from).includes(name), `${file} imports ${name} from ${from}: add the name to the list`);
      }
    }
    before.set(id, names);
  }
});
