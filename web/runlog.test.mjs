import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRunLog, createReplay, runCommand } from "./runlog.js";

const wasm = fileURLToPath(new URL("../build/ant.wasm", import.meta.url));
const engine = existsSync(wasm)
  ? await (await import("../scenarios/host.mjs")).loadEngine(readFileSync(wasm))
  : await (await import("./standin.js")).loadEngine();
const config = { seed: 1155, width: 1024, height: 640, maxAnts: 5000, colonies: 2, brain0: 0, brain1: 1 };

test("replaying the run log gives the same world", () => {
  const live = engine.create(config);
  const log = createRunLog(config);
  const at = {
    0: [{ type: "set", colony: 0, key: 5, value: 0.6 }],
    120: [{ type: "input", kind: 2, x: 250, y: 220, value: 16 }],
    121: [{ type: "set", colony: 0, key: 6, value: 1.4 }, { type: "input", kind: 1, x: 300, y: 300, value: 90 }],
    400: [{ type: "input", kind: 5, x: 256, y: 320, value: 80 }],
  };
  for (let tick = 0; tick < 600; tick++) {
    for (const command of at[tick] || []) assert.equal(log.apply(live, tick, command), true);
    live.step(1);
  }
  const replay = createReplay(JSON.parse(JSON.stringify(log.commands)), 600);
  const world = engine.create(config);
  let tick = 0;
  while (tick < 600) {
    for (const command of replay.due(tick)) runCommand(world, command);
    const run = Math.min(16, replay.room(tick)); // uneven chunks, as at 16x speed
    world.step(run);
    tick += run;
  }
  assert.equal(world.hash(), live.hash());
  const without = engine.create(config);
  without.step(600);
  assert.notEqual(without.hash(), live.hash());
});
