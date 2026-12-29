// The one check under way: a saved run or a link being replayed out of sight. No DOM here, so Node tests it.

/** `onChange(true)` while a check is under way. A status line's `data-idle` is what it says when idle. */
export function createPending(onChange = () => {}) {
  let token = 0;
  let line = null;
  const set = (next) => {
    line = next;
    onChange(Boolean(line));
  };
  /** Abandon what is under way, with its progress, and say why or go back to idle. */
  function cancel(why = "") {
    token++;
    if (line) line.textContent = why || line.dataset?.idle || "";
    set(null);
  }
  return {
    get line() {
      return line;
    },
    /** Abandon whatever is under way and take the next turn. */
    claim() {
      cancel();
      return token;
    },
    current: (turn) => turn === token,
    show: (status) => set(status),
    done: () => set(null),
    /**
     * Run a check to its end, a slice at a time, for `turn`. Returns its result, or null once the turn is
     * over. However it ends, the check is freed and, if the turn is still this one, the line is let go.
     */
    async run(turn, status, check, { slice, progress, rest }) {
      set(status);
      try {
        while (turn === token) {
          const result = slice();
          if (result.done) return result;
          progress(result);
          await rest();
        }
        return null;
      } finally {
        if (turn === token) set(null);
        check.cancel();
      }
    },
    cancel,
    /**
     * A change by the visitor. An accepted one would be lost when a check or a load succeeds, so it ends
     * whatever turn is under way, whether or not that has a status line yet.
     */
    edit(accepted) {
      if (accepted) cancel(line ? "You changed the colony, so the check stopped. Your change is kept." : "");
    },
  };
}
