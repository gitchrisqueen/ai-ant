// Runs the old and the new engine with default settings and fixed inputs, in one process, and compares
// their world hashes. A difference needs a higher defaultsVersion, with a new reason, in core/defaults.json.
// Limitation: it compares world hashes, so a change to what the hash covers can look like a changed default, or hide one.
// Usage: node tools/gate/defaults-check.mjs <old.wasm> <new.wasm> --old-root DIR --new-root DIR [--revert]
// --revert: the change is a proven pure revert (revert.mjs), so a difference is expected.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { BRAIN, INPUT, loadEngine } from "../../scenarios/host.mjs";

export const SEEDS = [101, 102, 103, 104, 105];
const TICKS = 3000;
const EVERY = 500;
export const WORLDS = [
  { name: "one colony, rules", options: { colonies: 1 } },
  { name: "one colony, network", options: { colonies: 1, brain0: BRAIN.NET } },
  { name: "two colonies", options: { colonies: 2, brain1: BRAIN.NET } },
];
// Tick, kind, x, y, value.
export const INPUTS = [
  [500, INPUT.ADD_FOOD, 700, 200, 400],
  // Clear of the nests, where the engine refuses a wall. The wipe's radius covers the whole world.
  [1000, INPUT.ADD_WALL, 480, 180, 20],
  [2000, INPUT.ERASE, 480, 180, 40],
  [2500, INPUT.WIPE_SCENT, 0, 0, 2000],
];

function hashes(engine, options, seed) {
  const world = engine.create({ ...options, seed });
  if (!world) throw new Error("the engine made no world");
  const out = [];
  try {
    for (let tick = 0; tick < TICKS; tick += EVERY) {
      for (const [at, ...input] of INPUTS) if (at === tick && !world.input(...input)) throw new Error(`the engine rejected input ${input.join(",")} at tick ${tick}`);
      if (world.step(EVERY) !== tick + EVERY) throw new Error(`the world did not reach tick ${tick + EVERY}`);
      out.push(String(world.hash()));
    }
  } finally {
    world.free();
  }
  return out;
}

/** The first place where the two engines differ, or null. Every world runs, so that a rejected input in any of them throws. */
export function firstDifference(oldEngine, newEngine) {
  let first = null;
  for (const { name, options } of WORLDS) {
    for (const seed of SEEDS) {
      const a = hashes(oldEngine, options, seed);
      const b = hashes(newEngine, options, seed);
      const i = a.findIndex((hash, k) => hash !== b[k]);
      if (i >= 0) first ??= `${name}, seed ${seed}, tick ${(i + 1) * EVERY}`;
    }
  }
  return first;
}

export function readDefaults(root) {
  const file = join(root, "core", "defaults.json");
  if (!existsSync(file)) return { defaultsVersion: 0, reason: "" };
  const data = JSON.parse(readFileSync(file, "utf8"));
  if (!Number.isInteger(data.defaultsVersion) || typeof data.reason !== "string") {
    throw new Error("core/defaults.json needs a whole number defaultsVersion and a text reason");
  }
  return data;
}

export function verdict(difference, before, after, revert = false) {
  const tidy = (text) => text.trim().replace(/\s+/g, " ");
  const reason = tidy(after.reason);
  const changed = after.defaultsVersion !== before.defaultsVersion;
  const version = `version ${before.defaultsVersion} to ${after.defaultsVersion}`;
  if (changed && (!reason || reason === tidy(before.reason))) {
    return { ok: false, message: `defaultsVersion changed (${version}) without a new reason in core/defaults.json` };
  }
  const declared = changed ? `. Declared ${version}: ${reason}` : "";
  if (!difference) return { ok: true, message: `defaults unchanged: every hash is equal${declared}` };
  if (revert) return { ok: true, message: `hashes differ (${difference}), as a pure revert of a commit on main${declared}` };
  if (after.defaultsVersion > before.defaultsVersion) return { ok: true, message: `defaults changed (${difference})${declared}` };
  return {
    ok: false,
    message: `defaults changed (${difference}) without a higher defaultsVersion and a new reason in core/defaults.json (old ${before.defaultsVersion}, new ${after.defaultsVersion})`,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const [oldWasm, newWasm] = args;
  const oldRoot = option("--old-root");
  const newRoot = option("--new-root");
  if (!oldRoot || !newRoot) {
    console.error("usage: defaults-check.mjs <old.wasm> <new.wasm> --old-root DIR --new-root DIR [--revert]");
    process.exit(2);
  }
  const difference = firstDifference(await loadEngine(readFileSync(oldWasm)), await loadEngine(readFileSync(newWasm)));
  const { ok, message } = verdict(difference, readDefaults(oldRoot), readDefaults(newRoot), args.includes("--revert"));
  console.log((ok ? message : `::error::${message}`).replace(/[\r\n]+/g, " "));
  process.exit(ok ? 0 : 1);
}
