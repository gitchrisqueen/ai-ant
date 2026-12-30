import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createSpiderLayer, createSpiderWatch, MARKS, mix, SOFT, spiderLine } from "./spider.js";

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
  };
};
const page = () => {
  const [line, said] = [element(), element()];
  return { line, said, watch: createSpiderWatch({ line, said, maxAnts: 5000 }) };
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
    "The ants killed 1 of 3 spiders. At least 4 ants eaten.");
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
  assert.equal(line.textContent, MARKS);
  assert.ok(watch.view(world));
  run(watch, world, 2700);
  assert.equal(watch.out(world), false, "a spider leaves within 90 s");
  assert.match(line.textContent, /(gone|killed the spider)/);
  assert.deepEqual(said.texts, ["A spider is on the field.", line.textContent]);
  // The end stays, long after the ants have calmed down
  const end = line.textContent;
  watch.sync(world, 100000);
  assert.equal(line.textContent, end);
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
  watch.sync(world, 90);
  assert.match(line.textContent, /^2 spiders are out\./);
  assert.equal(said.texts.length, 1);
  run(watch, world, 2700);
  assert.match(line.textContent, /(of 2 spiders|all 2 spiders)/);
  assert.equal(said.texts.length, 2);
  world.free();
});

test("the two marks are explained once, at the first release", { skip }, () => {
  const { line, watch } = page();
  for (const [first, expected] of [[true, MARKS], [false, "The spider is looking for ants. It has eaten no ants."]]) {
    const world = colony();
    assert.equal(world.input(6, 100, 100, 1), true);
    watch.released(world, 0);
    watch.sync(world, 89);
    assert.equal(line.textContent, expected, `first: ${first}`);
    watch.sync(world, 90);
    assert.equal(line.textContent, "The spider is looking for ants. It has eaten no ants.");
    world.free();
  }
});

// Two lines of 13 px on a 390 px phone. The pictures in the pull request show it; this holds the length.
test("the line stays short enough for two lines on a phone", () => {
  const texts = [MARKS];
  for (const state of [0, 1, 2]) {
    for (const [count, released] of [[1, 1], [1, 8], [8, 8]]) {
      texts.push(spiderLine({ count, released, records: [1, 0, 0, 0, 1, state, 24, 0], killed: 0, eaten: 64 }));
    }
  }
  for (const killed of [0, 1, 7, 8]) texts.push(spiderLine({ count: 0, records: [], released: 8, killed, eaten: 64 }));
  texts.push(spiderLine({ count: 0, records: [], released: 1, killed: 1, eaten: 8 }));
  for (const text of texts) assert.ok(text.length <= 62, `${text.length}: ${text}`);
});

test("the line is on the field, takes no clicks and keeps clear of the overview", () => {
  const html = source("./index.html");
  const frame = html.slice(html.indexOf('<div class="stage-frame">'), html.indexOf('<div id="watch-foot"'));
  assert.match(frame, /id="spider-status"/);
  const rule = source("./styles.css").match(/\n\.stage-frame > #spider-status \{([^}]*)\}/)[1];
  for (const part of ["position: absolute", "left: 8px", "bottom: 8px", "pointer-events: none", "font-size: 13px",
    "-webkit-line-clamp: 2", "max-width: calc(100% - min(160px, 30%) - 26px)"]) assert.ok(rule.includes(part), part);
});

// WCAG contrast of the lighter end of the body against the field's ground, in both themes
test("the shaded body stands out from the ground", () => {
  const light = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const css = source("./styles.css");
  const grounds = [...source("./renderer.js").matchAll(/ground: hex\("(#[0-9A-Fa-f]{6})"\)/g)].map((m) => m[1]);
  [css.match(/:root \{[^}]*\}/)[0], css.match(/\[data-theme="dark"\] \{[^}]*\}/)[0]].forEach((block, i) => {
    const colour = (name) => block.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))[1];
    for (const end of [colour("ink"), mix(colour("ink"), colour("panel"), SOFT)]) {
      const [a, b] = [light(end), light(grounds[i])].sort((x, y) => y - x);
      assert.ok((a + 0.05) / (b + 0.05) >= 3, `${end} on ${grounds[i]}`);
    }
  });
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
