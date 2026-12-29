// AI_ANT Strategist entry point matching docs/contract.md:
//   export const info   // { name, model, version, license, source, downloadBytes, runtime, revision }
//   export async function createStrategist({ onStatus, onDecision })
//   // returns { load(), decide(stats, history), dispose() }
//   // decide resolves to [{ tool, value, reason }], with at most 3 entries

import { TOOLS, TOOL_NAMES, MAX_ACTIONS, validateActions } from "./schema.js";
import { parseStats, summarizeHistory } from "./prompt.js";
import { createScriptedStrategist, decideScripted, scriptedInfo } from "./scripted.js";
import { createDecisionRecorder, createReplayStrategist, commandsAt, checkReplayable } from "./record.js";

export const info = scriptedInfo;

export async function createStrategist(options = {}) {
  const { mode = "scripted", onStatus, onDecision } = options || {};
  if (mode !== "scripted") {
    throw new Error(`Unsupported strategist mode "${String(mode)}"; only "scripted" is available`);
  }
  return createScriptedStrategist({ onStatus, onDecision });
}

export {
  TOOLS,
  TOOL_NAMES,
  MAX_ACTIONS,
  validateActions,
  parseStats,
  summarizeHistory,
  createScriptedStrategist,
  decideScripted,
  scriptedInfo,
  createDecisionRecorder,
  createReplayStrategist,
  commandsAt,
  checkReplayable,
};
