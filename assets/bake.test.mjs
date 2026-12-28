import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SHEETS, PAGE_SHEETS, sheetPixels, sheetsModule } from "./bake.mjs";

test("web/sheets.js carries the committed sheets", () => {
  assert.equal(readFileSync(new URL("../web/sheets.js", import.meta.url), "utf8"), sheetsModule());
});

test("every sheet the page carries fits its grid", () => {
  for (const name of PAGE_SHEETS) {
    const { size, cols, cells } = SHEETS[name];
    const header = readFileSync(new URL(`./${name}.webp`, import.meta.url));
    assert.equal(header.toString("latin1", 0, 4), "RIFF", name);
    assert.equal(header.toString("latin1", 12, 16), "VP8L", `${name} is lossless`);
    // VP8L stores width and height minus one in 14 bits each
    const bits = header.readUInt32LE(21);
    assert.equal((bits & 0x3fff) + 1, cols * size * 2, `${name} width`);
    assert.equal(((bits >> 14) & 0x3fff) + 1, Math.ceil(cells.length / cols) * size, `${name} height`);
  }
});

test("baking a sheet twice gives the same pixels, and leaves cell edges empty", () => {
  const first = sheetPixels(SHEETS.field);
  assert.deepEqual(first.rgb, sheetPixels(SHEETS.field).rgb);
  const { size, cols } = SHEETS.field;
  for (let y = 0; y < first.height; y += size) {
    for (let x = 0; x < cols * size; x++) {
      assert.equal(first.rgb[(y * first.width + cols * size + x) * 3], 0, `coverage at ${x},${y}`);
    }
  }
});
