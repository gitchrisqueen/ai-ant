import test from "node:test";
import assert from "node:assert/strict";
import { loadEngine } from "./standin.js";
import { applyActions } from "./strategist-apply.js";
import { createDecisionRecorder, commandsAt } from "./strategist/record.js";

const config = { seed: 1155, width: 1024, height: 640, maxAnts: 500, colonies: 2, brain0: 0, brain1: 1 };

async function run(recording, ticks, live = () => {}) {
  const engine = await loadEngine();
  const world = engine.create(config);
  for (let tick = 0; tick < ticks; tick++) {
    for (const c of commandsAt(recording, tick)) world.set(c.colony, c.key, c.value);
    live(world, tick);
    world.step(1);
  }
  return world.hash();
}

test("a command is recorded at the tick it was set, so a replay gives the same world", async () => {
  const recorder = createDecisionRecorder({ model: "test" });
  // The statistics were read at tick 60; the answer arrives and is set at tick 150.
  const recordedHash = await run({ applied: [] }, 600, (world, tick) => {
    if (tick !== 150) return;
    const applied = applyActions({
      world,
      colony: 0,
      tick,
      decisionIndex: null,
      recorder,
      actions: [
        { tool: "set_foragers", value: 0.2 },
        { tool: "set_scent", value: 9 },
        { tool: "launch", value: 1 },
      ],
    });
    assert.deepEqual(applied.map((a) => [a.key, a.appliedTick]), [[5, 150]]);
  });

  const log = recorder.exportLog();
  assert.equal(await run(log, 600), recordedHash);
  const atStatsTick = { ...log, applied: log.applied.map((a) => ({ ...a, appliedTick: 60 })) };
  assert.notEqual(await run(atStatsTick, 600), recordedHash);
});
