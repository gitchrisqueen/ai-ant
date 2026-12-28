// Applies a strategist's answer to the world and records each command that took effect.

export const STRATEGIST_TOOLS = {
  set_foragers: { key: 5, min: 0, max: 1, label: "foragers" },
  set_scent: { key: 6, min: 0, max: 2, label: "scent" },
  set_brood_feed: { key: 7, min: 0, max: 1, label: "brood feed" },
};

/**
 * `tick` is the world's tick now, when the commands are set. It is not the tick of the statistics
 * the model was given: a replay sets each command again at the recorded tick.
 */
export function applyActions({ world, colony, actions, tick, decisionIndex, recorder }) {
  const applied = [];
  for (const item of actions) {
    if (applied.length >= 3) break;
    const spec = item && typeof item === "object" ? STRATEGIST_TOOLS[item.tool] : null;
    if (!spec) continue;
    const value = Number(item.value);
    if (!Number.isFinite(value) || value < spec.min || value > spec.max) continue;
    if (!world.set(colony, spec.key, value)) continue;
    const record = { decisionIndex, colony, key: spec.key, value, appliedTick: tick };
    recorder?.recordApplied?.(record);
    const reason = typeof item.reason === "string" ? item.reason.trim() : "";
    applied.push({ ...record, label: spec.label, reason });
  }
  return applied;
}
