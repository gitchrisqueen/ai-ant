// The start length of a match on the page, and links made when it was shorter. Needs build/ant.wasm: run ./dev wasm first.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import * as arena from "../arena/index.js";
import { loadArenaEngine } from "../arena/loader.mjs";
import { createWatch, decodeLink } from "./arena-match.js";
import { WORLD_TICKS } from "./arena-worlds.js";
import { SETTINGS } from "./settings.mjs";

test("the page, the guide, the command line and the league start with the same length", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const page = Number(html.match(/id="arena-ticks"[^>]* value="(\d+)"/)[1]);
  assert.deepEqual([page, SETTINGS.find((s) => s.id === "match-length").start, arena.DEFAULT_MATCH_OPTIONS.ticks],
    [WORLD_TICKS, WORLD_TICKS, WORLD_TICKS]);
});

// Made by encodeLink before the start length changed.
const OLD = [
  "#match=eyJzZWVkIjoxMDEsInRpY2tzIjo1NDAwLCJtYXhBbnRzIjo1MDAwLCJzdGFydGluZ0FkdWx0cyI6bnVsbCwid29ybGRTZ",
  "XR0aW5ncyI6e30sInJ1bGVzIjoxLCJhIjp7ImZvcm1hdCI6MSwibmFtZSI6Im9sZC1hIiwiYXV0aG9yIjoiYWktYW50IiwiYnJha",
  "W4iOjB9LCJiIjp7ImZvcm1hdCI6MSwibmFtZSI6Im9sZC1iIiwiYXV0aG9yIjoiYWktYW50IiwiYnJhaW4iOjAsInNldHRpbmdzI",
  "jp7IjUiOjAuOH19fQ",
].join("");

test("an old link of 5,400 ticks opens and plays to its own length", async () => {
  const read = decodeLink(arena, OLD);
  assert.equal(read.error, undefined);
  assert.equal(read.spec.ticks, 5400);
  const { module } = await loadArenaEngine();
  const watch = createWatch(arena, module, read.a, read.b, read.spec);
  while (!watch.result()) watch.world.step(600);
  const direct = arena.playMatch(module, read.a, read.b, read.spec);
  assert.equal(direct.ticks, 5400);
  assert.equal(watch.result().ant_hash, direct.ant_hash);
  watch.cancel();
});
