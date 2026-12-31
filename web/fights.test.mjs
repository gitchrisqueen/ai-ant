import assert from "node:assert/strict";
import { test } from "node:test";

import { beetleLine, createFightLayer } from "./fights.js";
import { createSpiderLayer } from "./spider.js";

test("the beetle's line says what the engine reported", () => {
  const out = { count: 1, holders: 0, eaten: 2, most: 0, driven: 0, released: 1 };
  assert.equal(beetleLine(out), "A beetle is out. 2 brood lost.");
  assert.equal(beetleLine({ ...out, holders: 12 }), "12 ants hold a beetle. It cannot eat. 2 brood lost.");
  const gone = { count: 0, holders: 0, eaten: 3, most: 12, driven: 1, released: 1 };
  assert.equal(beetleLine(gone), "12 ants drove a beetle off, 3 brood lost.");
  assert.equal(beetleLine({ ...gone, most: 0, driven: 0, eaten: 39 }), "The beetle is gone. At least 39 brood lost.");
});

// A canvas that only keeps the transform, and notes the one in force at each clear
function sheets() {
  const cleared = [];
  let matrix = [1, 0, 0, 1, 0, 0];
  const ctx = new Proxy({}, {
    get: (_, name) => {
      if (name === "setTransform") return (...m) => (matrix = m);
      if (name === "clearRect") return () => cleared.push(matrix.join(" "));
      if (name === "createRadialGradient") return () => ({ addColorStop() {} });
      return () => {};
    },
    set: () => true,
  });
  globalThis.document = {
    documentElement: {},
    createElement: () => ({ width: 0, height: 0, setAttribute() {}, getContext: () => ctx }),
  };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => "#000000" });
  const canvas = { width: 800, height: 500, clientWidth: 800, after() {} };
  return { cleared, canvas };
}

test("a sheet is cleared whole, also after it was drawn zoomed out or in", () => {
  const empty = { count: 0, moodCount: 0, records: new Float32Array(0), moods: new Uint8Array(0) };
  const frame = { view: { x: 100, y: 50, w: 512 }, antCount: 0, ants: new Float32Array(0), tick: 1, theme: "light" };
  for (const [layer, key] of [[createSpiderLayer, "spiders"], [createFightLayer, "fights"]]) {
    const { cleared, canvas } = sheets();
    const sheet = layer(canvas);
    sheet.update({ ...frame, [key]: empty });
    sheet.update({ ...frame, [key]: null });
    assert.equal(cleared.at(-1), "1 0 0 1 0 0", key);
  }
});
