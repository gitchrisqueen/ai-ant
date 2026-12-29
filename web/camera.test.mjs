import test from "node:test";
import assert from "node:assert/strict";
import { createCamera, MAX_ZOOM } from "./camera.js";

const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} != ${b}`);

test("screen to world at several zooms and positions", () => {
  const camera = createCamera(1024, 640);
  assert.deepEqual(camera.screenToWorld(0.25, 0.5), { x: 256, y: 320 });
  for (const zoom of [1, 2, 3.5, 8]) {
    camera.reset();
    camera.zoomAt(0.5, 0.5, zoom);
    const centre = camera.screenToWorld(0.5, 0.5);
    near(centre.x, 512, `centre x at ${zoom}`);
    near(centre.y, 320, `centre y at ${zoom}`);
    const corner = camera.screenToWorld(0, 0);
    near(corner.x, 512 - 512 / zoom, `left edge at ${zoom}`);
    near(corner.y, 320 - 320 / zoom, `top edge at ${zoom}`);
    for (const [fx, fy] of [[0, 0], [0.3, 0.8], [1, 1]]) {
      const world = camera.screenToWorld(fx, fy);
      const back = camera.worldToScreen(world.x, world.y);
      near(back.x, fx, `round trip x at ${zoom}`);
      near(back.y, fy, `round trip y at ${zoom}`);
    }
  }
});

test("zoom keeps the point under the pointer, within the limits and the world", () => {
  const camera = createCamera(1024, 640);
  for (const factor of [1.5, 2, 2, 0.5]) {
    const before = camera.screenToWorld(0.7, 0.2);
    camera.zoomAt(0.7, 0.2, factor);
    const after = camera.screenToWorld(0.7, 0.2);
    near(after.x, before.x, `x at ${camera.zoom}`);
    near(after.y, before.y, `y at ${camera.zoom}`);
  }
  camera.zoomAt(1, 1, 100);
  assert.equal(camera.zoom, MAX_ZOOM);
  assert.ok(MAX_ZOOM >= 8);
  camera.pan(-10, -10); // far past the bottom right corner
  assert.deepEqual(camera.screenToWorld(1, 1), { x: 1024, y: 640 });
  camera.pan(10, 10);
  assert.deepEqual(camera.screenToWorld(0, 0), { x: 0, y: 0 });
  camera.zoomAt(0.5, 0.5, 0.0001);
  assert.equal(camera.zoom, 1);
  assert.deepEqual({ ...camera.view }, { x: 0, y: 0, w: 1024, h: 640 });
});

test("reveal brings a world point into view", () => {
  const camera = createCamera(1024, 640);
  camera.zoomAt(0, 0, 8);
  camera.reveal(900, 600);
  const at = camera.worldToScreen(900, 600);
  assert.ok(at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1, JSON.stringify(at));
});
