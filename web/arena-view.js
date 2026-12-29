// The Arena's viewer controls: sliders, watch a match, replay a results file, open a match link.
// app.js draws the match on the normal field. Text from a file or a link only ever goes in as text.

import {
  createWatch,
  replayVerdict,
  standing,
  outcome,
  readResults,
  encodeLink,
  decodeLink,
  MAX_RESULTS_BYTES,
} from "./arena-match.js";

// Average starting genes from core/brain.blood (FOUNDER_TRAITS and FOUNDER_WEIGHTS)
// and starting colony settings from core/world.blood (keys "5" and "7").
export const DEFAULT_TRAIT_GENES = Object.freeze([0.6, 0.55, 0.5, 0.55, 0.25, 0.65, 0.7, 0.75]);

export const DEFAULT_NETWORK_WEIGHTS = Object.freeze([
  -0.4437, -0.0586, 0.352, -0.0003, -0.0072, 1.7167, 1.7738, 4, -0.0353, -0.0903,
  -0.352, 0.0586, 0.4438, -0.0003, 0.0072, 1.7167, -1.7739, -4, 0.0353, 0.0903,
  -0.7574, 0.0446, 0.6963, 0.4214, 0.0868, -0.0164, 0.0062, -2.6207, -0.0014, -0.0604,
  -0.6961, -0.0446, 0.7572, 0.4213, -0.0868, -0.0164, -0.0062, 2.6178, 0.0014, 0.0358,
  0.6329, -0.6328, 3.4173, -3.4147,
  3.4722, 3.4721, 1.8574, 1.8585,
  0.1625, -0.1625, 0.3095, -0.3097,
  0.0404, -0.0404, -1.0118, 1.0124,
  0.001, -0.2892, 1.6645,
]);

export const DEFAULT_SLIDER_VALUES = Object.freeze({
  speed: 0.6,
  outside: 0.35,
  brood: 0.5,
});

const SLIDER_KEYS = ["speed", "outside", "brood"];

/** All 72 starting genes for a setup that has none: rules uses 64 zeros, network keeps its starting weights. */
export function defaultGenesForBrain(brain) {
  if (brain === 1) {
    return [...DEFAULT_TRAIT_GENES, ...DEFAULT_NETWORK_WEIGHTS, 0, 0, 0, 0, 0];
  }
  return [...DEFAULT_TRAIT_GENES, ...new Array(64).fill(0)];
}

/** Formats a slider readout without hiding extra decimals from hand-edited JSON. */
export function formatSliderValue(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 100) / 100;
  return Math.abs(value - rounded) < 1e-9 ? (Object.is(rounded, -0) ? 0 : rounded).toFixed(2) : String(value);
}

function safeCheckEntry(arena, rawText) {
  if (!arena || typeof arena.checkEntry !== "function" || typeof rawText !== "string") return null;
  try {
    const checked = arena.checkEntry(rawText);
    return checked && checked.ok ? checked : null;
  } catch {
    return null;
  }
}

function normalizeSliderNumber(rawValue) {
  const clamped = rawValue < 0 ? 0 : rawValue > 1 ? 1 : rawValue;
  const rounded = Math.round(clamped * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function formatEntryJson(entry) {
  const lines = [
    `  "format": ${JSON.stringify(entry.format)}`,
    `  "name": ${JSON.stringify(entry.name)}`,
    `  "author": ${JSON.stringify(entry.author)}`,
    `  "brain": ${JSON.stringify(entry.brain)}`,
  ];
  if (Array.isArray(entry.genes)) {
    const rows = [];
    for (let i = 0; i < entry.genes.length; i += 8) {
      rows.push(`    ${entry.genes.slice(i, i + 8).join(", ")}`);
    }
    lines.push(`  "genes": [\n${rows.join(",\n")}\n  ]`);
  }
  if (entry.settings && Object.keys(entry.settings).length > 0) {
    const sLines = Object.keys(entry.settings)
      .sort()
      .map((k) => `    ${JSON.stringify(k)}: ${JSON.stringify(entry.settings[k])}`);
    lines.push(`  "settings": {\n${sLines.join(",\n")}\n  }`);
  }
  if (entry.notes !== undefined) {
    lines.push(`  "notes": ${JSON.stringify(entry.notes)}`);
  }
  return `{\n${lines.join(",\n")}\n}`;
}

/** Reads the three slider values from setup JSON without modifying it and without throwing. */
export function readSliderState(arena, rawText) {
  const checked = safeCheckEntry(arena, rawText);
  if (!checked) return { valid: false, entry: null, values: null };
  const { entry } = checked;
  const hasSetting = (k) => Boolean(entry.settings && Object.prototype.hasOwnProperty.call(entry.settings, k));
  return {
    valid: true,
    entry,
    values: {
      speed: Array.isArray(entry.genes) ? entry.genes[0] : DEFAULT_SLIDER_VALUES.speed,
      outside: hasSetting("5") ? entry.settings["5"] : DEFAULT_SLIDER_VALUES.outside,
      brood: hasSetting("7") ? entry.settings["7"] : DEFAULT_SLIDER_VALUES.brood,
    },
  };
}

/**
 * Applies one slider move to a valid setup and returns `{ ok, entry, values, text }`.
 * Invalid setups are never overwritten and never throw.
 */
export function applySliderChange(arena, rawText, key, rawValue) {
  if (!SLIDER_KEYS.includes(key) || typeof rawValue !== "number" || !Number.isFinite(rawValue)) {
    return { ok: false, entry: null, values: null, text: rawText };
  }
  const state = readSliderState(arena, rawText);
  if (!state.valid) {
    return { ok: false, entry: null, values: null, text: rawText };
  }
  const value = normalizeSliderNumber(rawValue);
  const next = {
    format: state.entry.format,
    name: state.entry.name,
    author: state.entry.author,
    brain: state.entry.brain,
  };
  if (key === "speed") {
    next.genes = Array.isArray(state.entry.genes) ? state.entry.genes.slice() : defaultGenesForBrain(state.entry.brain);
    next.genes[0] = value;
  } else if (Array.isArray(state.entry.genes)) {
    next.genes = state.entry.genes.slice();
  }
  if (key === "outside" || key === "brood") {
    const settingKey = key === "outside" ? "5" : "7";
    next.settings = { ...(state.entry.settings || {}), [settingKey]: value };
  } else if (state.entry.settings) {
    next.settings = { ...state.entry.settings };
  }
  if (state.entry.notes !== undefined) {
    next.notes = state.entry.notes;
  }
  const text = formatEntryJson(next);
  const verified = safeCheckEntry(arena, text);
  if (!verified) {
    return { ok: false, entry: null, values: null, text: rawText };
  }
  return {
    ok: true,
    entry: verified.entry,
    values: { ...state.values, [key]: value },
    text,
  };
}

function mountArenaSliders(el, page) {
  let arenaMod = null;
  let arenaPromise = null;
  const getArena = () => {
    if (arenaMod) return Promise.resolve(arenaMod);
    arenaPromise ??= Promise.resolve(page.loadArena()).then((mod) => {
      if (mod) arenaMod = mod;
      else arenaPromise = null;
      return mod;
    });
    return arenaPromise;
  };

  for (const side of ["a", "b"]) {
    const select = el(`arena-select-${side}`);
    const textarea = el(`arena-json-${side}`);
    const validEl = el(`arena-valid-${side}`);
    const sliders = {
      speed: el(`arena-slider-${side}-speed`),
      outside: el(`arena-slider-${side}-outside`),
      brood: el(`arena-slider-${side}-brood`),
    };
    const outputs = {
      speed: el(`arena-val-${side}-speed`),
      outside: el(`arena-val-${side}-outside`),
      brood: el(`arena-val-${side}-brood`),
    };
    if (!textarea || SLIDER_KEYS.some((k) => !sliders[k] || !outputs[k])) continue;

    let writing = false;
    let syncToken = 0;

    const renderReadState = (state) => {
      for (const k of SLIDER_KEYS) {
        sliders[k].disabled = !state.valid;
        if (state.valid) {
          sliders[k].value = String(state.values[k]);
          outputs[k].textContent = formatSliderValue(state.values[k]);
        } else {
          outputs[k].textContent = "—";
        }
      }
    };

    const syncFromText = () => {
      if (writing) return;
      const run = (arena) => {
        if (!arena || writing) return;
        renderReadState(readSliderState(arena, textarea.value));
      };
      if (arenaMod) {
        run(arenaMod);
      } else {
        const token = ++syncToken;
        getArena().then((arena) => {
          if (token === syncToken) run(arena);
        });
      }
    };

    const onSliderInput = (key) => {
      const apply = (arena) => {
        if (!arena) return;
        const updated = applySliderChange(arena, textarea.value, key, Number(sliders[key].value));
        if (!updated.ok) {
          renderReadState(readSliderState(arena, textarea.value));
          return;
        }
        for (const k of SLIDER_KEYS) {
          outputs[k].textContent = formatSliderValue(updated.values[k]);
        }
        writing = true;
        try {
          textarea.value = updated.text;
          textarea.dispatchEvent(new Event("input", { bubbles: true }));
        } finally {
          writing = false;
        }
      };
      if (arenaMod) apply(arenaMod);
      else getArena().then(apply);
    };

    for (const k of SLIDER_KEYS) {
      sliders[k].addEventListener("input", () => onSliderInput(k));
    }
    textarea.addEventListener("input", syncFromText);
    if (select) {
      select.addEventListener("change", () => queueMicrotask(syncFromText));
    }
    if (validEl && typeof MutationObserver !== "undefined") {
      const observer = new MutationObserver(() => syncFromText());
      observer.observe(validEl, { childList: true, characterData: true, subtree: true });
    }
    if (textarea.value.length > 0) syncFromText();
  }
}

/**
 * `page` is what app.js gives: engine, moduleBytes, isStandin, loadArena(), readSetup() (the two entries, seed and
 * ticks of the form, or null), showMatch(world, brains, restart), hideMatch(), openArena(), finish().
 */
export function mountArenaViewer(page) {
  const el = (id) => document.getElementById(id);
  const bar = el("watch-bar");
  const linkField = el("watch-link");
  const linkRow = el("watch-link-row");
  const status = el("watch-status");
  const fileInput = el("arena-results-file");
  const rowSelect = el("arena-rows");
  const btnRow = el("btn-arena-replay");
  const replayStatus = el("arena-replay-status");
  const btnWatch = el("btn-arena-watch");
  const NO_STANDIN = "A match cannot be watched: the ant engine did not load, so the page runs a simpler stand-in. Reload the page or try a recent browser.";
  const clock = (tick) => `${Math.floor(tick / 1800)}:${String(Math.floor(tick / 30) % 60).padStart(2, "0")}`; // 30 ticks a second

  mountArenaSliders(el, page);

  let current = null; // { watch, a, b, spec, recorded }
  let moduleSha256 = null; // of the loaded engine, worked out for the first recorded match
  let rows = [];
  let fileToken = 0;

  function show({ a, b, spec, recorded = null }, arena) {
    if (page.isStandin) throw new Error(NO_STANDIN);
    const names = [a.name, b.name];
    if (recorded) moduleSha256 ??= arena.sha256Hex(page.moduleBytes);
    let shown = "";
    const onStep = ({ tick, stats, result }) => {
      el("watch-clock").textContent = `${clock(tick)} of ${clock(spec.ticks)} (tick ${tick} of ${spec.ticks})`;
      el("watch-seed").textContent = `Seed ${spec.seed}`;
      names.forEach((name, i) => {
        const s = stats[i];
        el(`watch-name-${i}`).textContent = name;
        el(`watch-score-${i}`).textContent = `${Math.round(s[10])} food brought home · ${Math.round(s[1])} ants`;
      });
      const score = arena.scoreColonies(stats[0], stats[1]);
      let text = standing(score, names);
      if (result) {
        text = outcome(score, names);
        el("watch-hash").textContent = result.ant_hash;
        el("watch-details").classList.remove("hidden");
        if (recorded) {
          const verdict = replayVerdict(result, recorded, moduleSha256);
          el("watch-verdict").textContent = verdict.text;
          el("watch-verdict").dataset.same = verdict.same;
        }
        page.finish();
      }
      // The status is read aloud, so it changes only when it says something new.
      if (text !== shown) status.textContent = shown = text;
    };
    const watch = createWatch(arena, page.engine, a, b, spec, onStep);
    current?.watch.cancel();
    current = { watch, a, b, spec, recorded };
    el("watch-verdict").textContent = recorded ? "Replaying a recorded match. At the end the page says whether it went the same way." : "";
    delete el("watch-verdict").dataset.same;
    el("watch-details").classList.add("hidden");
    page.showMatch(watch.world, [a.brain, b.brain], () => show(current, arena));
    bar.classList.remove("hidden"); // first, so that the status is read aloud
    watch.report();

    const link = encodeLink(a, b, spec);
    linkRow.classList.toggle("hidden", !link);
    el("watch-no-link").classList.toggle("hidden", Boolean(link));
    linkField.value = link ? `${location.href.split("#")[0]}${link}` : "";
    history.replaceState(null, "", link || location.pathname + location.search);
  }

  function end() {
    if (!current) return;
    page.hideMatch();
    current.watch.cancel();
    current = null;
    bar.classList.add("hidden");
    history.replaceState(null, "", location.pathname + location.search);
  }

  // Shows what went wrong where the visitor is looking.
  function tryShow(match, arena, report) {
    try {
      show(match, arena);
      el("btn-pause").focus({ preventScroll: true });
      window.scrollTo(0, 0);
    } catch (err) {
      report.textContent = err.message;
    }
  }

  btnWatch.addEventListener("click", async () => {
    const setup = page.readSetup();
    if (!setup) return;
    const arena = await page.loadArena();
    const { a, b, seed, ticks } = setup;
    tryShow({ a, b, spec: { seed, ticks, maxAnts: 5000, startingAdults: null, worldSettings: {} } }, arena, el("arena-progress"));
  });

  el("btn-arena-open-results").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    fileInput.value = ""; // so that the same file can be picked again
    if (!file) return;
    const token = ++fileToken;
    const arena = await page.loadArena();
    let read;
    try {
      read =
        file.size > MAX_RESULTS_BYTES
          ? { error: "This file cannot be used: it is larger than 8 MB." }
          : readResults(arena, await file.text());
    } catch {
      read = { error: "This file cannot be used: it could not be read." };
    }
    if (token !== fileToken) return;
    rows = (read.rows ?? []).map((row) => ({ ...row, recorded: { ...row.recorded, moduleSha256: read.moduleSha256 } }));
    rowSelect.replaceChildren(
      ...rows.map(({ a, b, spec, recorded }, i) => {
        const option = document.createElement("option");
        option.value = String(i);
        option.textContent = `${i + 1}. ${a.name} ${recorded.scoreA} : ${recorded.scoreB} ${b.name}, seed ${spec.seed}`;
        return option;
      }),
    );
    rowSelect.classList.toggle("hidden", !rows.length);
    btnRow.classList.toggle("hidden", !rows.length);
    btnRow.disabled = page.isStandin;
    if (rows.length) rowSelect.selectedIndex = 0;
    showRow();
    replayStatus.textContent = read.error ?? `${rows.length} matches. Pick one and watch it.`;
  });

  // A narrow list cuts a long row off, so the chosen one is written out under it.
  const showRow = () => {
    el("arena-row-detail").textContent = rowSelect.selectedOptions[0]?.textContent ?? "";
  };
  rowSelect.addEventListener("change", showRow);

  async function replayRow() {
    const row = rows[rowSelect.selectedIndex];
    if (!row || btnRow.disabled) return;
    tryShow(row, await page.loadArena(), replayStatus);
  }
  btnRow.addEventListener("click", replayRow);

  el("btn-watch-restart").addEventListener("click", async () => current && show(current, await page.loadArena()));
  el("btn-watch-back").addEventListener("click", () => {
    end();
    page.openArena();
    btnWatch.focus({ preventScroll: true });
  });
  linkField.addEventListener("focus", () => linkField.select());
  // Going to another view ends the match. The glossary is only looked at, so it does not.
  for (const button of document.querySelectorAll("[data-mode]:not([data-mode='glossary'])")) {
    button.addEventListener("click", end);
  }

  async function openLink() {
    const { hash } = location;
    if (!hash.startsWith("#match=")) return;
    end(); // a match already on the field makes way
    page.openArena();
    const arena = await page.loadArena();
    if (!arena) return; // the Arena view says why
    const match = decodeLink(arena, hash);
    if (match.error) el("arena-progress").textContent = match.error;
    else tryShow(match, arena, el("arena-progress"));
  }
  window.addEventListener("hashchange", openLink);
  openLink();
}
