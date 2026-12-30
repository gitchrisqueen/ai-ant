// Tool definitions and strict action validation for strategist commands.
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

const ACTION_KEYS = new Set(["tool", "value", "reason"]);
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
