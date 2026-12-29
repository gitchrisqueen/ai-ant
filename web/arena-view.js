// The Arena's viewer controls: watch a match, replay a row of a results file, open a match link.
// app.js draws the match on the normal field. Text from a file or a link only ever goes in as text.

import {
  createWatch,
  compareResult,
  engineProblem,
  readResults,
  encodeLink,
  decodeLink,
  MAX_RESULTS_BYTES,
} from "./arena-match.js";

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
  const NO_STANDIN = "Watching is off: the page is running its JavaScript stand-in, not the WebAssembly engine.";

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
      el("watch-clock").textContent = `seed ${spec.seed} · tick ${tick} of ${spec.ticks}`;
      names.forEach((name, i) => {
        const s = stats[i];
        el(`watch-name-${i}`).textContent = name;
        el(`watch-score-${i}`).textContent = `${Math.round(s[10])} delivered · ${Math.round(s[1])} ants`;
      });
      const { winner } = arena.scoreColonies(stats[0], stats[1]);
      const who = winner === "draw" ? null : names[winner === "a" ? 0 : 1];
      let text = who ? `${who} leads.` : "Level.";
      if (result) {
        text = who ? `Finished: ${who} wins.` : "Finished: a draw.";
        text += ` Final hash ${result.ant_hash}.`;
        if (recorded) {
          const { same, why } = compareResult(result, recorded);
          const problem = engineProblem(recorded.moduleSha256, moduleSha256);
          let verdict = same ? "✓ Match: same as the recording." : `✗ No match: ${why}. Recorded hash ${recorded.hash}.`;
          if (problem) {
            verdict = `? Not checked: ${problem}. The final world and score here are ${same ? "the same as" : "different from"} the file's.`;
          }
          el("watch-verdict").textContent = verdict;
          el("watch-verdict").dataset.same = problem ? "unknown" : String(same);
        }
        page.finish();
      }
      // The status is read aloud, so it changes only when it says something new.
      if (text !== shown) status.textContent = shown = text;
    };
    const watch = createWatch(arena, page.engine, a, b, spec, onStep);
    current?.watch.cancel();
    current = { watch, a, b, spec, recorded };
    el("watch-verdict").textContent = recorded ? "Replaying a recorded match; the hash is compared at the end." : "";
    delete el("watch-verdict").dataset.same;
    page.showMatch(watch.world, [a.brain, b.brain], () => show(current, arena));
    watch.report();
    bar.classList.remove("hidden");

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
    if (match.error) replayStatus.textContent = match.error;
    else tryShow(match, arena, replayStatus);
  }
  window.addEventListener("hashchange", openLink);
  openLink();
}
