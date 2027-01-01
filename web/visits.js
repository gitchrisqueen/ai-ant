// The spiders that come by themselves, and how far a spider senses: what the page starts Living Colony with,
// the engine keys for it (docs/contract.md, keys 34 to 36) and the controls in Settings.

const RANGE_KEY = 34;
const FIRST_KEY = 35;
const EVERY_KEY = 36;
// The engine's own sensing range
export const SPIDER_RANGE = 70;

/** Living Colony: visits on, the first after 3 simulated minutes, then one every 4. Times are in seconds. */
export const LIVING_VISITS = Object.freeze({ on: true, first: 180, every: 240, range: SPIDER_RANGE });

/** The keys of a choice. A key at the engine's own value is left out, so that such a run is as it was before. */
export function visitKeys({ on, first, every, range }) {
  const keys = {};
  if (range !== SPIDER_RANGE) keys[RANGE_KEY] = range;
  if (on && first) keys[FIRST_KEY] = first;
  if (on && every) keys[EVERY_KEY] = every;
  return keys;
}

/** A recording's own keys for this, exactly as it holds them. */
export function pickVisitKeys(keys) {
  return Object.fromEntries([RANGE_KEY, FIRST_KEY, EVERY_KEY].flatMap((k) => (k in keys ? [[k, keys[k]]] : [])));
}

/** What the controls show for a run with these keys. */
export function visitsOf(keys) {
  const on = keys[FIRST_KEY] > 0;
  return {
    on,
    first: on ? keys[FIRST_KEY] : LIVING_VISITS.first,
    every: on ? keys[EVERY_KEY] ?? 0 : LIVING_VISITS.every,
    range: keys[RANGE_KEY] ?? SPIDER_RANGE,
  };
}

const minutes = (seconds) => (seconds < 60 ? `${seconds} s` : `${Number((seconds / 60).toFixed(1))} min`);
const SHOWN = { first: minutes, every: (s) => (s ? minutes(s) : "once"), range: (units) => String(units) };

/**
 * `controls` is { on, first, every, range }: the switch and three sliders. `outputs` has the three value texts.
 * `changed(choice, part)` gets the whole choice after the visitor changes one part of it, and the part's name.
 * A slider tells it when it is let go, not at every step of a drag.
 */
export function createVisitControls(controls, outputs, changed) {
  let shown = { ...LIVING_VISITS };
  // A screen reader hears the same words as on screen, not the slider's bare number
  const print = (name, value) => {
    outputs[name].textContent = SHOWN[name](value);
    controls[name].setAttribute("aria-valuetext", SHOWN[name](value));
  };
  const change = (part, value) => changed((shown = { ...shown, [part]: value }), part);

  controls.on.addEventListener("change", () => change("on", controls.on.checked));
  for (const name of Object.keys(SHOWN)) {
    controls[name].addEventListener("input", () => print(name, Number(controls[name].value)));
    controls[name].addEventListener("change", () => change(name, Number(controls[name].value)));
  }

  return {
    show(choice) {
      shown = { ...choice };
      controls.on.checked = choice.on;
      for (const name of Object.keys(SHOWN)) {
        controls[name].value = String(choice[name]);
        print(name, choice[name]);
      }
    },
  };
}
