#!/usr/bin/env node
// The tip under the Arena sliders: does a colony with faster ants, or with more ants outside, bring home more food?
// 0.9 against 0.1 on one slider, 10 seeds, sides swapped, at the start length of a match. The rest is default-rules.
//   ./dev wasm && node docs/research/slider-tip.mjs > docs/research/slider-tip.txt
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as arena from "../../arena/index.js";
import { loadArenaEngine } from "../../arena/loader.mjs";
import { applySliderChange } from "../../web/arena-view.js";

const { module, sha256 } = await loadArenaEngine();
const base = readFileSync(fileURLToPath(new URL("../../arena/entries/default-rules.json", import.meta.url)), "utf8");
const { ticks } = arena.DEFAULT_MATCH_OPTIONS;
console.log(`Engine ${sha256}. ${ticks} ticks.`);
for (const key of ["speed", "outside"]) {
  const setup = (value) => arena.checkEntry(applySliderChange(arena, base, key, value).text).entry;
  const high = setup(0.9), low = setup(0.1);
  let more = 0, games = 0;
  for (let seed = 101; seed <= 1010; seed += 101) {
    for (const highIsA of [true, false]) {
      const r = arena.playMatch(module, highIsA ? high : low, highIsA ? low : high, { seed });
      const [h, l] = highIsA ? [r.a, r.b] : [r.b, r.a];
      games += 1;
      if (h.foodDelivered > l.foodDelivered) more += 1;
    }
  }
  console.log(`${key}: 0.9 brought home more food than 0.1 in ${more} of ${games} matches`);
}
