import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_MARKS,
  REDRAW_INTERVAL_MS,
  STORAGE_KEY,
  SLOTS,
  readSavedOpen,
  writeSavedOpen,
  countAntsAtHome,
  readColonyNest,
  planChamberMarks,
  formatNestSummary,
  drawNestCrossSection,
  createNestView,
} from "./nest.js";

function makeMockCtx() {
  const calls = [];
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    save() { calls.push(["save"]); },
    restore() { calls.push(["restore"]); },
    translate(x, y) { calls.push(["translate", x, y]); },
    scale(x, y) { calls.push(["scale", x, y]); },
    setTransform() {},
    setLineDash(d) { calls.push(["setLineDash", d.slice()]); },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    roundRect(x, y, w, h, r) { calls.push(["roundRect", x, y, w, h, r]); },
    fillRect(x, y, w, h) { calls.push(["fillRect", x, y, w, h]); },
    drawImage() { calls.push(["drawImage"]); },
    ellipse(x, y, rx, ry) { calls.push(["ellipse", x, y, rx, ry]); },
    arc(x, y, r) { calls.push(["arc", x, y, r]); },
    fill() { calls.push(["fill"]); },
    stroke() { calls.push(["stroke"]); },
    fillText(text, x, y) { calls.push(["fillText", String(text), x, y]); },
    measureText(text) { return { width: String(text).length * 6 }; },
  };
  return { ctx, calls };
}

test("mark plan matches counts 1-to-1 up to 40, then caps at 40 with overflow", () => {
  for (let n = 0; n <= MAX_MARKS; n++) {
    assert.deepEqual(planChamberMarks(n), { total: n, shown: n, overflow: false }, `count ${n}`);
  }
  for (const n of [41, 60, 200, 5000]) {
    assert.deepEqual(planChamberMarks(n), { total: n, shown: MAX_MARKS, overflow: true }, `count ${n}`);
  }
  assert.deepEqual(planChamberMarks(-5), { total: 0, shown: 0, overflow: false });
});

test("SLOTS are deterministic, distinct, within chamber bounds, and larvae carry no unused rotation", () => {
  for (const [name, list] of Object.entries(SLOTS)) {
    assert.equal(list.length, MAX_MARKS, name);
    const seen = new Set();
    for (const s of list) {
      assert.ok(s.x >= 0 && s.x <= 1, `${name} x=${s.x}`);
      assert.ok(s.y >= 0 && s.y <= 1, `${name} y=${s.y}`);
      seen.add(`${s.x.toFixed(4)},${s.y.toFixed(4)}`);
    }
    assert.equal(seen.size, MAX_MARKS, `${name} has distinct slots`);
  }
  assert.ok(SLOTS.larvae.every((s) => s.angle === 0), "larvae slots have no unused rotation");
});

test("countAntsAtHome counts only state 2 per colony", () => {
  // stride 8: x, y, heading, state, colony, age, energy, id
  const buf = new Float32Array([
    10, 10, 0, 0, 0, 0, 1, 1, // col 0 searching
    10, 10, 0, 1, 0, 0, 1, 2, // col 0 carrying
    10, 10, 0, 2, 0, 0, 1, 3, // col 0 at home
    10, 10, 0, 2, 0, 0, 1, 4, // col 0 at home
    10, 10, 0, 2, 1, 0, 1, 5, // col 1 at home
    10, 10, 0, 0, 1, 0, 1, 6, // col 1 searching
  ]);
  assert.deepEqual(countAntsAtHome(buf, 6), [2, 1]);
  assert.deepEqual(countAntsAtHome(buf, 0), [0, 0]);
});

test("readColonyNest and formatNestSummary match colony card rounding, omit queen state, and omit guessed laying status", () => {
  // Full colony (e.g. 2 adults, 347 stored food, 0 eggs) must NOT claim "queen laying" or carry queen state
  const fullStats = new Float32Array(20);
  fullStats[1] = 2;
  fullStats[5] = 347;
  const full = readColonyNest(fullStats, 2);
  assert.deepEqual(full, { alive: 2, eggs: 0, larvae: 0, pupae: 0, stored: 347, atHome: 2 });
  assert.equal("queen" in full, false, "readColonyNest carries no queen condition or state");
  const fullSummary = formatNestSummary("Colony A", full);
  assert.doesNotMatch(fullSummary, /laying|resting/i);
  assert.equal(fullSummary, "Colony A nest: 347 stored food, 0 eggs, 0 larvae, 0 pupae, 2 ants in the nest.");

  // Low food with living adults: no "resting" or "low food" guess, and stored food rounds like Math.round(stats[5])
  const lowStats = new Float32Array(20);
  lowStats[1] = 85;
  lowStats[2] = 1;
  lowStats[3] = 12;
  lowStats[4] = 4;
  lowStats[5] = 9.6;
  const low = readColonyNest(lowStats, 1);
  assert.equal(low.stored, Math.round(lowStats[5]));
  assert.equal(
    formatNestSummary("Colony B", low),
    "Colony B nest: 10 stored food, 1 egg, 12 larvae, 4 pupae, 1 ant in the nest.",
  );

  // Fractional stored food uses the same Math.round rounding as the colony card
  for (const raw of [0, 0.4, 0.5, 12.4, 12.6, 347.2]) {
    const s = new Float32Array(20);
    s[1] = 1;
    s[5] = raw;
    assert.equal(readColonyNest(s, 0).stored, Math.round(s[5]), `stored rounding for ${raw}`);
  }

  // Zero adults with remaining brood
  const broodOnly = new Float32Array(20);
  broodOnly[2] = 3;
  broodOnly[5] = 15;
  const noAdults = readColonyNest(broodOnly, 0);
  assert.equal("queen" in noAdults, false);
  assert.equal(
    formatNestSummary("Colony A", noAdults),
    "Colony A nest: no living adults; 15 stored food, 3 eggs, 0 larvae, 0 pupae, 0 ants in the nest.",
  );

  // Dead colony: no adults and no brood
  const emptyStats = new Float32Array(20);
  const dead = readColonyNest(emptyStats, 0);
  assert.equal("queen" in dead, false);
  assert.equal(
    formatNestSummary("Colony A", dead),
    "Colony A nest: empty (no adults or brood); 0 stored food, 0 eggs, 0 larvae, 0 pupae, 0 ants in the nest.",
  );
});

test("readSavedOpen and writeSavedOpen guard read and write of only the two saved values", () => {
  const map = new Map();
  const okStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
  assert.equal(readSavedOpen(okStorage), true);
  writeSavedOpen(okStorage, false);
  assert.equal(map.get(STORAGE_KEY), "0");
  assert.equal(readSavedOpen(okStorage), false);
  writeSavedOpen(okStorage, true);
  assert.equal(map.get(STORAGE_KEY), "1");
  assert.equal(readSavedOpen(okStorage), true);

  // Unrecognized values fall back to open
  map.set(STORAGE_KEY, "false");
  assert.equal(readSavedOpen(okStorage), true);

  // Blocked storage never throws on read or write
  const blocked = {
    getItem() { throw new Error("SecurityError: storage disabled"); },
    setItem() { throw new Error("QuotaExceededError: storage disabled"); },
  };
  assert.equal(readSavedOpen(blocked), true);
  assert.doesNotThrow(() => writeSavedOpen(blocked, false));
  assert.equal(readSavedOpen(null), true);
  assert.doesNotThrow(() => writeSavedOpen(null, false));
});

test("drawNestCrossSection draws 1-to-1 marks up to 40, caps at 40 with plain count text, uses roundRect for chambers, distinguishes colonies, and always draws a fixed queen", () => {
  const makeColony = (n, alive = 100) => ({
    alive,
    stored: n,
    eggs: n,
    larvae: n,
    pupae: n,
    atHome: n,
  });

  const drawCallsFor = (colony, colonyIndex = 0, isDark = false) => {
    const { ctx, calls } = makeMockCtx();
    const plan = drawNestCrossSection(ctx, 280, 184, colonyIndex, colony, isDark);
    return { plan, calls };
  };

  const r0 = drawCallsFor(makeColony(0));
  const r17 = drawCallsFor(makeColony(17));
  const r40 = drawCallsFor(makeColony(40));
  const r120 = drawCallsFor(makeColony(120));

  assert.equal("queen" in r0.plan, false, "plan carries no queen condition or state");
  assert.equal(r17.plan.food.shown, 17);
  assert.equal(r40.plan.food.shown, 40);
  assert.equal(r120.plan.food.shown, 40);
  assert.equal(r120.plan.food.overflow, true);

  // Uses Canvas roundRect for the 6 chambers and plain text (no badge rect) for overflow counts
  assert.equal(r0.calls.filter((c) => c[0] === "roundRect").length, 6, "6 chambers use roundRect");
  assert.equal(r120.calls.filter((c) => c[0] === "roundRect").length, 6, "overflow uses plain count text, no badge roundRect");

  // Shape draw count grows strictly from 0 -> 17 -> 40, then stays identical from 40 -> 120
  const ellipses = (res) => res.calls.filter((c) => c[0] === "ellipse").length;
  assert.ok(ellipses(r17) > ellipses(r0));
  assert.ok(ellipses(r40) > ellipses(r17));
  assert.equal(ellipses(r120), ellipses(r40), "no marks drawn past 40");

  // Overflow number "120" is written for all 5 capped chambers
  const texts120 = r120.calls.filter((c) => c[0] === "fillText").map((c) => c[1]);
  assert.equal(texts120.filter((t) => t === "120").length, 5, "all 5 overflow chambers print 120");

  // Colony B uses dashed mound line and extra oval on queen/ants
  const colA = drawCallsFor(makeColony(5), 0, false);
  const colB = drawCallsFor(makeColony(5), 1, true);
  assert.equal(colA.calls.some((c) => c[0] === "setLineDash"), false);
  assert.equal(colB.calls.some((c) => c[0] === "setLineDash"), true);
  assert.ok(ellipses(colB) > ellipses(colA), "Colony B draws oval marks on queen and ants");

  // Queen is drawn statically as a fixed part of the picture, regardless of food or adult count
  const lowFood = drawCallsFor(makeColony(3, 2), 0, false);
  const lowTexts = lowFood.calls.filter((c) => c[0] === "fillText").map((c) => c[1]);
  assert.equal(lowTexts.includes("low food"), false, "no guessed low-food label");
  const repeatDraw = drawCallsFor(makeColony(3, 2), 0, false);
  assert.deepEqual(lowFood.calls, repeatDraw.calls, "queen and marks draw statically with no pulse");

  // Zero adults still draws the fixed queen identically and never writes "no adults" on canvas
  const dead = drawCallsFor(makeColony(0, 0), 0, false);
  assert.deepEqual(dead.calls, r0.calls, "queen is always drawn as a fixed part of the picture");
  assert.equal(dead.calls.some((c) => c[0] === "fillText" && c[1] === "no adults"), false);
});

// Every element under `node` that has this class, wherever the panel puts it.
function byClass(node, name) {
  const own = String(node.className ?? "").split(" ").includes(name) ? [node] : [];
  return own.concat((node.children ?? []).flatMap((child) => byClass(child, name)));
}

test("createNestView manages open/close, keyboard Escape consumption, focus restoration, repeat guard, blocked storage, 1 vs 2 colonies, and throttling", () => {
  let rectReads = 0;
  let ctxReads = 0;

  const makeEl = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const el = {
      tagName: tag.toUpperCase(),
      className: "",
      textContent: "",
      hidden: false,
      children: [],
      width: 0,
      height: 0,
      ownerDocument: null,
      classList: {
        toggle(c, force) {
          if (force === undefined) {
            if (classes.has(c)) classes.delete(c);
            else classes.add(c);
          } else if (force) classes.add(c);
          else classes.delete(c);
        },
        contains: (c) => classes.has(c),
      },
      append(...nodes) {
        for (const n of nodes) this.children.push(n);
      },
      contains(target) {
        if (!target) return false;
        if (target === this) return true;
        return this.children.some((c) => typeof c.contains === "function" && c.contains(target));
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, ev = {}) {
        const event = {
          prevented: false,
          stopped: false,
          preventDefault() { this.prevented = true; },
          stopPropagation() { this.stopped = true; },
          ...ev,
        };
        for (const fn of listeners.get(type) || []) fn(event);
        return event;
      },
      focus() {
        if (this.ownerDocument) this.ownerDocument.activeElement = this;
      },
      getBoundingClientRect() {
        rectReads++;
        return { width: 264, height: 172 };
      },
      getContext() {
        ctxReads++;
        return makeMockCtx().ctx;
      },
    };
    return el;
  };

  const doc = {
    activeElement: null,
    createElement(tag) {
      const el = makeEl(tag);
      el.ownerDocument = doc;
      return el;
    },
    createTextNode(t) {
      return { textContent: t };
    },
  };

  const panel = doc.createElement("section");
  const toggleBtn = doc.createElement("button");
  const stageCol = doc.createElement("section");
  const outsideEl = doc.createElement("canvas");
  const blockedStorage = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
  };

  const view = createNestView({ panel, toggleBtn, stageCol, storage: blockedStorage });
  assert.equal("setOpen" in view, false, "no public setOpen entry");
  assert.equal("getPerf" in view, false, "no rolling timing diagnostics");
  assert.equal(view.isOpen(), true);
  assert.equal(panel.hidden, false);
  assert.equal(stageCol.classList.contains("has-nest"), true);
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "true");

  // The panel states plainly that the picture is drawn from numbers and that no ant digs it
  const notes = byClass(panel, "nest-note").map((n) => n.textContent).join(" ");
  assert.match(notes, /drawn from the live (numbers|counts)/i);
  assert.match(notes, /no tunnels or rooms|do not dig/i);
  assert.doesNotMatch(notes, /engine|one point/i, "plain words for a first-time visitor");

  const stats0 = new Float32Array(20);
  stats0[1] = 40;
  stats0[2] = 3;
  stats0[3] = 5;
  stats0[4] = 2;
  stats0[5] = 150;
  const stats1 = new Float32Array(20);
  stats1[1] = 25;
  stats1[5] = 80;
  const ants = new Float32Array([0, 0, 0, 2, 0, 0, 1, 1, 0, 0, 0, 2, 1, 0, 1, 2]);

  // First update draws; second within REDRAW_INTERVAL_MS is skipped; unchanged counts after interval also skip; changed counts draw
  assert.equal(view.update({ now: 1000, stats0, stats1, antsBuf: ants, antCount: 2, hasColony1: true, isDark: false }), true);
  assert.equal(view.update({ now: 1000 + REDRAW_INTERVAL_MS - 50, stats0, stats1, antsBuf: ants, antCount: 2, hasColony1: true, isDark: false }), false);
  assert.equal(view.update({ now: 1000 + REDRAW_INTERVAL_MS + 10, stats0, stats1, antsBuf: ants, antCount: 2, hasColony1: true, isDark: false }), false);
  stats0[2] = 4;
  assert.equal(view.update({ now: 1000 + REDRAW_INTERVAL_MS * 2 + 20, stats0, stats1, antsBuf: ants, antCount: 2, hasColony1: true, isDark: false }), true);

  // With 1 colony, nothing of Colony B is offered: its card, or the button that picks it
  const [cardB] = byClass(panel, "col-b");
  assert.equal(cardB.hidden, false);
  view.update({ now: 2000, stats0, stats1, antsBuf: ants, antCount: 2, hasColony1: false, isDark: false, force: true });
  assert.equal(cardB.hidden, true);
  for (const grid of byClass(panel, "nest-grid")) assert.equal(grid.classList.contains("is-single"), true);

  // Repeated Escape inside panel is consumed without closing
  const [closeBtn] = byClass(panel, "nest-close");
  closeBtn.focus();
  const repeatEsc = panel.dispatch("keydown", { key: "Escape", repeat: true });
  assert.equal(repeatEsc.prevented, true);
  assert.equal(repeatEsc.stopped, true);
  assert.equal(view.isOpen(), true);

  // Escape inside panel consumes the event (does not bubble to clear ant selection), closes, and restores focus
  const esc = panel.dispatch("keydown", { key: "Escape" });
  assert.equal(esc.prevented, true);
  assert.equal(esc.stopped, true);
  assert.equal(view.isOpen(), false);
  assert.equal(panel.hidden, true);
  assert.equal(doc.activeElement, toggleBtn);
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "false");

  // Closed view returns immediately without touching layout or canvas
  const rectsBefore = rectReads;
  const ctxBefore = ctxReads;
  assert.equal(view.update({ now: 3000, stats0, stats1, antsBuf: ants, antCount: 2, hasColony1: true, isDark: false, force: true }), false);
  assert.equal(rectReads, rectsBefore);
  assert.equal(ctxReads, ctxBefore);

  // Toggle button re-opens; closing with toggle() (e.g. N key) while focus is inside restores focus to toggleBtn
  toggleBtn.dispatch("click");
  assert.equal(view.isOpen(), true);
  closeBtn.focus();
  view.toggle();
  assert.equal(view.isOpen(), false);
  assert.equal(doc.activeElement, toggleBtn, "closing via toggle() while focus is inside returns focus to toggleBtn");

  // Re-open; closing with toggle() while focus is outside leaves focus alone
  view.toggle();
  assert.equal(view.isOpen(), true);
  outsideEl.focus();
  view.toggle();
  assert.equal(view.isOpen(), false);
  assert.equal(doc.activeElement, outsideEl, "closing via toggle() while focus is outside does not steal focus");
});

test("createNestView defers building cards and canvases until first opening when saved closed", () => {
  const createdTags = [];
  const makeEl = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    return {
      tagName: tag.toUpperCase(),
      className: "",
      textContent: "",
      hidden: false,
      children: [],
      width: 0,
      height: 0,
      ownerDocument: null,
      classList: {
        toggle(c, force) {
          if (force === undefined) {
            if (classes.has(c)) classes.delete(c);
            else classes.add(c);
          } else if (force) classes.add(c);
          else classes.delete(c);
        },
        contains: (c) => classes.has(c),
      },
      append(...nodes) {
        for (const n of nodes) this.children.push(n);
      },
      contains(target) {
        if (!target) return false;
        if (target === this) return true;
        return this.children.some((c) => typeof c.contains === "function" && c.contains(target));
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, ev = {}) {
        const event = { preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of listeners.get(type) || []) fn(event);
        return event;
      },
      focus() {},
      getBoundingClientRect() { return { width: 264, height: 172 }; },
      getContext() { return makeMockCtx().ctx; },
    };
  };

  const doc = {
    activeElement: null,
    createElement(tag) {
      createdTags.push(tag.toLowerCase());
      const el = makeEl(tag);
      el.ownerDocument = doc;
      return el;
    },
    createTextNode(t) { return { textContent: t }; },
  };

  const panel = makeEl("section");
  panel.ownerDocument = doc;
  const toggleBtn = makeEl("button");
  toggleBtn.ownerDocument = doc;
  const stageCol = makeEl("section");
  stageCol.ownerDocument = doc;
  const savedClosed = new Map([[STORAGE_KEY, "0"]]);
  const storage = {
    getItem: (k) => (savedClosed.has(k) ? savedClosed.get(k) : null),
    setItem: (k, v) => savedClosed.set(k, String(v)),
  };

  const view = createNestView({ panel, toggleBtn, stageCol, storage });
  assert.equal(view.isOpen(), false);
  assert.equal(panel.hidden, true);
  assert.equal(panel.children.length, 0, "panel stays empty while closed");
  assert.equal(createdTags.filter((t) => t === "canvas").length, 0, "no canvases created before first opening");

  const stats0 = new Float32Array(20);
  const stats1 = new Float32Array(20);
  const ants = new Float32Array(0);
  assert.equal(view.update({ now: 1000, stats0, stats1, antsBuf: ants, antCount: 0, hasColony1: true, isDark: false, force: true }), false);
  assert.equal(createdTags.filter((t) => t === "canvas").length, 0, "update while closed creates no canvases");

  // First opening builds both cards and canvases once
  toggleBtn.dispatch("click");
  assert.equal(view.isOpen(), true);
  assert.equal(panel.hidden, false);
  const built = createdTags.filter((t) => t === "canvas").length;
  assert.ok(built === 1 || built === 2, "first opening creates the canvas of each card shown");
  assert.equal(view.update({ now: 2000, stats0, stats1, antsBuf: ants, antCount: 0, hasColony1: true, isDark: false, force: true }), true);

  // Closing and reopening reuses the built canvases
  toggleBtn.dispatch("click");
  toggleBtn.dispatch("click");
  assert.equal(createdTags.filter((t) => t === "canvas").length, built, "subsequent openings reuse canvases");
});

test("drawNestCrossSection draws square rooms where the canvas has no roundRect", () => {
  const { ctx, calls } = makeMockCtx();
  delete ctx.roundRect;
  ctx.rect = (x, y, w, h) => { calls.push(["rect", x, y, w, h]); };
  const colony = { alive: 5, stored: 5, eggs: 5, larvae: 5, pupae: 5, atHome: 5 };
  assert.doesNotThrow(() => drawNestCrossSection(ctx, 280, 184, 0, colony, false));
  assert.equal(calls.filter((c) => c[0] === "rect").length, 6);
});

test("a page without the panel gets a nest view that does nothing", () => {
  const view = createNestView({ panel: null, toggleBtn: null, stageCol: null, storage: null });
  view.toggle();
  view.invalidate();
  assert.equal(view.isOpen(), false);
  assert.equal(view.update({ now: 0 }), false);
});

test("a drawing fault is reported once and turns only the panel off, without changing the saved choice", (t) => {
  const makeEl = () => {
    const attrs = new Map();
    const el = {
      hidden: false,
      classList: { toggle() {} },
      append() {},
      contains: () => false,
      setAttribute: (k, v) => attrs.set(k, v),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (type, fn) => { if (type === "click") el.click = fn; },
      getBoundingClientRect: () => ({ width: 264, height: 172 }),
      getContext: () => { throw new Error("no canvas today"); },
    };
    return el;
  };
  const doc = { createElement: makeEl, createTextNode: (textContent) => ({ textContent }) };
  const panel = makeEl();
  panel.ownerDocument = doc;
  const toggleBtn = makeEl();
  const saved = new Map([[STORAGE_KEY, "1"]]);
  const storage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
  const logged = t.mock.method(console, "error", () => {});
  const toggles = [];
  const view = createNestView({ panel, toggleBtn, storage, onToggle: (open) => toggles.push(open) });
  const frame = { now: 0, stats0: null, stats1: null, antsBuf: null, antCount: 0, hasColony1: false, isDark: false };

  assert.equal(view.update(frame), false);
  assert.equal(view.update({ ...frame, now: 1000, force: true }), false);
  assert.equal(logged.mock.callCount(), 1, "one report, not one per frame");
  assert.equal(panel.hidden, true);
  assert.equal(toggleBtn.disabled, true);
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "false");
  assert.deepEqual(toggles, [false], "the page lays itself out again once");
  toggleBtn.click();
  view.toggle();
  assert.equal(view.isOpen(), false, "it stays off until the page is loaded again");
  assert.equal(saved.get(STORAGE_KEY), "1");
});
