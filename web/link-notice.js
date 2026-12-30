// What the shared-link notice says and does. No DOM of its own here, so Node tests it.

export const SAME_COLONY =
  "It opens this same colony. If an update to the simulation changes how colonies grow, the page says that the link no longer works.";

export const OTHER_VERSION =
  "This link was made with another version of the simulation. This version grows a different colony from it, so it is not shown. Nothing was changed.";
export const DIFFERS =
  "This link does not give the same colony here, so it is not shown. It may have been altered, or made with another version of the simulation. Nothing was changed.";
const OTHER_BUT_SAME = "It was made with another version of the simulation, and still gives the same colony. ";
export const LINK_CHECKING =
  "Rebuilding the shared colony out of sight, to make sure that it matches the link. It will appear here when ready. If you stop, what you see now stays.";
export const LINK_STOPPED = "Stopped. The shared colony was not opened, and nothing was changed.";
export const NO_ENGINE = "Colony links cannot be opened here: the full simulation did not load. Nothing was changed.";

/** The short digest of the engine module, which a link carries, or "" where the browser cannot work one out. */
export async function moduleBuild(bytes, subtle = globalThis.crypto?.subtle) {
  try {
    const digest = await subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest, 0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return "";
  }
}

/**
 * Follow a colony link that decodeColonyLink() has read, with `here` the loaded engine's digest.
 * `replay(saved, { refusal, saysWhy, note })` shows the colony only if it ends on the link's world. A link
 * made with another version says so, whatever else is wrong with it.
 */
export async function openShared({ read, here, line, replay }) {
  const other = Boolean(read.build && here && read.build !== here);
  if (read.error) {
    line.textContent = other ? OTHER_VERSION : read.error;
    return false;
  }
  const how = { refusal: other ? OTHER_VERSION : DIFFERS, saysWhy: !other, note: other ? OTHER_BUT_SAME : "" };
  return replay(read.saved, how);
}

/** Simulated time as the page shows it. 30 ticks are a second. */
export function clockTime(ticks) {
  const seconds = Math.floor(ticks / 30);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export const linkGood = (endTick) => `The link is good. Replaying this colony up to ${clockTime(endTick)}.`;

/**
 * The line for the replay that a link started: it follows the replay to its end. Once the visitor has
 * closed it, or something else has taken it, it stays as it is.
 */
export function linkReplay(endTick, line, note = "") {
  let said = note + linkGood(endTick);
  line.textContent = said;
  const say = (text) => {
    if (line.textContent === said) line.textContent = said = text;
  };
  return {
    finished: (same) =>
      say(same ? `${note}This colony was replayed up to ${clockTime(endTick)}, as in the link.` : "The replay did not end with the colony in the link."),
    stopped: () => say("The replay stopped because the colony was changed."),
  };
}

/**
 * How far a check is after `ms` of it, and about how long is left, so that pressing Stop is an informed
 * choice. Tenths under 10%, so that a long check is seen to move.
 */
export function howFar(tick, endTick, ms) {
  const percent = (100 * tick) / endTick;
  const shown = percent < 10 ? (Math.floor(percent * 10) / 10).toFixed(1) : Math.floor(percent);
  if (!tick || ms < 2000) return `${shown}% checked`;
  const seconds = (ms * (endTick - tick)) / tick / 1000;
  const left = seconds < 90 ? `${Math.max(1, Math.round(seconds))} s` : `${Math.round(seconds / 60)} min`;
  return `${shown}% checked, about ${left} left`;
}

/**
 * Copy the address with `write()` and say how it went on `line`, unless something newer has the line by
 * the time the clipboard answers.
 */
export async function sayCopied(pending, write, line) {
  const turn = pending.claim();
  let how = "Link copied.";
  try {
    await write();
  } catch {
    how = "The link is in the address bar now: copy it from there.";
  }
  if (pending.current(turn)) line.textContent = `${how} ${SAME_COLONY}`;
}

/** A new colony is not the one in the address: a reload must not open that link again. */
export function dropColonyLink(location, history) {
  if (location.hash.startsWith("#colony=")) history.replaceState(null, "", location.pathname + location.search);
}

/** The address changed. Away from a colony link, its check and its message end. */
export function leaveLink(pending, line, hash) {
  if (hash.startsWith("#colony=")) return false;
  if (pending.line === line) pending.cancel();
  line.textContent = "";
  return true;
}

const canFocus = (el) =>
  !el.disabled && el.getClientRects().length > 0 && el.checkVisibility?.({ visibilityProperty: true }) !== false;

/** Run `change`. If focus was in `notice` and its element is gone from view, focus the first of `next` that takes it. */
export function keepFocus(notice, next, change, page = document) {
  const held = notice.contains(page.activeElement) && page.activeElement;
  change();
  if (!held || canFocus(held)) return;
  for (const el of next) {
    if (!el || !canFocus(el)) continue;
    el.focus();
    if (page.activeElement === el) return;
  }
}

/**
 * What Tab goes round while a sheet holds the keyboard: every control in `roots` that can take focus. One in
 * a closed section keeps its box, so asking for boxes alone would leave Tab stuck in front of it.
 */
export const tabStops = (...roots) =>
  roots
    .flatMap((root) => [...root.querySelectorAll("button, input, select, summary, a[href], textarea")])
    .filter(canFocus);
