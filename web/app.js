// Main AI_ANT browser application: fixed 30-ticks/s simulation loop, interactive controls,
// charts, ant inspector, optional scripted strategist, and optional Arena view.

import {
  initEngine,
  WORLD_W,
  WORLD_H,
  FIELD_W,
  FIELD_H,
  ANT_STRIDE,
  THING_STRIDE,
  COLONY_SLOTS,
  STATS_LEN,
  GENES_LEN,
  MAX_HEAPS,
  MAX_THINGS,
  MAX_WALLS,
} from "./engine.js";
import { applyActions } from "./strategist-apply.js";
import { createCamera, createFollow, followView, isTwoFingerDrag, MAX_ZOOM } from "./camera.js";
import { strokePoints } from "./stroke.js";
import { renderGlossary } from "./glossary.js";
import { createRunLog, createReplay, stepFrame } from "./runlog.js";
import { createPending } from "./pending.js";
import { createComparison, MATCH } from "./comparison.js";
import {
  howFar, keepFocus, leaveLink, sayCopied, clockTime, tabStops, linkReplay, moduleBuild, openShared, dropColonyLink,
  LINK_CHECKING, LINK_STOPPED, NO_ENGINE,
} from "./link-notice.js";
import {
  buildWorld, createCheck, decodeColonyLink, encodeColonyLink, parseSeed, readRecording, startKeys, withLiving, withNest,
  MAX_FILE_BYTES, MAX_TICKS, SEED_MESSAGE, SETTINGS,
} from "./recording.js";
import { createFedLines } from "./hunger.js";
import { createRenderer, DRAWING_QUALITY, readDrawingQuality, writeDrawingQuality } from "./renderer.js";
import { wipeNote } from "./settings-guide.js";
import { mountArenaViewer } from "./arena-view.js";
import { showStandings } from "./standings.js";
import { createColonyEnd } from "./colony-end.js";
import { createSpiderWatch, NO_STANDIN } from "./spider.js";
import {
  createRainLayer, createRainWatch, rainSupport, FALL_KEY, NO_RAIN, RAIN_EVERY, RAIN_INPUT, RAIN_KEY,
} from "./rain.js";
import { BEETLE_INPUT, createFightWatch, WAR_KEY } from "./fights.js";
import {
  CATERPILLAR_COLONY,
  CATERPILLAR_INPUT,
  LIVING_CATERPILLARS,
  caterpillarKeys,
  caterpillarPalette,
  caterpillarSends,
  caterpillarsOf,
  createCaterpillarControls,
  createCaterpillarLayer,
  createCaterpillarWatch,
  hasCaterpillarsExport,
} from "./caterpillar.js";
import { createVisitControls, LIVING_VISITS, visitKeys, visitsOf } from "./visits.js";
import { COLONY_COLORS, createColonyList, foundingKeys, foundingOf, readColonies, FOUNDING_KEY } from "./founding.js";
import { keysNow, pickLiveKeys, visitSends, LIVE_KEYS } from "./live-keys.js";
import { createNestScent } from "./nest-scent.js";
import { createNestKinds, familyBrain } from "./nest-kinds.js";
import { createNestNames } from "./nest-names.js";
import { createFamilyPanel } from "./family-view.js";
import { mountAiSetup } from "./ai-setup.js";
import { mountRounds } from "./arena-rounds.js";
import { GENE_LABELS, drawPopulationChart, createKinds, drawRecoveryChart } from "./charts.js";
import { createNestView } from "./nest.js";
import { createHarvest, harvestKeys, SECOND_FOOD } from "./harvest.js";
import { findNestPosition, isFighting, markInside, readNestReaches, stepNestReaches } from "./surface.js";
import { usage } from "./usage.js";

const TICK_MS = 1000 / 30;
const MAX_FRAME_SIM_MS = 22;
const HISTORY_LIMIT = 240;
const STRATEGIST_INTERVAL_MS = 5000;

const TOOL_TO_KIND = {
  food: 1,
  wall: 2,
  erase: 3,
  "remove-ants": 4,
  "wipe-scent": 5,
  spider: 6,
  beetle: BEETLE_INPUT,
  caterpillar: CATERPILLAR_INPUT,
  rain: RAIN_INPUT,
};

function formatBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return "unknown size";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

async function boot() {
  const engineBadge = document.getElementById("engine-badge");
  const metricTime = document.getElementById("metric-time");
  const metricAnts = document.getElementById("metric-ants");
  const metricRenderer = document.getElementById("metric-renderer");
  const metricFps = document.getElementById("metric-fps");

  // Theme management (respects system preference, allows manual toggle)
  const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");
  const prefersReducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
  let theme = prefersDark && prefersDark.matches ? "dark" : "light";
  const btnTheme = document.getElementById("btn-theme");

  function applyTheme(next) {
    theme = next;
    document.documentElement.dataset.theme = theme;
    btnTheme.textContent = theme === "dark" ? "Light" : "Dark";
    // The spoken name holds the visible word (WCAG 2.5.3)
    btnTheme.setAttribute("aria-label", `${btnTheme.textContent} theme`);
    if (typeof updateNest === "function") updateNest(true);
    colonyEnd?.redraw();
  }

  let colonyEnd = null; // made once the page parts it needs exist

  // State
  // The engine's own limit, so that food sets the size of a colony and this never does.
  const maxAntsCap = 20000;
  // Room for both colonies of an Arena match, so that the limit does not decide it (docs/survival.md).
  const ARENA_MAX_ANTS = 5000;
  const loaded = await initEngine();
  const engine = loaded.engine;

  if (loaded.isStandin) {
    engineBadge.textContent = "Stand-in engine (JS)";
    engineBadge.classList.add("is-standin");
    engineBadge.title = "Running JavaScript stand-in while the compiled WebAssembly engine is absent. It has no queen: its workers breed.";
    document.getElementById("inheritance-note").textContent =
      "The ant engine did not load, so the page runs a simpler stand-in. It has no queen: its workers breed. In the real engine one queen lays every egg.";
    document.getElementById("val-key-9").textContent = "Workers (stand-in engine)";
  } else {
    engineBadge.textContent = `WebAssembly (${formatBytes(loaded.wasmBytes)})`;
    engineBadge.classList.remove("is-standin");
    engineBadge.title = "Running compiled Blood WebAssembly engine via scenarios/host.mjs.";
    engineBadge.hidden = true; // only the stand-in is worth a badge
  }

  // Allocate read buffers ONCE (zero per-frame allocations)
  const antsBuf = new Float32Array(maxAntsCap * ANT_STRIDE);
  const thingsBuf = new Float32Array(MAX_THINGS * THING_STRIDE);
  const field0Food = new Uint8Array(FIELD_W * FIELD_H);
  const field0Home = new Uint8Array(FIELD_W * FIELD_H);
  const field1Food = new Uint8Array(FIELD_W * FIELD_H);
  const field1Home = new Uint8Array(FIELD_W * FIELD_H);
  const stats0 = new Float32Array(STATS_LEN);
  const stats1 = new Float32Array(STATS_LEN);
  const inspectorGenes = new Float32Array(GENES_LEN);

  let drawingQuality = readDrawingQuality(() => window.localStorage);
  let drawingResizeDue = false;
  let contextLost = false;
  const selectDrawing = document.getElementById("select-drawing");
  if (selectDrawing) selectDrawing.value = drawingQuality;
  const renderer = createRenderer(document.getElementById("colony-canvas"), maxAntsCap, (event) => {
    if (event === "lost") {
      contextLost = true;
      metricRenderer.textContent = "WebGL2 lost, waiting to restore";
    } else if (event === "fallback") {
      contextLost = true;
      metricRenderer.textContent = "Canvas 2D (WebGL2 did not come back)";
    } else {
      contextLost = false;
      drawingResizeDue = true;
      if (selectDrawing) selectDrawing.value = drawingQuality;
      showRenderer();
    }
    colonyEnd?.redraw();
  }, { layers: (c) => [createCaterpillarLayer(c)] });
  const canvas = renderer.canvas;
  function showRenderer() {
    if (contextLost) return;
    const preset = DRAWING_QUALITY[drawingQuality];
    metricRenderer.textContent =
      renderer.backend === "webgl2"
        ? `WebGL2 (${renderer.isSoftware ? "software" : "GPU"}${preset.id === "light" ? ", Light" : ""})`
        : "Canvas 2D (fallback)";
  }
  selectDrawing?.addEventListener("change", () => {
    drawingQuality = selectDrawing.value === "light" ? "light" : "full";
    writeDrawingQuality(() => window.localStorage, drawingQuality);
    drawingResizeDue = true;
    showRenderer();
    if (typeof updateNest === "function") updateNest(true);
    colonyEnd?.redraw();
  });
  showRenderer();

  // Simulation settings
  const state = {
    world: null,
    worldEpoch: 0,
    paused: false,
    speed: 1,
    seed: 1155,
    colonies: 2,
    brain0: 0,
    brain1: 1,
    startAdults: 100,
    scentMode: "both",
    tool: "inspect",
    brushValue: 24,
    // The engine's own defaults (core/world.blood). Keys 5 to 7 are set on colony A only, so any
    // other number here would start the two colonies unequal.
    keys: startKeys(),
    // The visitor's choices, for this colony from the moment they are made and for each new one
    visits: { ...LIVING_VISITS }, // keys 34 to 36
    caterpillars: { ...LIVING_CATERPILLARS }, // key 49
    war: false, // key 40
    founding: false, // key 45, a nest splits
    rain: true, // key 51, showers by themselves
    falls: true, // key 50, food falls in the nest
    colonyRows: null, // the colonies that exist, in a world with key 45
    nestsEpoch: -1, // the last world that had them
    // Colony B's scent strength. Only a loaded recording can change it.
    scentB: 1.0,
    dig: true, // what the world on screen does, for the nest panel's button
    selectedAntId: -1,
    worldTick: 0, // as last returned by the engine
    run: null, // start settings, accepted commands and strategist logs since the last restart
    replay: null, // set while a recording plays back
    lastAntCount: 0,
    stale: true, // the world changed since it was last copied out
    version: 0, // counts copies, so the renderer uploads only new data
    lastThingCount: 0,
    history: [],
    stratHistory: [], // colony A, which is all a strategist sees
    lastSampleTick: -1,
    activeMode: "living",
    brush: { visible: false, x: 0, y: 0, radius: 24 },
    frozen: false, // set by bench/capture.mjs, which needs the world to hold still
  };

  // Frame-time instrumentation
  const targetReaches = new Float32Array(COLONY_SLOTS);
  const drawnReaches = new Float32Array(COLONY_SLOTS);
  let reachEpoch = -1;
  let insideFlags = new Uint8Array(0); // 1 for an ant inside its nest, marked at each copy
  const perf = {
    frameTimes: [],
    rafDeltas: [],
    simTimes: [],
    renderTimes: [],
    lastFpsUpdate: performance.now(),
    framesSinceUpdate: 0,
    fps: 0,
  };

  const worldSize = () => ({ width: WORLD_W, height: WORLD_H, maxAnts: maxAntsCap });
  // A restart, a match, another file or link, or the visitor's own change abandons a check under way
  const btnCheckStop = document.getElementById("btn-check-stop");
  // A link's check reports in the notice over every view; a file's beside the button that loaded it
  const linkStatus = document.getElementById("link-status");
  const linkProgress = document.getElementById("link-progress");
  const btnLinkStop = document.getElementById("btn-link-stop");
  // A button of the notice that goes away while it has focus hands it on: to Close, else to Copy link or the view
  const afterNotice = ["btn-link-close", "btn-copy-link", "colony-canvas", "btn-settings-close", "btn-settings", "btn-menu"];
  const holdFocus = (change) =>
    keepFocus(document.getElementById("link-notice"), afterNotice.map((id) => document.getElementById(id)), change);
  const pending = createPending((busy) => {
    const link = busy && pending.line === linkStatus;
    btnCheckStop.classList.toggle("hidden", !busy || link);
    holdFocus(() => btnLinkStop.classList.toggle("hidden", !link));
    linkProgress.textContent = "";
  });
  btnCheckStop.addEventListener("click", () => pending.cancel("Stopped. Nothing was changed."));
  btnLinkStop.addEventListener("click", () => pending.cancel(LINK_STOPPED));
  document.getElementById("btn-link-close").addEventListener("click", () => holdFocus(() => (linkStatus.textContent = "")));
  let turn = 0; // counts the addresses followed, so that an older one that was still loading gives way
  window.addEventListener("hashchange", () => turn++);
  // Break the colony: the button, its one line of answer and its chart
  const breakBar = document.getElementById("break-colony");
  const btnBreak = document.getElementById("btn-break");
  const breakResult = document.getElementById("break-result");
  const breakChart = document.getElementById("break-chart");
  const breakLegend = document.getElementById("break-legend");
  const breakMode = new URLSearchParams(location.search).get("mode") === "break-the-colony";
  // comparison.js keeps the copy and the food; this page presses, steps it and draws
  const comparison = createComparison({
    apply(entry, tick) {
      state.worldTick = tick; // the recording notes the command at this tick
      return command(entry);
    },
    // Whatever it says, the button and the chart follow: an ended comparison must not leave them behind
    say(text) {
      sayBreak(text);
      showRecovery();
    },
  });
  let parked = null; // the living colony, kept as it was while a match is on the field

  // A new colony digs (keys 21, 31 and 32) from before its first step, whatever the last one did. The stand-in cannot.
  // "Restart without digging" and a replay say otherwise, and an Arena match never digs.
  const familyPanel = createFamilyPanel(document, maxAntsCap);
  const REFUSED = "The simulation refused this change. The control is back as it was.";

  function createFreshWorld(customStartAdults, dig = !loaded.isStandin) {
    // A recording's own start keys, or nothing for a new colony
    const saved = typeof dig === "object" ? dig : null;
    endFastStart();
    if (state.watch) return state.watch.restart(); // R restarts the match on the field
    // At boot there is no world yet, and the address may hold the link that is about to be opened
    if (state.world) dropColonyLink(location, history);
    if (state.world) {
      state.world.free();
      state.world = null;
    }
    state.worldEpoch++;
    pending.cancel();
    linkStatus.textContent = ""; // an old answer does not follow
    const start = {
      seed: state.seed >>> 0,
      colonies: state.colonies,
      brain0: state.brain0,
      brain1: state.brain1,
      adults: customStartAdults ?? state.startAdults,
      keys: {
        ...(loaded.isStandin && !saved ? withNest(state.keys, dig) : withLiving(withNest(state.keys, dig), saved)),
        // The stand-in has none of these
        ...(loaded.isStandin ? {} : saved ? pickLiveKeys(saved) : {
          ...visitKeys(state.visits),
          ...(hasCaterpillars ? caterpillarKeys(state.caterpillars) : {}),
          ...harvest.keys(state.seed),
          ...foundingKeys(state.founding),
          ...(state.war ? { [WAR_KEY]: 1 } : {}),
          ...(state.rain && rainKnown.rain ? { [RAIN_KEY]: RAIN_EVERY } : {}),
        }),
      },
    };
    // Food falls only in a nest with places for food. A recording gives its own.
    const falls = saved ? saved[FALL_KEY] === 1 : state.falls && rainKnown.falls && start.keys[32] === 1;
    if (falls) start.keys[FALL_KEY] = 1;
    const w = buildWorld(engine, start, worldSize());
    if (!w) {
      throw new Error("Engine failed to create world.");
    }
    state.dig = start.keys[21] === 1; // a file without the key was made without digging
    state.replay = null;
    showTips(); // a restart during a replay brings the first steps back
    // What was said about the last world goes with it. The stand-in's line says why loading is off, and stays.
    if (!loaded.isStandin) runStatus.textContent = "";
    state.run = createRunLog(start);
    state.run.strategists = [];
    state.world = w;
    if (hasCaterpillars && !hasCaterpillarsExport(loaded, w)) hideCaterpillars();
    showLive();
    state.scentB = 1.0;
    state.worldTick = 0;
    state.selectedAntId = -1;
    inspEmpty.textContent = INSPECT_HINT; // no word of an ant of the old world
    comparison.watch(w, state.colonies); // a new world frees an earlier one's copy
    showRecovery();
    fieldFull.textContent = "";
    followNote.textContent = "";
    state.history = [];
    state.stratHistory = [];
    state.lastSampleTick = -1;
    if (typeof resetStrategistRecordings === "function") resetStrategistRecordings();
    field1Food.fill(0);
    field1Home.fill(0);
    updateInspectorUI(null);
    readAllBuffers();
    sampleHistoryIfNeeded(true);
    updateStatsUI();
    updateCharts();
    updateKinds(true);
    updateNest(true);
  }

  // --- Break the colony ---
  // Said again only when it changes, so that a screen reader hears each answer once
  function sayBreak(text) {
    if (breakResult.textContent !== text) breakResult.textContent = text;
  }

  function askCut() {
    if (state.watch || btnBreak.getAttribute("aria-disabled") === "true") return;
    if (colonyEnd.stopped) return sayBreak("The colony has died out. Nothing was removed.");
    if (stratSlots.some((slot) => slot.mode !== "off")) {
      return sayBreak("Set the Strategist to Off in Settings first: it would change your colony and not the copy. Nothing was removed.");
    }
    try {
      // A replay goes on until the first removal is taken: command() ends it then
      if (comparison.ask()) setPaused(false);
    } catch (err) {
      stopOnFault(err);
    }
    showRecovery();
  }
  btnBreak.addEventListener("click", askCut);

  function showRecovery() {
    if (state.watch) return;
    const { busy, series } = comparison.view();
    btnBreak.setAttribute("aria-disabled", String(busy));
    breakChart.classList.toggle("hidden", !series.length);
    breakLegend.classList.toggle("hidden", !series.length);
    if (series.length) drawRecoveryChart(breakChart, series, theme === "dark");
  }

  function readAllBuffers() {
    const w = state.world;
    if (!w) return;
    state.lastAntCount = w.readAnts(antsBuf);
    state.lastThingCount = w.readThings(thingsBuf);
    readNestReaches(w, thingsBuf, state.lastThingCount, targetReaches);
    if (state.worldEpoch !== reachEpoch) {
      reachEpoch = state.worldEpoch;
      stepNestReaches(drawnReaches, targetReaches, 0, true, true);
    }
    state.colonyRows = readColonies(w);
    if (state.colonyRows) state.nestsEpoch = state.worldEpoch;
    // Hidden scent channels are not copied.
    const food = state.scentMode === "both" || state.scentMode === "food";
    const home = state.scentMode === "both" || state.scentMode === "home";
    if (food) w.readField(0, 0, field0Food);
    if (home) w.readField(0, 1, field0Home);
    // With one start colony, a daughter may take the second place
    state.secondScent = state.colonies === 2 || Boolean(state.colonyRows?.some((nest) => nest.slot === 1));
    if (state.secondScent) {
      if (food) w.readField(1, 0, field1Food);
      if (home) w.readField(1, 1, field1Home);
    }
    state.nestScent = readNestScent(w, state.colonyRows, food, home);
    spiders.sync(w, state.worldTick);
    fights.sync(w);
    if (insideFlags.length < state.lastAntCount) insideFlags = new Uint8Array(state.lastAntCount * 2);
    const fighting = fights.view(w);
    markInside(
      antsBuf, state.lastAntCount, thingsBuf, state.lastThingCount,
      fighting?.moods, fighting?.moodCount ?? 0, insideFlags,
    );
    caterpillars.sync(w, state.worldTick, focusPoint());
    rain.sync(w, state.colonyRows?.map((nest) => nest.slot) ?? (state.colonies === 2 ? [0, 1] : [0]));
    familyPanel.sample(w, state.worldTick, state.colonyRows);
    // An empty slot writes nothing, so what an earlier colony left there goes, and the clock stays right
    stats0.fill(0);
    stats1.fill(0);
    stats0[0] = stats1[0] = state.worldTick;
    w.readStats(0, stats0);
    if (state.colonies === 2) {
      w.readStats(1, stats1);
    }
    // With key 45 the first colony may die while its daughters live
    colonyEnd.check(w, state.colonies, !state.watch && !state.replay && !state.colonyRows, state.worldTick);
    state.kinds = harvest.look(w, {
      colonies: state.colonies, alive: [stats0[1], stats1[1]], nests: state.colonyRows,
      tick: state.worldTick, worldEpoch: state.worldEpoch,
      thingsBuf, thingCount: state.lastThingCount, antsBuf, antCount: state.lastAntCount,
    });
    state.stale = false;
    state.version++;
  }

  function sampleHistoryIfNeeded(force = false) {
    const tick = Math.round(stats0[0]);
    if (!force && tick - state.lastSampleTick < 30) return;
    state.lastSampleTick = tick;
    state.history.push({
      tick,
      // With new nests the chart has one line for each
      nests: state.colonyRows?.map(({ number, slot, ants }) => ({ number, slot, ants })),
      pop0: stats0[1],
      pop1: state.colonies === 2 ? stats1[1] : 0,
      food0: stats0[5],
      food1: state.colonies === 2 ? stats1[5] : 0,
    });
    if (state.history.length > HISTORY_LIMIT) state.history.shift();

    // The strategist's history: up to 12 copies of { tick, stats }, oldest first
    state.stratHistory.push({ tick, stats: new Float32Array(stats0) });
    if (state.stratHistory.length > 12) state.stratHistory.shift();
  }

  // --- UI bindings ---
  const fedLines = createFedLines(document);
  const elC0 = {
    alive: document.getElementById("c0-alive"),
    carrying: document.getElementById("c0-carrying"),
    delivered: document.getElementById("c0-delivered"),
    stored: document.getElementById("c0-stored"),
    brood: document.getElementById("c0-brood"),
    gen: document.getElementById("c0-gen"),
  };
  const elC1 = {
    block: document.getElementById("colony-b-block"),
    alive: document.getElementById("c1-alive"),
    carrying: document.getElementById("c1-carrying"),
    delivered: document.getElementById("c1-delivered"),
    stored: document.getElementById("c1-stored"),
    brood: document.getElementById("c1-brood"),
    gen: document.getElementById("c1-gen"),
  };

  const lostInFights = [0, 1].map((c) => document.getElementById(`c${c}-fights`));

  // One line of numbers per colony under the field
  const lines = [0, 1].map((c) => ({
    stats: c === 0 ? stats0 : stats1,
    row: document.getElementById(`line-${c}`),
    alive: document.getElementById(`line-${c}-alive`),
    delivered: document.getElementById(`line-${c}-delivered`),
    stored: document.getElementById(`line-${c}-stored`),
  }));
  function updateColonyLines() {
    for (const { stats, alive, delivered, stored } of lines) {
      alive.textContent = Math.round(stats[1]);
      delivered.textContent = Math.round(stats[10]);
      stored.textContent = Math.round(stats[5]);
    }
  }

  const colonyList = createColonyList(document.getElementById("founding-list"));
  const nestNames = createNestNames(document.body, "#view-arena");
  function updateStatsUI() {
    updateColonyLines();
    const fedWorld = state.run?.start.keys[37] === 1 ? state.world : null;
    colonyList.update(state.colonyRows, theme, fedWorld, fights.war(state.world) ? state.world : null);
    nestNames.update(state.colonyRows);
    familyPanel.update(state.colonyRows, [state.brain0, state.brain1], theme);
    // With New nests on, the list of nests stands in its place. With the last nest gone there are no numbers.
    const nestsGone = Boolean(colonyEnd?.stopped) && state.nestsEpoch === state.worldEpoch;
    document.getElementById("colony-strip").hidden = Boolean(state.colonyRows) || nestsGone;
    fedLines.update(state.world, state.run?.start.keys[37] === 1);
    const tick = Math.round(stats0[0]);
    metricTime.textContent = `${clockTime(tick)} (tick ${tick})`;
    const totalAnts = state.colonyRows
      ? state.colonyRows.reduce((sum, c) => sum + Math.round(c.ants), 0)
      : Math.round(stats0[1]) + (state.colonies === 2 ? Math.round(stats1[1]) : 0);
    metricAnts.textContent = `${totalAnts.toLocaleString()} ants`;

    elC0.alive.textContent = Math.round(stats0[1]);
    elC0.carrying.textContent = Math.round(stats0[19]);
    elC0.delivered.textContent = Math.round(stats0[10]);
    elC0.stored.textContent = Math.round(stats0[5]);
    elC0.brood.textContent = `${Math.round(stats0[2])}/${Math.round(stats0[3])}/${Math.round(stats0[4])}`;
    const war = fights.war(state.world);
    for (const [c, el] of lostInFights.entries()) {
      el.parentElement.classList.toggle("hidden", !war);
      if (war) el.textContent = String(state.world.readFightDeaths?.(c) ?? 0);
    }
    for (const [c, el] of rainLines.entries()) {
      const text = rain.line(state.world, c);
      if (el.textContent !== text) el.textContent = text;
      el.hidden = !text;
    }
    elC0.gen.textContent = `${stats0[8].toFixed(1)}/${Math.round(stats0[9])}`;
    // With a queen every ant is generation 0, so there is nothing to show.
    elC0.gen.parentElement.classList.toggle("hidden", stats0[9] === 0);

    if (state.colonies === 2) {
      elC1.alive.textContent = Math.round(stats1[1]);
      elC1.carrying.textContent = Math.round(stats1[19]);
      elC1.delivered.textContent = Math.round(stats1[10]);
      elC1.stored.textContent = Math.round(stats1[5]);
      elC1.brood.textContent = `${Math.round(stats1[2])}/${Math.round(stats1[3])}/${Math.round(stats1[4])}`;
      elC1.gen.textContent = `${stats1[8].toFixed(1)}/${Math.round(stats1[9])}`;
      elC1.gen.parentElement.classList.toggle("hidden", stats1[9] === 0);
    }
  }

  const chartPopCanvas = document.getElementById("chart-pop");
  function updateCharts() {
    const isDark = theme === "dark";
    if (comparison.view().series.length) showRecovery();
    drawPopulationChart(chartPopCanvas, state.history, state.colonies === 2, isDark);
  }

  // What kind of ants each colony has (charts.js reads and draws them)
  const kinds = createKinds(document.getElementById("kind-rows"), maxAntsCap);
  const readNestScent = createNestScent();
  const nestKinds = createNestKinds(document.getElementById("kind-rows"), () => updateKinds(true));
  function updateKinds(force = false) {
    const brains = [state.brain0, state.brain1].slice(0, state.colonies);
    const colors = COLONY_COLORS[theme === "dark" ? "dark" : "light"];
    const pair = nestKinds(state.colonyRows, [state.brain0, state.brain1], colors);
    const frame = { world: state.world, ants: antsBuf, count: state.lastAntCount, brains, pair };
    kinds.update(frame, { open: chartsSection.open, force });
  }
  // The stand-in has no queen and its workers breed, so there is no mark and the bars can move
  if (loaded.isStandin) {
    document.getElementById("legend-kind-queen").classList.add("hidden");
    document.getElementById("kind-note").textContent =
      "Each bar holds about 9 in 10 of a colony’s ants. This stand-in has no queen: workers breed, so the bars can move as new generations hatch.";
  }

  // The charts are under the field, open where there is room beside each other
  const chartsSection = document.getElementById("section-charts");
  const wideScreen = window.matchMedia("(min-width: 1025px)");
  function openCharts() {
    chartsSection.open = wideScreen.matches;
    document.getElementById("section-family").open = wideScreen.matches;
    updateCharts();
    if (state.world) updateKinds(true);
  }
  wideScreen.addEventListener("change", openCharts);
  chartsSection.addEventListener("toggle", () => {
    updateCharts();
    if (state.world) updateKinds(true);
  });

  const follow = createFollow(); // of the inspected ant, for the field and the nest picture

  // Side-view nest cutaway beside the field
  const nestView = createNestView({
    panel: document.getElementById("nest-panel"),
    toggleBtn: document.getElementById("btn-nest-view"),
    stageCol: document.querySelector(".stage-col"),
    // One follow state for the field and the nest picture
    follow,
    // A press on an ant in the nest picture inspects it, as on the field.
    onPick: (id) => {
      if (id <= 0) {
        fieldStatus.textContent = "No ant here.";
        return;
      }
      fieldStatus.textContent = `Ant ${id} selected.`;
      state.selectedAntId = id;
      followNote.textContent = "";
      follow.start();
      updateInspectorUI(findSelectedAntRecord());
      // On a narrower screen the details are a sheet at the foot, which would cover the ant that is followed.
      if (wideScreen.matches) showInspector();
      updateNest(true);
    },
    // Digging is set before a colony's first step, so the choice starts a new one.
    onDig: (dig) => {
      createFreshWorld(undefined, dig);
      follow.update(-1, 1); // its "Stopped following." must not take the place of what is said next
      fieldStatus.textContent = `The colony started again from the beginning. The ants ${dig ? "dig" : "do not dig"}.`;
    },
    onToggle: () => {
      syncCanvasSize();
      updateNest(true);
    },
  });

  function updateNest(force = false, now = performance.now()) {
    if (!state.world || !nestView.isOpen()) return;
    nestView.update({
      now,
      world: state.world,
      selectedId: state.selectedAntId,
      selectedColony: findSelectedAntRecord()?.colony ?? -1,
      reducedMotion: Boolean(prefersReducedMotion && prefersReducedMotion.matches),
      version: state.version,
      // The stand-in cannot dig, and a watched match takes no changes.
      isStandin: loaded.isStandin,
      canDig: !loaded.isStandin && !state.watch,
      digging: state.dig,
      stats0,
      stats1,
      antsBuf,
      antCount: state.lastAntCount,
      antKinds: state.kinds?.ants,
      secondLoads: state.kinds?.secondLoads,
      things: thingsBuf,
      thingCount: state.lastThingCount,
      thingKinds: state.kinds?.things,
      spiders: spiders.view(state.world),
      inside: insideFlags,
      fights: fights.view(state.world),
      caterpillars: caterpillars.view(state.world),
      rain: rain.view(state.world),
      paused: state.paused || state.frozen || colonyEnd.stopped,
      // Falling food and standing water are read as often as the world moves
      liquid: state.run.start.keys[FALL_KEY] === 1 || rain.wet(state.world),
      maxDpr: DRAWING_QUALITY[drawingQuality].maxDpr,
      hasColony1: state.colonies === 2,
      nests: state.colonyRows,
      isDark: theme === "dark",
      force,
    });
  }

  // --- The Settings panel: closed at first, and remembered ---
  const SETTINGS_KEY = "ai-ant:settings-open";
  const settings = document.getElementById("settings");
  const settingsTitle = document.getElementById("settings-title");
  const btnSettings = document.getElementById("btn-settings");
  const workspace = document.getElementById("view-living");

  let openedByAnt = false; // then Escape on the field closes it again
  let giveBack = null; // where focus was before it moved into the sheet
  const sheetScreen = window.matchMedia("(max-width: 1024px)"); // styles.css makes Settings a sheet here

  let sheetWants = false; // an ant opened it, and focus has yet to follow

  // A sheet covers the lower page, so focus goes into it and Tab stays there (see the key handlers below)
  // While the sheet is open over the living view it is a dialog: the field takes no input. The top bar does, so that
  // Pause and the speeds work with Settings open. `inert` changes nothing that is seen, and the field is still drawn.
  let inerted = [];
  function syncSheet() {
    const modal = !settings.hidden && sheetScreen.matches && state.activeMode === "living";
    for (const el of inerted) el.inert = false;
    inerted = modal ? [document.querySelector(".stage-col")] : [];
    for (const el of inerted) el.inert = true;
    // Not aria-modal: that would hide the top bar from a screen reader
    if (modal) settings.setAttribute("role", "dialog");
    else settings.removeAttribute("role");
  }
  sheetScreen.addEventListener("change", syncSheet);

  function focusSheet() {
    sheetWants = false;
    if (!sheetScreen.matches || settings.hidden) return;
    if (!settings.contains(document.activeElement)) giveBack = document.activeElement;
    syncSheet();
    settingsTitle.focus({ preventScroll: true });
  }

  // `modal: false` waits for focusSheet: a field made inert during a press would never get its click
  function setSettings(open, { remember = true, modal = true } = {}) {
    openedByAnt = false;
    const hadFocus = settings.contains(document.activeElement);
    settings.hidden = !open;
    workspace.classList.toggle("has-settings", open);
    btnSettings.setAttribute("aria-expanded", String(open));
    btnSettings.setAttribute("aria-pressed", String(open));
    if (remember) {
      try { window.localStorage.setItem(SETTINGS_KEY, open ? "1" : "0"); } catch {}
    }
    if (modal) syncSheet(); // before focus goes back: nothing inert can take it
    // On a phone the button that opened it is inside the closed menu
    if (!open && hadFocus) {
      const back = [giveBack, btnSettings, document.getElementById("btn-menu")].find((el) => el?.getClientRects().length);
      back?.focus({ preventScroll: true });
    }
    if (!open) {
      giveBack = null;
      document.getElementById("sheet-status").textContent = "";
    }
  }
  btnSettings.addEventListener("click", () => {
    setSettings(settings.hidden);
    setMenu(false);
    if (settings.hidden) return;
    if (state.activeMode !== "living") switchMode("living");
    giveBack = btnSettings;
    settingsTitle.focus({ preventScroll: true });
  });
  document.getElementById("btn-settings-close").addEventListener("click", () => setSettings(false));
  window.addEventListener("keydown", (ev) => {
    if (ev.key !== "Tab" || settings.hidden || !sheetScreen.matches || state.activeMode !== "living") return;
    // The top bar stays in use, and the notice's Stop button must be reachable while a link is checked
    const stops = [...tabStops(settings, document.getElementById("link-notice")), ...tabStops(topbar)];
    const at = stops.indexOf(document.activeElement);
    // From the title or from outside, Tab goes to the first stop; past either end it goes round
    const next = at < 0 ? (ev.shiftKey ? stops.length - 1 : 0) : (at + (ev.shiftKey ? -1 : 1) + stops.length) % stops.length;
    ev.preventDefault();
    stops[next]?.focus();
  });

  // An ant was picked: its details come into view without the page scrolling
  function showInspector() {
    if (settings.hidden) {
      setSettings(true, { remember: false, modal: false });
      openedByAnt = true;
    }
    // Not yet: a click or a tap on the field would take focus straight back
    sheetWants = true;
    const section = document.getElementById("section-inspector");
    section.open = true;
    settings.scrollTop += section.getBoundingClientRect().top - settings.getBoundingClientRect().top - settingsTitle.parentElement.offsetHeight;
  }

  // --- The fast start and the three first steps ---
  // Plain data: what a step says, the tool its button picks, and the use of a tool that completes it.
  const STEPS = [
    { title: "Try this:", text: "add a wall across a line of ants and watch them.", button: "Add wall", tool: "wall", doneBy: "wall" },
    { title: "Watch:", text: "do the ants go round it, or turn to other food? Then add food somewhere new.", button: "Add food", tool: "food", doneBy: "food" },
    { title: "Watch:", text: "which colony finds the new food? Then remove some ants.", button: "Remove ants", tool: "remove-ants", doneBy: "remove-ants" },
  ];
  const LAST_TIP = { title: "Watch:", text: "does the colony still bring food home? Those were the three steps." };
  const FAST_START = { title: "Fast start:", text: "the first minute runs at 16×. Look for lines of ants between nest and food.", count: "Then 1×", button: "Go to 1× now" };
  const FAST_SPEED = 16;
  const FAST_TICKS = 1800; // one simulated minute
  const FAST_MOST_MS = 8000; // a slow device does not wait for the whole minute
  const TIPS_KEY = "ai-ant:tips-hidden";

  const firstSteps = document.getElementById("first-steps");
  const tipTitle = document.getElementById("tip-title");
  const tipBody = document.getElementById("tip-body");
  const tipCount = document.getElementById("tip-count");
  const btnTip = document.getElementById("btn-tip");
  const btnTipsHide = document.getElementById("btn-tips-hide");
  let step = 0;
  let fastSince = null; // when the fast start began, while it runs
  let tipsHidden = false;
  try { tipsHidden = window.localStorage.getItem(TIPS_KEY) === "1"; } catch {}

  function showTips() {
    const fast = fastSince !== null;
    firstSteps.classList.toggle("is-fast", fast);
    firstSteps.hidden = colonyEnd?.stopped || (!fast && (breakMode || tipsHidden || Boolean(state.replay))); // no tips for the dead
    const tip = fast ? FAST_START : STEPS[step] ?? LAST_TIP;
    // Written only when it changes, so that it is announced once
    if (tipBody.textContent !== tip.text) {
      tipTitle.textContent = tip.title;
      tipBody.textContent = tip.text;
    }
    tipCount.textContent = fast ? tip.count : STEPS[step] ? `Step ${step + 1} of ${STEPS.length}` : "";
    btnTip.hidden = !tip.button;
    btnTip.textContent = tip.button ?? "";
    if (!fast && tip.tool) btnTip.setAttribute("aria-pressed", String(state.tool === tip.tool));
    else btnTip.removeAttribute("aria-pressed");
    btnTipsHide.hidden = fast;
  }

  function toolUsed(tool) {
    if (STEPS[step]?.doneBy !== tool || tipsHidden) return;
    step++;
    showTips();
  }

  // Stops the fast start at once and goes to 1×. Does nothing when none is running.
  // Any pointer or key action stops it here, before the action itself, so that a chosen speed stays.
  function endFastStart() {
    if (fastSince !== null) setSpeed(1);
  }

  // Only a plain first visit in a tab that is looked at: no link to something shared, and nobody who asked for less motion
  function startFastStart() {
    if (location.hash || location.search || document.hidden || prefersReducedMotion?.matches) return;
    setSpeed(FAST_SPEED);
    fastSince = performance.now();
    showTips();
  }

  btnTip.addEventListener("click", () => {
    if (fastSince !== null) endFastStart();
    else setTool(STEPS[step].tool);
    // To the field, so that Enter uses the tool; the arrows move the cursor
    canvas.focus({ preventScroll: true });
  });
  for (const type of ["pointerdown", "keydown", "click"]) {
    // The button that ends it has its own handler: ended here first, it would act as the next step's button
    window.addEventListener(type, (ev) => { if (!btnTip.contains(ev.target)) endFastStart(); }, true);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) endFastStart();
    else {
      nestView.invalidate();
      updateNest(true);
    }
  });
  btnTipsHide.addEventListener("click", () => {
    tipsHidden = true;
    try { window.localStorage.setItem(TIPS_KEY, "1"); } catch {}
    showTips();
    canvas.focus({ preventScroll: true });
  });

  // --- Ant Inspector ---
  const inspEmpty = document.getElementById("inspector-empty");
  const INSPECT_HINT = "Click any ant on the field to inspect its state and inherited genes.";
  const inspDetail = document.getElementById("inspector-detail");
  const inspId = document.getElementById("insp-id");
  const inspColony = document.getElementById("insp-colony");
  const inspState = document.getElementById("insp-state");
  const inspVitals = document.getElementById("insp-vitals");
  const inspGenesWrap = document.getElementById("insp-genes");
  const inspNetSummary = document.getElementById("insp-net-summary");

  // Build 8 reusable gene bar rows
  const geneBarEls = [];
  for (let i = 0; i < 8; i++) {
    const row = document.createElement("div");
    row.className = "gene-row";
    const lbl = document.createElement("span");
    lbl.textContent = GENE_LABELS[i];
    const track = document.createElement("div");
    track.className = "gene-track";
    const fill = document.createElement("div");
    fill.className = "gene-fill";
    track.appendChild(fill);
    const num = document.createElement("span");
    num.className = "gene-num";
    row.append(lbl, track, num);
    inspGenesWrap.appendChild(row);
    geneBarEls.push({ fill, num });
  }

  function findSelectedAntRecord() {
    if (state.selectedAntId <= 0) return null;
    const fightView = fights.view(state.world);
    for (let i = 0; i < state.lastAntCount; i++) {
      const o = i * ANT_STRIDE;
      if (Math.round(antsBuf[o + 7]) === state.selectedAntId) {
        const antState = Math.round(antsBuf[o + 3]);
        const colony = Math.round(antsBuf[o + 4]);
        const inside = insideFlags[i] === 1;
        const nestPos = inside ? findNestPosition(thingsBuf, state.lastThingCount, colony) : null;
        return {
          x: nestPos ? nestPos.x : antsBuf[o],
          y: nestPos ? nestPos.y : antsBuf[o + 1],
          heading: antsBuf[o + 2],
          state: antState,
          colony,
          age: antsBuf[o + 5],
          energy: antsBuf[o + 6],
          id: state.selectedAntId,
          inside,
          fighting: i < (fightView?.moodCount ?? 0) && isFighting(fightView.moods[i]),
        };
      }
    }
    return null;
  }

  function updateInspectorUI(rec) {
    if (!rec) {
      inspEmpty.classList.remove("hidden");
      inspDetail.classList.add("hidden");
      return;
    }
    const ok = state.world && state.world.readGenes(rec.id, inspectorGenes);
    if (!ok) {
      state.selectedAntId = -1;
      inspEmpty.textContent = `Ant #${rec.id} died. Click another ant to inspect it.`;
      inspEmpty.classList.remove("hidden");
      inspDetail.classList.add("hidden");
      return;
    }
    inspEmpty.classList.add("hidden");
    inspEmpty.textContent = INSPECT_HINT; // a dead ant's message ends with the next live one
    inspDetail.classList.remove("hidden");
    inspId.textContent = `#${rec.id}`;
    const nest = state.colonyRows?.find((c) => c.slot === rec.colony);
    const own = rec.colony === 0 ? state.brain0 : state.brain1;
    const brainKind = nest ? familyBrain(nest, [state.brain0, state.brain1]) : own;
    const who = nest ? `Nest ${nest.number}` : rec.colony === 0 ? "Colony A" : "Colony B";
    inspColony.textContent = `${who} · ${brainKind === 1 ? "Network" : "Rules"}`;
    inspState.textContent = rec.inside ? "Inside nest"
      : rec.state === 1 ? "Carrying food"
      : rec.state === 2 ? (rec.fighting ? "Going for the beetle" : "Resting outside the nest")
      : rec.state === 3 ? "Moving to a new nest"
      : "Searching";
    inspVitals.textContent = `${Math.round(rec.age * 100)}% age · ${Math.round(rec.energy * 100)}% energy`;

    for (let i = 0; i < 8; i++) {
      const v = clamp(inspectorGenes[i], 0, 1);
      geneBarEls[i].fill.style.width = `${(v * 100).toFixed(1)}%`;
      geneBarEls[i].fill.style.background = COLONY_COLORS[theme === "dark" ? "dark" : "light"][rec.colony];
      geneBarEls[i].num.textContent = v.toFixed(2);
    }

    if (brainKind === 1) {
      let sumAbs = 0;
      let maxAbs = 0;
      for (let i = 8; i <= 66; i++) {
        const a = Math.abs(inspectorGenes[i]);
        sumAbs += a;
        if (a > maxAbs) maxAbs = a;
      }
      inspNetSummary.textContent = `Network weights (59 genes): mean |w| ${(sumAbs / 59).toFixed(2)}, max |w| ${maxAbs.toFixed(2)}`;
    } else {
      inspNetSummary.textContent = "Rule-based brain (uses trait genes 0–7).";
    }
  }

  // --- Following the inspected ant (camera.js decides; nothing of it is saved or sent to the engine) ---
  const btnFollow = document.getElementById("btn-follow");
  const followNote = document.getElementById("follow-note");
  const sheetStatus = document.getElementById("sheet-status");

  const zoomGroup = btnFollow.parentElement;
  const stageFrame = canvas.parentElement;
  btnFollow.addEventListener("click", () => {
    if (follow.wanted) follow.letGo();
    else follow.start();
    updateNest(true);
  });
  // The closest look there is at the inspected ant, in either picture
  const followZoom = () => Math.max(camera.zoom, nestView.followZoom());

  // An ant that is no longer drawn and has no genes to read has died. Ids are never used again in a
  // world, and every new world starts with no ant inspected, so no other ant can take its place.
  function antDied(id) {
    state.selectedAntId = -1;
    inspEmpty.textContent = `Ant #${id} died. Click another ant to inspect it.`;
    updateInspectorUI(null);
    const stopped = follow.update(-1, camera.zoom);
    // On the field, where "Stop following" stood: the reason it is gone, and what to do next.
    const press = window.matchMedia("(pointer: coarse)").matches ? "Tap" : "Click";
    followNote.textContent = `Ant ${id} died. ${press} another ant to follow it.`;
    fieldStatus.textContent = stopped ? `Ant ${id} died. ${stopped}` : `Ant ${id} died.`;
    // The page behind an open sheet is inert, and nothing said there is heard.
    sheetStatus.textContent = inerted.length ? `Ant ${id} died.` : "";
  }

  // Once per drawn frame
  function updateFollow(rec) {
    const zoom = followZoom();
    const said = follow.update(state.selectedAntId, zoom);
    if (said) fieldStatus.textContent = said;
    // An open sheet makes the stage inert: hide the button there, since a press could not reach it. The sheet has
    // "Deselect ant", and the button is back when the sheet closes if the ant is still followed.
    const stageInert = inerted.length > 0;
    const shown = state.selectedAntId > 0 && zoom > 1 && !stageInert;
    // One picture follows at a time, and the one button stands by it: the nest's while it shows the ant close
    // and is on screen (or the field is not zoomed), else the field's.
    const nestLeads = nestView.followZoom() > 1 && (camera.zoom <= 1 || nestView.onScreen());
    // Below desktop width the inspector is a sheet over the tools, so the field's button stands on the field.
    const home = nestLeads ? nestView.followSlot() : wideScreen.matches ? zoomGroup : stageFrame;
    if (btnFollow.parentElement !== home) {
      const focused = document.activeElement === btnFollow;
      home.append(btnFollow);
      if (focused) btnFollow.focus({ preventScroll: true });
    }
    const label = follow.wanted ? "Stop following" : "Follow ant";
    if (btnFollow.textContent !== label) btnFollow.textContent = label;
    if (btnFollow.classList.contains("hidden") === shown) {
      if (!shown && !stageInert && document.activeElement === btnFollow) canvas.focus({ preventScroll: true });
      btnFollow.classList.toggle("hidden", !shown);
    }
    if (!rec || !follow.active || nestLeads) return;
    const { view } = camera;
    const next = followView(rec, view, camera.zoom, camera.world, Boolean(prefersReducedMotion?.matches));
    if (next.x === view.x && next.y === view.y) return;
    centreOn(next.x + next.w / 2, next.y + next.h / 2);
    if (!fieldCursor.classList.contains("hidden")) showCursor();
  }

  document.getElementById("btn-clear-inspector").addEventListener("click", () => {
    state.selectedAntId = -1;
    inspEmpty.textContent = INSPECT_HINT;
    updateInspectorUI(null);
  });

  // --- Transport & Colony Controls ---
  const btnPause = document.getElementById("btn-pause");
  const inputSeed = document.getElementById("input-seed");
  const selectBrain0 = document.getElementById("select-brain-0");
  const selectBrain1 = document.getElementById("select-brain-1");
  const btnCol1 = document.getElementById("btn-col-1");
  const btnCol2 = document.getElementById("btn-col-2");
  const legendPopB = document.getElementById("legend-pop-b");
  const legendKindB = document.getElementById("legend-kind-b");
  const legendKindOrder = document.getElementById("legend-kind-order");

  function setPaused(p) {
    const over = Boolean(state.watch?.over); // a finished match cannot go on
    if (!colonyEnd.stopped) state.paused = p || over; // nothing to pause once all have died
    btnPause.textContent = state.paused ? "Resume" : "Pause";
    btnPause.setAttribute("aria-pressed", String(state.paused));
    btnPause.disabled = over || colonyEnd.stopped;
  }

  btnPause.addEventListener("click", () => setPaused(!state.paused));

  const speedBtns = Array.from(document.querySelectorAll("[data-speed]"));
  // Any choice of speed also ends the fast start
  function setSpeed(sp) {
    if (fastSince !== null) {
      fastSince = null;
      showTips();
    }
    state.speed = sp;
    for (const b of speedBtns) {
      b.setAttribute("aria-pressed", String(Number(b.dataset.speed) === sp));
    }
  }
  for (const b of speedBtns) {
    b.addEventListener("click", () => setSpeed(Number(b.dataset.speed)));
  }

  const seedError = document.getElementById("seed-error");

  // The field always shows the seed that is running: a bad one is refused and put back.
  function takeSeed() {
    const seed = parseSeed(inputSeed.value);
    if (seed !== null) state.seed = seed;
    else seedError.textContent = `${SEED_MESSAGE} Still on seed ${state.seed}.`;
    inputSeed.value = String(state.seed);
    return seed !== null;
  }

  // The message stays until the field is edited again
  inputSeed.addEventListener("input", () => {
    seedError.textContent = "";
  });

  document.getElementById("btn-restart").addEventListener("click", () => {
    if (takeSeed()) createFreshWorld();
  });

  document.getElementById("btn-random-seed").addEventListener("click", () => {
    state.seed = ((Math.random() * 900000) | 0) + 1000;
    inputSeed.value = String(state.seed);
    seedError.textContent = "";
    createFreshWorld();
  });

  inputSeed.addEventListener("change", () => {
    if (takeSeed()) createFreshWorld();
  });

  btnTheme.addEventListener("click", () => applyTheme(theme === "dark" ? "light" : "dark"));
  if (prefersDark && prefersDark.addEventListener) {
    prefersDark.addEventListener("change", (e) => applyTheme(e.matches ? "dark" : "light"));
  }

  function showColonyCount(n) {
    state.colonies = n;
    btnCol1.setAttribute("aria-pressed", String(n === 1));
    btnCol2.setAttribute("aria-pressed", String(n === 2));
    elC1.block.classList.toggle("hidden", n === 1);
    lines[1].row.classList.toggle("hidden", n === 1);
    legendPopB.classList.toggle("hidden", n === 1);
    legendKindB.classList.toggle("hidden", n === 1);
    legendKindOrder.classList.toggle("hidden", n === 1);
  }

  function setColonyCount(n) {
    showColonyCount(n);
    createFreshWorld();
  }

  btnCol1.addEventListener("click", () => setColonyCount(1));
  btnCol2.addEventListener("click", () => setColonyCount(2));

  selectBrain0.addEventListener("change", () => {
    state.brain0 = Number(selectBrain0.value);
    createFreshWorld();
  });
  selectBrain1.addEventListener("change", () => {
    state.brain1 = Number(selectBrain1.value);
    createFreshWorld();
  });

  document.getElementById("select-scent-view").addEventListener("change", (e) => {
    state.scentMode = e.target.value;
    state.stale = true;
  });

  // --- World Tools & Pointer Interaction ---
  const toolBtns = Array.from(document.querySelectorAll("[data-tool]"));
  const sliderBrush = document.getElementById("slider-brush");
  const valBrush = document.getElementById("val-brush");

  function setTool(t) {
    if (state.watch && t !== "inspect" && t !== "pan") return; // a watched match is not changed
    if ((t === "spider" || t === "beetle") && loaded.isStandin) return;
    if (t === "caterpillar" && !hasCaterpillars) return;
    if (t === "rain" && !rainKnown.rain) return;
    state.tool = t;
    for (const b of toolBtns) {
      b.setAttribute("aria-pressed", String(b.dataset.tool === t));
    }
    canvas.classList.toggle("tool-inspect", t === "inspect");
    canvas.classList.toggle("tool-pan", t === "pan");
    showTips();
    if (t === "pan") state.brush.visible = false;
    setTouchAction();
  }
  for (const b of toolBtns) {
    b.addEventListener("click", () => setTool(b.dataset.tool));
  }

  sliderBrush.addEventListener("input", () => {
    state.brushValue = Number(sliderBrush.value);
    valBrush.textContent = String(state.brushValue);
  });

  const rain = createRainWatch({ said: document.getElementById("rain-said") });
  const rainLayer = createRainLayer();
  const rainLines = [0, 1].map((c) => document.getElementById(`c${c}-rain`));
  const rainBox = document.getElementById("check-rain");
  const fallsBox = document.getElementById("check-falls");
  // An engine without rain keeps the page as it was
  const rainKnown = loaded.isStandin ? { falls: false, rain: false } : rainSupport(engine);
  rainBox.disabled = !rainKnown.rain;
  fallsBox.disabled = !rainKnown.falls;
  rainBox.checked = rainKnown.rain;
  fallsBox.checked = rainKnown.falls;
  if (!rainKnown.rain) {
    for (const b of toolBtns) if (b.dataset.tool === "rain") b.disabled = true;
    document.getElementById("rain-off").textContent = NO_RAIN;
  }
  rainBox.addEventListener("change", () => {
    const on = rainBox.checked;
    if (setLive("rain-when", [[RAIN_KEY, on ? RAIN_EVERY : 0]])) state.rain = on;
  });
  fallsBox.addEventListener("change", () => {
    state.falls = fallsBox.checked; // counts from the next new world
  });
  const spiders = createSpiderWatch({
    line: document.getElementById("spider-status"),
    said: document.getElementById("spider-said"),
    maxAnts: maxAntsCap,
  });
  const fights = createFightWatch({
    line: document.getElementById("beetle-status"),
    said: document.getElementById("beetle-said"),
    maxAnts: maxAntsCap,
  });
  const caterpillars = createCaterpillarWatch({
    line: document.getElementById("caterpillar-status"),
    said: document.getElementById("caterpillar-said"),
  });
  let hasCaterpillars = Boolean(loaded.hasCaterpillars);
  let pointerWorld = null;
  const focusPoint = () =>
    pointerWorld ?? { x: camera.view.x + camera.view.w / 2, y: camera.view.y + camera.view.h / 2 };
  const byId = (id) => document.getElementById(id);
  const warBox = byId("check-war");
  const checkFounding = byId("check-founding");
  const visitInputs = {
    on: byId("check-visits"), first: byId("slider-key-35"), every: byId("slider-key-36"), range: byId("slider-key-34"),
  };
  const caterpillarInputs = { on: byId("check-caterpillars"), every: byId("slider-key-49") };
  const caterpillarSection = byId("section-caterpillars");
  const caterpillarControls = createCaterpillarControls(
    caterpillarInputs,
    { every: byId("val-key-49") },
    (choice, part) => {
      const before = state.caterpillars;
      state.caterpillars = choice;
      if (setLive("caterpillars-when", caterpillarSends(part, choice))) return;
      state.caterpillars = before;
      showLive();
    },
  );
  function hideCaterpillars() {
    hasCaterpillars = false;
    caterpillarSection.hidden = true;
    for (const control of Object.values(caterpillarInputs)) control.disabled = true;
    for (const b of toolBtns) {
      if (b.dataset.tool !== "caterpillar") continue;
      b.hidden = true;
      b.disabled = true;
    }
    if (state.tool === "caterpillar") setTool("inspect");
  }
  const visitControls = createVisitControls(
    visitInputs,
    { first: byId("val-key-35"), every: byId("val-key-36"), range: byId("val-key-34") },
    (choice, part) => {
      const before = state.visits;
      state.visits = choice; // first: while the spiders are off, the controls show the choice
      if (setLive("visits-when", visitSends(part, choice))) return;
      state.visits = before;
      showLive();
    },
  );
  warBox.addEventListener("change", () => {
    const on = warBox.checked;
    if (setLive("war-when", [[WAR_KEY, Number(on)]])) state.war = on;
  });
  checkFounding.addEventListener("change", () => {
    const on = checkFounding.checked;
    if (setLive("founding-when", [[FOUNDING_KEY, foundingKeys(on)[FOUNDING_KEY] ?? 0]])) state.founding = on;
  });
  const harvest = createHarvest(document, {
    swap: (mode) => {
      command({ type: "set", colony: 0, key: 38, value: mode });
      readAllBuffers();
    },
    choose: (on) => setLive("harvest-when", [[38, harvestKeys({ on }, state.run.start.seed)[38] ?? 0]]),
  });
  if (loaded.isStandin) {
    harvest.disable();
    for (const control of [...Object.values(visitInputs), warBox, checkFounding]) control.disabled = true;
    for (const b of toolBtns) if (b.dataset.tool === "beetle" || b.dataset.tool === "spider") b.disabled = true;
    document.getElementById("spider-off").textContent = NO_STANDIN;
  }
  if (!hasCaterpillars) hideCaterpillars();

  // The switches and what watches the world follow the keys it has now, also those a recording sets
  function showLive() {
    const keys = keysNow(state.run);
    // The stand-in keeps the choice on its disabled controls
    const visits = loaded.isStandin ? state.visits : visitsOf(keys);
    const cats = hasCaterpillars ? caterpillarsOf(keys) : state.caterpillars;
    const war = keys[WAR_KEY] === 1;
    // While the spiders are off, their times stay as the visitor left them
    visitControls.show(visits.on ? visits : { ...state.visits, on: false, range: visits.range });
    caterpillarControls.show(cats.on ? cats : { ...state.caterpillars, on: false });
    warBox.checked = war;
    checkFounding.checked = foundingOf(keys);
    rainBox.checked = keys[RAIN_KEY] > 0;
    harvest.show(Boolean(keys[38]));
    spiders.expect(state.world, { visits: !loaded.isStandin && visits.on, range: visits.range });
    caterpillars.expect(state.world, { visits: hasCaterpillars && cats.on });
    fights.expect(state.world, { war: war && state.colonies === 2 });
  }

  // What each line under a switch says, to put it back after a refusal
  const switchLines = new Map();
  /** Set the keys of a changed control in the running world. False if the engine refused one. */
  function setLive(id, pairs) {
    if (!state.world) return false;
    const ok = pairs.every(([key, value]) => command({ type: "set", colony: 0, key, value }));
    const line = byId(id);
    if (!switchLines.has(id)) switchLines.set(id, line.textContent);
    line.textContent = ok ? switchLines.get(id) : REFUSED;
    byId("sheet-status").textContent = ok ? "" : REFUSED;
    showLive();
    readAllBuffers();
    updateStatsUI();
    updateKinds(true);
    updateNest(true);
    return ok;
  }

  // --- The camera: camera.js alone holds which part of the world is on screen ---
  const camera = createCamera(WORLD_W, WORLD_H);
  const zoomLabel = document.getElementById("zoom-level");
  const btnZoomIn = document.getElementById("btn-zoom-in");
  const btnZoomOut = document.getElementById("btn-zoom-out");
  const btnZoomReset = document.getElementById("btn-zoom-reset");
  const overview = document.getElementById("overview");

  // A client position as fractions of the field
  function fieldFraction(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return { fx: clamp((clientX - rect.left) / rect.width, 0, 1), fy: clamp((clientY - rect.top) / rect.height, 0, 1) };
  }

  function canvasToWorld(ev) {
    const { fx, fy } = fieldFraction(ev.clientX, ev.clientY);
    return camera.screenToWorld(fx, fy);
  }

  // With no tool that needs the drag, one finger scrolls the page. Two fingers belong to the field.
  function setTouchAction() {
    canvas.style.touchAction = state.tool === "inspect" ? "pan-y" : "none";
  }
  for (const type of ["touchstart", "touchmove"]) {
    canvas.addEventListener(type, (ev) => {
      if (ev.touches.length > 1 && ev.cancelable) ev.preventDefault();
    }, { passive: false });
  }

  function drawOverview() {
    if (camera.zoom === 1) return;
    const ctx = overview.getContext("2d");
    const k = overview.width / camera.world.w;
    const css = getComputedStyle(document.documentElement);
    const colour = (name) => css.getPropertyValue(name).trim();
    const colonies = COLONY_COLORS[theme === "dark" ? "dark" : "light"];
    ctx.fillStyle = colour("--panel");
    ctx.fillRect(0, 0, overview.width, overview.height);
    // Nests first with their tunnel reach circle and fixed dark opening
    for (let i = 0; i < state.lastThingCount; i++) {
      const o = i * THING_STRIDE;
      if (thingsBuf[o] !== 3) continue;
      const slot = Math.round(thingsBuf[o + 4]);
      const baseR = thingsBuf[o + 3];
      const reach = drawnReaches[slot] > baseR ? drawnReaches[slot] : baseR;
      const x = thingsBuf[o + 1] * k, y = thingsBuf[o + 2] * k, r = Math.max(2, reach * k);
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = colonies[slot];
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = colonies[slot];
      ctx.lineWidth = 1.2;
      if (slot % 2) ctx.setLineDash([3, 2]);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = colour("--ink");
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1.5, baseR * 0.34 * k), 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < state.lastThingCount; i++) {
      const o = i * THING_STRIDE;
      const kind = thingsBuf[o];
      if (kind === 3 || (kind === 1 && thingsBuf[o + 4] === CATERPILLAR_COLONY)) continue;
      const radius = kind === 1 ? clamp(2 * Math.sqrt(thingsBuf[o + 3]), 4, 40) : thingsBuf[o + 3];
      ctx.fillStyle = kind === 1 ? colour("--accent-food") : colour("--muted");
      ctx.beginPath();
      const x = thingsBuf[o + 1] * k, y = thingsBuf[o + 2] * k, r = Math.max(1.5, radius * k);
      if (state.kinds?.things[i] === 2) {
        ctx.fillStyle = SECOND_FOOD[theme === "dark" ? "dark" : "light"].fill;
        ctx.moveTo(x - r * 1.3, y);
        ctx.lineTo(x, y - r);
        ctx.lineTo(x + r * 1.3, y);
        ctx.lineTo(x, y + r);
      } else ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    const catView = caterpillars.view(state.world);
    if (catView) {
      const catPal = caterpillarPalette(theme);
      for (const body of catView.bodies) {
        ctx.fillStyle = body.alive ? catPal.body : catPal.deadBody;
        for (const p of body.parts) {
          ctx.beginPath();
          ctx.arc(p.x * k, p.y * k, Math.max(1.2, p.radius * k), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    for (let i = 0; i < state.lastAntCount; i++) {
      const o = i * ANT_STRIDE;
      if (insideFlags[i]) continue;
      ctx.fillStyle = colonies[antsBuf[o + 4]];
      ctx.fillRect(antsBuf[o] * k, antsBuf[o + 1] * k, 1, 1);
    }
    const { x, y, w, h } = camera.view;
    ctx.strokeStyle = colour("--ink");
    ctx.lineWidth = 2;
    ctx.strokeRect(x * k, y * k, w * k, h * k);
  }

  function viewChanged() {
    zoomLabel.textContent = `${camera.zoom.toFixed(camera.zoom < 10 && camera.zoom % 1 ? 1 : 0)}×`;
    btnZoomIn.disabled = camera.zoom >= MAX_ZOOM;
    btnZoomOut.disabled = btnZoomReset.disabled = camera.zoom === 1;
    overview.classList.toggle("hidden", camera.zoom === 1);
    setTouchAction();
    drawOverview();
    if (!fieldCursor.classList.contains("hidden")) showCursor();
  }

  // Buttons and keys zoom about the keyboard cursor when it shows. Without it, zooming in goes to the
  // selected ant, else to the nest nearest the middle, so that it never ends on empty ground.
  function zoomBy(factor) {
    const cursorShown = !fieldCursor.classList.contains("hidden");
    const at = cursorShown ? camera.worldToScreen(cursor.x, cursor.y) : { x: 0.5, y: 0.5 };
    let target = null;
    if (!cursorShown && factor > 1) {
      const { x, y, w, h } = camera.view;
      const far = (p) => Math.hypot(p.x - (x + w / 2), p.y - (y + h / 2));
      target = findSelectedAntRecord() ?? nests().sort((a, b) => far(a) - far(b))[0];
    }
    camera.zoomAt(clamp(at.x, 0, 1), clamp(at.y, 0, 1), factor);
    if (target) centreOn(target.x, target.y);
    viewChanged();
  }
  btnZoomIn.addEventListener("click", () => zoomBy(1.5));
  btnZoomOut.addEventListener("click", () => zoomBy(1 / 1.5));
  btnZoomReset.addEventListener("click", () => {
    camera.reset();
    viewChanged();
  });

  function pickAntAt(wx, wy) {
    let bestId = -1;
    const reach = Math.max(4, 18 / camera.zoom); // the same distance on screen, more or less
    let bestD2 = reach * reach;
    for (let i = 0; i < state.lastAntCount; i++) {
      const o = i * ANT_STRIDE;
      if (insideFlags[i]) continue;
      const dx = antsBuf[o] - wx;
      const dy = antsBuf[o + 1] - wy;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestId = Math.round(antsBuf[o + 7]);
      }
    }
    return bestId;
  }

  function nests() {
    const found = [];
    for (let o = 0; o < state.lastThingCount * THING_STRIDE; o += THING_STRIDE) {
      if (thingsBuf[o] === 3) found.push({ x: thingsBuf[o + 1], y: thingsBuf[o + 2], r: thingsBuf[o + 3], colony: Math.round(thingsBuf[o + 4]) });
    }
    return found;
  }

  // The "A" or "B" that stands just above a nest (labels.js), with room around it for a finger
  function nestLabelAt(wx, wy) {
    const scale = canvas.getBoundingClientRect().width / camera.view.w; // screen pixels per world unit
    return nests().find((n) => {
      const up = (n.y - n.r - 2 - wy) * scale;
      return Math.abs(wx - n.x) * scale <= 16 && up >= -4 && up <= 28;
    });
  }

  // Put a point of the world in the middle, as far as the edges allow
  function centreOn(x, y) {
    const { view } = camera;
    camera.pan((view.x + view.w / 2 - x) / view.w, (view.y + view.h / 2 - y) / view.h);
  }

  function showNest(colony) {
    nestView.show(colony);
    updateNest(true);
  }

  function applyCanvasTool(wx, wy) {
    if (!state.world) return;
    if (state.tool === "inspect") {
      const nest = nestLabelAt(wx, wy);
      if (nest) {
        showNest(nest.colony);
        camera.zoomAt(0.5, 0.5, 4 / camera.zoom);
        follow.letGo();
        centreOn(nest.x, nest.y);
        viewChanged();
        return "nest";
      }
      // The middle of a nest has its door: it opens the panel on that nest.
      const door = nests().find((n) => Math.hypot(wx - n.x, wy - n.y) <= n.r / 2);
      if (door) {
        showNest(door.colony);
        return "door";
      }
      const id = pickAntAt(wx, wy);
      state.selectedAntId = id;
      if (id > 0) {
        followNote.textContent = "";
        follow.start();
        updateInspectorUI(findSelectedAntRecord());
        // Below desktop width the inspector is a dialog that leaves the page behind it dead, "Stop following"
        // included. Zoomed in, the view follows the ant instead; the details stay under Settings.
        updateNest(true);
        if (followZoom() === 1 || !sheetScreen.matches) showInspector();
      } else {
        inspEmpty.textContent = "No ant right there. Click closer to a moving ant.";
        updateInspectorUI(null);
      }
      return;
    }
    let kind = TOOL_TO_KIND[state.tool];
    if (!kind) return;
    // For food, value is amount; for caterpillar, 1; for others, radius
    const val = kind === CATERPILLAR_INPUT ? 1 : kind === 1 ? state.brushValue * 4 : state.brushValue;
    const removes = state.tool === "remove-ants";
    if (state.tool === "food") kind = harvest.foodKind(kind);
    const ants = removes ? state.world.readAnts(antsBuf) : 0;
    const ok = command({ type: "input", kind, x: wx, y: wy, value: val });
    // A drag calls this many times. The same text again changes nothing on the screen.
    const refused = () => (kind === 6 ? spiders.refusal(state.world)
      : kind === BEETLE_INPUT ? fights.refusal(state.world)
      : kind === CATERPILLAR_INPUT ? caterpillars.refusal(state.world, wx, wy, thingsBuf, state.lastThingCount)
      : kind === RAIN_INPUT ? rain.refusal(state.world)
      : fullMessage(state.tool));
    fieldFull.textContent = !ok ? refused() : state.tool === "wipe-scent" ? scentWiped() : "";
    // Removing counts only when there were ants to remove
    const missed = ok && removes && state.world.readAnts(antsBuf) >= ants;
    if (ok && !missed) toolUsed(state.tool);
    if (ok && !missed) usage.tool(state.tool);
    return missed ? "missed" : ok;
  }

  // Why a refused tool could not add more: its own kind is full. Dropped loads are counted apart.
  function fullMessage(tool) {
    const full = { wall: [MAX_WALLS, "walls"], food: [MAX_HEAPS, "food heaps"] }[tool];
    if (!full) return "";
    const [limit, name] = full;
    let count = 0;
    const n = state.world.readThings(thingsBuf);
    for (let o = 0; o < n * THING_STRIDE; o += THING_STRIDE) {
      if (thingsBuf[o] === TOOL_TO_KIND[tool] && thingsBuf[o + 4] !== -2 && thingsBuf[o + 4] !== CATERPILLAR_COLONY) {
        count++;
      }
    }
    return count >= limit ? `The field already has ${limit} ${name}. Erase some first.` : "";
  }

  // One gesture at a time: "paint" uses the tool, "tap" waits to see whether a touch is a tap,
  // "pan" moves the view, "pinch" zooms with two fingers.
  const pointers = new Map();
  let gesture = null;
  let tapStart = null;
  let lastPaint = null;
  let lastPaintTime = 0;
  let spaceHeld = false;
  let spaceUsed = false;
  let dragFrom = null; // where a drag or a two-finger gesture began

  function paintAt(point) {
    applyCanvasTool(point.x, point.y);
    lastPaint = point;
    lastPaintTime = performance.now();
  }

  // A drag places food by time, and the other tools one brush radius apart. The circles then overlap,
  // so a fast wall has no gaps, and a long one does not use up the pieces a world can hold.
  function paintTo(point) {
    if (state.tool === "spider") return; // one click, one spider
    if (["beetle", "caterpillar", "rain"].includes(state.tool)) return;
    if (state.tool === "food") {
      if (performance.now() - lastPaintTime >= 45) paintAt(point);
      return;
    }
    for (const next of strokePoints(lastPaint, point, state.brushValue)) paintAt(next);
  }

  canvas.addEventListener("pointerdown", (ev) => {
    const middle = ev.pointerType === "mouse" && ev.button === 1;
    if (ev.pointerType === "mouse" && ev.button !== 0 && !middle) return;
    canvas.setPointerCapture(ev.pointerId);
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pointers.size > 1) {
      gesture = "pinch";
      dragFrom = spread();
    } else if (middle || spaceHeld || state.tool === "pan") {
      gesture = "pan";
      dragFrom = { x: ev.clientX, y: ev.clientY };
      spaceUsed = true;
      canvas.classList.add("is-panning");
    } else if (ev.pointerType === "touch") {
      gesture = "tap"; // a second finger may follow, so nothing is placed yet
      tapStart = { x: ev.clientX, y: ev.clientY, world: canvasToWorld(ev) };
    } else {
      gesture = "paint";
      paintAt(canvasToWorld(ev));
    }
  });
  // Stops the browser's own middle-button scrolling over the field
  canvas.addEventListener("mousedown", (ev) => {
    if (ev.button === 1) ev.preventDefault();
  });

  const spread = () => {
    const [a, b] = [...pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y) };
  };

  function dragPointer(ev) {
    const last = pointers.get(ev.pointerId);
    if (!last) return;
    const rect = canvas.getBoundingClientRect();
    if (gesture === "pinch" && pointers.size === 2) {
      const before = spread();
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      const after = spread();
      if (isTwoFingerDrag(dragFrom, after)) follow.letGo();
      camera.pan((after.x - before.x) / rect.width, (after.y - before.y) / rect.height);
      const at = fieldFraction(after.x, after.y);
      if (before.gap > 0) camera.zoomAt(at.fx, at.fy, after.gap / before.gap);
      viewChanged();
      return;
    }
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (gesture === "pan") {
      if (Math.hypot(ev.clientX - dragFrom.x, ev.clientY - dragFrom.y) > 3) follow.letGo();
      camera.pan((ev.clientX - last.x) / rect.width, (ev.clientY - last.y) / rect.height);
      viewChanged();
    } else if (gesture === "tap" && state.tool !== "inspect" && Math.hypot(ev.clientX - tapStart.x, ev.clientY - tapStart.y) > 8) {
      gesture = "paint";
      paintAt(tapStart.world);
      paintTo(canvasToWorld(ev));
    } else if (gesture === "paint" && state.tool !== "inspect") {
      paintTo(canvasToWorld(ev));
    }
  }

  function endPointer(ev, cancelled) {
    // The way to where the pointer was lifted. Food is placed by time, so a slow click would add it twice.
    if (!cancelled && state.tool !== "food") dragPointer(ev);
    if (!pointers.delete(ev.pointerId)) return;
    if (gesture === "tap" && !cancelled) paintAt(tapStart.world);
    canvas.classList.remove("is-panning");
    gesture = pointers.size ? "done" : null; // after a pinch, the other finger does nothing
  }

  // The wheel. Ctrl or ⌘ with the wheel, which is also what a trackpad pinch sends, always zooms.
  // A plain wheel zooms only when that cannot trap anyone: the page is at its top, no page scroll
  // is under way, and there is zoom left in that direction. Otherwise it scrolls the page.
  let pageScrollAt = -1000;
  window.addEventListener("wheel", (ev) => {
    // Wheeling up at the very top scrolls nothing, so it does not count as a page scroll.
    const scrolls = ev.deltaY > 0 || window.scrollY > 0;
    if (!ev.defaultPrevented && scrolls) pageScrollAt = performance.now();
  }, { passive: true });
  canvas.addEventListener("wheel", (ev) => {
    if (!ev.deltaY) return;
    endFastStart();
    const modified = ev.ctrlKey || ev.metaKey;
    if (!modified) {
      const spent = ev.deltaY > 0 ? camera.zoom === 1 : camera.zoom >= MAX_ZOOM;
      if (window.scrollY > 0 || spent || performance.now() - pageScrollAt < 400) return;
    }
    ev.preventDefault();
    const pixels = ev.deltaY * (ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1);
    const { fx, fy } = fieldFraction(ev.clientX, ev.clientY);
    camera.zoomAt(fx, fy, Math.exp(-clamp(pixels, -120, 120) * (modified ? 0.01 : 0.002)));
    viewChanged();
  }, { passive: false });

  // Safari reports a trackpad pinch as gesture events. A touch screen also sends pointers, above.
  let gestureScale = 1;
  canvas.addEventListener("gesturestart", (ev) => {
    ev.preventDefault();
    gestureScale = 1;
  });
  canvas.addEventListener("gesturechange", (ev) => {
    ev.preventDefault();
    if (pointers.size) return;
    const { fx, fy } = fieldFraction(ev.clientX, ev.clientY);
    camera.zoomAt(fx, fy, ev.scale / gestureScale);
    gestureScale = ev.scale;
    viewChanged();
  });

  function placeBrush(x, y) {
    state.brush.x = x;
    state.brush.y = y;
    const single = ["spider", "beetle", "caterpillar", "rain"].includes(state.tool);
    const foodR = clamp(2 * Math.sqrt(state.brushValue * 4), 6, 40);
    state.brush.radius = state.tool === "food" ? foodR : single ? 12 : state.brushValue;
    state.brush.visible = state.tool !== "inspect" && state.tool !== "pan";
  }

  // --- The field by keyboard ---
  const fieldCursor = document.getElementById("field-cursor");
  const fieldStatus = document.getElementById("field-status");
  const fieldFull = document.getElementById("field-full");
  // Key 6 is colony A's scent strength.
  const whyBack = () => wipeNote(state.keys[6], state.colonies === 2 ? state.scentB : state.keys[6]);
  const scentWiped = () => `Scent wiped. ${whyBack()}`.trim();
  const cursor = { x: WORLD_W / 2, y: WORLD_H / 2 };
  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const TOOL_DONE = {
    food: "Food added", wall: "Wall added", erase: "Erased", "remove-ants": "Ants removed",
    "wipe-scent": "Scent wiped", spider: "Spider released", beetle: "Beetle released",
    caterpillar: "Caterpillar released", rain: "A shower falls",
  };
  let enterHeld = false;

  function showCursor() {
    const at = camera.worldToScreen(cursor.x, cursor.y);
    fieldCursor.style.left = `${at.x * 100}%`;
    fieldCursor.style.top = `${at.y * 100}%`;
    fieldCursor.classList.remove("hidden");
    placeBrush(cursor.x, cursor.y);
    if (state.world) caterpillars.focus(state.world, state.worldTick, cursor);
  }

  function hideCursor() {
    enterHeld = false;
    fieldCursor.classList.add("hidden");
  }

  function useToolAtCursor() {
    if (state.tool === "pan") {
      fieldStatus.textContent = "Move tool: drag the field, or move the cursor to the edge.";
      return;
    }
    const accepted = applyCanvasTool(cursor.x, cursor.y);
    if (sheetWants) focusSheet(); // by keyboard there is no click to wait for
    const where = `at ${Math.round(cursor.x)}, ${Math.round(cursor.y)}`;
    if (accepted === "nest") fieldStatus.textContent = "Zoomed in on the nest. Press 0 for the whole field.";
    else if (accepted === "missed") fieldStatus.textContent = `No ants ${where}: none were removed.`;
    else if (accepted === "door") fieldStatus.textContent = "The nest view shows this nest.";
    else if (accepted === false && fieldFull.textContent) fieldStatus.textContent = fieldFull.textContent;
    else if (accepted === false && state.tool === "wall") fieldStatus.textContent = `No wall ${where}: it was refused. A wall cannot cover a nest.`;
    else if (accepted === false && state.tool === "food") fieldStatus.textContent = `No food added ${where}: it was refused.`;
    else if (state.tool === "wipe-scent") fieldStatus.textContent = `Scent wiped ${where}. ${whyBack()}`.trim();
    else if (state.tool !== "inspect") fieldStatus.textContent = `${TOOL_DONE[state.tool]} ${where}.`;
    else if (state.selectedAntId > 0) {
      const said = follow.update(state.selectedAntId, followZoom());
      fieldStatus.textContent = `Ant ${state.selectedAntId} selected. ${said || "Its details are in the Ant Inspector."}`;
    }
    else fieldStatus.textContent = `No ant ${where}.`;
  }

  function revealCursor() {
    const { x, y } = camera.view;
    camera.reveal(cursor.x, cursor.y);
    if (camera.view.x !== x || camera.view.y !== y) follow.letGo();
    showCursor();
    viewChanged();
  }

  canvas.addEventListener("keydown", (ev) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const arrow = ARROWS[ev.key];
    if (arrow) {
      ev.preventDefault();
      const step = (ev.shiftKey ? 64 : 16) / camera.zoom; // the same distance on screen
      const from = { ...cursor };
      cursor.x = clamp(cursor.x + arrow[0] * step, 0, camera.world.w);
      cursor.y = clamp(cursor.y + arrow[1] * step, 0, camera.world.h);
      revealCursor();
      // One press, one of it
      if (enterHeld && state.tool !== "inspect" && state.tool !== "spider"
        && state.tool !== "beetle" && state.tool !== "caterpillar" && state.tool !== "rain") {
        // A long step would leave gaps in a wall, so fill the way there. Food is placed once.
        const parts = state.tool === "food" ? 1 : Math.ceil(step / state.brushValue);
        for (let i = 1; i < parts; i++) {
          applyCanvasTool(from.x + ((cursor.x - from.x) * i) / parts, from.y + ((cursor.y - from.y) * i) / parts);
        }
        useToolAtCursor();
      } else fieldStatus.textContent = `Cursor at ${Math.round(cursor.x)}, ${Math.round(cursor.y)}.`;
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      revealCursor();
      if (!ev.repeat) useToolAtCursor();
      enterHeld = true;
    }
  });
  canvas.addEventListener("keyup", (ev) => {
    if (ev.key === "Enter") enterHeld = false;
  });
  canvas.addEventListener("click", () => {
    if (sheetWants) focusSheet();
  });
  canvas.addEventListener("focus", () => {
    if (canvas.matches(":focus-visible")) showCursor();
  });
  canvas.addEventListener("blur", hideCursor);
  canvas.addEventListener("pointerdown", hideCursor);

  canvas.addEventListener("pointermove", (ev) => {
    const { x, y } = canvasToWorld(ev);
    pointerWorld = { x, y };
    placeBrush(x, y);
    if (state.world) caterpillars.focus(state.world, state.worldTick, pointerWorld);
    dragPointer(ev);
  });
  canvas.addEventListener("pointerup", (ev) => endPointer(ev, false));
  canvas.addEventListener("pointercancel", (ev) => endPointer(ev, true));
  canvas.addEventListener("pointerleave", () => {
    pointerWorld = null;
    state.brush.visible = false;
  });

  // The long keyboard text stays for screen readers, and shows on request
  const btnKeyHelp = document.getElementById("btn-key-help");
  function setKeyHelp(open) {
    document.getElementById("field-help").classList.toggle("is-shown", open);
    btnKeyHelp.setAttribute("aria-expanded", String(open));
  }
  btnKeyHelp.addEventListener("click", () => setKeyHelp(btnKeyHelp.getAttribute("aria-expanded") !== "true"));
  // --- Commands, recording and replay ---
  const runStatus = document.getElementById("run-status");

  // Every change the visitor or a strategist makes to the world goes through here.
  function command(entry, byVisitor = true) {
    endFastStart();
    const ok = state.run.apply(state.world, state.worldTick, entry);
    if (byVisitor) pending.edit(ok);
    if (ok) comparison.changed();
    if (ok && entry.kind === 6) spiders.released(state.world, state.worldTick);
    if (ok && entry.kind === BEETLE_INPUT) fights.released(state.world);
    if (ok && entry.kind === CATERPILLAR_INPUT) caterpillars.released(state.world, state.worldTick);
    if (ok && state.replay) {
      state.replay.notice?.stopped();
      state.replay = null;
      showTips();
      runStatus.textContent = "Replay stopped because the world was changed.";
    }
    state.stale = true;
    return ok;
  }

  function showKey(key, value) {
    state.keys[key] = value;
    if (key === 9) return; // one queen: the page says who breeds once, at the start
    const slider = document.getElementById(`slider-key-${key}`);
    const out = document.getElementById(`val-key-${key}`);
    if (slider) slider.value = String(value);
    if (out) out.textContent = value.toFixed(2);
  }

  // Sets the commands a replay owes at this tick, and ends it with a hash check. Many commands at one tick
  // are spread over frames: replay.room() is 0 until the last is set.
  function advanceReplay() {
    const replay = state.replay;
    if (!replay) return;
    const began = performance.now();
    const set = (entry) => {
      const ok = state.run.apply(state.world, entry.tick, entry);
      if (ok && entry.kind === 6) spiders.released(state.world, entry.tick);
      if (ok && entry.kind === BEETLE_INPUT) fights.released(state.world);
      if (ok && entry.kind === CATERPILLAR_INPUT) caterpillars.released(state.world, entry.tick);
      if (entry.type === "set" && LIVE_KEYS.includes(entry.key)) showLive();
      else if (entry.type === "set" && entry.colony === 0) showKey(entry.key, entry.value);
      else if (entry.type === "set" && entry.key === 6) state.scentB = entry.value;
      state.stale = true;
    };
    if (replay.settle(state.worldTick, set, () => performance.now() - began >= 12)) {
      const same = String(state.world.hash()) === replay.hash;
      if (loaded.isStandin) runStatus.textContent = `Replay finished at tick ${state.worldTick}. The JavaScript stand-in cannot check it.`;
      else runStatus.textContent = same
        ? `Replay finished at tick ${state.worldTick}: the world matches the recording.`
        : `Replay finished at tick ${state.worldTick}: the world does NOT match the recording.`;
      replay.notice?.finished(same);
      state.replay = null;
      showTips();
      setPaused(true);
    }
  }

  function snapshotRun() {
    const current = stratSlots.map((slot) => slot.recorder?.exportLog()).filter(Boolean);
    return {
      format: 1,
      start: state.run.start,
      commands: state.run.commands.slice(),
      endTick: state.worldTick,
      hash: String(state.world.hash()),
      strategists: [...state.run.strategists, ...current],
    };
  }

  document.getElementById("btn-save-run").addEventListener("click", () => {
    const saved = snapshotRun();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(saved)], { type: "application/json" }));
    link.download = `ai-ant-seed-${saved.start.seed}-tick-${saved.endTick}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    const tooLong = saved.endTick > MAX_TICKS
      ? " This run is over 10 simulated hours, so the file cannot be loaded again."
      : "";
    runStatus.textContent = `Saved ${saved.commands.length} commands up to tick ${saved.endTick}.${tooLong}`;
  });

  // Show a recording's start settings in the controls
  function showStart(start) {
    state.seed = start.seed;
    inputSeed.value = String(start.seed);
    seedError.textContent = "";
    showColonyCount(start.colonies);
    state.brain0 = start.brain0;
    state.brain1 = start.brain1;
    selectBrain0.value = String(start.brain0);
    selectBrain1.value = String(start.brain1);
    // Only what the loaded engine knows. A file without a setting means the engine's own.
    for (const key of Object.keys(state.keys)) showKey(Number(key), start.keys[key] ?? SETTINGS[key].missing);
  }

  function startReplay(saved, fromLink = false, note = "", keepAddress = fromLink) {
    for (const slot of stratSlots) stopColonyStrategist(slot.colIdx);
    showStart(saved.start);
    const address = location.href;
    createFreshWorld(saved.start.adults, saved.start.keys); // the keys the file holds, no others
    if (keepAddress) history.replaceState(null, "", address); // it still names this colony
    state.run.strategists = saved.strategists;
    state.replay = Object.assign(createReplay(saved.commands, saved.endTick), { hash: saved.hash, saved });
    // Before the first advance: a replay of no ticks is over at once
    if (fromLink) state.replay.notice = linkReplay(saved.endTick, linkStatus, note);
    runStatus.textContent = `Replaying ${saved.commands.length} commands up to tick ${saved.endTick}.${saved.start.keys[21] === 1 ? "" : " It was made without digging."}`;
    showTips();
    setPaused(false);
    advanceReplay();
  }

  document.getElementById("btn-replay-run").addEventListener("click", () => {
    // The same colony again, so the address still names it
    startReplay(state.replay ? state.replay.saved : snapshotRun(), false, "", true);
  });

  // A run is replayed in a world of its own first. Only one that ends on its hash replaces this one.
  // `status` says how it goes. Resolves to true when the replay has started.
  async function checkAndReplay(saved, token, status, what, refusal, { saysWhy = true, note = "" } = {}) {
    const check = createCheck(engine, saved, worldSize());
    if (status === linkStatus) status.textContent = LINK_CHECKING;
    const started = performance.now();
    const result = await pending.run(token, status, check, {
      slice() {
        const began = performance.now();
        const expired = () => performance.now() - began >= 12;
        let next;
        do next = check.step(4, expired);
        while (!next.done && !expired());
        return next;
      },
      // The link's line is read aloud, so it says once that a check runs, and the count goes beside it
      progress({ tick }) {
        const done = howFar(tick, saved.endTick, performance.now() - started);
        if (status === linkStatus) linkProgress.textContent = done;
        else status.textContent = `Checking the ${what}: ${done}.`;
      },
      rest: () => new Promise((resolve) => setTimeout(resolve, 0)),
    });
    if (!result) return false;
    if (!result.ok) {
      status.textContent = saysWhy && result.why ? `This ${what} cannot be used: ${result.why}. Nothing was changed.` : refusal;
      return false;
    }
    if (what === "link") showLivingColony();
    startReplay(saved, what === "link", note);
    return true;
  }

  function showLivingColony() {
    arenaViewer.endMatch();
    switchMode("living");
  }

  async function loadRecording(file) {
    const token = pending.claim();
    if (file.size > MAX_FILE_BYTES) {
      runStatus.textContent = "This recording cannot be loaded: the file is larger than 8 MB. Nothing was changed.";
      return;
    }
    // From here a change by the visitor ends the load and says so
    pending.show(runStatus);
    try {
      const read = readRecording(await file.text(), worldSize());
      if (!pending.current(token)) return;
      if (read.error) {
        runStatus.textContent = read.error;
        return;
      }
      const refusal =
        "This recording cannot be loaded: replaying it does not end on its saved hash. It was altered, or made by another version. Nothing was changed.";
      await checkAndReplay(read.saved, token, runStatus, "recording", refusal);
    } finally {
      if (pending.current(token)) pending.done();
    }
  }

  // --- A living colony as a link ---
  const btnCopyLink = document.getElementById("btn-copy-link");

  // Worked out once, for the links: the module does not change while the page is open
  const colonyBuild = loaded.isStandin ? Promise.resolve("") : moduleBuild(loaded.moduleBytes);

  async function copyColonyLink() {
    pending.cancel();
    const build = await colonyBuild;
    const link = encodeColonyLink({
      format: 1,
      start: state.run.start,
      commands: state.run.commands,
      endTick: state.worldTick,
      hash: String(state.world.hash()),
      build: build || undefined,
    });
    if (!link) {
      linkStatus.textContent = "This run is too long for a link. Use Save recording and share the file.";
      document.getElementById("btn-save-run").focus();
      return;
    }
    history.replaceState(null, "", link);
    await sayCopied(pending, () => navigator.clipboard.writeText(location.href), linkStatus);
  }
  btnCopyLink.addEventListener("click", copyColonyLink);

  async function openColonyLink() {
    const { hash } = location;
    let left;
    holdFocus(() => (left = leaveLink(pending, linkStatus, hash)));
    if (left) return;
    const token = pending.claim();
    // The sheet on a small screen would keep the keyboard from the notice
    if (sheetScreen.matches && !settings.hidden) setSettings(false, { remember: false });
    const read = loaded.isStandin
      ? { error: NO_ENGINE }
      : decodeColonyLink(hash, worldSize());
    const here = await colonyBuild;
    if (!pending.current(token)) return;
    await openShared({
      read,
      here,
      line: linkStatus,
      replay: (saved, how) => checkAndReplay(saved, token, linkStatus, "link", how.refusal, how),
    });
  }

  function followColonyLinks() {
    const follow = () =>
      openColonyLink().catch((err) => {
        console.error(err);
        linkStatus.textContent = "This colony link cannot be used: replaying it failed. Nothing was changed.";
      });
    window.addEventListener("hashchange", follow);
    follow();
  }

  const inputRun = document.getElementById("input-load-run");
  const btnLoadRun = document.getElementById("btn-load-run");
  // The stand-in's hash leaves out most of the world, so it cannot tell an altered file.
  if (loaded.isStandin) {
    btnLoadRun.disabled = btnCopyLink.disabled = true;
    runStatus.textContent = "Loading is off: the page is running its JavaScript stand-in, which cannot check a recording.";
  }
  btnLoadRun.addEventListener("click", () => inputRun.click());
  inputRun.addEventListener("change", () => {
    const file = inputRun.files[0];
    inputRun.value = ""; // so that the same file can be picked again
    if (!file) return;
    loadRecording(file).catch((err) => {
      runStatus.textContent = `This recording cannot be loaded: ${err.message}. Nothing was changed.`;
    });
  });

  // --- Environment & Colony A sliders (keys 1-7) ---
  for (const keyNum of Object.keys(SETTINGS).filter((k) => SETTINGS[k].slider).map(Number)) {
    const sl = document.getElementById(`slider-key-${keyNum}`);
    const out = document.getElementById(`val-key-${keyNum}`);
    if (!sl || !out) continue;
    sl.addEventListener("input", () => {
      const v = Number(sl.value);
      state.keys[keyNum] = v;
      out.textContent = v.toFixed(2);
      if (state.world) command({ type: "set", colony: 0, key: keyNum, value: v });
    });
  }

  // --- Colony Strategist (Off / Scripted) ---
  // Dynamically imported from ./strategist/index.js only on user click over HTTP.
  const isFileProtocol = location.protocol === "file:";

  let stratModPromise = null;
  function loadStrategistModule() {
    if (!stratModPromise) {
      stratModPromise = import("./strategist/index.js").then((mod) => {
        if (!mod || !mod.info || typeof mod.createStrategist !== "function") {
          throw new Error("Strategist module is missing required exports.");
        }
        return mod;
      });
    }
    return stratModPromise;
  }

  function formatDuration(ms) {
    if (!Number.isFinite(ms)) return "—";
    if (ms < 10) return `${ms.toFixed(1)} ms`;
    if (ms < 1000) return `${Math.round(ms)} ms`;
    return `${(ms / 1000).toFixed(2)} s`;
  }

  // The contract lets a strategist steer colony 0 only.
  const stratSlots = [0].map((colIdx) => ({
    colIdx,
    mode: "off", // "off" | "scripted"
    instance: null,
    recorder: null,
    appliedLog: [],
    decisionCount: 0,
    lastDecisionIndex: -1,
    inFlight: false,
    lastCallMs: 0,
    runToken: 0,
    activeEl: document.getElementById(`strat-active-${colIdx}`),
    stopRowEl: document.getElementById(`strat-stop-row-${colIdx}`),
    stopBtnEl: document.getElementById(`btn-strat-stop-${colIdx}`),
    answerEl: document.getElementById(`strat-answer-${colIdx}`),
    buttons: Array.from(document.querySelectorAll(`[data-strat-col="${colIdx}"]`)),
    callEpoch: 0,
  }));

  function resetStrategistRecordings() {
    for (const slot of stratSlots) {
      slot.appliedLog = [];
      slot.decisionCount = 0;
      slot.lastDecisionIndex = -1;
      if (slot.recorder && typeof slot.recorder.clear === "function") {
        slot.recorder.clear();
      }
    }
  }

  function setStratButtons(slot, pressedMode) {
    for (const btn of slot.buttons) {
      btn.setAttribute("aria-pressed", String(btn.dataset.stratMode === pressedMode));
    }
  }

  function stopColonyStrategist(colIdx, keepAnswer = false) {
    const slot = stratSlots[colIdx];
    slot.runToken++;
    slot.inFlight = false;
    slot.mode = "off";
    if (slot.instance && typeof slot.instance.dispose === "function") {
      try {
        slot.instance.dispose();
      } catch {
        // Ignore cleanup errors
      }
    }
    slot.instance = null;
    // While a match is on the field, the log belongs to the parked colony
    if (slot.recorder) (parked ?? state).run?.strategists.push(slot.recorder.exportLog());
    slot.recorder = null;
    slot.appliedLog = [];
    slot.decisionCount = 0;
    slot.lastDecisionIndex = -1;
    slot.stopRowEl.classList.add("hidden");
    slot.activeEl.textContent = "Off";
    setStratButtons(slot, "off");
    if (!keepAnswer) {
      slot.answerEl.textContent = isFileProtocol
        ? "Off. Run ./play to serve over HTTP for Scripted."
        : "No strategist active.";
    }
  }

  async function startScripted(colIdx) {
    const slot = stratSlots[colIdx];
    stopColonyStrategist(colIdx, true);
    const token = ++slot.runToken;
    slot.mode = "scripted";
    setStratButtons(slot, "scripted");
    slot.activeEl.textContent = "Scripted · starting…";
    slot.answerEl.textContent = "Loading scripted strategist…";
    try {
      const mod = await loadStrategistModule();
      if (token !== slot.runToken) return;
      slot.recorder = typeof mod.createDecisionRecorder === "function"
        ? mod.createDecisionRecorder(mod.scriptedInfo || { name: "Scripted Baseline", model: "heuristic-rules", runtime: "scripted" })
        : null;
      slot.appliedLog = [];
      slot.decisionCount = 0;
      slot.lastDecisionIndex = -1;
      const inst = await mod.createStrategist({
        mode: "scripted",
        onDecision(rec) {
          if (token !== slot.runToken || slot.callEpoch !== state.worldEpoch) return;
          const recorded = slot.recorder ? slot.recorder.record(rec) : null;
          slot.lastDecisionIndex = recorded && typeof recorded.index === "number" ? recorded.index : slot.decisionCount++;
        },
        onStatus(st) {
          if (token !== slot.runToken) return;
          if (st?.message) slot.activeEl.textContent = "Scripted · ready";
        },
      });
      await inst.load();
      if (token !== slot.runToken) {
        inst.dispose?.();
        return;
      }
      slot.instance = inst;
      slot.lastCallMs = 0;
      slot.stopRowEl.classList.remove("hidden");
      slot.stopBtnEl.textContent = "Stop";
      slot.activeEl.textContent = "Scripted (local)";
      slot.answerEl.textContent = "Waiting for next 5 s decision…";
    } catch (err) {
      if (token !== slot.runToken) return;
      stopColonyStrategist(colIdx, true);
      slot.answerEl.textContent = `Scripted unavailable: ${err?.message || "web/strategist/index.js not found"}`;
    }
  }

  // Wire strategist buttons; on file:// mark Scripted dynamic import unavailable with a plain reason
  if (isFileProtocol) {
    for (const slot of stratSlots) {
      for (const btn of slot.buttons) {
        if (btn.dataset.stratMode === "scripted") {
          btn.disabled = true;
          btn.title = "Unavailable on file:// — run ./play to serve over http://127.0.0.1";
        }
      }
      slot.answerEl.textContent = "Unavailable on file:// (run ./play for HTTP).";
    }
  } else {
    for (const slot of stratSlots) {
      slot.stopBtnEl.addEventListener("click", () => stopColonyStrategist(slot.colIdx));
      for (const btn of slot.buttons) {
        btn.addEventListener("click", () => {
          const target = btn.dataset.stratMode;
          if (target === "off") stopColonyStrategist(slot.colIdx);
          else if (target === "scripted") startScripted(slot.colIdx);
        });
      }
    }
  }

  function maybePollStrategist(now) {
    if (state.paused || !state.world || state.watch) return;
    for (const slot of stratSlots) {
      const c = slot.colIdx;
      if (!slot.instance || slot.mode !== "scripted") continue;
      if (slot.inFlight || now - slot.lastCallMs < STRATEGIST_INTERVAL_MS) continue;

      slot.lastCallMs = now;
      slot.inFlight = true;

      const callEpoch = state.worldEpoch;
      slot.callEpoch = callEpoch;
      const callToken = slot.runToken;
      const srcStats = stats0;
      const statsCopy = new Float32Array(srcStats);
      const historyCopy = state.stratHistory.map((entry) => ({
        tick: entry.tick,
        stats: new Float32Array(entry.stats),
      }));
      const t0 = performance.now();

      Promise.resolve()
        .then(() => slot.instance.decide(statsCopy, historyCopy))
        .then((actions) => {
          const elapsedMs = performance.now() - t0;
          slot.inFlight = false;
          // Drop stale answers if world restarted or strategist was switched/stopped
          if (callEpoch !== state.worldEpoch || callToken !== slot.runToken || !state.world) return;
          if (!Array.isArray(actions) || actions.length === 0) {
            slot.answerEl.textContent = `tick ${Math.round(srcStats[0])} · no changes (${formatDuration(elapsedMs)})`;
            return;
          }
          const appliedTick = state.worldTick;
          const applied = applyActions({
            world: { set: (colony, key, value) => command({ type: "set", colony, key, value }, false) },
            colony: c,
            actions,
            tick: appliedTick,
            decisionIndex: slot.lastDecisionIndex >= 0 ? slot.lastDecisionIndex : slot.decisionCount++,
            recorder: slot.recorder,
          });
          // The full recording is kept; the panel shows only the latest answer
          for (const { label, reason, ...record } of applied) {
            slot.appliedLog.push(record);
            state.keys[record.key] = record.value;
            const sl = document.getElementById(`slider-key-${record.key}`);
            const out = document.getElementById(`val-key-${record.key}`);
            if (sl) sl.value = String(record.value);
            if (out) out.textContent = record.value.toFixed(2);
          }
          const appliedCount = applied.length;
          const parts = applied.map((a) => `${a.label} ${a.value.toFixed(2)}`);
          const firstReason = applied.find((a) => a.reason)?.reason || "";
          if (appliedCount > 0) {
            const reasonSuffix = firstReason ? ` — ${firstReason}` : "";
            slot.answerEl.textContent = `tick ${appliedTick} (${formatDuration(elapsedMs)}, ${slot.appliedLog.length} recorded): ${parts.join(", ")}${reasonSuffix}`;
          } else {
            slot.answerEl.textContent = `tick ${appliedTick} (${formatDuration(elapsedMs)}): ignored invalid actions`;
          }
        })
        .catch((err) => {
          const elapsedMs = performance.now() - t0;
          slot.inFlight = false;
          if (callToken !== slot.runToken) return;
          slot.answerEl.textContent = `Error (${formatDuration(elapsedMs)}): ${err?.message || "decision failed"} — simulation unaffected`;
        });
    }
  }

  // --- Mode Menu & Optional Arena ---
  const modeBtns = Array.from(document.querySelectorAll("[data-mode]"));
  const viewLiving = document.getElementById("view-living");
  const viewArena = document.getElementById("view-arena");

  let arenaModule = null;
  let arenaLoadPromise = null;

  const FALLBACK_ARENA_ENTRIES = [
    {
      format: 1,
      name: "Default Rules",
      author: "prototype",
      brain: 0,
      notes: "Engine default rule-based colony",
    },
    {
      format: 1,
      name: "Default Network",
      author: "prototype",
      brain: 1,
      notes: "Engine default 10-4-3 neural network colony",
    },
  ];

  function tryLoadArenaModule() {
    if (arenaModule) return Promise.resolve(arenaModule);
    if (arenaLoadPromise) return arenaLoadPromise;

    arenaLoadPromise = (async () => {
      if (
        typeof globalThis !== "undefined" &&
        globalThis.__AI_ANT_ARENA_MODULE__ &&
        typeof globalThis.__AI_ANT_ARENA_MODULE__.checkEntry === "function" &&
        typeof globalThis.__AI_ANT_ARENA_MODULE__.playMatch === "function"
      ) {
        arenaModule = globalThis.__AI_ANT_ARENA_MODULE__;
        return arenaModule;
      }
      if (location.protocol === "file:") {
        return null;
      }
      const candidates = ["./arena/index.js", "../arena/index.js"];
      for (const url of candidates) {
        try {
          const mod = await import(url);
          if (mod && typeof mod.checkEntry === "function" && typeof mod.playMatch === "function") {
            arenaModule = mod;
            return mod;
          }
        } catch {
          // Missing in this checkout/build
        }
      }
      return null;
    })();

    return arenaLoadPromise;
  }

  /** arena/setup.js, or null where the build has none: the block for it then stays hidden. */
  async function loadAiSetup() {
    if (globalThis.__AI_ANT_ARENA_SETUP__) return globalThis.__AI_ANT_ARENA_SETUP__;
    if (location.protocol === "file:") return null;
    for (const url of ["./arena/setup.js", "../arena/setup.js"]) {
      try {
        return await import(url);
      } catch {
        // Missing in this checkout/build
      }
    }
    return null;
  }

  /** strategy-rules.txt, the text an AI assistant gets; "" where it cannot be read. */
  async function loadStrategyText() {
    if (globalThis.__AI_ANT_STRATEGY_RULES__) return globalThis.__AI_ANT_STRATEGY_RULES__;
    if (location.protocol === "file:") return "";
    try {
      const response = await fetch("./strategy-rules.txt");
      return response.ok ? await response.text() : "";
    } catch {
      return "";
    }
  }

  async function loadArenaPresets(mod) {
    if (Array.isArray(globalThis.__AI_ANT_ARENA_ENTRIES__) && globalThis.__AI_ANT_ARENA_ENTRIES__.length > 0) {
      return globalThis.__AI_ANT_ARENA_ENTRIES__;
    }
    if (Array.isArray(mod.baselines) && mod.baselines.length > 0) {
      return mod.baselines;
    }
    if (location.protocol === "http:" || location.protocol === "https:") {
      try {
        const resp = await fetch("./arena-entries.json");
        if (resp.ok) {
          const list = await resp.json();
          if (Array.isArray(list) && list.length > 0) return list;
        }
      } catch {
        // Fall through to defaults
      }
    }
    return FALLBACK_ARENA_ENTRIES;
  }

  const arenaStatus = document.getElementById("arena-status");
  const arenaControls = document.getElementById("arena-controls");
  const arenaSelA = document.getElementById("arena-select-a");
  const arenaSelB = document.getElementById("arena-select-b");
  const arenaJsonA = document.getElementById("arena-json-a");
  const arenaJsonB = document.getElementById("arena-json-b");
  const arenaValidA = document.getElementById("arena-valid-a");
  const arenaValidB = document.getElementById("arena-valid-b");
  const ARENA_MIN_TICKS = 300;
  const ARENA_MAX_TICKS = 36000;
  const ARENA_CHUNK_TICKS = 4; // small enough that one call never fills a frame
  const ARENA_BUDGET_MS = 8; // then give the browser its turn
  const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0));
  const arenaOutput = document.getElementById("arena-output");
  const btnArenaRun = document.getElementById("btn-arena-run");
  const btnArenaCancel = document.getElementById("btn-arena-cancel");
  const btnArenaWatch = document.getElementById("btn-arena-watch");
  const arenaProgress = document.getElementById("arena-progress");
  let arenaSetupDone = false;
  let arenaSetupPromise = null;
  let activeArenaCancel = null;
  let arenaViewer = null;
  let arenaRounds = null;

  function showValidEntry(side, statusEl, entry) {
    const kind = entry.format === 2 ? `rules: ${entry.nest.length}` : `brain ${entry.brain ?? 0}`;
    statusEl.textContent = `Valid entry: ${entry.name || "Unnamed"} (${kind})`;
    arenaViewer?.syncSliders(side, entry);
  }

  // Sliders are open where there is room for them
  for (const fold of document.querySelectorAll(".arena-tune")) fold.open = !window.matchMedia("(max-width: 640px)").matches;

  function validateArenaJson(textarea, statusEl) {
    const side = textarea === arenaJsonA ? "a" : "b";
    const rawText = textarea.value;
    let entry = null;
    if (arenaModule && typeof arenaModule.checkEntry === "function") {
      // Pass raw text directly to checkEntry so its 16 KiB limit runs BEFORE JSON.parse.
      let res;
      try {
        res = arenaModule.checkEntry(rawText);
      } catch {
        res = { ok: false, error: "Entry rejected by checkEntry()." };
      }
      if (!res || res.ok === false) {
        const msg = (res && (res.error || (Array.isArray(res.errors) && res.errors.join("; ")) || res.message)) || "Entry rejected by checkEntry().";
        statusEl.textContent = `Invalid: ${msg}`;
      } else {
        entry = res.entry || JSON.parse(rawText);
      }
    } else {
      try {
        entry = JSON.parse(rawText);
      } catch (err) {
        statusEl.textContent = `JSON error: ${err.message}`;
      }
    }
    if (entry) showValidEntry(side, statusEl, entry);
    else {
      arenaViewer?.syncSliders(side, null);
      textarea.closest("details").open = true; // where the error is named
    }
    return entry;
  }

  // The two entries, seed and length in the Arena form, or null with the reason shown
  function readArenaSetup() {
    const a = validateArenaJson(arenaJsonA, arenaValidA);
    const b = validateArenaJson(arenaJsonB, arenaValidB);
    if (!a || !b) {
      arenaProgress.textContent = `Colony ${a ? "B" : "A"}’s setup is not valid. The reason is under its text.`;
      (a ? arenaValidB : arenaValidA).scrollIntoView({ block: "nearest" });
      return null;
    }
    arenaProgress.textContent = "";
    const options = document.getElementById("arena-options");

    // Enforce browser tick limit in JavaScript (not only HTML min/max attributes)
    const ticks = Number(document.getElementById("arena-ticks").value);
    if (!Number.isFinite(ticks) || !Number.isInteger(ticks) || ticks < ARENA_MIN_TICKS || ticks > ARENA_MAX_TICKS) {
      arenaProgress.textContent = `Ticks must be an integer between ${ARENA_MIN_TICKS} and ${ARENA_MAX_TICKS}.`;
      options.open = true;
      return null;
    }
    // Refused, not wrapped: the match must be scored on the seed the visitor sees.
    const seed = parseSeed(document.getElementById("arena-seed").value);
    if (seed === null) {
      arenaProgress.textContent = SEED_MESSAGE;
      options.open = true;
      arenaOutput.classList.add("hidden");
      return null;
    }
    return { a, b, seed, ticks };
  }

  async function openArenaView() {
    showStandings(document.getElementById("arena-standings"));
    if (activeArenaCancel || arenaRounds?.isRunning()) return; // a match is running: leave its controls as they are
    const mod = await tryLoadArenaModule();
    if (!mod) {
      arenaStatus.textContent =
        "Arena is coming next — arena/index.js is not present in this build yet. Once present, you will be able to pick two entries or paste JSON, run a deterministic match, and see the score.";
      arenaStatus.classList.remove("hidden");
      arenaControls.classList.add("hidden");
      return;
    }
    if (!arenaSetupDone) {
      arenaStatus.textContent = "Loading Arena setups…";
      arenaControls.classList.add("hidden");
      arenaSetupPromise ??= (async () => {
        const presets = await loadArenaPresets(mod);
        usage.shipped(presets);
        for (const [sel, ta, defIdx] of [
          [arenaSelA, arenaJsonA, 0],
          [arenaSelB, arenaJsonB, Math.min(1, presets.length - 1)],
        ]) {
          sel.innerHTML = "";
          presets.forEach((entry, idx) => {
            const opt = document.createElement("option");
            opt.value = String(idx);
            opt.textContent = `${entry.name || `Entry ${idx + 1}`} (${entry.brain === 1 ? "Network" : "Rules"})`;
            sel.appendChild(opt);
          });
          sel.value = String(defIdx);
          ta.value = JSON.stringify(presets[defIdx], null, 2);
          sel.addEventListener("change", () => {
            const picked = presets[Number(sel.value)];
            if (picked) {
              ta.value = JSON.stringify(picked, null, 2);
              validateArenaJson(ta, ta === arenaJsonA ? arenaValidA : arenaValidB);
            }
          });
        }
        arenaViewer?.mountSliders(mod, (side, entry) =>
          showValidEntry(side, side === "a" ? arenaValidA : arenaValidB, entry),
        );
        const aiSetup = await loadAiSetup();
        if (aiSetup) {
          mountAiSetup({
            strategyText: await loadStrategyText(),
            setup: aiSetup,
            checkEntry: mod.checkEntry,
            isStandin: loaded.isStandin,
            useEntry: (side, entry) => {
              const textarea = side === "a" ? arenaJsonA : arenaJsonB;
              textarea.value = JSON.stringify(entry, null, 2);
              validateArenaJson(textarea, side === "a" ? arenaValidA : arenaValidB);
              arenaRounds?.reset();
            },
          });
        }
        arenaRounds = mountRounds({
          engine,
          isStandin: loaded.isStandin,
          loadArena: tryLoadArenaModule,
          readSetup: readArenaSetup,
          watch: (match) => arenaViewer?.watchRound(match),
          busy: (on) => (btnArenaRun.disabled = btnArenaWatch.disabled = on || loaded.isStandin),
        });
        // Results belong to the setups, the seed and the length they were played with.
        for (const form of [document.querySelector(".arena-grid"), document.getElementById("arena-options")]) {
          for (const type of ["input", "change"]) form.addEventListener(type, () => arenaRounds.reset());
        }
        arenaJsonA.addEventListener("input", () => validateArenaJson(arenaJsonA, arenaValidA));
        arenaJsonB.addEventListener("input", () => validateArenaJson(arenaJsonB, arenaValidB));
        validateArenaJson(arenaJsonA, arenaValidA);
        validateArenaJson(arenaJsonB, arenaValidB);

        btnArenaCancel.addEventListener("click", () => {
          if (typeof activeArenaCancel === "function") activeArenaCancel();
        });

        btnArenaRun.addEventListener("click", async () => {
          if (loaded.isStandin) return;
          const setup = readArenaSetup();
          if (!setup) return;
          const { a: entryA, b: entryB, seed, ticks } = setup;
          pending.cancel();
          comparison.stop(MATCH);

          let cancelled = false;
          let matchHandle = null;
          activeArenaCancel = () => {
            cancelled = true;
            if (matchHandle && typeof matchHandle.cancel === "function") {
              try {
                matchHandle.cancel();
              } catch {
                // Ignore cancel errors
              }
            }
          };

          const hadFocus = document.activeElement === btnArenaRun; // a disabled button drops the focus
          btnArenaRun.disabled = btnArenaWatch.disabled = true;
          const counted = usage.match([entryA, entryB]);
          let ended = false;
          arenaRounds.wait(true);
          btnArenaCancel.classList.remove("hidden");
          if (hadFocus) btnArenaCancel.focus({ preventScroll: true });
          arenaOutput.classList.remove("hidden");
          arenaOutput.textContent = "Running match…";
          arenaProgress.textContent = `Running: 0% of ${ticks} ticks`;

          try {
            let result;
            // Show "Running" before the world is built
            await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
            if (typeof mod.createMatch === "function" && !cancelled) {
              matchHandle = mod.createMatch(engine, entryA, entryB, { seed, ticks, maxAnts: ARENA_MAX_ANTS });
              await nextTurn(); // building the world and running it are separate turns
              while (!cancelled) {
                const start = performance.now();
                let prog;
                do {
                  prog = matchHandle.step(ARENA_CHUNK_TICKS);
                } while (!prog.done && performance.now() - start < ARENA_BUDGET_MS);
                const doneTicks = prog?.ticksDone ?? 0;
                const totalTicks = prog?.ticksTotal ?? ticks;
                const pct = totalTicks > 0 ? Math.min(100, Math.round((doneTicks / totalTicks) * 100)) : 0;
                // Read aloud, so it speaks only at each quarter
                const quarter = `Running: ${Math.floor(pct / 25) * 25}% of ${totalTicks} ticks`;
                if (arenaProgress.textContent !== quarter) arenaProgress.textContent = quarter;
                if (prog?.done) break;
                await nextTurn();
              }
              if (cancelled) {
                arenaProgress.textContent = "Match cancelled.";
                arenaOutput.textContent = "Match cancelled by user.";
                return;
              }
              result = matchHandle.result();
            } else {
              // Synchronous fallback while arena/index.js createMatch is landing
              await new Promise((r) => setTimeout(r, 0));
              if (cancelled) {
                arenaProgress.textContent = "Match cancelled.";
                arenaOutput.textContent = "Match cancelled by user.";
                return;
              }
              result = await mod.playMatch(engine, entryA, entryB, { seed, ticks, maxAnts: ARENA_MAX_ANTS });
              arenaProgress.textContent = `${ticks} / ${ticks} ticks (100%)`;
            }

            ended = true;
            arenaOutput.textContent = JSON.stringify(
              result,
              (_k, v) => (typeof v === "bigint" ? `0x${v.toString(16)}` : v),
              2
            );
            if (result && result.a && result.b) {
              arenaProgress.textContent = `Done: ${result.a.name} (${result.a.score}) vs ${result.b.name} (${result.b.score}) — hash ${result.ant_hash}`;
            }
          } catch (err) {
            arenaProgress.textContent = "Match failed.";
            arenaOutput.textContent = `Match failed: ${err && err.message ? err.message : String(err)}`;
          } finally {
            counted(ended);
            activeArenaCancel = null;
            btnArenaRun.disabled = btnArenaWatch.disabled = loaded.isStandin;
            arenaRounds.wait(false);
            const onCancel = document.activeElement === btnArenaCancel;
            btnArenaCancel.classList.add("hidden");
            if (onCancel) btnArenaRun.focus();
          }
        });
        arenaSetupDone = true;
      })();
      await arenaSetupPromise;
    }
    // The stand-in does not match the engine's hashes, so its scores would mean nothing.
    // Said only when something is wrong
    arenaStatus.textContent = loaded.isStandin
      ? "Scored matches are off: the page is running its JavaScript stand-in, not the WebAssembly engine. You can still check entries below."
      : "";
    arenaStatus.classList.toggle("hidden", !loaded.isStandin);
    btnArenaRun.disabled = btnArenaWatch.disabled = loaded.isStandin;
    arenaControls.classList.remove("hidden");
  }

  // The glossary is something to look up, so leaving it puts the visitor back where they were.
  const viewGlossary = document.getElementById("view-glossary");
  renderGlossary(document.getElementById("glossary-terms"));
  let cameFrom = { mode: "living", scroll: 0, focus: null };

  function openGlossary(id) {
    if (state.activeMode !== "glossary") {
      cameFrom = { mode: state.activeMode, scroll: window.scrollY, focus: document.activeElement };
      switchMode("glossary");
    }
    const entry = id && document.getElementById(`term-${id}`);
    if (!entry) return window.scrollTo(0, 0);
    const group = entry.closest("details");
    if (group) group.open = true;
    const fold = entry.querySelector(".gloss-effects");
    if (fold) fold.open = true;
    entry.focus({ preventScroll: true });
    entry.scrollIntoView({ block: "center" });
  }

  function closeGlossary() {
    const { mode, scroll, focus } = cameFrom;
    switchMode(mode);
    window.scrollTo(0, scroll);
    // On a phone the button that opened the glossary is inside the closed menu.
    (focus?.getClientRects().length ? focus : btnMenu).focus({ preventScroll: true });
  }

  for (const link of document.querySelectorAll("[data-term]")) {
    link.addEventListener("click", () => openGlossary(link.dataset.term));
  }
  document.getElementById("btn-back-glossary").addEventListener("click", closeGlossary);

  // A watched match is drawn on the living view, but it belongs to the Arena
  function markMode() {
    const shown = state.watch && state.activeMode === "living" ? "arena" : state.activeMode;
    for (const b of modeBtns) {
      const active = b.dataset.mode === shown;
      b.classList.toggle("is-active", active);
      if (active) {
        b.setAttribute("aria-current", "page");
        document.title = `AI_ANT — ${b.dataset.title}`;
      } else b.removeAttribute("aria-current");
    }
  }

  function switchMode(mode) {
    if (mode === "arena") usage.opened("arena");
    // An Arena match keeps running behind the glossary
    if (mode !== "arena" && mode !== "glossary") {
      if (typeof activeArenaCancel === "function") activeArenaCancel();
      arenaRounds?.leave();
    }
    if (mode !== "living") endFastStart();
    state.activeMode = mode;
    markMode();
    viewLiving.classList.toggle("hidden", mode !== "living");
    viewArena.classList.toggle("hidden", mode !== "arena");
    viewGlossary.classList.toggle("hidden", mode !== "glossary");
    document.body.dataset.view = mode; // the header shows only what works here
    syncSheet();

    if (mode === "arena") {
      openArenaView();
    }
  }

  for (const b of modeBtns) {
    b.addEventListener("click", () => {
      const mode = b.dataset.mode;
      if (mode === "glossary") openGlossary();
      else if (state.activeMode === "glossary" && mode === cameFrom.mode) closeGlossary();
      else switchMode(mode);
    });
  }
  document.getElementById("btn-back-living-arena").addEventListener("click", () => {
    switchMode("living");
    canvas.focus({ preventScroll: true }); // the pressed button is hidden now
  });

  // Do NOT probe Arena on page load — only load lazily when the visitor opens Arena.

  // --- Keyboard Shortcuts ---
  window.addEventListener("keydown", (ev) => {
    const tag = ev.target && ev.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    // Space and Enter belong to the focused control, so that they press it
    if ((ev.code === "Space" || ev.key === "Enter") && (tag === "BUTTON" || tag === "SUMMARY" || tag === "A")) return;
    if (state.activeMode !== "living") return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return; // the browser's own shortcuts

    if (ev.code === "Space") {
      // Held, it moves the view; tapped, it pauses. So the pause happens on release.
      ev.preventDefault();
      if (!ev.repeat) {
        spaceHeld = true;
        spaceUsed = false;
      }
    } else if (ev.key === "1") setTool("inspect");
    else if (ev.key === "2") setTool("food");
    else if (ev.key === "3") setTool("wall");
    else if (ev.key === "4") setTool("erase");
    else if (ev.key === "5") setTool("remove-ants");
    else if (ev.key === "6") setTool("wipe-scent");
    else if (ev.key === "7") setTool("pan");
    else if (ev.key === "8") setTool("spider");
    else if (ev.key === "9") setTool("beetle");
    else if (inerted.length && ["+", "=", "-", "_", "0"].includes(ev.key)) return; // the field is behind a dialog
    else if (ev.key === "+" || ev.key === "=") zoomBy(1.5);
    else if (ev.key === "-" || ev.key === "_") zoomBy(1 / 1.5);
    else if (ev.key === "0") btnZoomReset.click();
    else if (ev.key === "r" || ev.key === "R") createFreshWorld();
    else if (ev.key === "n" || ev.key === "N") {
      if (!ev.repeat) nestView.toggle();
    }
    else if (ev.key === "[") {
      setSpeed(state.speed === 16 ? 4 : 1);
    } else if (ev.key === "]") {
      setSpeed(state.speed === 1 ? 4 : 16);
    }
  });

  window.addEventListener("keyup", (ev) => {
    if (ev.code !== "Space" || !spaceHeld) return;
    spaceHeld = false;
    if (!spaceUsed) setPaused(!state.paused);
  });
  window.addEventListener("blur", () => {
    spaceHeld = false;
  });

  // --- Touch phones: the field first, common tools under it, the rest behind a menu ---
  // styles.css uses the same query.
  const phoneScreen = window.matchMedia(
    "(pointer: coarse) and (max-width: 640px), (pointer: coarse) and (max-height: 500px)",
  );
  const topbar = document.querySelector(".topbar");
  const btnMenu = document.getElementById("btn-menu");

  function setMenu(open) {
    topbar.classList.toggle("menu-open", open);
    btnMenu.setAttribute("aria-expanded", String(open));
  }
  btnMenu.addEventListener("click", () => setMenu(!topbar.classList.contains("menu-open")));
  for (const button of modeBtns) {
    button.addEventListener("click", () => {
      setMenu(false);
      if (button.getClientRects().length) return;
      // Closing the menu hid the focused button.
      if (state.activeMode === "glossary") document.getElementById("glossary-title").focus({ preventScroll: true });
      else btnMenu.focus({ preventScroll: true });
    });
  }
  // Escape closes one thing per press, the one on top first. The nest view handles its own.
  window.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || ev.repeat || ev.defaultPrevented) return;
    const at = document.activeElement;
    // As a dialog the sheet is what Escape closes, wherever focus is
    const inSheet = !settings.hidden && (inerted.length > 0 || settings.contains(at) || at === btnSettings);
    if (topbar.classList.contains("menu-open")) {
      setMenu(false);
      if (!at?.getClientRects().length) btnMenu.focus({ preventScroll: true });
    } else if (btnKeyHelp.getAttribute("aria-expanded") === "true") setKeyHelp(false);
    else if (inSheet) setSettings(false);
    else if (openedByAnt && at === canvas) setSettings(false, { remember: false });
    else if (state.activeMode === "living" && !["INPUT", "TEXTAREA", "SELECT"].includes(at?.tagName)) {
      state.selectedAntId = -1;
      updateInspectorUI(null);
    }
  });

  function placeZoom() {
    const zoom = document.querySelector(".zoom-group");
    if (phoneScreen.matches) document.getElementById("quickbar").append(zoom);
    else document.getElementById("field-tools").append(zoom);
    btnZoomReset.textContent = phoneScreen.matches ? "Fit" : "Whole field";
    btnZoomReset.setAttribute("aria-label", "Whole field");
    if (!phoneScreen.matches) setMenu(false);
  }

  // The order in the page is the order on the screen, so that Tab follows what the eye reads.
  // Desktop: field, nest, tools, colonies. Tablet: tools before the nest. Phone: the other tools come last.
  function placeStage() {
    const [tools, nest, colonies, quickbar, matchFoot, harvestBar, frame] = ["#field-tools", "#nest-panel", "#colony-strip", "#quickbar",
      "#watch-foot", "#harvest-panel", ".stage-frame"]
      .map((q) => document.querySelector(q));
    if (phoneScreen.matches) {
      frame.after(quickbar, harvestBar, breakBar, matchFoot, firstSteps, nest, colonies, tools);
    } else if (wideScreen.matches) {
      frame.before(firstSteps);
      frame.after(nest, matchFoot, tools, harvestBar, breakBar, quickbar, colonies);
    } else {
      frame.after(matchFoot, firstSteps, tools, harvestBar, breakBar, quickbar, nest, colonies);
    }
    // On a phone the modes show under Menu, so they come after it in the page too
    const modes = document.querySelector(".mode-nav");
    if (phoneScreen.matches) btnMenu.after(modes);
    else document.querySelector(".topbar-left").append(modes);
    // Version and licence: the foot of Settings, or the menu on phones
    const about = document.getElementById("about");
    (phoneScreen.matches ? document.querySelector(".transport") : document.querySelector(".settings-foot")).append(about);
    syncSheet();
  }
  function place() {
    placeZoom();
    placeStage();
  }
  phoneScreen.addEventListener("change", place);
  wideScreen.addEventListener("change", placeStage);
  place();
  let savedSettings = null;
  try { savedSettings = window.localStorage.getItem(SETTINGS_KEY); } catch {}
  if (savedSettings === "1") setSettings(true);

  // --- Responsive Canvas Sizing ---
  function syncCanvasSize() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const dpr = Math.min(window.devicePixelRatio || 1, DRAWING_QUALITY[drawingQuality].maxDpr);
      renderer.resize(rect.width, rect.height, dpr);
    }
  }
  const resizeObserver = new ResizeObserver(() => {
    syncCanvasSize();
    updateCharts();
    nestView.invalidate();
  });
  resizeObserver.observe(canvas);
  const nestPanelEl = document.getElementById("nest-panel");
  if (nestPanelEl) resizeObserver.observe(nestPanelEl);

  // --- Main 30-ticks/s Simulation & Render Loop ---
  let lastFrameMs = performance.now();
  let accumulatorMs = 0;
  let lastUiUpdateMs = 0;

  // A fault leaves the engine's memory half changed, so nothing is read or run after one.
  let engineFault = false;
  function stopOnFault(err) {
    usage.error(err);
    engineFault = true;
    comparison.stop(); // frees the copy, if the fault left one
    engineBadge.textContent = "Engine stopped. Reload the page.";
    engineBadge.classList.add("is-standin");
    engineBadge.hidden = false;
    nestView.halt();
    console.error(err);
  }

  function tickLoop(now) {
    if (engineFault) return;
    colonyEnd.next();
    const behindGlossary = state.activeMode === "glossary";
    if ((state.activeMode !== "living" && !behindGlossary) || !state.world) {
      lastFrameMs = now;
      return;
    }

    const frameStart = performance.now();
    const rawDeltaMs = Math.max(0, now - lastFrameMs);
    // Clamp dt so background tabs don't cause giant simulation spikes
    const dtMs = Math.min(rawDeltaMs, 150);
    lastFrameMs = now;

    // Fixed 30 ticks/s simulation; drop excess ticks if machine falls behind rather than freezing
    // Reduced motion is read here: the page reads it every frame, and a change event did not reach a listener then
    if (fastSince !== null && (state.worldTick >= FAST_TICKS || performance.now() - fastSince >= FAST_MOST_MS || prefersReducedMotion?.matches)) endFastStart();
    const simStart = performance.now();
    if (!state.paused && !state.frozen && !colonyEnd.stopped) {
      const maxAccum = TICK_MS * state.speed * 2;
      accumulatorMs = Math.min(accumulatorMs + dtMs * state.speed, maxAccum);

      let ticksBudget = Math.floor(accumulatorMs / TICK_MS);
      if (fastSince !== null) ticksBudget = Math.min(ticksBudget, FAST_TICKS - state.worldTick); // not past its end
      const stepChunk = state.speed >= 16 ? 4 : 1;
      let ticksDone = 0;
      try {
        ticksDone = stepFrame(ticksBudget, {
          advance: advanceReplay,
          paused: () => state.paused,
          // Never past a whole second of the living colony, where the food is noted
          room: () => Math.min(spiders.out(state.world) || fights.out(state.world) ? 1 : stepChunk, state.watch ? Infinity : comparison.room(), state.replay ? state.replay.room(state.worldTick) : Infinity),
          step(ticks) {
            state.worldTick = state.watch ? Number(state.world.step(ticks)) : comparison.step(ticks);
            state.stale = true;
            // The creatures that an Arena world sent in, each to the module that draws it
            const drawn = { spider: spiders, beetle: fights, caterpillar: caterpillars };
            for (const kind of state.world.arrivals?.() ?? []) drawn[kind]?.released(state.world, state.worldTick);
            spiders.tick(state.world, state.worldTick);
            fights.tick(state.world);
            caterpillars.tick(state.world, state.worldTick);
            // Nothing runs after the end of the last colony
            if (colonyEnd.check(state.world, state.colonies, !state.watch && !state.replay, state.worldTick)) {
              return false;
            }
            if (performance.now() - simStart < MAX_FRAME_SIM_MS) return true;
            // Machine is behind: drop remaining accumulated ticks rather than freezing
            accumulatorMs = 0;
            return false;
          },
        });
      } catch (err) {
        return stopOnFault(err);
      }
      if (accumulatorMs > 0) {
        accumulatorMs -= ticksDone * TICK_MS;
      }
    }
    const simElapsed = performance.now() - simStart;

    // Copy the world out only when it changed, then draw
    if (state.stale) readAllBuffers();
    // Nothing to draw behind the glossary, but history and the strategist go on
    if (behindGlossary) {
      sampleHistoryIfNeeded(false);
      if (!colonyEnd.stopped) maybePollStrategist(now);
      return;
    }
    const selectedRec = findSelectedAntRecord();
    if (!selectedRec && state.selectedAntId > 0 && !state.world.readGenes(state.selectedAntId, inspectorGenes)) {
      antDied(state.selectedAntId);
    }
    updateFollow(selectedRec); // before drawing, so that this frame already holds the ant

    if (drawingResizeDue) {
      drawingResizeDue = false;
      syncCanvasSize();
    }
    const reducedMotion = Boolean(prefersReducedMotion && prefersReducedMotion.matches);
    stepNestReaches(drawnReaches, targetReaches, rawDeltaMs, reducedMotion, state.frozen);
    const renderStart = performance.now();
    renderer.render({
      version: state.version,
      theme,
      scentMode: state.scentMode,
      field0Food,
      field0Home,
      field1Food,
      field1Home,
      hasColony1: state.secondScent,
      nestScent: state.nestScent,
      nestReaches: drawnReaches,
      colonies: state.colonyRows,
      things: thingsBuf,
      thingCount: state.lastThingCount,
      ants: antsBuf,
      antCount: state.lastAntCount,
      inside: insideFlags,
      selectedAnt: selectedRec,
      brush: state.brush,
      view: camera.view,
      tick: state.worldTick,
      epoch: state.worldEpoch,
      // At 1x the drawing runs one tick behind and glides between the last two
      blend: state.speed === 1 && !state.paused && !state.frozen && !colonyEnd.stopped ? accumulatorMs / TICK_MS : 1,
      reducedMotion,
      timeSec: state.frozen ? state.worldTick / 30 : now * 0.001,
      quality: DRAWING_QUALITY[drawingQuality],
      spiders: spiders.view(state.world),
      caterpillars: caterpillars.view(state.world),
      thingKinds: state.kinds?.things,
      antKinds: state.kinds?.ants,
      fights: fights.view(state.world),
    });
    rainLayer.update(renderer.canvas, rain.view(state.world), {
      view: camera.view, theme, paused: state.paused || state.frozen || colonyEnd.stopped, timeSec: now * 0.001,
      reducedMotion: Boolean(prefersReducedMotion && prefersReducedMotion.matches),
    });
    const renderElapsed = performance.now() - renderStart;
    updateNest(colonyEnd.stopped, now);
    usage.frame(now, !state.paused && !state.frozen && !colonyEnd.stopped, drawingQuality, nestView.is3d());
    const totalElapsed = performance.now() - frameStart;

    perf.frameTimes.push(totalElapsed);
    if (rawDeltaMs > 0 && rawDeltaMs < 2000) perf.rafDeltas.push(rawDeltaMs);
    perf.simTimes.push(simElapsed);
    perf.renderTimes.push(renderElapsed);
    if (perf.frameTimes.length > 180) {
      perf.frameTimes.shift();
      perf.simTimes.shift();
      perf.renderTimes.shift();
    }
    if (perf.rafDeltas.length > 180) perf.rafDeltas.shift();

    perf.framesSinceUpdate++;
    if (!colonyEnd.stopped && now - perf.lastFpsUpdate >= 500) {
      perf.fps = Math.round((perf.framesSinceUpdate * 1000) / (now - perf.lastFpsUpdate));
      perf.framesSinceUpdate = 0;
      perf.lastFpsUpdate = now;
      metricFps.textContent = `${perf.fps} fps`;
    }

    // Throttle DOM text & chart updates to ~6 Hz so rendering stays silky smooth
    if (colonyEnd.stopped || now - lastUiUpdateMs >= 160) {
      lastUiUpdateMs = now;
      // After the end, the chart takes the last point once.
      sampleHistoryIfNeeded(colonyEnd.stopped && state.history.at(-1)?.tick !== Math.round(stats0[0]));
      updateStatsUI();
      updateCharts();
      updateKinds();
      drawOverview();
      if (selectedRec || state.selectedAntId > 0) {
        updateInspectorUI(selectedRec);
      }
    }

    if (!colonyEnd.stopped) maybePollStrategist(now);
  }

  // Expose lightweight diagnostic hook for headless browser verification & benchmarking
  window.__AI_ANT__ = {
    getView() {
      return { zoom: camera.zoom, ...camera.view };
    },
    // For bench/capture.mjs: stop the clock, then run a fresh world with this seed to this tick
    freezeAt(seed, ticks) {
      state.frozen = true;
      state.seed = seed >>> 0;
      document.getElementById("input-seed").value = String(state.seed);
      createFreshWorld();
      while (state.worldTick < ticks) {
        state.worldTick = comparison.step(Math.min(comparison.room(), ticks - state.worldTick));
        readAllBuffers();
        sampleHistoryIfNeeded(false);
      }
      showRecovery();
      updateStatsUI();
      updateCharts();
      updateKinds(true);
      updateNest(true);
      return state.worldTick;
    },
    snapshot() {
      return {
        ants: Array.from(antsBuf.subarray(0, state.lastAntCount * ANT_STRIDE)),
        things: Array.from(thingsBuf.subarray(0, state.lastThingCount * THING_STRIDE)),
      };
    },
    // Centre the view on a point of the world, as far as the edges allow
    look(x, y, zoom) {
      camera.reset();
      camera.zoomAt(0.5, 0.5, zoom);
      const { view } = camera;
      camera.pan((view.x + view.w / 2 - x) / view.w, (view.y + view.h / 2 - y) / view.h);
      viewChanged();
    },
    ready() {
      return Promise.resolve(renderer.ready);
    },
    // For checks: stop the clock at exactly this tick and name the world's state
    hashAt(tick) {
      endFastStart();
      state.frozen = true;
      while (state.worldTick < tick) {
        const steps = spiders.out(state.world) || fights.out(state.world) ? 1 : Math.min(30, tick - state.worldTick);
        state.worldTick = Number(state.world.step(steps));
        spiders.tick(state.world, state.worldTick);
        fights.tick(state.world);
        caterpillars.tick(state.world, state.worldTick);
      }
      readAllBuffers();
      return { tick: state.worldTick, hash: String(state.world.hash()) };
    },
    getInfo() {
      const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
      const p95 = (arr) => {
        if (!arr.length) return 0;
        const s = [...arr].sort((a, b) => a - b);
        return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
      };
      return {
        isStandin: loaded.isStandin,
        engineSource: loaded.source,
        wasmBytes: loaded.wasmBytes,
        backend: renderer.backend,
        rendererInfo: renderer.rendererInfo,
        isSoftware: renderer.isSoftware,
        drawingQuality,
        antCount: state.lastAntCount,
        thingCount: state.lastThingCount,
        tick: Math.round(stats0[0]),
        fps: perf.fps,
        avgFrameMs: Number(avg(perf.frameTimes).toFixed(2)),
        p95FrameMs: Number(p95(perf.frameTimes).toFixed(2)),
        avgRafDeltaMs: Number(avg(perf.rafDeltas).toFixed(2)),
        p95RafDeltaMs: Number(p95(perf.rafDeltas).toFixed(2)),
        avgSimMs: Number(avg(perf.simTimes).toFixed(2)),
        avgRenderMs: Number(avg(perf.renderTimes).toFixed(2)),
        samples: perf.frameTimes.length,
        nestOpen: nestView.isOpen(),
        theme,
      };
    },
    setPopulation(perColony) {
      state.startAdults = perColony;
      createFreshWorld(perColony);
      perf.frameTimes.length = 0;
      perf.rafDeltas.length = 0;
      perf.simTimes.length = 0;
      perf.renderTimes.length = 0;
    },
    setTheme(t) {
      applyTheme(t);
    },
    selectFirstAnt() {
      if (state.lastAntCount > 0) {
        state.selectedAntId = Math.round(antsBuf[7]);
        updateInspectorUI(findSelectedAntRecord());
        return state.selectedAntId;
      }
      return -1;
    },
    switchMode,
    getStrategistRecording(colIdx = 0) {
      const slot = stratSlots[colIdx | 0];
      if (!slot) return null;
      return {
        mode: slot.mode,
        log: slot.recorder && typeof slot.recorder.exportLog === "function" ? slot.recorder.exportLog() : null,
        applied: slot.appliedLog.map((e) => ({ ...e })),
      };
    },
  };

  // --- Watching an Arena match on the field (arena-view.js) ---
  function redrawAll() {
    state.worldEpoch++;
    pending.cancel();
    linkStatus.textContent = ""; // an old answer does not follow
    camera.reset();
    viewChanged();
    inspEmpty.textContent = INSPECT_HINT;
    updateInspectorUI(null);
    followNote.textContent = "";
    readAllBuffers();
    updateStatsUI();
    updateCharts();
    updateKinds(true);
  }

  // `size` is given for a world smaller than the field: the view and the cursor then stay inside it. Its `war` says
  // whether the two colonies fight.
  function showMatch(world, [brain0, brain1], restart, size) {
    pending.cancel();
    comparison.stop(MATCH);
    const { world: living, worldTick, run, replay, history, stratHistory, lastSampleTick, colonies, paused, speed, tool } = state;
    parked ??= { world: living, worldTick, run, replay, history, stratHistory, lastSampleTick, colonies, paused, speed, tool, brain0: state.brain0, brain1: state.brain1 };
    switchMode("living");
    setTool("inspect");
    Object.assign(state, { watch: { restart }, world, worldTick: 0, run: createRunLog({ keys: {} }), replay: null, history: [], stratHistory: [], brain0, brain1, selectedAntId: -1 });
    document.body.classList.add("is-watching");
    markMode();
    showColonyCount(2);
    fights.expect(world, { war: Boolean(size?.war) });
    camera.resize(size?.width, size?.height);
    Object.assign(cursor, { x: camera.world.w / 2, y: camera.world.h / 2 });
    redrawAll();
    sampleHistoryIfNeeded(true);
    setPaused(false);
  }

  function hideMatch() {
    const { paused, speed, tool, ...living } = parked;
    parked = null;
    Object.assign(state, living, { watch: null, selectedAntId: -1 });
    document.body.classList.remove("is-watching");
    markMode();
    showColonyCount(state.colonies);
    camera.resize();
    redrawAll();
    setSpeed(speed);
    setTool(tool);
    setPaused(paused);
  }

  function finishMatch() {
    state.watch.over = true;
    const hadFocus = document.activeElement === btnPause;
    setPaused(true);
    if (hadFocus) document.getElementById("btn-watch-restart").focus({ preventScroll: true });
  }

  colonyEnd = createColonyEnd({
    box: document.getElementById("colony-end"),
    text: document.getElementById("colony-end-text"),
    button: document.getElementById("btn-colony-end"),
    status: document.getElementById("colony-end-status"),
    field: canvas,
    events: window,
    loop: tickLoop,
    formatTime: clockTime,
    statsLength: STATS_LEN,
    onStop: () => {
      // Nothing steps from here, so a comparison would wait for ever
      comparison.died();
      endFastStart();
      metricFps.textContent = "stopped";
      showTips();
      const hadFocus = document.activeElement === btnPause;
      setPaused(state.paused); // switches Pause off, which would drop the focus
      if (hadFocus) document.getElementById("btn-colony-end").focus({ preventScroll: true });
    },
    onResume: () => {
      lastFrameMs = performance.now();
      accumulatorMs = 0;
      showTips();
      setPaused(state.paused);
    },
    // A new seed: the same one would die the same way.
    onRestart: () => {
      document.getElementById("btn-random-seed").click();
      setPaused(false);
      canvas.focus({ preventScroll: true }); // the pressed button is hidden now
    },
  });
  const resized = new ResizeObserver(() => colonyEnd.redraw()); // a new size clears the drawing
  resized.observe(canvas);
  renderer.ready?.then(() => colonyEnd.redraw());

  // Start immediately — no start screen!
  applyTheme(theme);
  viewChanged();
  syncCanvasSize();
  createFreshWorld();
  openCharts();
  showTips();
  startFastStart();
  arenaViewer = mountArenaViewer({
    engine,
    moduleBytes: loaded.moduleBytes,
    isStandin: loaded.isStandin,
    loadArena: tryLoadArenaModule,
    readSetup: readArenaSetup,
    showMatch,
    hideMatch,
    openArena: () => switchMode("arena"),
    finish: finishMatch,
    turn: () => turn,
  });
  followColonyLinks();
  // Optional tools for an AI agent (docs/webmcp.md), loaded after the first picture. A renamed interface changes here.
  const modelContext = document.modelContext;
  if (modelContext && location.protocol !== "file:") {
    const url = "./agent-tools.js";
    const page = { state, command, setPaused, setSpeed, endFastStart, ended: () => colonyEnd.stopped };
    requestAnimationFrame(() => setTimeout(() => import(url).then((m) => m.mountAgentTools(modelContext, page))));
  }
  // Opened for this one action: its button is the only filled one, and the tips stay away
  btnBreak.classList.toggle("primary-btn", breakMode);
  if (breakMode) {
    requestAnimationFrame(() => {
      btnBreak.scrollIntoView({ block: "center" });
      btnBreak.focus({ preventScroll: true });
    });
  }
  colonyEnd.start();
}

usage.opened("simulation");
boot().catch((err) => {
  usage.error(err);
  const badge = document.getElementById("engine-badge");
  if (badge) badge.textContent = `Init error: ${err.message}`;
  console.error(err);
});
