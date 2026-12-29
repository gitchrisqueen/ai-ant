// The Arena's viewer controls: watch a match, replay a row of a results file, open a match link.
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
