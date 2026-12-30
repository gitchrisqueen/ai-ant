import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createSpiderLayer, createSpiderWatch, spiderLine } from "./spider.js";

// The JavaScript stand-in has no spider, so the runs below need the built engine.
const wasm = fileURLToPath(new URL("../build/ant.wasm", import.meta.url));
const skip = existsSync(wasm) ? false : "needs ./dev wasm";
const engine = skip ? null : await (await import("../scenarios/host.mjs")).loadEngine(readFileSync(wasm));
const source = (name) => readFileSync(new URL(name, import.meta.url), "utf8");

// A status line that keeps every text it was given
const element = () => {
  const texts = [];
  return {
    texts,
    set textContent(v) { texts.push(v); },
    get textContent() { return texts.at(-1) ?? ""; },
    classList: { toggle() {} },
  };
};
const page = () => {
  const [line, said, key] = [element(), element(), element()];
  return { line, said, watch: createSpiderWatch({ line, said, key, maxAnts: 5000 }) };
};
const size = { width: 1024, height: 640, maxAnts: 5000, colonies: 1, brain0: 0, brain1: 0 };
const colony = () => engine.create({ seed: 1155, ...size });

// As the page does it: one tick at a time, and the moods when the world is copied out
function run(watch, world, ticks, from = 0) {
  let tick = from;
  while (tick < from + ticks && watch.out(world)) {
    tick = Number(world.step(1));
    watch.tick(world, tick);
  }
  watch.sync(world, tick);
  return tick;
}

const one = (records, extra = {}) => ({ count: 1, records, released: 1, killed: 0, eaten: 0, ...extra });

test("the line says only what the engine reports", () => {
  assert.equal(spiderLine(one([1, 0, 0, 0, 1, 1, 0, 0])), "The spider is hunting. It has eaten no ants.");
  const held = one([1, 0, 0, 0, 1, 2, 9, 1], { eaten: 1 });
  assert.equal(spiderLine(held), "The spider is held by 9 ants. It has eaten 1 ant.");
  const gone = { count: 0, records: [], released: 1 };
  assert.equal(spiderLine({ ...gone, killed: 1, eaten: 3 }), "The ants killed the spider. It had eaten 3 ants.");
  assert.equal(spiderLine({ ...gone, killed: 0, eaten: 7 }), "The spider is gone. It ate at least 7 ants.");
  assert.equal(spiderLine({ ...gone, released: 3, killed: 1, eaten: 4 }),
    "No spider is left. The ants killed 1 of 3. The spiders ate at least 4 ants.");
});

test("a world with no spider is never read", () => {
  const world = new Proxy({}, { get: (_, name) => assert.fail(`read ${String(name)}`) });
  const { line, watch } = page();
  watch.tick(world, 1);
  watch.sync(world, 1);
  assert.equal(watch.out(world), false);
  assert.equal(watch.view(world), null);
  assert.equal(line.texts.length, 0);
});

test("with no spider the drawing touches nothing", () => {
  const canvas = new Proxy({}, { get: (_, name) => assert.fail(`used ${String(name)}`) });
  createSpiderLayer(canvas).update({ spiders: null });
});

test("a released spider is followed to its end, and read out twice", { skip }, () => {
  const { line, said, watch } = page();
  const world = colony();
  assert.equal(world.input(6, 300, 200, 1), true);
  watch.released(world, 0);
  assert.match(line.textContent, /^The spider /);
  assert.ok(watch.view(world));
  run(watch, world, 2700);
  assert.equal(watch.out(world), false, "a spider leaves within 90 s");
  assert.match(line.textContent, /(gone|killed the spider)/);
  assert.deepEqual(said.texts, ["A spider is on the field.", line.textContent]);
  world.free();
});

// Checked against the deaths the engine counts: nobody else dies in the first seconds. 40 ants, all sent
// out and none born, a spider 40 units from their nest is the scenario spider-group, where the ants mostly win.
test("the ants eaten and the kill are the engine's own numbers", { skip }, () => {
  const stats = new Float32Array(20);
  const things = new Float32Array(3000);
  let kills = 0;
  for (const seed of [101, 102, 103, 104]) {
    const { line, watch } = page();
    const world = engine.create({ seed, ...size, maxAnts: 40 });
    assert.equal(world.set(0, 8, 40), true);
    assert.equal(world.set(0, 5, 1), true);
    const angle = ((seed % 8) * Math.PI) / 4;
    const n = world.readThings(things);
    let nest = 0;
    while (nest < n && things[nest * 5] !== 3) nest++;
    world.readStats(0, stats);
    const before = stats[7];
    const x = things[nest * 5 + 1] + 40 * Math.cos(angle);
    assert.equal(world.input(6, x, things[nest * 5 + 2] + 40 * Math.sin(angle), 1), true);
    watch.released(world, 0);
    run(watch, world, 2700);
    world.readStats(0, stats);
    if (world.readSpiderKills() === 1) {
      kills++;
      const eaten = stats[7] - before;
      const said = eaten === 0 ? "no ants" : eaten === 1 ? "1 ant" : `${eaten} ants`;
      assert.equal(line.textContent, `The ants killed the spider. It had eaten ${said}.`);
    }
    world.free();
  }
  assert.ok(kills > 0, "no spider was killed, so nothing was compared");
});

test("a second release while one is out counts both", { skip }, () => {
  const { line, said, watch } = page();
  const world = colony();
  for (const x of [100, 900]) {
    assert.equal(world.input(6, x, 100, 1), true);
    watch.released(world, 0);
  }
  assert.match(line.textContent, /^2 spiders are out\./);
  assert.equal(said.texts.length, 1);
  run(watch, world, 2700);
  assert.match(line.textContent, /(of 2\.|all 2 spiders)/);
  assert.equal(said.texts.length, 2);
  world.free();
});

test("a refused spider is explained", { skip }, () => {
  const { watch } = page();
  const world = colony();
  assert.equal(world.input(2, 100, 100, 30), true);
  assert.equal(world.input(6, 100, 100, 1), false);
  assert.equal(watch.refusal(world), "A spider cannot be put inside a wall.");
  for (let i = 0; i < 8; i++) assert.equal(world.input(6, 500, 100, 1), true);
  assert.equal(world.input(6, 500, 100, 1), false);
  assert.match(watch.refusal(world), /^8 spiders are out already\./);
  world.free();
});

test("the page has the tool and wires it", () => {
  const app = source("./app.js");
  assert.match(source("./index.html"), /class="tool-btn edits-run" data-tool="spider"/);
  assert.match(app, /spider: 6,/);
  assert.match(app, /ev\.key === "8"\) setTool\("spider"\)/);
  // A click releases one: a drag and a held Enter do not
  assert.match(app, /if \(state\.tool === "spider"\) return;/);
  assert.match(app, /state\.tool !== "inspect" && state\.tool !== "spider"/);
  // A visitor's release and a replayed one are both followed
  assert.equal(app.match(/spiders\.released\(state\.world/g).length, 2);
  // The stand-in: off, and it says why
  assert.match(app, /loaded\.isStandin\) \{[^}]*"spider"\) b\.disabled = true;[^}]*NO_STANDIN/);
  // Both drawing paths: WebGL2, and Canvas 2D without a graphics card
  assert.equal(source("./renderer.js").match(/spiders\.update\(frame\)/g).length, 2);
});
