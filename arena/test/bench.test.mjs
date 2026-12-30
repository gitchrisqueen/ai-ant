// The benchmark commands of arena/bench/. The last test plays real matches and needs ./dev wasm first.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { place } from "../bench/compare.mjs";
import { PUBLIC_PRACTICE_KEY, USED_SEEDS, fingerprint, seedsFromKey } from "../bench/worlds.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const worlds = (...args) => spawnSync(process.execPath, [here("../bench/worlds.mjs"), ...args], { encoding: "utf8" });
const folder = () => mkdtempSync(join(tmpdir(), "bench-"));
const all = (seeds) => Object.values(seeds).flat();

const PRACTICE_SEEDS = {
  meadow: [3190354705, 4025204118, 3646739567, 3778857305, 1214909543, 2850197455, 246005686, 1013210130,
    2517821052, 2829119712, 1997107233, 1891415292],
  "far-side": [204059076, 487885780, 1726456392, 3670500640, 1044769261, 1080850484, 2126947446, 3454065292,
    724326394, 1014416808, 447100133, 1090463289],
  "two-routes": [2560936964, 2992747063, 26520121, 3214971386, 67563747, 1600108587, 1441211690, 4000728618,
    1474361550, 405664099, 1716168008, 1152885692],
  feast: [1141099779, 54794560, 2368742098, 418255430, 835325405, 348034591, 132020451, 3664587425,
    926737523, 260212785, 3343746623, 799081948],
};

test("the practice key gives these 48 seeds", () => {
  assert.deepEqual(seedsFromKey(PUBLIC_PRACTICE_KEY), PRACTICE_SEEDS);
});

test("another key gives other seeds, none twice and none used before", () => {
  const other = all(seedsFromKey("ff".repeat(32)));
  assert.equal(new Set(other).size, 48);
  assert.ok(other.every((s) => s >= 1 && s <= 0xffffffff && !USED_SEEDS.has(s)));
  assert.ok(other.every((s) => !all(PRACTICE_SEEDS).includes(s)));
});

test("a seed that was used before is replaced, the same way each time", () => {
  const taken = new Set([...USED_SEEDS, PRACTICE_SEEDS.meadow[0]]);
  const a = seedsFromKey(PUBLIC_PRACTICE_KEY, taken), b = seedsFromKey(PUBLIC_PRACTICE_KEY, taken);
  assert.deepEqual(a, b);
  assert.notEqual(a.meadow[0], PRACTICE_SEEDS.meadow[0]);
  assert.deepEqual(a.meadow.slice(1), PRACTICE_SEEDS.meadow.slice(1));
});

test("new-key prints the fingerprint and never the key, and does not overwrite", () => {
  const file = join(folder(), "key");
  const made = worlds("new-key", "--out", file);
  assert.equal(made.status, 0, made.stderr);
  const key = readFileSync(file, "utf8").trim();
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(made.stdout, `${createHash("sha256").update(Buffer.from(key, "hex")).digest("hex")}\n`);
  assert.ok(!made.stderr.includes(key));
  const again = worlds("new-key", "--out", file);
  assert.equal(again.status, 2);
  assert.ok(!`${again.stdout}${again.stderr}`.includes(key));
  assert.equal(readFileSync(file, "utf8").trim(), key);
});

test("new-key refuses a path inside the repository", () => {
  const file = here("./bench-key-that-must-not-exist");
  assert.equal(worlds("new-key", "--out", file).status, 2);
  assert.ok(!existsSync(file));
});

test("verify says yes and no", () => {
  const yes = worlds("verify", "--key", PUBLIC_PRACTICE_KEY, "--fingerprint", fingerprint(PUBLIC_PRACTICE_KEY));
  assert.equal(yes.status, 0);
  assert.equal(yes.stdout, "The key fits the fingerprint.\n");
  const no = worlds("verify", "--key", "ff".repeat(32), "--fingerprint", fingerprint(PUBLIC_PRACTICE_KEY));
  assert.equal(no.status, 1);
  assert.equal(no.stdout, "The key does not fit the fingerprint.\n");
});

test("place is 0 at the middle, 1 at the best, linear between and beyond", () => {
  assert.equal(place(400, 400, 1000), 0);
  assert.equal(place(1000, 400, 1000), 1);
  assert.equal(place(700, 400, 1000), 0.5);
  assert.equal(place(100, 400, 1000), -0.5);
  assert.equal(place(1300, 400, 1000), 1.5);
  assert.equal(place(500, 400, 400), null);
});

test("a short real run made twice gives the same bytes", (t) => {
  const wasm = process.env.AI_ANT_WASM || here("../../build/ant.wasm");
  const searched = JSON.parse(readFileSync(here("../../docs/research/strategies-meal-1.json"), "utf8"));
  // After an engine change the command stops on purpose: the best setups were searched on the old engine.
  const same = createHash("sha256").update(readFileSync(wasm)).digest("hex") === searched.engineSha256;
  if (!same) return t.skip("the engine is not the one of strategies-meal-1.json");
  const run = () => {
    const dir = folder();
    execFileSync(process.execPath, [here("../bench/compare.mjs"), "--random", "1", "--per-world", "1",
      "--worlds", "meadow", "--dir", dir]);
    return readFileSync(join(dir, "result.json"), "utf8");
  };
  const first = run();
  assert.equal(run(), first);
  assert.ok(!first.includes(PUBLIC_PRACTICE_KEY));
  assert.equal(JSON.parse(first).fingerprint, fingerprint(PUBLIC_PRACTICE_KEY));
});
