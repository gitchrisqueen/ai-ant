// The settings that change in a running colony (docs/contract.md, keys 34 to 36, 38, 40, 45, 49 and 51): what the world
// has now, and what a changed control sends to it. Each one is a command, so a recording holds it.

export const LIVE_KEYS = [34, 35, 36, 38, 40, 45, 49, 51];

/** These keys alone, of `keys`, as they are. */
export function pickLiveKeys(keys) {
  return Object.fromEntries(LIVE_KEYS.flatMap((k) => (k in keys ? [[k, keys[k]]] : [])));
}

/** The keys a run's world has now: its start keys, then each later command. */
export function keysNow({ start, commands }) {
  const keys = { ...start.keys };
  for (const { type, key, value } of commands) if (type === "set" && LIVE_KEYS.includes(key)) keys[key] = value;
  return keys;
}

/**
 * The keys to set, in order, after one part of the spider choice changed: `part` is "on", "first", "every" or
 * "range". Key 35 brings the spiders, so the other two go before it. A time changed while off is not sent.
 */
export function visitSends(part, { on, first, every, range }) {
  if (part === "range") return [[34, range]];
  if (part === "on") return on ? [[36, every], [34, range], [35, first]] : [[35, 0]];
  if (!on) return [];
  return part === "first" ? [[35, first]] : [[36, every]];
}
