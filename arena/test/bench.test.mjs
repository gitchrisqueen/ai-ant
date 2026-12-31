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
  meadow: [4220118001, 2966263438, 3957630601, 332965799, 276647195, 1378000638, 2474663869, 3402424614,
    2094863546, 2915512648, 2282265518, 1489516179],
  "far-side": [3594218448, 2049667815, 1459867932, 1971758282, 373091060, 3209161905, 1955470182, 1998854882,
    2198554403, 3064218636, 1519513753, 2131837487],
  "two-routes": [4219995048, 3937530436, 3462127404, 4122829374, 1359202463, 2168189088, 3522525141, 3766650825,
    305474138, 1990415578, 4267485308, 1076562877],
  feast: [1794535664, 1391654664, 3274041440, 2449453595, 3158281281, 2517572244, 3715971400, 2277457543,
    2850297362, 1224208847, 1694613150, 2795697258],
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
