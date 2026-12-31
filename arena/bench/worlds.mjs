#!/usr/bin/env node
// The benchmark worlds, made from a key. The same key gives the same seeds, everywhere.
//   node arena/bench/worlds.mjs new-key --out <file>                 a new secret key; prints only its fingerprint
//   node arena/bench/worlds.mjs fingerprint --key-file <file>
//   node arena/bench/worlds.mjs seeds [--key <hex> | --key-file <file>] [--per-world 12]
//                                                            without a key: the practice worlds
//   node arena/bench/worlds.mjs verify --key <hex> --fingerprint <sha256>
//
// A key is 32 bytes, written as 64 hex characters. Its fingerprint is the SHA-256 of the 32 bytes (not of the text).
// Seed i (0 to 35) of a world is the first 4 bytes, big-endian, of HMAC-SHA256(key bytes, "<worldId>:<i>").
// The engine takes an unsigned 32-bit seed and the page takes 1 to 4294967295 (web/recording.js), so 0 is not used.
// If a seed is 0, was used before (USED_SEEDS) or is already in the set, the message becomes "<worldId>:<i>:1",
// then "<worldId>:<i>:2", and so on, until the seed is free.
// Seeds 0 to 11 of all worlds are made first, then 12 and up. So more seeds never change the first 12.
import { createHash, createHmac, randomBytes } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { WORLDS } from "../../web/arena-worlds.js";

/** PUBLIC, for practice and tests only: the SHA-256 of this sentence. Useless for a real run. */
export const PUBLIC_PRACTICE_KEY = createHash("sha256").update("ai-ant practice worlds, not secret").digest("hex");
export const SEEDS_PER_WORLD = 12;
export const MAX_SEEDS_PER_WORLD = 36;

const range = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => first + i);

/** Seeds that this repository's research and test scripts have already played. */
export const USED_SEEDS = new Set([
  ...range(1, 10), // docs/research/break-the-colony.md, arena/measure-settings.mjs, docs/research/nest-space-run.mjs
  ...range(101, 110), // scenarios/README.md, the fixed test seeds
  ...range(201, 206), // docs/research/recovery.md, training
  ...range(301, 320), // docs/research/recovery.md, test
  1001, 1002, // docs/research/nest-space-fit.mjs
  1155, // docs/research/arena-worlds.md, the page's first world
  ...range(2001, 2020), ...range(3001, 3020), // scenarios/README.md, line seeds
  ...range(10701, 10720), ...range(10751, 10760), // docs/research/rules-table.md
  12345, // docs/research/learning.md, an example
  ...range(72001, 72003), ...range(720101, 720112), ...range(720201, 720212), // arena/strategies-pass.mjs
  ...range(80101, 80110), // docs/research/arena-worlds-pass.txt
  ...range(660001, 660010), // arena/ai-setup-pass.mjs
  ...range(751001, 751012), // arena/score-answers.mjs
]);

function keyBytes(key) {
  // The message never holds the value: it may be a real key with a typing error.
  if (typeof key !== "string" || !/^[0-9a-f]{64}$/i.test(key)) throw new Error("a key is 64 hex characters");
  return Buffer.from(key, "hex");
}

export const fingerprint = (key) => createHash("sha256").update(keyBytes(key)).digest("hex");

export const readKeyFile = (file) => readFileSync(file, "utf8").trim();

/** { worldId: [perWorld seeds] }, all different and none in `used`. */
export function seedsFromKey(key, used = USED_SEEDS, perWorld = SEEDS_PER_WORLD) {
  const bytes = keyBytes(key), taken = new Set();
  const out = Object.fromEntries(WORLDS.map(({ id }) => [id, []]));
  const add = (id, i) => {
    let seed = 0;
    for (let n = 0; seed === 0 || used.has(seed) || taken.has(seed); n++) {
      const message = n === 0 ? `${id}:${i}` : `${id}:${i}:${n}`;
      seed = createHmac("sha256", bytes).update(message).digest().readUInt32BE(0);
    }
    taken.add(seed);
    out[id].push(seed);
  };
  for (const { id } of WORLDS) for (let i = 0; i < SEEDS_PER_WORLD; i++) add(id, i);
  for (let i = SEEDS_PER_WORLD; i < perWorld; i++) for (const { id } of WORLDS) add(id, i);
  for (const { id } of WORLDS) out[id].length = Math.min(perWorld, out[id].length);
  return out;
}

/** Writes a new key to `file` (mode 0600, never over a file, never in the repository). Returns the fingerprint. */
export function newKey(file) {
  const root = realpathSync(fileURLToPath(new URL("../..", import.meta.url)));
  const target = join(realpathSync(dirname(resolve(file))), basename(file));
  const inside = relative(root, target);
  if (!isAbsolute(inside) && inside !== ".." && !inside.startsWith(`..${sep}`)) {
    throw new Error("the key file must be outside the repository");
  }
  const key = randomBytes(32).toString("hex");
  try {
    writeFileSync(target, `${key}\n`, { mode: 0o600, flag: "wx" });
  } catch (err) {
    if (err.code === "EEXIST") throw new Error("that file is there already; a key is never overwritten");
    throw err;
  }
  return fingerprint(key);
}

function main(argv) {
  const option = { type: "string" };
  const { values: args, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { out: option, key: option, "key-file": option, fingerprint: option, "per-world": option },
  });
  const [command] = positionals;
  const key = () => {
    if ((args.key === undefined) === (args["key-file"] === undefined)) throw new Error("give --key or --key-file");
    return args.key ?? readKeyFile(args["key-file"]);
  };
  if (command === "new-key") {
    if (!args.out) throw new Error("new-key needs --out <file>");
    console.log(newKey(args.out));
  } else if (command === "fingerprint") {
    console.log(fingerprint(key()));
  } else if (command === "seeds") {
    const practice = args.key === undefined && args["key-file"] === undefined;
    const perWorld = Number(args["per-world"] ?? SEEDS_PER_WORLD);
    if (!Number.isInteger(perWorld) || perWorld < 1 || perWorld > MAX_SEEDS_PER_WORLD) {
      throw new Error(`--per-world is a whole number from 1 to ${MAX_SEEDS_PER_WORLD}`);
    }
    console.log(JSON.stringify(seedsFromKey(practice ? PUBLIC_PRACTICE_KEY : key(), USED_SEEDS, perWorld)));
  } else if (command === "verify") {
    if (!args.fingerprint) throw new Error("verify needs --fingerprint <sha256>");
    const fits = fingerprint(key()) === args.fingerprint.toLowerCase();
    console.log(fits ? "The key fits the fingerprint." : "The key does not fit the fingerprint.");
    if (!fits) process.exitCode = 1;
  } else {
    throw new Error("use new-key, fingerprint, seeds or verify");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 2;
  }
}
