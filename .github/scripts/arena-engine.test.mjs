// Smoke test: the Arena plays a real match on the compiled engine. The other Arena tests use a fake one.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkEntry, playMatch } from "../../arena/index.js";
import { loadArenaEngine } from "../../arena/loader.mjs";

const entry = (name) => {
  const checked = checkEntry(readFileSync(new URL(`../../arena/entries/${name}.json`, import.meta.url), "utf8"));
  assert.ok(checked.ok, checked.error);
  return checked.entry;
};

test("a short match on build/ant.wasm runs and repeats exactly", async () => {
  // Fails, and does not skip, when the module has not been built.
  const { module } = await loadArenaEngine();
  const play = () => playMatch(module, entry("default-rules"), entry("default-network"), { seed: 101, ticks: 300 });
  const first = play();
  const second = play();
  assert.equal(first.ant_hash, second.ant_hash);
  assert.ok(first.ant_hash);
  for (const side of [first.a, first.b]) {
    assert.equal(side.rawStats[0], 300, "tick count");
    assert.ok(side.alive, "a colony is alive after 10 simulated seconds");
  }
});
