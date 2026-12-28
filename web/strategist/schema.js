// Tool definitions, constrained JSON Schema, and strict untrusted-output validation.
// Every model output (and every action list) MUST pass through this checker.
// Bad output never throws and always yields no action ([]).

export const TOOLS = Object.freeze({
  set_foragers: Object.freeze({
    key: 5,
    min: 0,
    max: 1,
    description: "Share of ants outside the nest (0 to 1)",
  }),
  set_scent: Object.freeze({
    key: 6,
    min: 0,
    max: 2,
    description: "Scent strength laid by ants (0 to 2)",
  }),
  set_brood_feed: Object.freeze({
    key: 7,
    min: 0,
    max: 1,
    description: "Share of stored food fed to brood (0 to 1)",
  }),
});

export const TOOL_NAMES = Object.freeze(["set_foragers", "set_scent", "set_brood_feed"]);
export const MAX_ACTIONS = 3;
export const MAX_REASON_CHARS = 160;
export const MAX_RAW_OUTPUT_CHARS = 4096;

// JSON Schema 2020-12 passed to constrained decoders (Transformers.js StructuredOutputProcessor
// and wllama response_format json_schema). Using per-tool object keys enforces exact per-tool
// numeric ranges, forbids unknown tools, forbids duplicate tools, and caps length at 3 tools.
export const CONSTRAINED_JSON_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    set_foragers: {
      type: "object",
      properties: {
        value: { type: "number", minimum: 0, maximum: 1 },
        reason: { type: "string", minLength: 2, maxLength: 48 },
      },
      required: ["value", "reason"],
      additionalProperties: false,
    },
    set_scent: {
      type: "object",
      properties: {
        value: { type: "number", minimum: 0, maximum: 2 },
        reason: { type: "string", minLength: 2, maxLength: 48 },
      },
      required: ["value", "reason"],
      additionalProperties: false,
    },
    set_brood_feed: {
      type: "object",
      properties: {
        value: { type: "number", minimum: 0, maximum: 1 },
        reason: { type: "string", minLength: 2, maxLength: 48 },
      },
      required: ["value", "reason"],
      additionalProperties: false,
    },
  },
  additionalProperties: false,
});

const ACTION_KEYS = new Set(["tool", "value", "reason"]);
const TOOL_ENTRY_KEYS = new Set(["value", "reason"]);
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

function isPlainObject(v) {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function hasExactKeys(obj, allowedSet) {
  const keys = Object.keys(obj);
  if (keys.length !== allowedSet.size) return false;
  for (const k of keys) {
    if (!allowedSet.has(k)) return false;
  }
  return true;
}

function checkReason(reason) {
  if (typeof reason !== "string") return { ok: false, error: "reason must be a string" };
  const trimmed = reason.trim();
  if (trimmed.length === 0) return { ok: false, error: "reason must not be empty" };
  if (trimmed.length > MAX_REASON_CHARS) {
    return { ok: false, error: `reason exceeds ${MAX_REASON_CHARS} characters` };
  }
  if (CONTROL_CHAR_RE.test(trimmed)) {
    return { ok: false, error: "reason contains control characters" };
  }
  return { ok: true, value: trimmed };
}

function checkValue(tool, value) {
  const spec = TOOLS[tool];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { ok: false, error: `value for ${tool} must be a finite number` };
  }
  if (value < spec.min || value > spec.max) {
    return { ok: false, error: `value ${value} for ${tool} outside [${spec.min}, ${spec.max}]` };
  }
  return { ok: true, value };
}

/**
 * Strictly validate an action array matching the contract:
 *   [{ tool, value, reason }], length 0..3, unique tools, no extra fields.
 * Never throws; returns { ok: true, actions } or { ok: false, actions: [], error }.
 */
export function validateActions(candidate) {
  try {
    if (!Array.isArray(candidate)) {
      return { ok: false, actions: [], error: "actions must be an array" };
    }
    if (candidate.length > MAX_ACTIONS) {
      return { ok: false, actions: [], error: `too many actions (max ${MAX_ACTIONS})` };
    }

    const seen = new Set();
    const cleaned = [];

    for (let i = 0; i < candidate.length; i++) {
      const item = candidate[i];
      if (!isPlainObject(item)) {
        return { ok: false, actions: [], error: `action[${i}] must be a plain object` };
      }
      if (!hasExactKeys(item, ACTION_KEYS)) {
        return {
          ok: false,
          actions: [],
          error: `action[${i}] must have exact keys tool, value, reason`,
        };
      }
      const { tool, value, reason } = item;
      if (typeof tool !== "string" || !Object.hasOwn(TOOLS, tool)) {
        return { ok: false, actions: [], error: `unknown tool "${String(tool)}"` };
      }
      if (seen.has(tool)) {
        return { ok: false, actions: [], error: `duplicate tool "${tool}"` };
      }
      seen.add(tool);

      const valCheck = checkValue(tool, value);
      if (!valCheck.ok) return { ok: false, actions: [], error: valCheck.error };

      const reasonCheck = checkReason(reason);
      if (!reasonCheck.ok) return { ok: false, actions: [], error: reasonCheck.error };

      cleaned.push({ tool, value: valCheck.value, reason: reasonCheck.value });
    }

    return { ok: true, actions: cleaned };
  } catch (err) {
    return { ok: false, actions: [], error: `validation error: ${err?.message || "unknown"}` };
  }
}

/**
 * Parse and strictly validate untrusted raw model text.
 * Accepts strict JSON in either:
 *   1. Tool-map object: { set_foragers?: { value, reason }, ... } (matches CONSTRAINED_JSON_SCHEMA)
 *   2. Wrapper object:  { actions: [{ tool, value, reason }, ...] } (no extra top-level keys)
 *   3. Bare array:      [{ tool, value, reason }, ...]
 * Rejects malformed JSON, trailing garbage, extra fields, unknown tools, duplicate tools,
 * and out-of-range or non-finite numbers. Never throws.
 */
export function parseModelOutput(rawText) {
  try {
    if (typeof rawText !== "string") {
      return { ok: false, actions: [], error: "model output must be a string" };
    }
    const trimmed = rawText.trim();
    if (trimmed.length === 0) {
      return { ok: false, actions: [], error: "model output is empty" };
    }
    if (trimmed.length > MAX_RAW_OUTPUT_CHARS) {
      return { ok: false, actions: [], error: "model output exceeds size limit" };
    }

    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ok: false, actions: [], error: "model output is not valid JSON" };
    }

    if (Array.isArray(parsed)) {
      return validateActions(parsed);
    }

    if (!isPlainObject(parsed)) {
      return { ok: false, actions: [], error: "model output JSON must be an object or array" };
    }

    const keys = Object.keys(parsed);
    if (keys.length === 1 && keys[0] === "actions") {
      return validateActions(parsed.actions);
    }

    // Tool-map object format (may be {} for no action)
    const actions = [];
    for (const key of keys) {
      if (!Object.hasOwn(TOOLS, key)) {
        return { ok: false, actions: [], error: `unexpected top-level field "${key}"` };
      }
      const entry = parsed[key];
      if (!isPlainObject(entry) || !hasExactKeys(entry, TOOL_ENTRY_KEYS)) {
        return {
          ok: false,
          actions: [],
          error: `field "${key}" must be an object with exact keys value, reason`,
        };
      }
      actions.push({ tool: key, value: entry.value, reason: entry.reason });
    }

    // Preserve deterministic tool order matching TOOL_NAMES
    actions.sort((a, b) => TOOL_NAMES.indexOf(a.tool) - TOOL_NAMES.indexOf(b.tool));
    return validateActions(actions);
  } catch (err) {
    return { ok: false, actions: [], error: `parse error: ${err?.message || "unknown"}` };
  }
}

/**
 * Validate a models.json manifest object.
 */
export function validateManifest(manifest) {
  const errors = [];
  if (!isPlainObject(manifest)) {
    return { ok: false, errors: ["manifest must be an object"] };
  }
  if (manifest.format !== 1) errors.push("manifest.format must be 1");
  if (!Array.isArray(manifest.models) || manifest.models.length === 0) {
    errors.push("manifest.models must be a non-empty array");
    return { ok: false, errors };
  }

  const ids = new Set();
  const hexShaRe = /^[0-9a-f]{40}$/i;

  for (let i = 0; i < manifest.models.length; i++) {
    const m = manifest.models[i];
    const p = `models[${i}]`;
    if (!isPlainObject(m)) {
      errors.push(`${p} must be an object`);
      continue;
    }
    for (const field of [
      "id",
      "name",
      "model",
      "version",
      "runtime",
      "runtimeVersion",
      "source",
      "revision",
      "license",
      "licenseUrl",
    ]) {
      if (typeof m[field] !== "string" || m[field].trim().length === 0) {
        errors.push(`${p}.${field} must be a non-empty string`);
      }
    }
    if (typeof m.id === "string") {
      if (ids.has(m.id)) errors.push(`duplicate model id "${m.id}"`);
      ids.add(m.id);
    }
    if (typeof m.revision === "string" && !hexShaRe.test(m.revision)) {
      errors.push(`${p}.revision must be a pinned 40-char commit SHA`);
    }
    if (typeof m.licenseUrl === "string" && !m.licenseUrl.startsWith("https://")) {
      errors.push(`${p}.licenseUrl must be an https URL`);
    }
    if (typeof m.downloadBytes !== "number" || !Number.isFinite(m.downloadBytes) || m.downloadBytes <= 0) {
      errors.push(`${p}.downloadBytes must be a positive finite number`);
    }
    if (!isPlainObject(m.needs)) errors.push(`${p}.needs must be an object`);
    if (!isPlainObject(m.promptFormat)) errors.push(`${p}.promptFormat must be an object`);
  }

  if (typeof manifest.defaultModelId !== "string" || !ids.has(manifest.defaultModelId)) {
    errors.push("manifest.defaultModelId must match an entry id in models");
  }

  return { ok: errors.length === 0, errors };
}
