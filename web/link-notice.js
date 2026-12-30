// What the shared-link notice says and does. No DOM of its own here, so Node tests it.

export const SAME_COLONY =
  "It opens the same colony while the page runs the same engine version. A version that runs it differently refuses it.";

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
export function linkReplay(endTick, line) {
  let said = linkGood(endTick);
  line.textContent = said;
  const say = (text) => {
    if (line.textContent === said) line.textContent = said = text;
  };
  return {
    finished: (same) =>
      say(same ? `This colony was replayed up to ${clockTime(endTick)}, as in the link.` : "The replay ended on a different world from the link's."),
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

/** The address changed. Away from a colony link, its check and its message end. */
export function leaveLink(pending, line, hash) {
  if (hash.startsWith("#colony=")) return false;
  if (pending.line === line) pending.cancel();
  line.textContent = "";
  return true;
}

/**
 * What Tab goes round while a sheet holds the keyboard: every control in `roots` that can take focus. One in
 * a closed section keeps its box, so asking for boxes alone would leave Tab stuck in front of it.
 */
export const tabStops = (...roots) =>
  roots
    .flatMap((root) => [...root.querySelectorAll("button, input, select, summary, a[href], textarea")])
    .filter((el) => !el.disabled && el.getClientRects().length && el.checkVisibility?.({ visibilityProperty: true }) !== false);
