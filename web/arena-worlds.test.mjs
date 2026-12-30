// The Arena's four worlds (issue 80). Needs build/ant.wasm: run ./dev wasm first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as arena from "../arena/index.js";
import { loadArenaEngine } from "../arena/loader.mjs";
import { createCamera } from "./camera.js";
import { createWatch } from "./arena-match.js";
import { createRound, matchWinner, renderRounds } from "./arena-rounds.js";
import { buckets, createRouteCount } from "./arena-route.js";
import { WORLDS, WORLD_TICKS, checkEvents, padScent, routes, unreachable, withEvents } from "./arena-worlds.js";

const { module } = await loadArenaEngine();
const DEFAULT = arena.checkEntry(readFileSync(new URL("../arena/entries/default-rules.json", import.meta.url), "utf8")).entry;
const world = (id) => WORLDS.find((w) => w.id === id);
const play = (round) => {
  while (!round.step(600).done);
  return round.result();
};

test("the same seed gives the same events, another seed other ones", () => {
  assert.deepEqual(WORLDS.map((w) => w.name), ["Meadow", "Far side", "Two routes", "Feast and famine"]);
  for (const w of WORLDS) {
    assert.deepEqual(w.events(7), w.events(7), w.id);
    assert.notDeepEqual(w.events(7), w.events(8), w.id);
    assert.ok(w.events(7).every((e) => e.at >= 0 && e.at < WORLD_TICKS), w.id);
  }
});

test("an unknown kind of event is refused, and so is one without its numbers", () => {
  assert.throws(() => checkEvents([{ at: 0, kind: "hunter", x: 1, y: 1 }]), /unknown world event: hunter/);
  assert.throws(() => checkEvents([{ at: 0, kind: "toString", x: 1, y: 1 }]), /unknown world event/);
  assert.throws(() => checkEvents([{ at: 0, kind: "food", x: 1, y: 1 }]), /needs/);
  assert.throws(() => withEvents(module, [{ at: 0, kind: "leaf" }]), /unknown world event/);
});

test("every heap can be reached from both nests, before and after each wall event, for 200 seeds", () => {
  for (const w of WORLDS) {
    for (let seed = 1; seed <= 200; seed++) assert.deepEqual(unreachable(w.events(seed)), [], `${w.id}, seed ${seed}`);
  }
  // And the check finds a shut wall
  const shut = [{ at: 0, kind: "food", x: 320, y: 200, amount: 9 }];
  for (let y = 0; y <= 400; y += 14) shut.push({ at: 5, kind: "wall", x: 240, y, radius: 9 });
  assert.deepEqual(unreachable(shut).map((f) => [f.nest, f.tick]), [[0, 5]]);
});

test("events reach the world at their ticks, however it is stepped", () => {
  const events = [
    { at: 0, kind: "clear", x: 320, y: 200, radius: 1000 },
    { at: 5, kind: "food", x: 50, y: 50, amount: 100 },
    { at: 9, kind: "clear", x: 320, y: 200, radius: 1000 },
  ];
  const heaps = (w) => {
    const things = new Float32Array(64 * 5);
    const count = w.readThings(things);
    return Array.from({ length: count }, (_, i) => things[i * 5]).filter((kind) => kind === 1).length;
  };
  const made = () => withEvents(module, events).create({ seed: 1, width: 640, height: 400, maxAnts: 500, colonies: 2 });
  const slow = made();
  const seen = [heaps(slow)];
  for (let tick = 1; tick <= 10; tick++) {
    slow.step(1);
    seen.push(heaps(slow));
  }
  assert.deepEqual(seen, [0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0]);
  const fast = made();
  assert.equal(fast.step(10), 10);
  assert.equal(fast.hash(), slow.hash());
  slow.free();
  fast.free();
});

test("a round in a world repeats, and is the same match when it is watched", () => {
  const spec = { seed: 3, world: world("far-side") };
  const round = createRound(arena, module, [DEFAULT, null], spec);
  assert.equal(round.spec.ticks, WORLD_TICKS);
  assert.deepEqual([round.spec.width, round.spec.height, round.spec.worldSettings], [640, 400, { 2: 0 }]);
  const first = play(round);
  assert.equal(play(createRound(arena, module, [DEFAULT, null], spec)).hash, first.hash);
  const watch = createWatch(arena, round.engine, ...round.entries, round.spec);
  watch.world.step(WORLD_TICKS);
  assert.equal(watch.result().ant_hash, first.hash);
  watch.cancel();
  assert.deepEqual([first.sides[1].ants, first.sides[1].food, first.sides[1].brood], [0, 0, 0]);
});

test("a solo round of Two routes counts the loads by gap, and counting changes nothing", () => {
  const spec = { seed: 3, world: world("two-routes") };
  const counted = play(createRound(arena, module, [DEFAULT, null], spec));
  const { closes, near } = routes(3);
  assert.equal(counted.route.closes, closes);
  assert.ok(near > 0);
  assert.ok(counted.route.loads.length > 100, `${counted.route.loads.length} loads`);
  // The first round against a rival has no count
  assert.equal(play(createRound(arena, module, [DEFAULT, DEFAULT], spec)).route, undefined);
});

test("a load counts when an ant that came through a gap puts it down at its nest", () => {
  const count = createRouteCount({ near: 100, far: 375, closes: 50 });
  const ant = (x, y, state) => ({
    readAnts(out) {
      out.set([x, y, 0, state, 0, 0, 0, 1]);
      return 1;
    },
  });
  for (const [x, y, state] of [[300, 100, 0], [320, 100, 1], [239, 105, 1], [170, 200, 1], [160, 200, 0]]) {
    count.look(ant(x, y, state), 4);
  }
  // A load picked up and put down on the near side of the wall came through no gap
  for (const [x, y, state] of [[150, 200, 1], [160, 200, 0]]) count.look(ant(x, y, state), 700);
  assert.deepEqual(count.loads, [{ tick: 4, gap: "near" }]);
  assert.deepEqual(buckets([...count.loads, { tick: WORLD_TICKS, gap: "far" }]).map((b) => b.join()).filter((b) => b !== "0,0"),
    ["1,0", "0,1"]);
});

test("the winner is who wins more worlds; equal is a draw", () => {
  const lead = (...sides) => matchWinner(sides.map((side) => ({ side })));
  assert.equal(lead("a", "a", "a", "b").side, "a");
  assert.equal(lead("b", null, null, null).side, "b");
  assert.deepEqual(lead("a", "b", null, null), { side: null, a: 1, b: 1, draws: 2 });
  assert.equal(lead("b").side, "b");
});

test("the results of several worlds name the winner by worlds, and draw the route chart", () => {
  const element = (tag) => {
    const self = {
      tag,
      attributes: {},
      children: [],
      append: (...items) => self.children.push(...items),
      replaceChildren: (...items) => (self.children = items),
      addEventListener() {},
      setAttribute: (name, value) => (self.attributes[name] = String(value)),
    };
    return self;
  };
  const before = globalThis.document;
  globalThis.document = { createElement: element, createElementNS: (_, tag) => element(tag) };
  const side = (food) => ({ food, size: 100, lives: 1, ants: 1 });
  const round = (left, right, route) => ({ sides: [side(left), side(right)], route });
  const route = { closes: 3000, loads: [{ tick: 10, gap: "near" }, { tick: 6000, gap: "far" }] };
  // A wins the first world, B the two others
  const won = (a, b, r) => ({ name: "w", reference: round(100, 0), results: [round(a, b), round(b, a), round(a, 0, r), round(b, 0, r)] });
  const box = element("div");
  const out = renderRounds(box, { names: { a: "one", b: "two" }, seed: 1, ticks: WORLD_TICKS,
    worlds: [won(90, 50), won(50, 90), won(50, 90, route)] });
  globalThis.document = before;
  assert.equal(out.title, "B wins: two");
  const all = [];
  const walk = (node) => {
    if (typeof node === "string") return void all.push(node);
    all.push(node.textContent ?? "", node.attributes["aria-label"] ?? "");
    node.children.forEach(walk);
  };
  walk(box);
  const text = all.join("|");
  assert.match(text, /B won 2 of 3 worlds and A won 1\./);
  assert.match(text, /A alone\. Near gap closed at 1:40\. Before: 1 loads through the near gap, 0 through the far gap/);
  assert.match(text, /No ant plans, and no ant knows the map\./);
});

test("the view closes in on a smaller world, and its scent map is padded", () => {
  const camera = createCamera(1024, 640);
  camera.resize(640, 400);
  assert.deepEqual([camera.view.w, camera.view.h, camera.world.w], [640, 400, 640]);
  camera.zoomAt(1, 1, 2);
  camera.pan(-9, -9);
  assert.deepEqual([camera.view.x + camera.view.w, camera.view.y + camera.view.h], [640, 400]);
  camera.resize();
  assert.deepEqual([camera.view.w, camera.view.h], [1024, 640]);

  const own = { readField: (colony, channel, out) => (out.forEach((_, i) => (out[i] = i + 1)), out.length) };
  const out = new Uint8Array(6 * 3).fill(9);
  padScent(own, 16, 8, 6).readField(0, 0, out);
  assert.deepEqual([...out], [1, 2, 3, 4, 0, 0, 5, 6, 7, 8, 0, 0, 0, 0, 0, 0, 0, 0]);
});
