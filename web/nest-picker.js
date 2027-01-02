// With new nests (key 45) the nest view can show any nest, one at a time. This is the row of buttons that picks it:
// one line, which scrolls sideways when the nests do not fit. Each button has the number of its nest, and its colour
// and shape as on the field.

import { COLONY_COLORS, NEST_SHAPES } from "./founding.js";

// The fade at each end of the row, in pixels (styles.css, .nest-row)
const FADE = 24;
/** What a screen reader says for each shape (founding.js, NEST_SHAPES), by nest place. */
export const SHAPE_WORDS = Object.freeze([
  "", "", "circle", "triangle", "square", "diamond", "two flat lines", "two upright lines",
]);

/** The name of a nest's button. The shape is said as a word, and once: the name stands in place of the text. */
export const nestName = (number, slot) => {
  return SHAPE_WORDS[slot] ? `Nest ${number}, ${SHAPE_WORDS[slot]}` : `Nest ${number}`;
};

/** The nests that have an inside, by number. A queen still walking has none yet. */
export const openNests = (nests) => nests.filter((nest) => !nest.walking).sort((a, b) => a.number - b.number);

/**
 * The nest to show. `slot` is the nest place the visitor pressed on the field, or null. `number` is the nest shown
 * until now, or 0. When both are gone it is the first nest there is. Null when no nest has an inside.
 */
export function nestToShow(nests, number, slot) {
  const open = openNests(nests);
  const pressed = slot === null ? null : open.find((nest) => nest.slot === slot);
  return pressed ?? open.find((nest) => nest.number === number) ?? open[0] ?? null;
}

/** What is said when the nest shown is no more. */
export function endedText(number, next) {
  return `Nest ${number} has ended. ${next ? `This is nest ${next}.` : "A queen is walking to a new place."}`;
}

/** `onPick(number)` runs when the visitor picks a nest. */
export function createNestPicker(doc, onPick) {
  const line = doc.createElement("div");
  line.className = "nest-picker";
  const word = doc.createElement("span");
  word.textContent = "Nest";
  word.setAttribute("aria-hidden", "true"); // each button says it
  const row = doc.createElement("div");
  row.className = "nest-row";
  row.setAttribute("role", "radiogroup");
  row.setAttribute("aria-label", "Nest to show");
  line.append(word, row);

  const buttons = new Map(); // by nest number, so that a button keeps the focus while others come and go
  let drawn = "";
  let chosen = 0;

  // A faded end says that there is more that way
  function showEnds() {
    const left = row.scrollLeft, most = row.scrollWidth - row.clientWidth;
    row.classList.toggle("more-left", left > 1);
    row.classList.toggle("more-right", left < most - 1);
  }
  row.addEventListener("scroll", showEnds, { passive: true });
  if (typeof ResizeObserver === "function") new ResizeObserver(showEnds).observe(row);

  // The chosen one goes to the middle, so that the next one on each side can be pressed. The page does not move.
  function centre(button) {
    row.scrollLeft = button.offsetLeft - (row.clientWidth - button.offsetWidth) / 2;
    showEnds();
  }

  // The fade dims what lies under it, so the nest shown is never left there
  function clearOfFade(button) {
    for (let again = 0; again < 2; again++) {
      const left = button.offsetLeft - row.scrollLeft, right = left + button.offsetWidth;
      const from = row.classList.contains("more-left") ? FADE : 0;
      const to = row.clientWidth - (row.classList.contains("more-right") ? FADE : 0);
      if (left < from) row.scrollLeft -= from - left;
      else if (right > to) row.scrollLeft += right - to;
      else return;
      showEnds();
    }
  }

  // A plain wheel moves the row while there is more that way, then the page again
  row.addEventListener("wheel", (ev) => {
    if (ev.ctrlKey || ev.metaKey || Math.abs(ev.deltaX) >= Math.abs(ev.deltaY)) return;
    const before = row.scrollLeft;
    row.scrollLeft += ev.deltaY * (ev.deltaMode === 1 ? 16 : 1);
    if (row.scrollLeft !== before) ev.preventDefault();
  }, { passive: false });

  row.addEventListener("keydown", (ev) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const numbers = [...buttons.keys()].sort((a, b) => a - b);
    const at = numbers.indexOf(chosen), last = numbers.length - 1;
    const to = {
      ArrowRight: at === last ? 0 : at + 1, ArrowDown: at === last ? 0 : at + 1,
      ArrowLeft: at <= 0 ? last : at - 1, ArrowUp: at <= 0 ? last : at - 1, Home: 0, End: last,
    }[ev.key];
    if (to === undefined) return;
    ev.preventDefault();
    ev.stopPropagation();
    onPick(numbers[to]);
    buttons.get(numbers[to])?.focus({ preventScroll: true });
  });

  function make(number) {
    const button = doc.createElement("button");
    button.type = "button";
    button.setAttribute("role", "radio");
    button.addEventListener("click", () => onPick(number));
    buttons.set(number, button);
    return button;
  }

  return {
    element: line,
    update(nests, number, dark) {
      const open = openNests(nests);
      const key = `${number} ${dark} ${open.map((nest) => `${nest.number}:${nest.slot}`)}`;
      if (key === drawn) return;
      drawn = key;
      const held = row.contains(doc.activeElement);
      for (const [old, button] of buttons) {
        if (open.some((nest) => nest.number === old)) continue;
        button.remove();
        buttons.delete(old);
      }
      open.forEach((nest, i) => {
        const button = buttons.get(nest.number) ?? make(nest.number);
        if (row.children[i] !== button) row.insertBefore(button, row.children[i] ?? null);
        const shape = NEST_SHAPES[nest.slot];
        button.textContent = shape ? `${nest.number} ${shape}` : String(nest.number);
        button.setAttribute("aria-label", nestName(nest.number, nest.slot));
        button.style.borderBottomColor = COLONY_COLORS[dark ? "dark" : "light"][nest.slot];
        button.setAttribute("aria-checked", String(nest.number === number));
        button.classList.toggle("is-active", nest.number === number);
        button.tabIndex = nest.number === number ? 0 : -1;
      });
      const now = buttons.get(number);
      if (now && number !== chosen) centre(now);
      else showEnds();
      if (now) clearOfFade(now);
      chosen = number;
      if (held && !row.contains(doc.activeElement)) now?.focus({ preventScroll: true });
    },
  };
}
