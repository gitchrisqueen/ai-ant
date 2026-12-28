// Pure-JS Arena library for AI_ANT.
// Runs in both Node.js and browsers (including file:// pages) with zero external dependencies.
// Uses the engine object returned by loadEngine() from scenarios/host.mjs (never touches WASM memory directly).

export const ENTRY_FORMAT = 1;
export const RESULTS_FORMAT = 1;
export const GENE_COUNT = 72;
export const STATS_COUNT = 20;

export const MAX_ENTRY_BYTES = 16 * 1024;
export const MAX_NAME_LENGTH = 64;
export const MAX_AUTHOR_LENGTH = 64;
export const MAX_NOTES_LENGTH = 500;
export const MAX_ANTS_LIMIT = 20000;

export const ALLOWED_ENTRY_KEYS = Object.freeze([
  "format",
  "name",
  "author",
  "brain",
  "genes",
  "settings",
  "notes",
]);

export const ALLOWED_ENTRY_SETTING_KEYS = Object.freeze(["5", "6", "7"]);
export const ALLOWED_WORLD_SETTING_KEYS = Object.freeze(["1", "2", "3", "4", "9"]);

export const SETTING_RANGES = Object.freeze({
  1: [0, 1],
  2: [0, 1],
  3: [0, 1],
  4: [0, 1],
  5: [0, 1],
  6: [0, 2],
  7: [0, 1],
  8: [1, 10000],
  9: [0, 1],
});

export const DEFAULT_MATCH_OPTIONS = Object.freeze({
  seed: 1,
  width: 1024,
  height: 640,
  maxAnts: 1000,
  ticks: 5400, // 180 simulated seconds (1 average adult lifespan, ~3 generations)
  startingAdults: null,
  worldSettings: Object.freeze({}),
});

export const QUICK_TOURNAMENT_SEEDS = Object.freeze([
  101, 202, 303, 404, 505, 606, 707, 808, 909, 1010,
]);

export const REPORT_TOURNAMENT_SEEDS = Object.freeze([
  101, 202, 303, 404, 505, 606, 707, 808, 909, 1010,
  1111, 1212, 1313, 1414, 1515, 1616, 1717, 1818, 1919, 2020,
  2121, 2222, 2323, 2424, 2525,
]);

export const DEFAULT_TOURNAMENT_SEEDS = QUICK_TOURNAMENT_SEEDS;

export const DEFAULT_BOOTSTRAP_SAMPLES = 1000;
export const DEFAULT_BOOTSTRAP_CONFIDENCE = 0.95;
export const DEFAULT_BOOTSTRAP_SEED = 20260417;
export const DEFAULT_BT_PRIOR_DRAWS = 0.5; // 0.5 pseudo-draws per pair (0.25 pseudo-wins each)
export const ELO_ANCHOR_RATING = 1000;
export const ELO_SCALE = 400 / Math.LN10;

export const STATS_FIELDS = Object.freeze([
  "tick",
  "antsAlive",
  "eggs",
  "larvae",
  "pupae",
  "foodStored",
  "totalBirths",
  "totalDeaths",
  "meanGeneration",
  "highestGeneration",
  "totalFoodDelivered",
  "meanGene0",
  "meanGene1",
  "meanGene2",
  "meanGene3",
  "meanGene4",
  "meanGene5",
  "meanGene6",
  "meanGene7",
  "antsCarrying",
]);

// ---------- Pure-JS SHA-256 (FIPS 180-4) ----------
// Synchronous so arena/index.js works identically in Node and file:// browsers.

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8Bytes(str) {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(str);
  }
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
      const lo = str.charCodeAt(++i);
      cp = ((cp - 0xd800) << 10) + (lo - 0xdc00) + 0x10000;
    }
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return new Uint8Array(out);
}

export function sha256Hex(input) {
  const bytes = typeof input === "string"
    ? utf8Bytes(input)
    : input instanceof Uint8Array
      ? input
      : new Uint8Array(input);

  const bitLenHi = Math.floor((bytes.length * 8) / 0x100000000);
  const bitLenLo = (bytes.length * 8) >>> 0;
  const paddedLen = (((bytes.length + 9 + 63) >> 6) << 6);
  const msg = new Uint8Array(paddedLen);
  msg.set(bytes);
  msg[bytes.length] = 0x80;
  const view = new DataView(msg.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ ((~e) & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, "0"))
    .join("");
}

// ---------- Entry validation & hashing ----------

function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasDisallowedControlChars(str, allowNewlines) {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code === 0x7f) return true;
    if (code < 0x20) {
      if (allowNewlines && code === 0x0a) continue;
      return true;
    }
    // Reject Unicode bidirectional override/isolate controls to prevent deceptive rendering.
    if (
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069) ||
      code === 0x200e ||
      code === 0x200f
    ) {
      return true;
    }
  }
  return false;
}

function normalizeZero(n) {
  return Object.is(n, -0) ? 0 : n;
}

export function geneRange(index) {
  if (index >= 0 && index <= 7) return [0, 1];
  if (index >= 8 && index <= 66) return [-4, 4];
  if (index >= 67 && index <= 71) return [0, 0];
  throw new RangeError(`gene index out of range: ${index}`);
}

export function canonicalEntryJson(entry) {
  const out = {
    format: entry.format,
    name: entry.name,
    author: entry.author,
    brain: entry.brain,
  };
  if (entry.genes !== undefined) {
    out.genes = entry.genes.map(normalizeZero);
  }
  if (entry.settings !== undefined) {
    const ordered = {};
    for (const key of ALLOWED_ENTRY_SETTING_KEYS) {
      if (Object.prototype.hasOwnProperty.call(entry.settings, key)) {
        ordered[key] = normalizeZero(entry.settings[key]);
      }
    }
    out.settings = ordered;
  }
  if (entry.notes !== undefined) {
    out.notes = entry.notes;
  }
  return JSON.stringify(out);
}

export function hashEntry(entry) {
  return sha256Hex(canonicalEntryJson(entry));
}

function fail(errors) {
  return {
    ok: false,
    entry: null,
    hash: null,
    errors,
    error: errors.join(" "),
  };
}

/**
 * Validate an untrusted arena entry (JSON string, Uint8Array, or plain object).
 * Returns { ok: true, entry, hash, errors: [], error: null }
 *      or { ok: false, entry: null, hash: null, errors: [...], error: "..." }
 */
export function checkEntry(json) {
  const errors = [];
  let raw = json;

  if (typeof json === "string") {
    if (json.length === 0) {
      return fail(["Entry JSON is empty."]);
    }
    // Every UTF-16 code unit is at least 1 UTF-8 byte; reject huge strings before allocating.
    if (json.length > MAX_ENTRY_BYTES) {
      return fail([
        `Entry exceeds maximum size of ${MAX_ENTRY_BYTES} bytes (string length ${json.length} > ${MAX_ENTRY_BYTES}).`,
      ]);
    }
    const byteLength = utf8Bytes(json).length;
    if (byteLength > MAX_ENTRY_BYTES) {
      return fail([
        `Entry exceeds maximum size of ${MAX_ENTRY_BYTES} bytes (got ${byteLength} bytes).`,
      ]);
    }
    if (json.includes("\0")) {
      return fail(["Entry JSON must not contain NUL bytes."]);
    }
    try {
      raw = JSON.parse(json);
    } catch (err) {
      return fail([`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`]);
    }
  } else if (json instanceof Uint8Array) {
    if (json.length === 0) {
      return fail(["Entry bytes are empty."]);
    }
    if (json.length > MAX_ENTRY_BYTES) {
      return fail([
        `Entry exceeds maximum size of ${MAX_ENTRY_BYTES} bytes (got ${json.length} bytes).`,
      ]);
    }
    if (typeof TextDecoder === "undefined") {
      return fail(["Binary entry input requires TextDecoder."]);
    }
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(json);
    } catch {
      return fail(["Entry bytes are not valid UTF-8."]);
    }
    return checkEntry(text);
  }

  if (!isPlainObject(raw)) {
    return fail(["Entry must be a plain JSON object."]);
  }

  // Reject any unexpected keys (including __proto__, constructor, etc.).
  const allowedTop = new Set(ALLOWED_ENTRY_KEYS);
  for (const key of Object.keys(raw)) {
    if (!allowedTop.has(key)) {
      errors.push(
        `Unexpected field "${key}". Allowed fields are: ${ALLOWED_ENTRY_KEYS.join(", ")}.`,
      );
    }
  }

  // format
  if (!Object.prototype.hasOwnProperty.call(raw, "format")) {
    errors.push('Missing required field "format" (must be 1).');
  } else if (raw.format !== ENTRY_FORMAT) {
    errors.push(`Unsupported "format": expected ${ENTRY_FORMAT}, got ${JSON.stringify(raw.format)}.`);
  }

  // name
  let cleanName = "";
  if (!Object.prototype.hasOwnProperty.call(raw, "name")) {
    errors.push('Missing required field "name".');
  } else if (typeof raw.name !== "string") {
    errors.push('Field "name" must be a string.');
  } else {
    const trimmed = raw.name.trim();
    if (trimmed.length === 0) {
      errors.push('Field "name" must be a non-empty string.');
    } else if (raw.name.length > MAX_NAME_LENGTH) {
      errors.push(`Field "name" must be at most ${MAX_NAME_LENGTH} characters (got ${raw.name.length}).`);
    } else if (hasDisallowedControlChars(raw.name, false)) {
      errors.push('Field "name" must be single-line plain text without control characters.');
    } else {
      cleanName = trimmed;
    }
  }

  // author
  let cleanAuthor = "";
  if (!Object.prototype.hasOwnProperty.call(raw, "author")) {
    errors.push('Missing required field "author".');
  } else if (typeof raw.author !== "string") {
    errors.push('Field "author" must be a string.');
  } else {
    const trimmed = raw.author.trim();
    if (trimmed.length === 0) {
      errors.push('Field "author" must be a non-empty string.');
    } else if (raw.author.length > MAX_AUTHOR_LENGTH) {
      errors.push(
        `Field "author" must be at most ${MAX_AUTHOR_LENGTH} characters (got ${raw.author.length}).`,
      );
    } else if (hasDisallowedControlChars(raw.author, false)) {
      errors.push('Field "author" must be single-line plain text without control characters.');
    } else {
      cleanAuthor = trimmed;
    }
  }

  // brain
  if (!Object.prototype.hasOwnProperty.call(raw, "brain")) {
    errors.push('Missing required field "brain" (must be 0 or 1).');
  } else if (raw.brain !== 0 && raw.brain !== 1) {
    errors.push(`Field "brain" must be 0 (rules) or 1 (network), got ${JSON.stringify(raw.brain)}.`);
  }

  // genes (optional)
  let cleanGenes;
  if (Object.prototype.hasOwnProperty.call(raw, "genes") && raw.genes !== undefined) {
    if (!Array.isArray(raw.genes)) {
      errors.push(`Field "genes" must be an array of ${GENE_COUNT} numbers when provided.`);
    } else if (raw.genes.length !== GENE_COUNT) {
      errors.push(`Field "genes" must contain exactly ${GENE_COUNT} numbers (got ${raw.genes.length}).`);
    } else {
      cleanGenes = new Array(GENE_COUNT);
      let geneErrorCount = 0;
      for (let i = 0; i < GENE_COUNT; i++) {
        const val = raw.genes[i];
        const [min, max] = geneRange(i);
        if (typeof val !== "number" || !Number.isFinite(val)) {
          if (geneErrorCount < 8) {
            errors.push(`Gene [${i}] must be a finite number (got ${String(val)}).`);
          }
          geneErrorCount++;
        } else if (val < min || val > max) {
          if (geneErrorCount < 8) {
            if (min === 0 && max === 0) {
              errors.push(`Gene [${i}] is unused and must be 0 (got ${val}).`);
            } else {
              errors.push(`Gene [${i}] must be between ${min} and ${max} (got ${val}).`);
            }
          }
          geneErrorCount++;
        } else {
          cleanGenes[i] = normalizeZero(val);
        }
      }
      if (geneErrorCount > 8) {
        errors.push(`...and ${geneErrorCount - 8} more invalid gene values.`);
      }
    }
  }

  // settings (optional)
  let cleanSettings;
  if (Object.prototype.hasOwnProperty.call(raw, "settings") && raw.settings !== undefined) {
    if (!isPlainObject(raw.settings)) {
      errors.push('Field "settings" must be a plain object with optional keys "5", "6", "7".');
    } else {
      const allowedSettings = new Set(ALLOWED_ENTRY_SETTING_KEYS);
      cleanSettings = {};
      for (const key of Object.keys(raw.settings)) {
        if (!allowedSettings.has(key)) {
          errors.push(
            `Setting "${key}" is not allowed in an entry. Only per-colony keys ${ALLOWED_ENTRY_SETTING_KEYS.join(", ")} are allowed.`,
          );
          continue;
        }
        const val = raw.settings[key];
        const [min, max] = SETTING_RANGES[key];
        if (typeof val !== "number" || !Number.isFinite(val)) {
          errors.push(`Setting "${key}" must be a finite number (got ${String(val)}).`);
        } else if (val < min || val > max) {
          errors.push(`Setting "${key}" must be between ${min} and ${max} (got ${val}).`);
        } else {
          cleanSettings[key] = normalizeZero(val);
        }
      }
    }
  }

  // notes (optional)
  let cleanNotes;
  if (Object.prototype.hasOwnProperty.call(raw, "notes") && raw.notes !== undefined) {
    if (typeof raw.notes !== "string") {
      errors.push('Field "notes" must be a string when provided.');
    } else if (raw.notes.length > MAX_NOTES_LENGTH) {
      errors.push(
        `Field "notes" must be at most ${MAX_NOTES_LENGTH} characters (got ${raw.notes.length}).`,
      );
    } else if (hasDisallowedControlChars(raw.notes, true)) {
      errors.push('Field "notes" must be plain text without control characters.');
    } else {
      cleanNotes = raw.notes;
    }
  }

  if (errors.length > 0) {
    return fail(errors);
  }

  const normalized = {
    format: ENTRY_FORMAT,
    name: cleanName,
    author: cleanAuthor,
    brain: raw.brain,
  };
  if (cleanGenes !== undefined) {
    normalized.genes = cleanGenes;
  }
  if (cleanSettings !== undefined && Object.keys(cleanSettings).length > 0) {
    normalized.settings = cleanSettings;
  }
  if (cleanNotes !== undefined) {
    normalized.notes = cleanNotes;
  }

  const canonical = canonicalEntryJson(normalized);
  const canonicalBytes = utf8Bytes(canonical).length;
  if (canonicalBytes > MAX_ENTRY_BYTES) {
    return fail([
      `Normalized entry exceeds maximum size of ${MAX_ENTRY_BYTES} bytes (got ${canonicalBytes} bytes).`,
    ]);
  }

  return {
    ok: true,
    entry: normalized,
    hash: sha256Hex(canonical),
    errors: [],
    error: null,
  };
}

// ---------- Engine Validation (loadEngine contract) ----------

function checkEngineModule(module) {
  if (!module || typeof module !== "object" || typeof module.create !== "function") {
    throw new TypeError(
      "Engine module must be the object returned by loadEngine() with a create(options) method.",
    );
  }
}

function formatAntHash(raw) {
  if (typeof raw === "bigint") {
    return BigInt.asUintN(64, raw).toString(16).padStart(16, "0");
  }
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0) {
    return BigInt.asUintN(64, BigInt(raw)).toString(16).padStart(16, "0");
  }
  if (typeof raw === "string" && /^[0-9a-fA-F]{1,16}$/.test(raw)) {
    return raw.toLowerCase().padStart(16, "0");
  }
  throw new Error(`Unexpected world.hash() return value: ${String(raw)}`);
}

// ---------- Options validation & scoring ----------

function checkInt(name, value, min, max) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`Option "${name}" must be an integer between ${min} and ${max} (got ${String(value)}).`);
  }
  return value;
}

function checkDimension(name, value) {
  const n = checkInt(name, value, 4, 16384);
  if (n % 4 !== 0) {
    throw new RangeError(`Option "${name}" must be divisible by 4 per contract (got ${n}).`);
  }
  return n;
}

export function normalizeWorldSettings(worldSettings) {
  if (worldSettings === undefined || worldSettings === null) {
    return {};
  }
  if (!isPlainObject(worldSettings)) {
    throw new TypeError('Option "worldSettings" must be a plain object with keys "1", "2", "3", "4", or "9".');
  }
  const allowed = new Set(ALLOWED_WORLD_SETTING_KEYS);
  const clean = {};
  for (const key of ALLOWED_WORLD_SETTING_KEYS) {
    if (Object.prototype.hasOwnProperty.call(worldSettings, key)) {
      const val = worldSettings[key];
      if (key === "9") {
        if (val !== 0 && val !== 1) {
          throw new RangeError(`World setting "9" (parent selection) must be 0 or 1 (got ${String(val)}).`);
        }
        clean[key] = val;
      } else {
        const [min, max] = SETTING_RANGES[key];
        if (typeof val !== "number" || !Number.isFinite(val) || val < min || val > max) {
          throw new RangeError(
            `World setting "${key}" must be a finite number between ${min} and ${max} (got ${String(val)}).`,
          );
        }
        clean[key] = normalizeZero(val);
      }
    }
  }
  for (const key of Object.keys(worldSettings)) {
    if (!allowed.has(key)) {
      throw new RangeError(
        `Unknown world setting "${key}". Allowed world keys are: ${ALLOWED_WORLD_SETTING_KEYS.join(", ")}.`,
      );
    }
  }
  return clean;
}

function statsToObject(values) {
  const obj = {};
  for (let i = 0; i < STATS_FIELDS.length; i++) {
    obj[STATS_FIELDS[i]] = values[i];
  }
  return obj;
}

/**
 * Contract alive/died-out rule:
 * "A colony has died out when it has no adults and no brood."
 * stats[1] = ants alive, stats[2] = eggs, stats[3] = larvae, stats[4] = pupae.
 */
export function isColonyAlive(stats) {
  return (stats[1] + stats[2] + stats[3] + stats[4]) > 0;
}

/**
 * Contract scoring rule:
 * - A colony that is alive beats one that has died out.
 * - If both live, more total food delivered (stats[10]) wins.
 * - A win is 1 point, a draw is 0.5.
 */
export function scoreColonies(statsA, statsB) {
  const aliveA = isColonyAlive(statsA);
  const aliveB = isColonyAlive(statsB);
  const foodA = statsA[10];
  const foodB = statsB[10];

  if (aliveA && !aliveB) {
    return { scoreA: 1, scoreB: 0, winner: "a", reason: "a_survived", aliveA, aliveB, foodA, foodB };
  }
  if (!aliveA && aliveB) {
    return { scoreA: 0, scoreB: 1, winner: "b", reason: "b_survived", aliveA, aliveB, foodA, foodB };
  }
  if (!aliveA && !aliveB) {
    return { scoreA: 0.5, scoreB: 0.5, winner: "draw", reason: "both_died", aliveA, aliveB, foodA, foodB };
  }
  if (foodA > foodB) {
    return { scoreA: 1, scoreB: 0, winner: "a", reason: "both_alive_food", aliveA, aliveB, foodA, foodB };
  }
  if (foodB > foodA) {
    return { scoreA: 0, scoreB: 1, winner: "b", reason: "both_alive_food", aliveA, aliveB, foodA, foodB };
  }
  return { scoreA: 0.5, scoreB: 0.5, winner: "draw", reason: "both_alive_tie", aliveA, aliveB, foodA, foodB };
}

function nowMs() {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

/**
 * Create a steppable two-colony match between entry `a` (colony 0) and entry `b` (colony 1).
 * `module` is the engine object returned by loadEngine() from scenarios/host.mjs.
 * Returns { step(maxTicks) -> { done, ticksDone, ticksTotal }, result(), cancel() }.
 */
export function createMatch(module, a, b, options = {}) {
  checkEngineModule(module);

  const checkA = checkEntry(a);
  if (!checkA.ok) {
    throw new Error(`Invalid entry A: ${checkA.error}`);
  }
  const checkB = checkEntry(b);
  if (!checkB.ok) {
    throw new Error(`Invalid entry B: ${checkB.error}`);
  }

  const seed = checkInt("seed", options.seed ?? DEFAULT_MATCH_OPTIONS.seed, 0, 0xffffffff);
  const width = checkDimension("width", options.width ?? DEFAULT_MATCH_OPTIONS.width);
  const height = checkDimension("height", options.height ?? DEFAULT_MATCH_OPTIONS.height);
  const maxAnts = checkInt("maxAnts", options.maxAnts ?? DEFAULT_MATCH_OPTIONS.maxAnts, 1, MAX_ANTS_LIMIT);
  const ticksTotal = checkInt("ticks", options.ticks ?? DEFAULT_MATCH_OPTIONS.ticks, 1, 10000000);
  const startingAdults =
    options.startingAdults === undefined || options.startingAdults === null
      ? null
      : checkInt("startingAdults", options.startingAdults, 1, 10000);
  const worldSettings = normalizeWorldSettings(options.worldSettings);

  const setupStartMs = nowMs();
  const world = module.create({
    seed,
    width,
    height,
    maxAnts,
    colonies: 2,
    brain0: checkA.entry.brain,
    brain1: checkB.entry.brain,
  });
  if (!world) {
    throw new Error(
      `engine.create failed (seed=${seed}, width=${width}, height=${height}, maxAnts=${maxAnts}).`,
    );
  }

  let freed = false;
  function freeOnce() {
    if (!freed) {
      freed = true;
      world.free();
      return true;
    }
    return false;
  }

  try {
    // 1. World settings (keys 1..4, 9) applied identically to the world.
    for (const key of ALLOWED_WORLD_SETTING_KEYS) {
      if (Object.prototype.hasOwnProperty.call(worldSettings, key)) {
        const ok = world.set(0, Number(key), worldSettings[key]);
        if (!ok) {
          throw new Error(`world.set failed for world key ${key} = ${worldSettings[key]}.`);
        }
      }
    }

    // 2. Equal starting adults for both colonies if requested (key 8, before first step).
    if (startingAdults !== null) {
      if (!world.set(0, 8, startingAdults) || !world.set(1, 8, startingAdults)) {
        throw new Error(`world.set failed for startingAdults (key 8) = ${startingAdults}.`);
      }
    }

    // 3. Colony 0 (entry A) founder genes and per-colony settings (5..7).
    if (checkA.entry.genes !== undefined) {
      const ok = world.setFounder(0, Float32Array.from(checkA.entry.genes));
      if (!ok) {
        throw new Error(`world.setFounder failed for colony 0 ("${checkA.entry.name}").`);
      }
    }
    if (checkA.entry.settings !== undefined) {
      for (const key of ALLOWED_ENTRY_SETTING_KEYS) {
        if (Object.prototype.hasOwnProperty.call(checkA.entry.settings, key)) {
          const ok = world.set(0, Number(key), checkA.entry.settings[key]);
          if (!ok) {
            throw new Error(`world.set failed for colony 0 key ${key}.`);
          }
        }
      }
    }

    // 4. Colony 1 (entry B) founder genes and per-colony settings (5..7).
    if (checkB.entry.genes !== undefined) {
      const ok = world.setFounder(1, Float32Array.from(checkB.entry.genes));
      if (!ok) {
        throw new Error(`world.setFounder failed for colony 1 ("${checkB.entry.name}").`);
      }
    }
    if (checkB.entry.settings !== undefined) {
      for (const key of ALLOWED_ENTRY_SETTING_KEYS) {
        if (Object.prototype.hasOwnProperty.call(checkB.entry.settings, key)) {
          const ok = world.set(1, Number(key), checkB.entry.settings[key]);
          if (!ok) {
            throw new Error(`world.set failed for colony 1 key ${key}.`);
          }
        }
      }
    }
  } catch (err) {
    freeOnce();
    throw err;
  }

  let elapsedMs = Math.max(0, nowMs() - setupStartMs);
  let ticksDone = 0;
  let finalTicks = 0;
  let done = false;
  let cancelled = false;
  let cachedResult = null;

  function finalize() {
    const finalizeStart = nowMs();
    const statsA = new Float32Array(STATS_COUNT);
    const statsB = new Float32Array(STATS_COUNT);
    let antHash;
    try {
      const countA = Number(world.readStats(0, statsA));
      const countB = Number(world.readStats(1, statsB));
      if (countA <= 0) {
        throw new Error("world.readStats returned 0 for colony 0.");
      }
      if (countB <= 0) {
        throw new Error("world.readStats returned 0 for colony 1.");
      }
      antHash = formatAntHash(world.hash());
    } finally {
      freeOnce();
    }

    elapsedMs += Math.max(0, nowMs() - finalizeStart);
    const rawA = Array.from(statsA);
    const rawB = Array.from(statsB);
    const scored = scoreColonies(rawA, rawB);

    cachedResult = {
      seed,
      ticks: finalTicks,
      width,
      height,
      maxAnts,
      startingAdults,
      worldSettings,
      a: {
        name: checkA.entry.name,
        hash: checkA.hash,
        score: scored.scoreA,
        alive: scored.aliveA,
        foodDelivered: scored.foodA,
        stats: statsToObject(rawA),
        rawStats: rawA,
      },
      b: {
        name: checkB.entry.name,
        hash: checkB.hash,
        score: scored.scoreB,
        alive: scored.aliveB,
        foodDelivered: scored.foodB,
        stats: statsToObject(rawB),
        rawStats: rawB,
      },
      winner: scored.winner,
      reason: scored.reason,
      ant_hash: antHash,
      durationMs: elapsedMs,
    };
    done = true;
  }

  return {
    step(maxTicks = ticksTotal - ticksDone) {
      if (cancelled) {
        throw new Error("Match was cancelled.");
      }
      if (done) {
        return { done: true, ticksDone, ticksTotal };
      }
      const chunk = checkInt("maxTicks", maxTicks, 1, 10000000);
      const remaining = ticksTotal - ticksDone;
      const toRun = Math.min(chunk, remaining);

      const stepStart = nowMs();
      try {
        finalTicks = Number(world.step(toRun));
      } catch (err) {
        freeOnce();
        throw err;
      }
      elapsedMs += Math.max(0, nowMs() - stepStart);
      ticksDone += toRun;

      if (ticksDone >= ticksTotal) {
        finalize();
      }
      return { done, ticksDone, ticksTotal };
    },

    result() {
      if (cancelled) {
        throw new Error("Cannot read result of a cancelled match.");
      }
      if (!done || !cachedResult) {
        throw new Error(`Match is not finished yet (${ticksDone}/${ticksTotal} ticks).`);
      }
      return cachedResult;
    },

    cancel() {
      cancelled = true;
      return freeOnce();
    },
  };
}

/**
 * Play one two-colony match between entry `a` (colony 0) and entry `b` (colony 1).
 * `module` is the engine object returned by loadEngine() from scenarios/host.mjs.
 */
export function playMatch(module, a, b, options = {}) {
  const match = createMatch(module, a, b, options);
  try {
    while (!match.step().done) {
      // Default step() executes all remaining ticks in one call.
    }
    return match.result();
  } catch (err) {
    match.cancel();
    throw err;
  }
}

// ---------- Bradley-Terry MLE (Elo scale) & Paired-Seed Cluster Bootstrap ----------

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted, p) {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const frac = pos - lo;
  return sorted[lo] + (sorted[hi] - sorted[lo]) * frac;
}

function roundNum(x, digits = 4) {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}

/**
 * Fit a Bradley-Terry model via Hunter's (2004) MM algorithm with a small symmetric
 * pseudo-draw prior (`priorDraws` per unordered pair, split evenly as priorDraws/2 wins each).
 *
 * `wins` and `games` are flattened N x N Float64Arrays where:
 *   wins[i * n + j]  = total points scored by i against j (win=1, draw=0.5)
 *   games[i * n + j] = total games played between i and j (symmetric)
 *
 * Returns { theta: Float64Array, elo: Float64Array, iterations: number } where
 * Elo is scaled by 400 / ln(10) and anchored at `anchorIndex` = 1000 (or mean = 1000 if anchorIndex < 0).
 */
export function fitBradleyTerry(n, wins, games, options = {}) {
  const priorDraws = options.priorDraws ?? DEFAULT_BT_PRIOR_DRAWS;
  const anchorIndex = options.anchorIndex ?? -1;
  const anchorElo = options.anchorElo ?? ELO_ANCHOR_RATING;
  const maxIter = options.maxIter ?? 300;
  const tol = options.tol ?? 1e-9;

  if (n <= 0) {
    return { theta: new Float64Array(0), elo: new Float64Array(0), iterations: 0 };
  }
  if (n === 1) {
    const theta = new Float64Array([0]);
    const elo = new Float64Array([anchorElo]);
    return { theta, elo, iterations: 0 };
  }

  const alpha = priorDraws * 0.5;
  const totalWins = new Float64Array(n);
  const adjGames = new Float64Array(n * n);

  for (let i = 0; i < n; i++) {
    let wSum = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const g = games[i * n + j] + priorDraws;
      adjGames[i * n + j] = g;
      wSum += wins[i * n + j] + alpha;
    }
    totalWins[i] = wSum;
  }

  const pi = new Float64Array(n).fill(1);
  const nextPi = new Float64Array(n);
  const theta = new Float64Array(n);
  let iterations = 0;

  for (let iter = 0; iter < maxIter; iter++) {
    iterations = iter + 1;
    let logSum = 0;
    for (let i = 0; i < n; i++) {
      let denom = 0;
      const piI = pi[i];
      const row = i * n;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        denom += adjGames[row + j] / (piI + pi[j]);
      }
      const updated = denom > 0 ? totalWins[i] / denom : 1;
      nextPi[i] = updated;
      logSum += Math.log(updated);
    }

    const meanLog = logSum / n;
    let maxDelta = 0;
    for (let i = 0; i < n; i++) {
      const newTheta = Math.log(nextPi[i]) - meanLog;
      const delta = Math.abs(newTheta - theta[i]);
      if (delta > maxDelta) maxDelta = delta;
      theta[i] = newTheta;
      pi[i] = Math.exp(newTheta);
    }

    if (maxDelta < tol) break;
  }

  const elo = new Float64Array(n);
  const refTheta = anchorIndex >= 0 && anchorIndex < n ? theta[anchorIndex] : 0;
  for (let i = 0; i < n; i++) {
    elo[i] = anchorElo + (theta[i] - refTheta) * ELO_SCALE;
  }

  return { theta, elo, iterations };
}

function resolveAnchorIndex(validatedEntries, anchorName) {
  if (typeof anchorName === "string" && anchorName.length > 0) {
    const idx = validatedEntries.findIndex((item) => item.entry.name === anchorName);
    if (idx >= 0) return { index: idx, mode: "entry", name: validatedEntries[idx].entry.name };
  }
  // Prefer the "default-rules" entry per benchmark design.
  const exact = validatedEntries.findIndex((item) => item.entry.name === "default-rules");
  if (exact >= 0) return { index: exact, mode: "entry", name: validatedEntries[exact].entry.name };
  // Fallback: any brain=0 entry without custom genes or settings.
  const defaultRulesLike = validatedEntries.findIndex(
    (item) => item.entry.brain === 0 && item.entry.genes === undefined && item.entry.settings === undefined,
  );
  if (defaultRulesLike >= 0) {
    return { index: defaultRulesLike, mode: "entry", name: validatedEntries[defaultRulesLike].entry.name };
  }
  return { index: -1, mode: "mean", name: null };
}

export function computeRanking(validatedEntries, matches, seeds, options = {}) {
  const bootstrapSamples = checkInt(
    "bootstrapSamples",
    options.bootstrapSamples ?? DEFAULT_BOOTSTRAP_SAMPLES,
    100,
    50000,
  );
  const confidence = options.confidence ?? DEFAULT_BOOTSTRAP_CONFIDENCE;
  if (typeof confidence !== "number" || !(confidence > 0 && confidence < 1)) {
    throw new RangeError(`Option "confidence" must be in (0, 1) (got ${String(confidence)}).`);
  }
  const bootstrapSeed = checkInt(
    "bootstrapSeed",
    options.bootstrapSeed ?? DEFAULT_BOOTSTRAP_SEED,
    0,
    0xffffffff,
  );
  const priorDraws = options.priorDraws ?? DEFAULT_BT_PRIOR_DRAWS;
  if (typeof priorDraws !== "number" || !Number.isFinite(priorDraws) || priorDraws <= 0) {
    throw new RangeError(`Option "priorDraws" must be a positive finite number (got ${String(priorDraws)}).`);
  }

  const n = validatedEntries.length;
  const s = seeds.length;
  const alpha = (1 - confidence) / 2;
  const anchor = resolveAnchorIndex(validatedEntries, options.anchorName);

  const indexByName = new Map();
  validatedEntries.forEach((item, idx) => indexByName.set(item.entry.name, idx));

  const seedIndexByValue = new Map();
  seeds.forEach((seedVal, idx) => seedIndexByValue.set(seedVal, idx));

  // Per-seed clustered matrices (keeping both side-swapped games of each seed together).
  const seedPoints = Array.from({ length: n }, () => new Float64Array(s));
  const seedWins = Array.from({ length: s }, () => new Float64Array(n * n));
  const seedGames = Array.from({ length: s }, () => new Float64Array(n * n));
  const fullWins = new Float64Array(n * n);
  const fullGames = new Float64Array(n * n);

  const stats = validatedEntries.map((item) => ({
    name: item.entry.name,
    author: item.entry.author,
    brain: item.entry.brain,
    hash: item.hash,
    points: 0,
    games: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    survived: 0,
    totalFoodDelivered: 0,
  }));

  const pairRecords = new Map();
  const pairKey = (i, j) => `${i}:${j}`;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      pairRecords.set(pairKey(i, j), {
        i,
        j,
        a: validatedEntries[i].entry.name,
        b: validatedEntries[j].entry.name,
        pointsA: 0,
        pointsB: 0,
        winsA: 0,
        winsB: 0,
        draws: 0,
        games: 0,
      });
    }
  }

  let side0Wins = 0;
  let side1Wins = 0;
  let sideDraws = 0;

  for (const m of matches) {
    const idxA = indexByName.get(m.a);
    const idxB = indexByName.get(m.b);
    const sIdx = seedIndexByValue.get(m.seed);
    if (idxA === undefined || idxB === undefined || sIdx === undefined) {
      throw new Error(`Match references unknown entry or seed: ${m.a} vs ${m.b} (seed ${m.seed}).`);
    }

    seedPoints[idxA][sIdx] += m.scoreA;
    seedPoints[idxB][sIdx] += m.scoreB;

    const ab = idxA * n + idxB;
    const ba = idxB * n + idxA;
    seedWins[sIdx][ab] += m.scoreA;
    seedWins[sIdx][ba] += m.scoreB;
    seedGames[sIdx][ab] += 1;
    seedGames[sIdx][ba] += 1;
    fullWins[ab] += m.scoreA;
    fullWins[ba] += m.scoreB;
    fullGames[ab] += 1;
    fullGames[ba] += 1;

    const stA = stats[idxA];
    const stB = stats[idxB];
    stA.points += m.scoreA;
    stB.points += m.scoreB;
    stA.games += 1;
    stB.games += 1;
    if (m.aliveA) stA.survived += 1;
    if (m.aliveB) stB.survived += 1;
    stA.totalFoodDelivered += m.foodA ?? 0;
    stB.totalFoodDelivered += m.foodB ?? 0;

    if (m.scoreA > m.scoreB) {
      stA.wins += 1;
      stB.losses += 1;
      side0Wins += 1;
    } else if (m.scoreB > m.scoreA) {
      stB.wins += 1;
      stA.losses += 1;
      side1Wins += 1;
    } else {
      stA.draws += 1;
      stB.draws += 1;
      sideDraws += 1;
    }

    const lo = Math.min(idxA, idxB);
    const hi = Math.max(idxA, idxB);
    const rec = pairRecords.get(pairKey(lo, hi));
    if (rec) {
      const pLo = idxA === lo ? m.scoreA : m.scoreB;
      const pHi = idxA === lo ? m.scoreB : m.scoreA;
      rec.pointsA += pLo;
      rec.pointsB += pHi;
      rec.games += 1;
      if (pLo > pHi) rec.winsA += 1;
      else if (pHi > pLo) rec.winsB += 1;
      else rec.draws += 1;
    }
  }

  // Point-estimate Bradley-Terry fit on the full tournament.
  const fullBt = fitBradleyTerry(n, fullWins, fullGames, {
    priorDraws,
    anchorIndex: anchor.index,
    anchorElo: ELO_ANCHOR_RATING,
  });

  // Paired-seed cluster bootstrap: resample whole seeds (keeping swapped games together).
  const rng = mulberry32(bootstrapSeed);
  const bootElo = Array.from({ length: n }, () => new Float64Array(bootstrapSamples));
  const bootPoints = Array.from({ length: n }, () => new Float64Array(bootstrapSamples));
  const sampleIdx = new Uint32Array(s);
  const resampledWins = new Float64Array(n * n);
  const resampledGames = new Float64Array(n * n);

  for (let b = 0; b < bootstrapSamples; b++) {
    resampledWins.fill(0);
    resampledGames.fill(0);
    for (let k = 0; k < s; k++) {
      const pick = Math.floor(rng() * s);
      sampleIdx[k] = pick;
      const sw = seedWins[pick];
      const sg = seedGames[pick];
      for (let cell = 0; cell < n * n; cell++) {
        resampledWins[cell] += sw[cell];
        resampledGames[cell] += sg[cell];
      }
    }

    const bt = fitBradleyTerry(n, resampledWins, resampledGames, {
      priorDraws,
      anchorIndex: anchor.index,
      anchorElo: ELO_ANCHOR_RATING,
    });
    for (let i = 0; i < n; i++) {
      bootElo[i][b] = bt.elo[i];
      const sp = seedPoints[i];
      let sum = 0;
      for (let k = 0; k < s; k++) sum += sp[sampleIdx[k]];
      bootPoints[i][b] = sum;
    }
  }

  const entryUncertainty = stats.map((st, i) => {
    const sortedElo = Float64Array.from(bootElo[i]).sort();
    const eloLo = quantile(sortedElo, alpha);
    const eloHi = quantile(sortedElo, 1 - alpha);
    let eloMean = 0;
    for (let b = 0; b < bootstrapSamples; b++) eloMean += sortedElo[b];
    eloMean /= bootstrapSamples;
    let eloVar = 0;
    for (let b = 0; b < bootstrapSamples; b++) {
      const d = sortedElo[b] - eloMean;
      eloVar += d * d;
    }
    const eloSe = Math.sqrt(eloVar / Math.max(1, bootstrapSamples - 1));

    const sortedPts = Float64Array.from(bootPoints[i]).sort();
    const ptsLo = quantile(sortedPts, alpha);
    const ptsHi = quantile(sortedPts, 1 - alpha);
    const games = Math.max(1, st.games);

    return {
      eloCi: [roundNum(eloLo, 1), roundNum(eloHi, 1)],
      eloSe: roundNum(eloSe, 2),
      pointsCi: [roundNum(ptsLo, 2), roundNum(ptsHi, 2)],
      rateCi: [roundNum(ptsLo / games, 4), roundNum(ptsHi / games, 4)],
    };
  });

  // Paired bootstrap Elo differences between every pair (i, j) (anchor-invariant).
  const strictlyAhead = Array.from({ length: n }, () => new Set());
  const diffMatrix = Array.from({ length: n }, () => new Array(n).fill(null));

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const diffs = new Float64Array(bootstrapSamples);
      const bi = bootElo[i];
      const bj = bootElo[j];
      for (let b = 0; b < bootstrapSamples; b++) {
        diffs[b] = bi[b] - bj[b];
      }
      diffs.sort();
      const lo = quantile(diffs, alpha);
      const hi = quantile(diffs, 1 - alpha);
      const canSeparate = s >= 2 && (lo > 0 || hi < 0);
      if (canSeparate) {
        if (lo > 0) strictlyAhead[i].add(j);
        else strictlyAhead[j].add(i);
      }
      const pointDiff = fullBt.elo[i] - fullBt.elo[j];
      diffMatrix[i][j] = {
        eloDiff: roundNum(pointDiff, 1),
        eloDiffCi: [roundNum(lo, 1), roundNum(hi, 1)],
        separable: canSeparate,
      };
      diffMatrix[j][i] = {
        eloDiff: roundNum(-pointDiff, 1),
        eloDiffCi: [roundNum(-hi, 1), roundNum(-lo, 1)],
        separable: canSeparate,
      };
    }
  }

  // Order entries by Bradley-Terry Elo descending, then plain points, then food, then name.
  const order = Array.from({ length: n }, (_, i) => i).sort((ia, ib) => {
    const eloGap = fullBt.elo[ib] - fullBt.elo[ia];
    if (Math.abs(eloGap) > 1e-6) return eloGap;
    if (stats[ib].points !== stats[ia].points) return stats[ib].points - stats[ia].points;
    if (stats[ib].totalFoodDelivered !== stats[ia].totalFoodDelivered) {
      return stats[ib].totalFoodDelivered - stats[ia].totalFoodDelivered;
    }
    return stats[ia].name.localeCompare(stats[ib].name);
  });

  const ranking = order.map((idx) => {
    const st = stats[idx];
    const unc = entryUncertainty[idx];
    let strictlyBetterCount = 0;
    let strictlyWorseCount = 0;
    const indistinguishableFrom = [];
    const strictlyAheadOf = [];

    for (let other = 0; other < n; other++) {
      if (other === idx) continue;
      if (strictlyAhead[other].has(idx)) {
        strictlyBetterCount += 1;
      } else if (strictlyAhead[idx].has(other)) {
        strictlyWorseCount += 1;
        strictlyAheadOf.push(stats[other].name);
      } else {
        indistinguishableFrom.push(stats[other].name);
      }
    }

    const bestRank = 1 + strictlyBetterCount;
    const worstRank = n - strictlyWorseCount;
    const rankLabel = bestRank === worstRank ? `${bestRank}` : `${bestRank}-${worstRank} (not separated)`;
    const games = Math.max(1, st.games);

    return {
      rankRange: [bestRank, worstRank],
      rankLabel,
      name: st.name,
      author: st.author,
      brain: st.brain,
      hash: st.hash,
      elo: roundNum(fullBt.elo[idx], 1),
      eloCi: unc.eloCi,
      eloSe: unc.eloSe,
      confidence,
      isAnchor: idx === anchor.index,
      points: roundNum(st.points, 2),
      games: st.games,
      wins: st.wins,
      draws: st.draws,
      losses: st.losses,
      scoreRate: roundNum(st.points / games, 4),
      pointsCi: unc.pointsCi,
      rateCi: unc.rateCi,
      survivalRate: roundNum(st.survived / games, 4),
      meanFoodDelivered: roundNum(st.totalFoodDelivered / games, 2),
      indistinguishableFrom,
      strictlyAheadOf,
    };
  });

  const pairwise = [];
  for (const rec of pairRecords.values()) {
    const d = diffMatrix[rec.i][rec.j];
    pairwise.push({
      a: rec.a,
      b: rec.b,
      pointsA: roundNum(rec.pointsA, 2),
      pointsB: roundNum(rec.pointsB, 2),
      winsA: rec.winsA,
      winsB: rec.winsB,
      draws: rec.draws,
      games: rec.games,
      eloDiff: d.eloDiff,
      eloDiffCi: d.eloDiffCi,
      confidence,
      separable: d.separable,
    });
  }

  return {
    ranking,
    pairwise,
    sideSummary: {
      side0Wins,
      side1Wins,
      draws: sideDraws,
      matches: matches.length,
    },
    uncertainty: {
      ratingMethod: "bradley_terry_mle_elo",
      priorDraws,
      anchor: {
        mode: anchor.mode,
        name: anchor.name,
        elo: ELO_ANCHOR_RATING,
      },
      bootstrapMethod: "paired_seed_cluster_bootstrap",
      samples: bootstrapSamples,
      confidence,
      intervalScope: "pairwise_marginal",
      jointClaim: false,
      seed: bootstrapSeed,
      seedCount: s,
      note: s < 10
        ? "Few seeds: use 10 paired seeds for quick checks and 25 paired seeds for reported rankings. Pairwise intervals and rank ranges are marginal per-pair intervals (not simultaneous joint intervals across all pairs); inconclusive pairs are marked not separated."
        : "Bradley-Terry MLE on the Elo scale with whole-seed cluster bootstrap. Pairwise intervals and rank ranges are marginal per-pair intervals at the stated confidence level (not a simultaneous joint claim across all pairs); inconclusive pairs are marked not separated.",
    },
  };
}

const SHA256_RE = /^[0-9a-f]{64}$/;

export function resolveModuleSha256(module, options = {}) {
  const raw = options.moduleSha256 ?? module?.sha256 ?? null;
  if (typeof raw === "string") {
    const normalized = raw.toLowerCase();
    if (SHA256_RE.test(normalized)) return normalized;
    throw new Error(`Invalid moduleSha256: expected 64-character hex string, got ${JSON.stringify(raw)}.`);
  }
  const bytes = options.moduleBytes ?? module?.bytes ?? null;
  if (bytes instanceof Uint8Array || bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes)) {
    const view = bytes instanceof ArrayBuffer
      ? new Uint8Array(bytes)
      : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return sha256Hex(view);
  }
  return null;
}

/**
 * Run a round-robin tournament: every unordered pair, every seed, both sides.
 * `module` is the engine object returned by loadEngine() from scenarios/host.mjs.
 */
export function runTournament(module, entries, options = {}) {
  checkEngineModule(module);
  const moduleSha256 = resolveModuleSha256(module, options);
  if (!moduleSha256) {
    throw new Error(
      "Cannot build a verifiable tournament result without a module SHA-256 digest. Pass options.moduleSha256, options.moduleBytes, or attach sha256/bytes to the loaded engine module.",
    );
  }
  if (!Array.isArray(entries) || entries.length < 2) {
    throw new Error("runTournament requires an array of at least 2 entries.");
  }

  const validated = [];
  const seenNames = new Set();
  for (let i = 0; i < entries.length; i++) {
    const res = checkEntry(entries[i]);
    if (!res.ok) {
      throw new Error(`Invalid entry at index ${i}: ${res.error}`);
    }
    if (seenNames.has(res.entry.name)) {
      throw new Error(`Duplicate entry name "${res.entry.name}". Entry names must be unique.`);
    }
    seenNames.add(res.entry.name);
    validated.push(res);
  }

  const rawSeeds = options.seeds ?? DEFAULT_TOURNAMENT_SEEDS;
  if (!Array.isArray(rawSeeds) || rawSeeds.length === 0) {
    throw new Error('Option "seeds" must be a non-empty array of uint32 integers.');
  }
  const seeds = [];
  const seenSeeds = new Set();
  for (const sVal of rawSeeds) {
    const cleanSeed = checkInt("seed", sVal, 0, 0xffffffff);
    if (seenSeeds.has(cleanSeed)) {
      throw new Error(`Duplicate seed ${cleanSeed} in tournament seeds.`);
    }
    seenSeeds.add(cleanSeed);
    seeds.push(cleanSeed);
  }

  const width = checkDimension("width", options.width ?? DEFAULT_MATCH_OPTIONS.width);
  const height = checkDimension("height", options.height ?? DEFAULT_MATCH_OPTIONS.height);
  const maxAnts = checkInt("maxAnts", options.maxAnts ?? DEFAULT_MATCH_OPTIONS.maxAnts, 1, MAX_ANTS_LIMIT);
  const ticks = checkInt("ticks", options.ticks ?? DEFAULT_MATCH_OPTIONS.ticks, 1, 10000000);
  const startingAdults =
    options.startingAdults === undefined || options.startingAdults === null
      ? null
      : checkInt("startingAdults", options.startingAdults, 1, 10000);
  const worldSettings = normalizeWorldSettings(options.worldSettings);

  const matches = [];
  let totalMatchMs = 0;
  let matchIndex = 0;

  for (let i = 0; i < validated.length; i++) {
    for (let j = i + 1; j < validated.length; j++) {
      for (const seed of seeds) {
        const sides = [
          [validated[i], validated[j]],
          [validated[j], validated[i]],
        ];
        for (const [sideA, sideB] of sides) {
          const m = playMatch(module, sideA.entry, sideB.entry, {
            seed,
            width,
            height,
            maxAnts,
            ticks,
            startingAdults,
            worldSettings,
          });
          totalMatchMs += m.durationMs;
          matches.push({
            index: matchIndex++,
            seed,
            a: sideA.entry.name,
            b: sideB.entry.name,
            aHash: sideA.hash,
            bHash: sideB.hash,
            scoreA: m.a.score,
            scoreB: m.b.score,
            winner: m.winner,
            reason: m.reason,
            aliveA: m.a.alive,
            aliveB: m.b.alive,
            foodA: m.a.foodDelivered,
            foodB: m.b.foodDelivered,
            ticks: m.ticks,
            ant_hash: m.ant_hash,
          });
          if (typeof options.onMatch === "function") {
            options.onMatch(matches[matches.length - 1], m);
          }
        }
      }
    }
  }

  const summary = computeRanking(validated, matches, seeds, {
    bootstrapSamples: options.bootstrapSamples,
    confidence: options.confidence,
    bootstrapSeed: options.bootstrapSeed,
    priorDraws: options.priorDraws,
    anchorName: options.anchorName,
  });

  const entryHashes = {};
  for (const item of validated) {
    entryHashes[item.entry.name] = item.hash;
  }

  const matchSettings = {
    width,
    height,
    maxAnts,
    ticks,
    worldSettings,
  };
  if (startingAdults !== null) {
    matchSettings.startingAdults = startingAdults;
  }

  return {
    format: RESULTS_FORMAT,
    moduleSha256,
    matchSettings,
    seeds,
    entries: validated.map((item) => ({
      name: item.entry.name,
      author: item.entry.author,
      hash: item.hash,
      entry: item.entry,
    })),
    entryHashes,
    matches,
    ranking: summary.ranking,
    pairwise: summary.pairwise,
    sideSummary: summary.sideSummary,
    uncertainty: summary.uncertainty,
    timing: {
      totalMs: roundNum(totalMatchMs, 2),
      meanMatchMs: roundNum(totalMatchMs / Math.max(1, matches.length), 3),
      matches: matches.length,
    },
  };
}

function arraysEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function numbersClose(a, b, tol = 1e-6) {
  return typeof a === "number" && typeof b === "number" && Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;
}

function pairsClose(a, b, tol = 1e-6) {
  return Array.isArray(a) && Array.isArray(b) && a.length === 2 && b.length === 2 &&
    numbersClose(a[0], b[0], tol) && numbersClose(a[1], b[1], tol);
}

/**
 * Validate a results file's header, module digest, entries, seeds, required summary
 * sections, and complete ordered-pair x seed schedule BEFORE replaying any matches.
 */
export function validateResultsSchedule(results, actualModuleSha) {
  const errors = [];
  if (!isPlainObject(results)) {
    return { ok: false, errors: ["Results file must be a plain JSON object."], entryMap: null, validatedEntries: [] };
  }
  if (results.format !== RESULTS_FORMAT) {
    errors.push(`Unsupported results format: expected ${RESULTS_FORMAT}, got ${String(results.format)}.`);
  }

  // Require both recorded and loaded module SHA-256 digests and verify equality.
  if (typeof results.moduleSha256 !== "string" || !SHA256_RE.test(results.moduleSha256)) {
    errors.push(
      `Results file is missing a valid 64-character hex moduleSha256 digest (got ${JSON.stringify(results.moduleSha256)}).`,
    );
  }
  if (typeof actualModuleSha !== "string" || !SHA256_RE.test(actualModuleSha)) {
    errors.push(
      "Cannot verify results without a valid 64-character hex SHA-256 digest for the loaded engine module.",
    );
  }
  if (
    typeof results.moduleSha256 === "string" &&
    SHA256_RE.test(results.moduleSha256) &&
    typeof actualModuleSha === "string" &&
    SHA256_RE.test(actualModuleSha) &&
    results.moduleSha256 !== actualModuleSha
  ) {
    errors.push(
      `Module SHA-256 mismatch: results recorded ${results.moduleSha256}, loaded module is ${actualModuleSha}.`,
    );
  }

  if (!Array.isArray(results.entries) || results.entries.length < 2) {
    errors.push("Results file must include at least 2 entries.");
  }
  if (!isPlainObject(results.entryHashes)) {
    errors.push("Results file is missing entryHashes.");
  }
  if (!isPlainObject(results.matchSettings)) {
    errors.push("Results file is missing matchSettings.");
  }
  if (!Array.isArray(results.seeds) || results.seeds.length === 0) {
    errors.push("Results file is missing seeds.");
  }
  if (!Array.isArray(results.matches) || results.matches.length === 0) {
    errors.push("Results file has no matches.");
  }
  if (!Array.isArray(results.ranking) || results.ranking.length === 0) {
    errors.push("Results file is missing required ranking.");
  }
  if (!Array.isArray(results.pairwise) || results.pairwise.length === 0) {
    errors.push("Results file is missing required pairwise table.");
  }
  if (!isPlainObject(results.sideSummary)) {
    errors.push("Results file is missing required sideSummary.");
  }

  if (errors.length > 0) {
    return { ok: false, errors, entryMap: null, validatedEntries: [] };
  }

  // Validate seeds (unique uint32).
  const declaredSeeds = new Set();
  for (let i = 0; i < results.seeds.length; i++) {
    const sVal = results.seeds[i];
    if (typeof sVal !== "number" || !Number.isInteger(sVal) || sVal < 0 || sVal > 0xffffffff) {
      errors.push(`Invalid seed at seeds[${i}]: ${String(sVal)}.`);
    } else if (declaredSeeds.has(sVal)) {
      errors.push(`Duplicate seed ${sVal} in results.seeds.`);
    } else {
      declaredSeeds.add(sVal);
    }
  }

  // Validate entries and entryHashes.
  const entryMap = new Map();
  const validatedEntries = [];
  for (let i = 0; i < results.entries.length; i++) {
    const rec = results.entries[i];
    if (!isPlainObject(rec) || !rec.entry) {
      errors.push(`Entry record [${i}] is missing its entry object.`);
      continue;
    }
    const check = checkEntry(rec.entry);
    if (!check.ok) {
      errors.push(`Entry "${rec.name ?? i}" failed checkEntry: ${check.error}`);
      continue;
    }
    if (entryMap.has(check.entry.name)) {
      errors.push(`Duplicate entry name "${check.entry.name}" in results.entries.`);
      continue;
    }
    if (rec.name !== check.entry.name) {
      errors.push(`Entry record [${i}] name "${rec.name}" does not match entry.name "${check.entry.name}".`);
    }
    if (rec.hash !== check.hash) {
      errors.push(
        `Entry "${check.entry.name}" hash mismatch: recorded ${rec.hash}, computed ${check.hash}.`,
      );
    }
    if (results.entryHashes[check.entry.name] !== check.hash) {
      errors.push(
        `entryHashes["${check.entry.name}"] mismatch: recorded ${results.entryHashes[check.entry.name]}, computed ${check.hash}.`,
      );
    }
    entryMap.set(check.entry.name, check);
    validatedEntries.push(check);
  }

  for (const key of Object.keys(results.entryHashes)) {
    if (!entryMap.has(key)) {
      errors.push(`entryHashes contains unexpected entry "${key}" not present in results.entries.`);
    }
  }

  // Check exact schedule BEFORE replaying: every ordered pair (a != b) must appear
  // exactly once for every declared seed, with no duplicates and no undeclared seeds.
  const seenSchedule = new Set();
  for (let idx = 0; idx < results.matches.length; idx++) {
    const rec = results.matches[idx];
    if (!isPlainObject(rec)) {
      errors.push(`Match [${idx}] must be an object.`);
      continue;
    }
    if (!entryMap.has(rec.a) || !entryMap.has(rec.b)) {
      errors.push(`Match [${idx}]: references unknown entry "${rec.a}" or "${rec.b}".`);
      continue;
    }
    if (rec.a === rec.b) {
      errors.push(`Match [${idx}]: self-match "${rec.a}" vs "${rec.b}" is not part of a round-robin schedule.`);
      continue;
    }
    if (!declaredSeeds.has(rec.seed)) {
      errors.push(`Match [${idx}]: seed ${String(rec.seed)} is not in declared results.seeds.`);
      continue;
    }
    const key = `${rec.a}\0${rec.b}\0${rec.seed}`;
    if (seenSchedule.has(key)) {
      errors.push(`Match [${idx}]: duplicate match for (${rec.a} vs ${rec.b}, seed ${rec.seed}).`);
      continue;
    }
    seenSchedule.add(key);
  }

  const expectedMatches = validatedEntries.length * (validatedEntries.length - 1) * declaredSeeds.size;
  if (results.matches.length !== expectedMatches) {
    errors.push(
      `Expected ${expectedMatches} matches for ${validatedEntries.length} entries x ${declaredSeeds.size} seeds x 2 sides, got ${results.matches.length}.`,
    );
  }

  for (let i = 0; i < validatedEntries.length; i++) {
    for (let j = 0; j < validatedEntries.length; j++) {
      if (i === j) continue;
      const nameA = validatedEntries[i].entry.name;
      const nameB = validatedEntries[j].entry.name;
      for (const seed of declaredSeeds) {
        const key = `${nameA}\0${nameB}\0${seed}`;
        if (!seenSchedule.has(key)) {
          errors.push(`Schedule missing required match (${nameA} vs ${nameB}, seed ${seed}).`);
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    entryMap,
    validatedEntries,
  };
}

/**
 * Compare recorded matches, ranking, intervals, pairwise table, sideSummary, and food
 * totals against the freshly replayed matches.
 */
export function compareReplayedResults(results, validatedEntries, replayedMatches) {
  const errors = [];

  for (let idx = 0; idx < results.matches.length; idx++) {
    const rec = results.matches[idx];
    const rep = replayedMatches[idx];
    if (!rep) {
      errors.push(`Match ${idx}: missing replayed match.`);
      continue;
    }
    if (rec.aHash !== rep.aHash) {
      errors.push(`Match ${idx} (${rec.a} vs ${rec.b}, seed ${rec.seed}): aHash mismatch.`);
    }
    if (rec.bHash !== rep.bHash) {
      errors.push(`Match ${idx} (${rec.a} vs ${rec.b}, seed ${rec.seed}): bHash mismatch.`);
    }
    if (rep.ant_hash !== rec.ant_hash) {
      errors.push(
        `Match ${idx} (${rec.a} vs ${rec.b}, seed ${rec.seed}): ant_hash mismatch (recorded ${rec.ant_hash}, replayed ${rep.ant_hash}).`,
      );
    }
    if (rep.scoreA !== rec.scoreA || rep.scoreB !== rec.scoreB) {
      errors.push(
        `Match ${idx} (${rec.a} vs ${rec.b}, seed ${rec.seed}): score mismatch (recorded ${rec.scoreA}-${rec.scoreB}, replayed ${rep.scoreA}-${rep.scoreB}).`,
      );
    }
    if (rep.winner !== rec.winner || rep.reason !== rec.reason) {
      errors.push(
        `Match ${idx} (${rec.a} vs ${rec.b}, seed ${rec.seed}): winner/reason mismatch (recorded ${rec.winner}/${rec.reason}, replayed ${rep.winner}/${rep.reason}).`,
      );
    }
    if (rep.aliveA !== rec.aliveA || rep.aliveB !== rec.aliveB) {
      errors.push(
        `Match ${idx} (${rec.a} vs ${rec.b}, seed ${rec.seed}): survival mismatch.`,
      );
    }
    if (!numbersClose(rec.foodA, rep.foodA, 1e-4) || !numbersClose(rec.foodB, rep.foodB, 1e-4)) {
      errors.push(
        `Match ${idx} (${rec.a} vs ${rec.b}, seed ${rec.seed}): food mismatch (recorded ${rec.foodA}/${rec.foodB}, replayed ${rep.foodA}/${rep.foodB}).`,
      );
    }
    if (rep.ticks !== rec.ticks) {
      errors.push(
        `Match ${idx} (${rec.a} vs ${rec.b}, seed ${rec.seed}): ticks mismatch (recorded ${rec.ticks}, replayed ${rep.ticks}).`,
      );
    }
  }

  // Recompute ranking, intervals, pairwise table, sideSummary, and food totals strictly from replayedMatches.
  const recomputed = computeRanking(validatedEntries, replayedMatches, results.seeds, {
    bootstrapSamples: results.uncertainty?.samples ?? DEFAULT_BOOTSTRAP_SAMPLES,
    confidence: results.uncertainty?.confidence ?? DEFAULT_BOOTSTRAP_CONFIDENCE,
    bootstrapSeed: results.uncertainty?.seed ?? DEFAULT_BOOTSTRAP_SEED,
    priorDraws: results.uncertainty?.priorDraws ?? DEFAULT_BT_PRIOR_DRAWS,
    anchorName: results.uncertainty?.anchor?.name ?? undefined,
  });

  // 1. Compare ranking rows (including Elo, intervals, plain points, survival, mean food, ties).
  if (results.ranking.length !== recomputed.ranking.length) {
    errors.push(
      `Ranking length mismatch: recorded ${results.ranking.length}, recomputed ${recomputed.ranking.length}.`,
    );
  } else {
    for (let i = 0; i < recomputed.ranking.length; i++) {
      const recRow = results.ranking[i];
      const expRow = recomputed.ranking[i];
      if (!isPlainObject(recRow)) {
        errors.push(`Ranking row ${i} is not an object.`);
        continue;
      }
      if (
        recRow.name !== expRow.name ||
        recRow.author !== expRow.author ||
        recRow.brain !== expRow.brain ||
        recRow.hash !== expRow.hash ||
        recRow.points !== expRow.points ||
        recRow.games !== expRow.games ||
        recRow.wins !== expRow.wins ||
        recRow.draws !== expRow.draws ||
        recRow.losses !== expRow.losses ||
        recRow.isAnchor !== expRow.isAnchor
      ) {
        errors.push(
          `Ranking row ${i} mismatch: recorded ${recRow.name} (${recRow.points}/${recRow.games}, W-D-L ${recRow.wins}-${recRow.draws}-${recRow.losses}), recomputed ${expRow.name} (${expRow.points}/${expRow.games}, W-D-L ${expRow.wins}-${expRow.draws}-${expRow.losses}).`,
        );
      }
      if (
        !numbersClose(recRow.elo, expRow.elo, 1e-4) ||
        !numbersClose(recRow.eloSe, expRow.eloSe, 1e-4) ||
        !numbersClose(recRow.confidence, expRow.confidence, 1e-6) ||
        !pairsClose(recRow.eloCi, expRow.eloCi, 1e-4) ||
        !pairsClose(recRow.pointsCi, expRow.pointsCi, 1e-4) ||
        !pairsClose(recRow.rateCi, expRow.rateCi, 1e-4)
      ) {
        errors.push(
          `Ranking row ${i} ("${expRow.name}") rating/interval mismatch: recorded Elo ${recRow.elo} CI ${JSON.stringify(recRow.eloCi)} (conf ${recRow.confidence}) / pts CI ${JSON.stringify(recRow.pointsCi)}, recomputed Elo ${expRow.elo} CI ${JSON.stringify(expRow.eloCi)} (conf ${expRow.confidence}) / pts CI ${JSON.stringify(expRow.pointsCi)}.`,
        );
      }
      if (
        !numbersClose(recRow.scoreRate, expRow.scoreRate, 1e-4) ||
        !numbersClose(recRow.survivalRate, expRow.survivalRate, 1e-4) ||
        !numbersClose(recRow.meanFoodDelivered, expRow.meanFoodDelivered, 1e-2)
      ) {
        errors.push(
          `Ranking row ${i} ("${expRow.name}") summary stats mismatch: recorded meanFood=${recRow.meanFoodDelivered} survival=${recRow.survivalRate}, recomputed meanFood=${expRow.meanFoodDelivered} survival=${expRow.survivalRate}.`,
        );
      }
      if (
        !arraysEqual(recRow.rankRange, expRow.rankRange) ||
        recRow.rankLabel !== expRow.rankLabel ||
        !arraysEqual(recRow.indistinguishableFrom, expRow.indistinguishableFrom) ||
        !arraysEqual(recRow.strictlyAheadOf, expRow.strictlyAheadOf)
      ) {
        errors.push(
          `Ranking row ${i} ("${expRow.name}") rank/separability mismatch: recorded ${recRow.rankLabel}, recomputed ${expRow.rankLabel}.`,
        );
      }
    }
  }

  // 2. Compare pairwise table (including Elo diff & CI).
  if (results.pairwise.length !== recomputed.pairwise.length) {
    errors.push(
      `Pairwise length mismatch: recorded ${results.pairwise.length}, recomputed ${recomputed.pairwise.length}.`,
    );
  } else {
    for (let i = 0; i < recomputed.pairwise.length; i++) {
      const recPair = results.pairwise[i];
      const expPair = recomputed.pairwise[i];
      if (
        !isPlainObject(recPair) ||
        recPair.a !== expPair.a ||
        recPair.b !== expPair.b ||
        recPair.pointsA !== expPair.pointsA ||
        recPair.pointsB !== expPair.pointsB ||
        recPair.winsA !== expPair.winsA ||
        recPair.winsB !== expPair.winsB ||
        recPair.draws !== expPair.draws ||
        recPair.games !== expPair.games ||
        recPair.separable !== expPair.separable ||
        !numbersClose(recPair.eloDiff, expPair.eloDiff, 1e-4) ||
        !numbersClose(recPair.confidence, expPair.confidence, 1e-6) ||
        !pairsClose(recPair.eloDiffCi, expPair.eloDiffCi, 1e-4)
      ) {
        errors.push(
          `Pairwise row ${i} (${expPair.a} vs ${expPair.b}) mismatch against replayed results.`,
        );
      }
    }
  }

  // 3. Compare sideSummary.
  const recSide = results.sideSummary;
  const expSide = recomputed.sideSummary;
  if (
    recSide.side0Wins !== expSide.side0Wins ||
    recSide.side1Wins !== expSide.side1Wins ||
    recSide.draws !== expSide.draws ||
    recSide.matches !== expSide.matches
  ) {
    errors.push(
      `sideSummary mismatch: recorded ${JSON.stringify(recSide)}, recomputed ${JSON.stringify(expSide)}.`,
    );
  }

  return errors;
}

/**
 * Verify a results object by validating its module digest and complete schedule,
 * replaying every match against `module`, and recomputing and comparing all
 * hashes, scores, food totals, rankings, intervals, pairwise stats, and sideSummary.
 */
export function verifyResults(module, results, options = {}) {
  checkEngineModule(module);
  let actualModuleSha;
  try {
    actualModuleSha = resolveModuleSha256(module, options);
  } catch (err) {
    return {
      ok: false,
      errors: [err instanceof Error ? err.message : String(err)],
      checkedMatches: 0,
      moduleSha256: null,
    };
  }

  const pre = validateResultsSchedule(results, actualModuleSha);
  if (!pre.ok) {
    return {
      ok: false,
      errors: pre.errors,
      checkedMatches: 0,
      moduleSha256: actualModuleSha,
    };
  }

  const ms = results.matchSettings;
  const replayedMatches = [];

  for (let idx = 0; idx < results.matches.length; idx++) {
    const rec = results.matches[idx];
    const itemA = pre.entryMap.get(rec.a);
    const itemB = pre.entryMap.get(rec.b);
    const replay = playMatch(module, itemA.entry, itemB.entry, {
      seed: rec.seed,
      width: ms.width,
      height: ms.height,
      maxAnts: ms.maxAnts,
      ticks: ms.ticks,
      startingAdults: ms.startingAdults ?? null,
      worldSettings: ms.worldSettings,
    });
    replayedMatches.push({
      index: idx,
      seed: rec.seed,
      a: itemA.entry.name,
      b: itemB.entry.name,
      aHash: itemA.hash,
      bHash: itemB.hash,
      scoreA: replay.a.score,
      scoreB: replay.b.score,
      winner: replay.winner,
      reason: replay.reason,
      aliveA: replay.a.alive,
      aliveB: replay.b.alive,
      foodA: replay.a.foodDelivered,
      foodB: replay.b.foodDelivered,
      ticks: replay.ticks,
      ant_hash: replay.ant_hash,
    });
  }

  const errors = compareReplayedResults(results, pre.validatedEntries, replayedMatches);
  return {
    ok: errors.length === 0,
    errors,
    checkedMatches: replayedMatches.length,
    moduleSha256: actualModuleSha,
  };
}
