import test from "node:test";
import assert from "node:assert/strict";
import { colonyEndText, createColonyEnd, isDead } from "./colony-end.js";
import { createNestView, GONE_NOTE, NOTE } from "./nest.js";

const LIVE = { alive: 5 };
const GONE = {};

function record({ tick = 0, alive = 0, eggs = 0, larvae = 0, pupae = 0, stored = 0 }) {
  return [tick, alive, eggs, larvae, pupae, stored];
}

function fakeElement(extra = {}) {
  const listeners = {};
  return {
    textContent: "",
    hidden: true,
    addEventListener: (type, fn) => { listeners[type] = fn; },
    fire: (type, ev = {}) => listeners[type]?.({ type, ...ev }),
    ...extra,
  };
}

// A page around the module: frames wait in a queue until run() takes one.
function page() {
  const seen = { stops: 0, resumes: 0, restarts: 0, frames: 0, said: [] };
  const queue = [];
  let status = "";
  const parts = {
    box: fakeElement(),
    text: fakeElement(),
    button: fakeElement(),
    field: fakeElement(),
    events: fakeElement(),
    status: { get textContent() { return status; }, set textContent(v) { status = v; if (v) seen.said.push(v); } },
  };
  const end = createColonyEnd({
    ...parts,
    loop: () => { seen.frames++; end.next(); },
    formatTime: (tick) => `T${tick}`,
    statsLength: 6,
    onStop: () => seen.stops++,
    onResume: () => seen.resumes++,
    onRestart: () => seen.restarts++,
    request: (fn) => queue.push(fn),
  });
  const run = () => queue.shift()?.(0);
  return { end, seen, queue, run, ...parts };
}

function world(...colonies) {
  const self = {
    colonies,
    readStats(colony, out) {
      out.set(record(self.colonies[colony]));
    },
  };
  return self;
}

test("a colony is dead only with no ant, egg, larva or pupa", () => {
  assert.equal(isDead(record({ stored: 500 })), true);
  for (const left of ["alive", "eggs", "larvae", "pupae"]) assert.equal(isDead(record({ [left]: 1 })), false, left);
});

test("one colony that dies is said once, and no frame is asked for after it", () => {
  const p = page();
  const w = world({ ...LIVE, tick: 1 });
  p.end.check(w, 1);
  p.end.start();
  p.run();
  assert.equal(p.queue.length, 1);
  w.colonies[0] = { tick: 90, stored: 0 };
  assert.equal(p.end.check(w, 1), true);
  p.run(); // the frame that was already asked for
  assert.equal(p.queue.length, 0);
  p.end.check(w, 1);
  p.end.check(w, 1);
  assert.equal(p.seen.stops, 1);
  assert.deepEqual(p.seen.said, [
    "The colony has died out. No ants and no brood were left by T90 (tick 90). " +
      "Its food store was empty. The simulation has stopped.",
  ]);
  assert.equal(p.box.hidden, false);
  assert.equal(p.button.hidden, false);
});

test("a colony with brood and no adults is not stopped", () => {
  const p = page();
  assert.equal(p.end.check(world({ tick: 90, eggs: 1 }), 1), false);
  assert.equal(p.end.check(world({ tick: 90, larvae: 1 }), 1), false);
  assert.equal(p.end.check(world({ tick: 90, pupae: 1 }), 1), false);
  assert.equal(p.box.hidden, true);
  assert.deepEqual(p.seen.said, []);
});

test("food left in the store is not reported as a reason", () => {
  const text = colonyEndText([{ tick: 3, noFood: false }], String);
  assert.equal(
    text,
    "The colony has died out. No ants and no brood were left by 3 (tick 3). The simulation has stopped.",
  );
});

test("with two colonies the page goes on while one lives, then stops", () => {
  const p = page();
  const w = world({ ...LIVE, tick: 1 }, { ...LIVE, tick: 1 });
  p.end.check(w, 2);
  w.colonies = [{ tick: 60, stored: 4 }, { ...LIVE, tick: 60 }];
  assert.equal(p.end.check(w, 2), false);
  assert.equal(p.end.check(w, 2), false);
  assert.equal(p.button.hidden, true);
  assert.equal(
    p.text.textContent,
    "Colony A has died out. No ants and no brood were left by T60 (tick 60). Colony B goes on.",
  );
  assert.equal(p.seen.said.length, 1);
  w.colonies = [{ tick: 120, stored: 4 }, { tick: 120 }];
  assert.equal(p.end.check(w, 2), true);
  assert.equal(
    p.text.textContent,
    "Both colonies have died out. Colony A: no ants and no brood left by T60 (tick 60). " +
      "Colony B: no ants and no brood left by T120 (tick 120), food store empty. The simulation has stopped.",
  );
  assert.equal(p.seen.said.length, 2);
});

test("when Colony B dies first, Colony A goes on", () => {
  const text = colonyEndText([null, { tick: 3, noFood: false }], String);
  assert.equal(text, "Colony B has died out. No ants and no brood were left by 3 (tick 3). Colony A goes on.");
});

test("nothing is said before the first ants exist", () => {
  const p = page();
  assert.equal(p.end.check(world({ ...GONE, tick: 0 }), 1), false);
  assert.equal(p.box.hidden, true);
  assert.deepEqual(p.seen.said, []);
});

test("a colony whose ants are all removed before the first tick has died", () => {
  const p = page();
  const w = world({ ...LIVE });
  p.end.check(w, 1);
  w.colonies[0] = GONE;
  assert.equal(p.end.check(w, 1), true);
});

test("a world that is dead when first read is said at once", () => {
  const p = page();
  assert.equal(p.end.check(world({ tick: 500 }), 1), true);
  assert.match(p.text.textContent, /^The colony has died out\./);
  assert.equal(p.seen.stops, 1);
});

test("a new world starts ticks and frames again", () => {
  const p = page();
  p.end.check(world({ tick: 500 }), 1);
  p.button.fire("click");
  assert.equal(p.seen.restarts, 1);
  assert.equal(p.end.check(world({ ...LIVE }), 1), false);
  assert.equal(p.seen.resumes, 1);
  assert.equal(p.queue.length, 1);
  assert.equal(p.box.hidden, true);
  assert.equal(p.status.textContent, "");
});

test("a colony that gets ants again goes on", () => {
  const p = page();
  const w = world({ tick: 500 });
  p.end.check(w, 1);
  w.colonies[0] = { ...LIVE, tick: 500 };
  assert.equal(p.end.check(w, 1), false);
  assert.equal(p.queue.length, 1);
});

test("a match or a replay is not stopped, and going back to a dead colony does not say it again", () => {
  const p = page();
  const dead = world({ tick: 500 });
  p.end.check(dead, 1);
  assert.equal(p.end.check(world({ tick: 900 }), 1, false), false);
  assert.equal(p.box.hidden, true);
  assert.equal(p.end.check(dead, 1), true);
  assert.equal(p.box.hidden, false);
  assert.equal(p.seen.said.length, 1);
});

test("after the end, a view change draws one frame and a passing pointer draws none", () => {
  const p = page();
  p.events.fire("wheel");
  assert.equal(p.queue.length, 0, "a living colony needs no extra frame");
  p.end.check(world({ tick: 500 }), 1);
  p.events.fire("pointermove", { buttons: 0, target: {} });
  assert.equal(p.queue.length, 0);
  p.events.fire("wheel");
  p.events.fire("pointermove", { buttons: 0, target: p.field });
  p.end.redraw();
  assert.equal(p.queue.length, 1, "one frame for all of them");
  p.run();
  assert.equal(p.queue.length, 0);
});

test("the caption of the nest speaks of no living ant or queen once the colony has died out", () => {
  const made = [];
  const createElement = () => {
    const node = {
      ownerDocument: { createElement }, textContent: "", style: {}, classList: { toggle() {} },
      append() {}, addEventListener() {}, setAttribute() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 300 }),
    };
    made.push(node);
    return node;
  };
  const view = createNestView({ panel: createElement(), toggleBtn: null, storage: null, draw: () => {} });
  const caption = (now, stats) => {
    view.update({ now, world: {}, stats0: stats, stats1: stats, antsBuf: [], antCount: 0, hasColony1: false });
    return made.find((node) => node.className === "nest-note").textContent;
  };
  assert.equal(caption(1000, record({ tick: 900, alive: 5 })), NOTE);
  assert.equal(caption(2000, record({ tick: 930, pupae: 1 })), NOTE, "a pupa can still hatch");
  assert.equal(caption(3000, record({ tick: 960 })), GONE_NOTE);
  assert.equal(caption(4000, record({ tick: 0 })), NOTE, "at tick 0 it has not started yet");
});
