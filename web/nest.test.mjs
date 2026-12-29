import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_MARKS,
  REDRAW_INTERVAL_MS,
  STORAGE_KEY,
  ILLUSTRATION_NOTE,
  SLOTS,
  readSavedOpen,
  writeSavedOpen,
  countAntsAtHome,
  readColonyNest,
  planChamberMarks,
  planNest,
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
    rotate(a) { calls.push(["rotate", a]); },
    scale(x, y) { calls.push(["scale", x, y]); },
    setTransform() {},
    setLineDash(d) { calls.push(["setLineDash", d.slice()]); },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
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

test("SLOTS are deterministic, distinct, and within normalized chamber bounds", () => {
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

test("readColonyNest and formatNestSummary reflect engine stats and queen states", () => {
  const layingStats = new Float32Array(20);
  layingStats[1] = 85;
  layingStats[2] = 1;
  layingStats[3] = 12;
  layingStats[4] = 4;
  layingStats[5] = 200;
  const col = readColonyNest(layingStats, 34);
  assert.deepEqual(col, { alive: 85, eggs: 1, larvae: 12, pupae: 4, stored: 200, atHome: 34, queen: "laying" });
  assert.equal(
    formatNestSummary("Colony A", col),
    "Colony A nest: queen laying; 200 stored food, 1 egg, 12 larvae, 4 pupae, 34 ants at home.",
  );

  // Below 10 stored food: queen rests (does not lay)
  layingStats[5] = 9.9;
  const lowFood = readColonyNest(layingStats, 1);
  assert.equal(lowFood.queen, "resting");
  assert.match(formatNestSummary("Colony B", lowFood), /queen resting \(low food\); 10 stored food.*1 ant at home\./);

  // Dead colony: no adults and no brood
  const emptyStats = new Float32Array(20);
  const dead = readColonyNest(emptyStats, 0);
  assert.equal(dead.queen, "absent");
  assert.equal(
    formatNestSummary("Colony A", dead),
    "Colony A nest: empty (no adults or brood); 0 stored food, 0 eggs, 0 larvae, 0 pupae, 0 ants at home.",
  );
});

test("readSavedOpen and writeSavedOpen handle normal, missing and blocked storage safely", () => {
  const map = new Map();
  const okStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
  assert.equal(readSavedOpen(okStorage, true), true);
  assert.equal(writeSavedOpen(okStorage, false), true);
  assert.equal(map.get(STORAGE_KEY), "0");
  assert.equal(readSavedOpen(okStorage, true), false);
  assert.equal(writeSavedOpen(okStorage, true), true);
  assert.equal(readSavedOpen(okStorage, false), true);

  // Blocked storage throws SecurityError on read and write
  const blocked = {
    getItem() { throw new Error("SecurityError: storage disabled"); },
    setItem() { throw new Error("QuotaExceededError: storage disabled"); },
  };
  assert.equal(readSavedOpen(blocked, true), true);
  assert.equal(readSavedOpen(blocked, false), false);
  assert.equal(writeSavedOpen(blocked, false), false);
  assert.equal(readSavedOpen(null, true), true);
  assert.equal(writeSavedOpen(null, false), false);
});

test("drawNestCrossSection draws exact counts up to 40, caps at 40, distinguishes colonies, and respects reduced motion", () => {
  const baseColony = (n) => ({
    alive: 100,
    stored: n,
    eggs: n,
    larvae: n,
    pupae: n,
    atHome: n,
    queen: "laying",
  });

  // Count how many food/egg/pupa/ant marks are drawn for 0, 17, 40 and 120
  const drawCallsFor = (n, colonyIndex = 0, isDark = false, opts = {}) => {
    const { ctx, calls } = makeMockCtx();
    const plan = drawNestCrossSection(ctx, 280, 184, colonyIndex, baseColony(n), isDark, opts);
    return { plan, calls };
  };

  const r0 = drawCallsFor(0);
  const r17 = drawCallsFor(17);
  const r40 = drawCallsFor(40);
  const r120 = drawCallsFor(120);

  assert.equal(r17.plan.food.shown, 17);
  assert.equal(r40.plan.food.shown, 40);
  assert.equal(r120.plan.food.shown, 40);
  assert.equal(r120.plan.food.overflow, true);

  // Shape draw count grows strictly from 0 -> 17 -> 40, then stays identical from 40 -> 120 (only badge rect/text added)
  const ellipses = (res) => res.calls.filter((c) => c[0] === "ellipse").length;
  assert.ok(ellipses(r17) > ellipses(r0));
  assert.ok(ellipses(r40) > ellipses(r17));
  assert.equal(ellipses(r120), ellipses(r40), "no marks drawn past 40");

  // Exact overflow number "120" is written for the capped chambers
  const texts120 = r120.calls.filter((c) => c[0] === "fillText").map((c) => c[1]);
  assert.equal(texts120.filter((t) => t === "120").length, 5, "all 5 overflow chambers print 120");

  // Colony B uses dashed mound line and extra oval on queen/ants
  const colA = drawCallsFor(5, 0, false);
  const colB = drawCallsFor(5, 1, true);
  assert.equal(colA.calls.some((c) => c[0] === "setLineDash"), false);
  assert.equal(colB.calls.some((c) => c[0] === "setLineDash"), true);
  assert.ok(ellipses(colB) > ellipses(colA), "Colony B draws oval marks on queen and ants");

  // Reduced motion: queen abdomen radii do not change over time; normal motion pulses smoothly
  const rm1 = drawCallsFor(0, 0, false, { reducedMotion: true, timeSec: 0 });
  const rm2 = drawCallsFor(0, 0, false, { reducedMotion: true, timeSec: 0.65 });
  assert.deepEqual(
    rm1.calls.filter((c) => c[0] === "ellipse"),
    rm2.calls.filter((c) => c[0] === "ellipse"),
    "reduced motion holds queen still",
  );

  const anim1 = drawCallsFor(0, 0, false, { reducedMotion: false, timeSec: 0 });
  const anim2 = drawCallsFor(0, 0, false, { reducedMotion: false, timeSec: 0.65 });
  assert.notDeepEqual(
    anim1.calls.filter((c) => c[0] === "ellipse"),
    anim2.calls.filter((c) => c[0] === "ellipse"),
    "laying queen pulses gently when motion is allowed",
  );
});

test("createNestView manages open/close, keyboard Escape, blocked storage, 1 vs 2 colonies, and throttling", () => {
  // Minimal DOM stub for Node unit testing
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
      focused: false,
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
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, ev = {}) {
        for (const fn of listeners.get(type) || []) fn({ preventDefault() {}, ...ev });
      },
      focus() { this.focused = true; },
      getBoundingClientRect: () => ({ width: 264, height: 184 }),
      getContext: () => makeMockCtx().ctx,
    };
    return el;
  };

  const doc = {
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
  const blockedStorage = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
  };

  const view = createNestView({ panel, toggleBtn, stageCol, storage: blockedStorage });
  assert.equal(view.isOpen(), true);
  assert.equal(panel.hidden, false);
  assert.equal(stageCol.classList.contains("has-nest"), true);
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "true");

  // Note states plainly that the picture is an illustration and the engine has no tunnels
  const noteEl = panel.children[1];
  assert.equal(noteEl.textContent, ILLUSTRATION_NOTE);
  assert.match(noteEl.textContent, /Illustration/i);
  assert.match(noteEl.textContent, /no tunnels/i);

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

  // First update draws; second within REDRAW_INTERVAL_MS is skipped; third after interval draws again
  assert.equal(view.update({ now: 1000, stats0, stats1, antsBuf: ants, antCount: 2, hasColony1: true, isDark: false, reducedMotion: false, timeSec: 1 }), true);
  assert.equal(view.update({ now: 1000 + REDRAW_INTERVAL_MS - 50, stats0, stats1, antsBuf: ants, antCount: 2, hasColony1: true, isDark: false, reducedMotion: false, timeSec: 1.1 }), false);
  assert.equal(view.update({ now: 1000 + REDRAW_INTERVAL_MS + 10, stats0, stats1, antsBuf: ants, antCount: 2, hasColony1: true, isDark: false, reducedMotion: false, timeSec: 1.3 }), true);

  // Switch to 1 colony hides Colony B card
  const grid = panel.children[2];
  const cardB = grid.children[1];
  assert.equal(cardB.hidden, false);
  view.update({ now: 2000, stats0, stats1, antsBuf: ants, antCount: 2, hasColony1: false, isDark: false, reducedMotion: true, timeSec: 2, force: true });
  assert.equal(cardB.hidden, true);
  assert.equal(grid.classList.contains("is-single"), true);

  // Escape inside panel closes and returns focus to toggle button
  panel.dispatch("keydown", { key: "Escape" });
  assert.equal(view.isOpen(), false);
  assert.equal(panel.hidden, true);
  assert.equal(toggleBtn.focused, true);
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "false");

  // Closed view skips work completely
  assert.equal(view.update({ now: 3000, stats0, stats1, antsBuf: ants, antCount: 2, hasColony1: true, isDark: false, reducedMotion: false, timeSec: 3, force: true }), false);

  // Toggle button re-opens
  toggleBtn.dispatch("click");
  assert.equal(view.isOpen(), true);
  assert.equal(panel.hidden, false);
});
