import assert from "node:assert/strict";
import { test } from "node:test";

import { createSpiderLayer } from "./spider.js";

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

test("the spiders' sheet is cleared whole, also after it was drawn zoomed out or in", () => {
  const empty = { count: 0, moodCount: 0, records: new Float32Array(0), moods: new Uint8Array(0) };
  const frame = { view: { x: 100, y: 50, w: 512 }, antCount: 0, ants: new Float32Array(0), tick: 1, theme: "light" };
  const { cleared, canvas } = sheets();
  const layer = createSpiderLayer(canvas);
  layer.update({ ...frame, spiders: empty });
  layer.update({ ...frame, spiders: null });
  assert.equal(cleared.at(-1), "1 0 0 1 0 0");
});
