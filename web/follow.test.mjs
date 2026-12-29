// Following an inspected ant (issue 69). Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadArenaEngine } from "../arena/loader.mjs";
import { createFollow, followView, isTwoFingerDrag } from "./camera.js";
import { buildWorld } from "./recording.js";

const FIELD = { w: 1024, h: 640 };
const keys = { 1: 0.04, 2: 0.4, 3: 0.1, 4: 0.65, 5: 0.35, 6: 1, 7: 0.5, 9: 2 };
const start = { seed: 1155, colonies: 2, brain0: 0, brain1: 1, adults: 100, keys };
const viewAt = (zoom, x = 0, y = 0) => ({ x, y, w: FIELD.w / zoom, h: FIELD.h / zoom });
const inside = (ant, v) => ant.x >= v.x && ant.x <= v.x + v.w && ant.y >= v.y && ant.y <= v.y + v.h;
const { module: engine } = await loadArenaEngine();

/** 1,000 ticks, one frame per `speed` ticks, following the youngest ant. Returns the final hash. */
function run(speed, { zoom = 4, steps = false, following = true, check = () => {} } = {}) {
  const world = buildWorld(engine, start, { width: FIELD.w, height: FIELD.h, maxAnts: 5000 });
  const ants = new Float32Array(5000 * 8);
  const read = () => Array.from({ length: world.readAnts(ants) }, (_, i) => ants.subarray(i * 8, i * 8 + 8));
  const youngest = read().reduce((a, b) => (b[5] < a[5] ? b : a));
  const id = youngest[7];
  let view = viewAt(zoom);
  for (let tick = 0; tick < 1000; ) {
    const n = Math.min(speed, 1000 - tick);
    world.step(n);
    tick += n;
    const record = read().find((r) => r[7] === id);
    assert.ok(record, `ant ${id} is gone at tick ${tick}`);
    const ant = { x: record[0], y: record[1] };
    if (following) view = followView(ant, view, zoom, FIELD, steps);
    check(ant, view, tick);
  }
  const hash = String(world.hash());
  world.free();
  return hash;
}

test("at 1x, 4x and 16x the followed ant is in every frame, near the middle away from the edges", () => {
  for (const speed of [1, 4, 16]) {
    for (const steps of [false, true]) {
      const seen = new Set();
      run(speed, {
        steps,
        check(ant, v, tick) {
          const where = `speed ${speed}, steps ${steps}, tick ${tick}`;
          assert.ok(inside(ant, v), `${where}: out of the picture`);
          assert.ok(v.x >= 0 && v.y >= 0 && v.x + v.w <= FIELD.w && v.y + v.h <= FIELD.h, `${where}: off the field`);
          if (ant.x > v.w / 2 && ant.x < FIELD.w - v.w / 2) assert.ok(Math.abs(ant.x - v.x - v.w / 2) <= v.w / 4 + 1e-3, where);
          if (ant.y > v.h / 2 && ant.y < FIELD.h - v.h / 2) assert.ok(Math.abs(ant.y - v.y - v.h / 2) <= v.h / 4 + 1e-3, where);
          seen.add(`${Math.round(v.x)},${Math.round(v.y)}`);
        },
      });
      assert.ok(seen.size > 3, "the view never moved, so nothing was shown");
    }
  }
});

test("the view stops at the edge, does not move at 1x, and with reduced motion moves only in jumps", () => {
  const corner = followView({ x: 2, y: 638 }, viewAt(4, 300, 200), 4, FIELD, true);
  assert.deepEqual([corner.x, corner.y], [0, 480]);
  const whole = viewAt(1);
  assert.equal(followView({ x: 900, y: 600 }, whole, 1, FIELD), whole);
  const view = viewAt(4, 400, 240);
  assert.deepEqual(followView({ x: view.x + 140, y: view.y + 90 }, view, 4, FIELD, true), view);
  const jumped = followView({ x: view.x + 250, y: view.y + 80 }, view, 4, FIELD, true);
  assert.equal(jumped.x + jumped.w / 2, view.x + 250);
});

test("moving the view by hand lets go, and \"Follow ant\" brings the ant back into the picture", () => {
  const follow = createFollow();
  follow.update(7, 4);
  follow.letGo();
  assert.equal(follow.update(7, 4), "Stopped following.");
  assert.equal(follow.active, false);
  assert.equal(follow.wanted, false);
  follow.start();
  assert.equal(follow.update(7, 4), "Following ant 7.");
  const ant = { x: 800, y: 500 };
  assert.ok(inside(ant, followView(ant, viewAt(4), 4, FIELD)), "the first frame shows the ant");
});

test("following changes nothing in the world", () => {
  assert.equal(run(4), run(4, { following: false }));
});

test("starting and stopping are said once each; zooming does not let go", () => {
  const follow = createFollow();
  const said = [[7, 1], [7, 4], [7, 4], [7, 8], [7, 1], [7, 2], [-1, 2], [-1, 2]].map(([id, zoom]) => follow.update(id, zoom));
  assert.deepEqual(said.filter(Boolean), ["Following ant 7.", "Stopped following.", "Following ant 7.", "Stopped following."]);
  assert.equal(follow.wanted, true);
});

test("two fingers that move the view let go, and a pinch does not", () => {
  const from = { x: 100, y: 100, gap: 80 };
  assert.equal(isTwoFingerDrag(from, { x: 140, y: 100, gap: 84 }), true);
  assert.equal(isTwoFingerDrag(from, { x: 104, y: 103, gap: 200 }), false);
  assert.equal(isTwoFingerDrag(from, { x: 130, y: 100, gap: 140 }), false); // one finger held still
});

test("the follow button stands with the zoom buttons, and the details button deselects", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const zoomGroup = /<div class="zoom-group"[\s\S]*?<\/div>/.exec(html)[0];
  assert.match(zoomGroup, /<button type="button" id="btn-follow" class="hidden">Stop following<\/button>/);
  assert.match(html, /id="btn-clear-inspector">Deselect ant</);
});
