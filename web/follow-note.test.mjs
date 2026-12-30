// The line that says a followed ant died: only the source can show where it stands without a browser.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const app = read("./app.js");
const page = read("./index.html");
const styles = read("./styles.css");

test("the line stands on the field, at every width", () => {
  const start = page.indexOf('<div class="stage-frame">');
  const frame = page.slice(start, page.indexOf("</div>\n      <section", start));
  assert.ok(frame.includes('<p id="follow-note"'), "inside the field's frame");
  const rule = styles.match(/\.stage-frame > #follow-note \{[^}]*\}/)?.[0] ?? "";
  for (const part of ["position: absolute", "top: 6px", "background: var(--panel)", "color: var(--ink)", "pointer-events: none"]) {
    assert.ok(rule.includes(part), part);
  }
  assert.match(styles, /\.stage-frame > #follow-note:empty \{\s*display: none;/);
});

test("the line says what to do next", () => {
  assert.ok(app.includes('matchMedia("(pointer: coarse)").matches ? "Tap" : "Click"'));
  assert.ok(app.includes("followNote.textContent = `Ant ${id} died. ${press} another ant to follow it.`;"));
});

test("a press that finds no ant leaves the line in place", () => {
  assert.match(app, /if \(id > 0\) \{\n\s*followNote\.textContent = "";\n\s*follow\.start\(\);/);
});
