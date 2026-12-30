// A closing brace lost in a merge switches off every rule after it, and no other test sees that.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("every block in styles.css is closed, and no rule sits inside another", () => {
  const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
  const plain = css.replace(/\/\*[\s\S]*?\*\/|"[^"\n]*"/g, (text) => text.replace(/[^\n]/g, " "));
  const open = [];
  plain.split("\n").forEach((line, i) => {
    for (const mark of line.match(/[{}]/g) ?? []) {
      if (mark === "}") {
        assert.ok(open.length, `line ${i + 1} closes a block that was never opened`);
        open.pop();
        continue;
      }
      const outer = open.at(-1);
      assert.ok(!outer || outer.text.startsWith("@"), `line ${i + 1} opens a block inside the rule of line ${outer?.line}`);
      open.push({ line: i + 1, text: line.trim() });
    }
  });
  assert.deepEqual(open, [], "a block is never closed");
});
