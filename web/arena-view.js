// The Arena's viewer controls: sliders, watch a match, replay a results file, open a match link.
// app.js draws the match on the normal field. Text from a file or a link only ever goes in as text.

import {
  createWatch,
  replayVerdict,
  engineProblem,
  standing,
  outcome,
  ruleTexts,
  readResults,
  encodeLink,
  decodeLink,
  MATCH_WIDTH,
  dropMatchAddress,
  MAX_RESULTS_BYTES,
} from "./arena-match.js";
import { padScent } from "./arena-worlds.js";
import { usage } from "./usage.js";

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

export const DEFAULT_SLIDER_VALUES = Object.freeze({ speed: 0.6, outside: 0.35, brood: 0.5 });
const MAY_DIFFER = "The match still plays, but it may not end the same way as when the link was made.";
export const OTHER_ENGINE_MSG = `This match link was made with another version of the simulation. ${MAY_DIFFER}`;
export const NO_ENGINE_MSG = `This match link does not say which version of the simulation it was made with. ${MAY_DIFFER}`;
export const SLIDERS_INVALID_MSG = "Fix the setup to use the sliders";
export const SLIDERS_RULES_MSG = "The sliders are for setups without rules. Change this one in its text below.";
export const GENES_ADDED_MSG =
  "Moving Ant walking speed added a list called “genes” to that colony’s setup text. To go back, delete that whole list there. Picking an example replaces the whole setup.";

const SLIDER_KEYS = ["speed", "outside", "brood"];
const hasOwn = (obj, key) => Boolean(obj && Object.prototype.hasOwnProperty.call(obj, key));

/** All 72 starting genes for a setup that has none: rules uses 64 zeros, network keeps its starting weights. */
export function defaultGenesForBrain(brain) {
  return brain === 1
    ? [...DEFAULT_TRAIT_GENES, ...DEFAULT_NETWORK_WEIGHTS, 0, 0, 0, 0, 0]
    : [...DEFAULT_TRAIT_GENES, ...new Array(64).fill(0)];
}

/** Formats a slider readout without hiding extra decimals from hand-edited JSON. */
export function formatSliderValue(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 100) / 100;
  return Math.abs(value - rounded) < 1e-9 ? (Object.is(rounded, -0) ? 0 : rounded).toFixed(2) : String(value);
}

/** Extracts the three slider values from a validated entry object. */
export function sliderValuesFromEntry(entry) {
  return {
    speed: Array.isArray(entry.genes) ? entry.genes[0] : DEFAULT_SLIDER_VALUES.speed,
    outside: hasOwn(entry.settings, "5") ? entry.settings["5"] : DEFAULT_SLIDER_VALUES.outside,
    brood: hasOwn(entry.settings, "7") ? entry.settings["7"] : DEFAULT_SLIDER_VALUES.brood,
  };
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

/**
 * Applies one slider move directly to the parsed original setup object and writes it back with
 * JSON.stringify(next, null, 2). Invalid setups are never overwritten and never throw.
 */
export function applySliderChange(arena, rawText, key, rawValue) {
  const fail = { ok: false, entry: null, text: rawText };
  if (!SLIDER_KEYS.includes(key) || typeof rawValue !== "number" || !Number.isFinite(rawValue)) return fail;
  const checked = safeCheckEntry(arena, rawText);
  if (!checked) return fail;
  let next;
  try {
    next = JSON.parse(rawText);
  } catch {
    return fail;
  }
  const clamped = rawValue < 0 ? 0 : rawValue > 1 ? 1 : rawValue;
  const rounded = Math.round(clamped * 100) / 100;
  const value = Object.is(rounded, -0) ? 0 : rounded;
  const addedGenes = key === "speed" && !Array.isArray(next.genes);
  if (key === "speed") {
    if (addedGenes) next.genes = defaultGenesForBrain(checked.entry.brain);
    next.genes[0] = value;
  } else {
    const settingKey = key === "outside" ? "5" : "7";
    if (!next.settings || typeof next.settings !== "object" || Array.isArray(next.settings)) next.settings = {};
    next.settings[settingKey] = value;
  }
  const text = JSON.stringify(next, null, 2);
  const verified = safeCheckEntry(arena, text);
  return verified ? { ok: true, entry: verified.entry, text, addedGenes } : fail;
}

/**
 * `page` is what app.js gives: engine, moduleBytes, isStandin, loadArena(), readSetup() (the two entries, seed and
 * ticks of the form, or null), showMatch(world, brains, restart), hideMatch(), openArena(), finish().
 * Returns `{ mountSliders(arena, onEntry), syncSliders(side, entry) }`.
 */
export function mountArenaViewer(page) {
  const el = (id) => document.getElementById(id);
  const bar = el("watch-bar");
  const foot = el("watch-foot"); // the link and the buttons, under the field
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

  const sideUi = Object.fromEntries(
    ["a", "b"].map((side) => [
      side,
      {
        textarea: el(`arena-json-${side}`),
        statusEl: el(`arena-sliders-status-${side}`),
        sliders: Object.fromEntries(SLIDER_KEYS.map((k) => [k, el(`arena-slider-${side}-${k}`)])),
        outputs: Object.fromEntries(SLIDER_KEYS.map((k) => [k, el(`arena-val-${side}-${k}`)])),
      },
    ]),
  );

  function syncSliders(side, entry) {
    const ui = sideUi[side];
    if (!ui || SLIDER_KEYS.some((k) => !ui.sliders[k] || !ui.outputs[k])) return;
    const withRules = entry?.format === 2;
    const values = entry && !withRules ? sliderValuesFromEntry(entry) : null;
    for (const k of SLIDER_KEYS) {
      ui.sliders[k].disabled = !values;
      if (values) ui.sliders[k].value = String(values[k]);
      ui.outputs[k].textContent = values ? formatSliderValue(values[k]) : "—";
    }
    if (ui.statusEl) ui.statusEl.textContent = values ? "" : withRules ? SLIDERS_RULES_MSG : SLIDERS_INVALID_MSG;
  }

  const genesNote = el("arena-genes-note");
  let slidersMounted = false;
  function mountSliders(arena, onEntry) {
    if (slidersMounted) return;
    slidersMounted = true;
    for (const side of ["a", "b"]) {
      const ui = sideUi[side];
      if (!ui.textarea || SLIDER_KEYS.some((k) => !ui.sliders[k])) continue;
      for (const k of SLIDER_KEYS) {
        ui.sliders[k].addEventListener("input", () => {
          const updated = applySliderChange(arena, ui.textarea.value, k, Number(ui.sliders[k].value));
          if (!updated.ok) {
            syncSliders(side, null);
            return;
          }
          ui.textarea.value = updated.text;
          if (updated.addedGenes) genesNote.textContent = GENES_ADDED_MSG;
          onEntry(side, updated.entry);
        });
      }
    }
  }

  let current = null; // { watch, a, b, spec, recorded }
  let moduleSha256 = null; // of the loaded engine, worked out when first needed
  const engineSha256 = (arena) => (moduleSha256 ??= arena.sha256Hex(page.moduleBytes));
  const engineBuild = (arena) => engineSha256(arena).slice(0, 16); // the short digest a match link carries
  let rows = [];
  let fileToken = 0;

  // "" when the file came from the engine that is loaded, else what to say before any replay.
  function buildWarning(recordedSha256, arena) {
    if (page.isStandin) return "";
    moduleSha256 ??= arena.sha256Hex(page.moduleBytes);
    const problem = engineProblem(recordedSha256, moduleSha256);
    return problem && `Warning: ${problem}, so a replay here cannot check it.`;
  }

  function show({ a, b, spec, recorded = null, engine = page.engine, world = null, note = "" }, arena) {
    if (page.isStandin) throw new Error(NO_STANDIN);
    // A round of four names the setups, and a solo round has nobody on the second side.
    const { letters = ["A", "B"], empty, ...plain } = spec;
    const solo = empty !== undefined;
    const names = [a.name, solo ? "No rival" : b.name];
    const warning = recorded ? buildWarning(recorded.moduleSha256, arena) : "";
    let shown = status.textContent; // the last match's line, so that the first report clears it
    // The score large, then what it counts: made once a match
    const cells = names.map((name, i) => {
      el(`watch-name-${i}`).textContent = name;
      el(`watch-letter-${i}`).textContent = letters[i] ? `${letters[i]}: ` : "";
      const food = document.createElement("b");
      const ants = document.createTextNode("");
      el(`watch-score-${i}`).replaceChildren(food, ants);
      return { food, ants };
    });
    const put = (node, text) => {
      if (node.textContent !== text) node.textContent = text;
    };
    // Which rule is on. Every text a colony can show is there, and only one is seen, so the bar keeps its height.
    // Not read aloud: it changes often.
    const ruleLines = [a, b].map((entry, i) => {
      const line = el(`watch-rule-${i}`);
      const texts = entry.format === 2 && entry.nest.length && !(solo && i === 1) ? ruleTexts(entry) : [];
      const spans = texts.map((text) => {
        const span = document.createElement("span");
        span.textContent = text;
        return span;
      });
      line.replaceChildren(...spans);
      line.hidden = !spans.length;
      return spans;
    });
    let drawn = -Infinity;
    const onStep = ({ tick, stats, result, ruleOn }) => {
      // At the pace of the other numbers on the page; the end is always shown
      if (result || performance.now() - drawn >= 160) {
        drawn = performance.now();
        put(el("watch-clock"), `${clock(tick)} of ${clock(spec.ticks)} (tick ${tick} of ${spec.ticks})`);
        put(el("watch-seed"), world ? `${world.name}, seed ${spec.seed}` : `Seed ${spec.seed}`);
        cells.forEach(({ food, ants }, i) => {
          put(food, String(Math.round(stats[i][10])));
          put(ants, ` food · ${Math.round(stats[i][1])} ants`);
        });
        ruleLines.forEach((spans, i) => {
          const on = (ruleOn[i] ?? -1) + 1;
          spans.forEach((span, k) => {
            const name = k === on ? "is-on" : "";
            if (span.className !== name) span.className = name;
          });
        });
      }
      const score = arena.scoreColonies(stats[0], stats[1]);
      // Nothing to say before either colony has brought food home
      const level = score.foodA || score.foodB ? "Level so far." : "";
      // One round of four has no winner of its own: food alone does not decide the four rounds.
      const oneOfFour = spec.letters !== undefined;
      let text = solo || oneOfFour ? "" : score.winner === "draw" ? level : standing(score, names);
      if (result) {
        const [first, second] = [Math.round(score.foodA), Math.round(score.foodB)];
        text = !oneOfFour
          ? outcome(score, names)
          : solo
            ? `Round finished: ${letters[0]} alone brought home ${first} food.`
            : `Round finished: ${letters[0]} brought home ${first} food and ${letters[1]} ${second}. Only the two rounds against each other decide the winner.`;
        el("watch-hash").textContent = result.ant_hash;
        el("watch-details").classList.remove("hidden");
        if (recorded) {
          const verdict = replayVerdict(result, recorded, engineSha256(arena));
          el("watch-verdict").textContent = verdict.text;
          el("watch-verdict").dataset.same = verdict.same;
        }
        counted(true);
        page.finish();
      }
      // The status is read aloud, so it changes only when it says something new.
      if (text !== shown) status.textContent = shown = text;
    };
    const watch = createWatch(arena, engine, a, b, plain, onStep);
    current?.watch.cancel();
    current?.counted(false);
    const counted = usage.match([a, b]);
    current = { watch, a, b, spec, recorded, engine, world, note, counted };
    // The field marks its two sides A and B, whichever setup stands there.
    el("watch-swapped").textContent = letters[0] === "B" ? "The setups have swapped sides: on the field, the nest marked A runs setup B." : "";
    el("watch-verdict").textContent = warning || (recorded ? "Replaying a recorded match. At the end the page says whether it went the same way." : "");
    if (warning) el("watch-verdict").dataset.same = "unknown";
    else delete el("watch-verdict").dataset.same;
    el("watch-details").classList.add("hidden");
    // A world of the four is smaller than the page's field: its scent map is padded, and the view closes in on it.
    const drawn_ = world ? padScent(watch.world, world.width, world.height, MATCH_WIDTH >> 2) : watch.world;
    page.showMatch(drawn_, [a.brain ?? 0, b.brain ?? 0], () => show(current, arena), world);
    bar.classList.remove("hidden"); // first, so that the status is read aloud
    foot.classList.remove("hidden");
    if (note) el("watch-verdict").textContent = note; // once the bar shows, so that it is read aloud
    watch.report();

    // A link names a match of two colonies on the page's field, so a solo round and a world have none.
    const link = solo || world ? null : encodeLink(a, b, { ...plain, build: engineBuild(arena) });
    el("watch-no-link").textContent = solo ? "A round without a rival has no link."
      : world ? "A match in one of these worlds has no link." : "These setups are too big for a link.";
    linkRow.classList.toggle("hidden", !link);
    el("watch-no-link").classList.toggle("hidden", Boolean(link));
    linkField.value = link ? `${location.href.split("#")[0]}${link}` : "";
    history.replaceState(null, "", link || location.pathname + location.search);
  }

  function end() {
    if (!current) return;
    page.hideMatch();
    current.watch.cancel();
    current.counted(false);
    current = null;
    bar.classList.add("hidden");
    foot.classList.add("hidden");
    dropMatchAddress(location, history);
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

  // A message that says to press Watch match leads there.
  el("view-arena")?.addEventListener?.("click", (ev) => {
    if (!ev.target.closest?.("[data-goto-watch]")) return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    btnWatch.scrollIntoView({ block: "center", behavior: calm ? "instant" : "smooth" });
    btnWatch.focus({ preventScroll: true });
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
    replayStatus.textContent = read.error ?? `${rows.length} matches. Pick one and watch it. ${buildWarning(read.moduleSha256, arena)}`.trim();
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
    const turn = page.turn?.(); // a page that counts no addresses has nothing to give way to
    const arena = await page.loadArena();
    // Another link was followed while this one loaded
    if (!arena || turn !== page.turn?.()) return; // without an arena, the Arena view says why
    const match = decodeLink(arena, hash);
    if (match.error) el("arena-progress").textContent = match.error;
    else {
      const note = !match.build ? NO_ENGINE_MSG : match.build === engineBuild(arena) ? "" : OTHER_ENGINE_MSG;
      tryShow({ ...match, note }, arena, el("arena-progress"));
    }
  }
  window.addEventListener("hashchange", openLink);
  openLink();

  /** Shows one round on the field: { a, b, spec, engine, world }. */
  const watchRound = async (match) => tryShow(match, await page.loadArena(), el("arena-progress"));
  return { mountSliders, syncSliders, watchRound, endMatch: end };
}
